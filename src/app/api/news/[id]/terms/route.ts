import {z} from "zod";
import {getDb,getRawArticleById} from "@/lib/db";
import {ready,selectedTerms} from "@/lib/news/reading";
import {validated,requireOutput} from "@/lib/ai/validated";
import {termSchema,selectedPrompt} from "@/lib/prompts/reading";
import {respond} from "@/lib/ai/stream";

const text=z.string().trim().min(1);
const result=z.object({items:z.array(termSchema.extend({
  id:z.coerce.number().int(),proper:z.boolean(),kind:z.enum(["word","phrase"])
}))});
export async function POST(req:Request,{params}:{params:Promise<{id:string}>}){
  const id=Number((await params).id);
  return respond(req,async(_,emit)=>{
    const a=getRawArticleById(id);
    const input=z.array(z.object({term:text.max(80),index:z.number().int().min(-1),start:z.number().int().nonnegative()})).min(1).max(10).safeParse((await req.json()).terms);
    if(!a||!input.success)return Response.json({error:"请在文章里重新划词"},{status:400});
    if(!ready())return Response.json({error:"请先在设置中配置 AI 服务"},{status:400});
    const paragraphs=a.original_content?.trim().split(/\n+/)??[];
    const context=input.data.map(({term,index,start},i)=>{
      const line=index===-1?a.title:paragraphs[index];
      const match=line?.slice(start).match(new RegExp("^"+term.replace(/[^a-zA-Z ’'-]/g,"").split(" ").join("\\s+")));
      if(!match||match[0].replace(/\s+/g," ")!==term)return null;
      const end=start+match[0].length;
      return {id:i,selected:term,before:line.slice(0,start).slice(-450),after:line.slice(end, end+450)};
    });
    if(context.some(v=>!v))return Response.json({error:"原文已变化，请重新划词"},{status:400});
    try{
      const progress=(label:string,count:number)=>emit?.("output",JSON.stringify({label,count}));
      progress("结合原句辨认词形",0);
      let output="",received=0;
      const data=await validated({task:"terms",system:selectedPrompt,
        prompt:JSON.stringify(context),timeoutMs:90000,
        emit:(type,chunk)=>{
          if(type==="status"&&chunk.includes("重新生成")){output="";received=0;progress("重新核对词形",0)}
          if(type!=="output")return;
          if(!output)progress("正在接收词形与释义",0);
          output+=chunk;
          const count=Math.min(context.length,(output.match(/}\s*(?=,|\])/g)??[]).length);
          if(count>received){received=count;progress("已收到词条",received)}
        }
      },v=>{
        const parsed=result.parse(v);
        requireOutput(parsed.items.length===context.length&&context.every((_,i)=>parsed.items.some(item=>item.id===i)),"逐个返回原 id，不能缺失或重复");
        return parsed;
      });
      const items=input.data.map((selection,i)=>{
        const entry=data.items.find(v=>v.id===i);
        if(!entry)throw Error();
        const {id:_,proper,term,...fields}=entry;
        return {...fields,term:proper?term:term.toLowerCase(),form:selection.term,index:selection.index,start:selection.start};
      });
      progress("核对释义并保存",items.length);
      const db=getDb(),save=db.prepare("INSERT OR REPLACE INTO selected_terms VALUES(?,?,?,?)");
      db.exec("BEGIN");
      try{
        const previous=db.prepare("SELECT item FROM selected_terms WHERE article_id=? AND term=?");
        for(const {kind,form,index,start,...item} of items){
          const old=previous.get(id,item.term);
          const prior:import("@/lib/db/types").ReadingTerm|undefined=old?JSON.parse(String(old.item)):undefined;
          const forms=new Set(prior?.forms??[]);
          const senses=(prior?.senses||[]).filter(s=>s.index!==index||s.start!==start);
          senses.push({...item,index,start});
          forms.add(form);
          save.run(id,item.term,kind,JSON.stringify({...item,senses,forms:[...forms]}));
          db.prepare("DELETE FROM hidden_terms WHERE article_id=? AND term=?").run(id,item.term.toLowerCase());
        }
        db.exec("COMMIT");
      }catch(e){db.exec("ROLLBACK");throw e}
      return Response.json({extra:selectedTerms(id),added:items.map(v=>v.term)});
    }catch{return Response.json({error:"分析未完成，已保留选词。请检查 AI 连接后重试。"},{status:502})}
  });
}

export async function PATCH(req:Request,{params}:{params:Promise<{id:string}>}){
  const id=Number((await params).id);
  const input=z.object({term:text,hidden:z.boolean()}).safeParse(await req.json().catch(()=>null));
  if(!input.success||!getRawArticleById(id))return Response.json({error:"找不到该词条"},{status:400});
  const {term,hidden}=input.data;
  getDb().prepare(hidden?"INSERT OR IGNORE INTO hidden_terms VALUES(?,?)":"DELETE FROM hidden_terms WHERE article_id=? AND term=?").run(id,term.toLowerCase());
  return Response.json({ok:true});
}
