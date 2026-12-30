import {z} from "zod";
import {getAdaptedArticleById} from "@/lib/db";
import {paperDb,revisions} from "@/lib/db/papers";
import {labels} from "@/lib/paper";
import {paperFormat} from "@/lib/db/paperFormat";
const schema=z.object({articleId:z.number().int().positive(),paper:paperFormat,
  label:z.enum(["自动保存","手动保存","生成试卷","恢复版本","删除题目"])});
export function GET(req:Request){
  const id=Number(new URL(req.url).searchParams.get("articleId"));
  return Response.json(revisions(id));
}
export async function POST(req:Request){
  const parsed=schema.safeParse(await req.json().catch(()=>null));
  if(!parsed.success)return Response.json({error:"试卷格式有误，请检查题目与答案"},{status:400});
  const {articleId,paper,label}=parsed.data;
  if(!getAdaptedArticleById(articleId))return Response.json({error:"找不到对应文章"},{status:404});
  const keys=Object.keys(labels);
  paper.sort((a,b)=>keys.indexOf(a.quiz_type)-keys.indexOf(b.quiz_type));
  if(new Set(paper.map(p=>p.quiz_type)).size!==paper.length)return Response.json({error:"题型重复"},{status:400});
  const db=paperDb(),content=JSON.stringify(paper),saved=new Date().toISOString();
  const last=db.prepare("SELECT * FROM paper_versions WHERE article_id=? ORDER BY id DESC LIMIT 1").get(articleId);
  if(last?.label==="自动保存"&&["自动保存","手动保存"].includes(label)){
    db.prepare("UPDATE paper_versions SET content=?,saved=?,label=? WHERE id=?").run(content,saved,label,last.id);
  }else if(last?.content!==content||label==="生成试卷"){
    db.prepare("INSERT INTO paper_versions(article_id,content,saved,label) VALUES(?,?,?,?)").run(articleId,content,saved,label);
  }
  return Response.json({ok:true});
}
