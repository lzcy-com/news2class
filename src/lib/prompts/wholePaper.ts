import {z} from "zod";
import type {AdaptedArticleRecord} from "../db/types";
import {labels,correct,option, type Paper} from "../paper";
import {numbered} from "../checkPaper";
import {checkpoint} from "../tasks/control";
import {callAI,extractJsonFromText,serviceFailure} from "../ai";
import type {Emit} from "../ai/stream";
import {validated, InvalidOutput, type Generation} from "../ai/validated";
import {kinds, quizRequest} from "./quiz";

export const paperPlan=z.array(z.object({
  type:kinds,count:z.number().int().min(1).max(10)
})).min(1).max(4).refine(rows=>new Set(rows.map(r=>r.type)).size===rows.length)
  .transform(rows=>rows.sort((a,b)=>kinds.options.indexOf(a.type)-kinds.options.indexOf(b.type)));

type Plan=z.infer<typeof paperPlan>;

// A truncated response can still contain complete parts. Only take closed objects
// directly inside parts[], then run the same validation as for a complete reply.
function decode(raw:string):unknown {
  try{return extractJsonFromText(raw)}catch{
    const start=/"parts"\s*:\s*\[/.exec(raw);
    if(!start)throw Error();
    const parts:unknown[]=[];
    let depth=0,quoted=false,begin=0;
    for(let i=start.index+start[0].length;i<raw.length;i++){
      const c=raw[i];
      if(quoted && c==="\\"){i++;continue}
      if(c==='"')quoted=!quoted;
      if(quoted)continue;
      if(!depth && c==="]")break;
      if(c==="{" && depth++===0)begin=i;
      if(c==="}" && --depth===0){
        try{parts.push(JSON.parse(raw.slice(begin,i+1)))}catch{/* repair this part */}
      }
    }
    // Also salvage closed questions inside a final, unfinished section.
    if(depth>0){
      const tail=raw.slice(begin);
      const questions=/"questions"\s*:\s*\[/.exec(tail);
      if(questions){
        let end=tail.lastIndexOf("}");
        while(end>questions.index){
          try{parts.push(JSON.parse(tail.slice(0,end+1)+"]}"));break}
          catch{end=tail.lastIndexOf("}",end-1)}
        }
      }
    }
    return {parts,truncated:true};
  }
}

function issue(e:unknown){
  if(e instanceof InvalidOutput)return e.message;
  if(!(e instanceof z.ZodError))throw e;
  const path=e.issues[0].path;
  const names:Record<string,string>={answer:"答案",options:"四个选项",explanation_zh:"中文解析",question:"题干",
    blank_index:"空号",questions:"题目",word_bank:"备选词",passage_with_blanks:"填空短文",base:"单词原形"};
  return (typeof path[1]==="number"?"第 "+(path[1]+1)+" 题的":"")+
    (names[String(path.findLast(k=>typeof k==="string"))]||"内容")+"缺失或格式不正确";
}

export function mergePaper(existing:Paper,extra:Paper):Paper{
  return kinds.options.flatMap(type=>{
    const old=existing.find(p=>p.quiz_type===type);
    const add=extra.find(p=>p.quiz_type===type);
    if(!old||!add)return old?[old]:add?[add]:[];
    const questions:typeof old.questions=[];
    if(type==="reading_choice"){
      return [{...old,questions:[...old.questions,...add.questions].map((q,i)=>({...q,id:String(i+1)}))}];
    }
    const push=(q:typeof old.questions[number],gap:string)=>{
      if(!q)return "〔待补〕";
      const i=questions.length+1;
      questions.push({...q,id:String(i),blank_index:i,question:q.question.replace(/^(第\s*\()\d+(\)\s*空)$/,"第 ("+i+") 空")});
      return gap.replace(/\(\d+\)/,"("+i+")");
    };
    // Missing answers in an existing passage come before newly appended gaps.
    let used=0;
    const gaps=Array.from((add.passage_with_blanks||"").matchAll(numbered));
    const first=(old.passage_with_blanks||"").replace(new RegExp(numbered.source+"|〔待补〕","g"),(gap,n)=>{
      if(n)return push(old.questions[Number(n)-1],gap);
      const j=used++;
      return push(add.questions[j],gaps[j]?.[0]??"(1) ____");
    });
    if(questions.length!==old.questions.length+Math.min(used,add.questions.length)){
      throw new InvalidOutput(labels[type]+"已有空号与题目不对应，请检查填空短文后再补题");
    }
    const tail=used>=add.questions.length?"":(add.passage_with_blanks||"").replace(numbered,(gap,n)=>{
      const q=add.questions[Number(n)-1];
      if(Number(n)>used)return push(q,gap);
      const index=correct(q);
      return index<0?q.answer:option(q.options![index],index).slice(3);
    });
    return [{...old,questions,passage_with_blanks:[first,tail].filter(Boolean).join("\n\n"),
      word_bank:type==="vocab_fill"?Array.from(new Set([...(old.word_bank??[]),...(add.word_bank??[])])):undefined}];
  });
}

export async function generatePaper(article:AdaptedArticleRecord,plan:Plan,teacher?:string,emit?:Emit,
  allowRepeat=true,existing:Paper=[]){
  const total=plan.reduce((n,p)=>n+p.count,0);
  const specs=plan.map(p=>quizRequest(article,p.type,p.count,teacher,allowRepeat));
  const context=JSON.parse(specs[0].request.prompt);
  if(existing.length)context.existing=existing;
  const request:Generation={
    task:"paper",emit,timeoutMs:Math.max(120,60+total*10)*1000,
    system:[specs[0].common,
      "一次返回以下全部题型，每种仅一份。示例每类只写一题，请按实际题量展开 questions。",
      ...specs.map(s=>s.spec),
      existing.length?"existing 是老师已编辑的试题，仅输出新增题目，不复述旧题。填空题优先依次补已有短文中的〔待补〕，其余续写连贯的新段落。只返回新增部分，空号从 1 开始。":"",
      JSON.stringify({parts:specs.map(s=>s.example)})
    ].filter(Boolean).join("\n"),
    prompt:JSON.stringify(context)
  };
  let output="",reason="";
  const invoke:typeof callAI=async options=>{
    try{
      return await callAI({...options,emit:(type,text)=>{
        if(type==="output")output+=text;
        if(type==="notice")reason=text;
        else emit?.(type,text);
      }});
    }catch(error){
      checkpoint();
      if(!output)throw reason?new Error(reason):error;
      reason=error instanceof Error?error.message:"模型回复中断";
      return output;
    }
  };
  return validated(request,value=>{
    const rows=z.object({parts:z.array(z.unknown()),truncated:z.boolean().optional()}).safeParse(value);
    if(!rows.success){
      const error=z.object({error:z.union([z.string(),z.object({message:z.string()})])}).safeParse(value);
      if(error.success)throw new InvalidOutput(serviceFailure(JSON.stringify(error.data)));
      throw new InvalidOutput(reason||"模型没有返回可读取的试卷");
    }
    const problems:string[]=[];
    const ready:Paper=[];
    for(const [i,{type,count}] of plan.entries()){
      const match=rows.data.parts.find(v=>v && typeof v==="object" && "quiz_type" in v && v.quiz_type===type);
      const issues:string[]=[];
      try{
        if(!match)throw new InvalidOutput("模型未返回此题型");
        const part=specs[i].parse(match,issues);
        ready.push(part);
        if(part.questions.length<count)problems.push(labels[type]+"要求 "+count+" 题，收到 "+part.questions.length+" 道完整题"+(issues.length?"，"+issues[0]:""));
      }catch(e){problems.push(labels[type]+"："+issue(e))}
    }
    if(!reason&&rows.data.truncated)reason="模型回复未完整接收";
    if(!reason&&problems.length)reason="模型已结束回复，未说明其他原因";
    const note=[reason,...problems].filter(Boolean).join("。");
    if(!ready.length)throw new InvalidOutput(note);
    return {paper:mergePaper(existing,ready),note};
  },invoke,{decode:raw=>{try{return decode(raw)}catch{return null}},once:true});
}
