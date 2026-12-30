import {controlled,taskSignal} from "../tasks/control";
import {createTask} from "../tasks/manager";
export type Emit=(type:"command"|"status"|"output"|"notice",text:string)=>void;
export function respond(req:Request,run:(req:Request,emit?:Emit)=>Promise<Response>){
  if(!req.headers.get("accept")?.includes("application/x-ndjson"))return run(req);
  const path=new URL(req.url).pathname;
  const title=path.endsWith("/adapt")?"生成分级文章":path.endsWith("/quiz")?"生成试题":path.endsWith("/terms")?"分析词汇":"翻译与提炼词汇";
  const article=req.headers.get("referer")?.match(/\/news\/\d+/)?.[0];
  const task=createTask({id:crypto.randomUUID(),group:req.headers.get("x-generation-group")||undefined,kind:"generation",title,href:article||"/",mode:"raw_only",status:"running",percent:0,headline:title,detail:"",steps:[],items:[],startedAt:Date.now()});
  const encoder=new TextEncoder();
  return new Response(new ReadableStream({
    start(controller){return controlled(task,async()=>{
      const send=(type:string,value:unknown)=>{
        if(controller.desiredSize!==null)controller.enqueue(encoder.encode(JSON.stringify({type,value})+"\n"));
      };
      try{
        send("started",task.id);
        const result=await run(req,send);
        if(taskSignal()?.aborted)throw Error();
        task.status=result.ok?"done":"error";
        const data=await result.json();
        if(result.ok)send("result",data);
        else send("error",data.error);
      }catch{task.status="error";send("error",taskSignal()?.aborted?"任务已停止":"生成中断，请重试")}
      finally{task.finishedAt=Date.now();if(controller.desiredSize!==null)controller.close()}
    })}
  }),{headers:{"Content-Type":"application/x-ndjson","Cache-Control":"no-store, no-transform","X-Accel-Buffering":"no"}});
}
