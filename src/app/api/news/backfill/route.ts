import {controlled,checkpoint} from "@/lib/tasks/control";
import {operations,type Operation} from "@/lib/news/backfill";
import {getDb,getRawArticleById} from "@/lib/db";
import {createTask,getActiveTask,getLatestTask,pushTaskItem,type BackgroundTask} from "@/lib/tasks/manager";
import {ensureGrade,originalFor,ready,translate} from "@/lib/news/reading";
import {news,opening} from "@/lib/prompts/news";
import {z} from "zod";

function queues(){
  const groups:Record<Operation,number[]>={grade:[],text:[],summary:[],terms:[]};
  const rows=getDb().prepare(`SELECT a.id,trim(coalesce(a.title_zh,'')) title,trim(coalesce(a.summary_zh,'')) summary,
    trim(coalesce(a.translated_content,''))<>'' translated,f.article_id fit,n.article_id notes
    FROM raw_articles a LEFT JOIN local_grade_v1 f ON f.article_id=a.id
    LEFT JOIN reading_notes n ON n.article_id=a.id ORDER BY a.published_at DESC`).all();
  for(const row of rows){
    const id=Number(row.id);
    if(!row.fit)groups.grade.push(id);
    if(!row.title||!row.summary)groups.summary.push(id);
    if(!row.translated)groups.text.push(id);
    if(!row.notes)groups.terms.push(id);
  }
  return groups;
}
export function GET(){
  const task=getLatestTask("backfill");
  return Response.json({task,counts:task?.status==="running"?undefined:Object.fromEntries(Object.entries(queues()).map(([k,v])=>[k,v.length]))});
}
export async function POST(req:Request){
  const parsed=z.object({jobs:z.array(z.enum(["grade","summary","text","terms"])).min(1)}).safeParse(await req.json().catch(()=>null));
  if(!parsed.success||parsed.data.jobs.includes("text")&&parsed.data.jobs.includes("summary"))return Response.json({error:"请选择处理项目，全文与摘要翻译只能选一项"},{status:400});
  if(parsed.data.jobs.some(key=>key!=="grade")&&!ready())return Response.json({error:"请先在设置中配置 AI 服务"},{status:400});
  if(getActiveTask("collect")||getActiveTask("backfill"))return Response.json({error:"已有任务正在运行"},{status:409});
  const jobs=[...new Set(parsed.data.jobs)],pending=queues();
  const task=createTask({id:"backfill-"+Date.now(),kind:"backfill",title:"处理已有文章",href:"/collect",mode:"raw_only",status:"running",percent:0,headline:"准备处理",detail:"",startedAt:Date.now(),items:[],steps:jobs.map(id=>({id,label:operations[id],state:"pending"}))});
  void controlled(task,()=>run(task,jobs,pending).catch(()=>{task.status="error";task.headline="任务中断，请重试";task.finishedAt=Date.now()}));
  return Response.json({task});
}
async function run(task:BackgroundTask,jobs:Operation[],pending:ReturnType<typeof queues>){
  const total=jobs.reduce((sum,key)=>sum+pending[key].length,0);
  let done=0,failed=0;
  for(const [index,key] of jobs.entries()){
    const step=task.steps[index];step.state="active";
    const ids=pending[key];
    let cursor=0,completed=0;
    async function worker(){
      while(cursor<ids.length){
        checkpoint();
        const id=ids[cursor++];
        const a=getRawArticleById(id);
        if(!a){done++;continue}
        task.headline=step.label+" · "+completed+" / "+ids.length+" 篇";
        task.detail=a.title;
        try{
          if(key==="grade"){
            task.headline=(a.original_content?"本地计算年级":"联网补抓正文 · 本地计算年级")+" · "+completed+" / "+ids.length+" 篇";
            await ensureGrade(id);
          }else if(key==="summary"){
            const summary=a.summary?.trim()&&a.summary!==a.title?a.summary:opening(await originalFor(id));
            const [data]=await news([{id,title:a.title,summary}],false);
            getDb().prepare("UPDATE raw_articles SET title_zh=CASE WHEN trim(coalesce(title_zh,''))='' THEN ? ELSE title_zh END, summary_zh=CASE WHEN trim(coalesce(summary_zh,''))='' THEN ? ELSE summary_zh END WHERE id=?").run(data.title_zh,data.summary_zh,id);
          }else await translate(id,p=>{task.detail=p.headline+" · "+a.title;task.percent=Math.floor(100*(done+p.percent/100)/total)},key);
          pushTaskItem(task,{text:step.label+" · "+a.title,status:"done"});
        }catch{checkpoint();failed++;pushTaskItem(task,{text:step.label+"未完成 · "+a.title,status:"error"})}
        completed++;
        task.percent=Math.floor(100*++done/total);
      }
    }
    await Promise.all(Array.from({length:key==="grade"?4:1},worker));
    step.state="done";
  }
  task.finishedAt=Date.now();task.percent=100;task.status="done";task.headline=total?"已完成 "+(done-failed)+" 项"+(failed?"，失败 "+failed+" 项":""):"所选内容都已处理";
  task.detail=failed?"再次启动只会补齐未完成的内容":"已保留原有内容";
}