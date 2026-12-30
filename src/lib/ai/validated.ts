import {ZodError} from "zod";
import {callAI,extractJsonFromText,type AICallOptions} from "./index";
import {checkpoint} from "../tasks/control";
import {getSettings} from "../db";
import {modelName,promptVersion,type Task} from "./policy";

export class InvalidOutput extends Error {}
export function requireOutput(ok:unknown,reason:string):asserts ok {
  if(!ok)throw new InvalidOutput(reason);
}
export type Generation = AICallOptions & {task:Task;system:string};
export async function validated<T>(request:Generation,parse:(data:unknown)=>T,invoke=callAI,
  options?: {decode?:(raw:string)=>unknown; once?:boolean}) {
  let reason="";
  for(let attempt=0;attempt<(options?.once?1:2);attempt++){
    checkpoint();
    const start=Date.now();
    const system=request.system+(attempt?"\n上次未通过检查："+reason+"。请按原格式重新生成本次内容。":"");
    let tokens:number|undefined;
    const raw=await invoke({...request,system,jsonMode:true,usage:n=>{tokens=n}});
    checkpoint();
    try {
      let value:unknown;
      try{value=(options?.decode??extractJsonFromText)(raw)}catch{throw new InvalidOutput("模型回复无法解析，请重试")}
      const result=parse(value);
      reason="";
      return result;
    } catch(e) {
      if(e instanceof ZodError)reason="请核对必填字段、类型及数量："+e.issues.slice(0,4).map(v=>v.path.join(".")||"根对象").join("、");
      else if(e instanceof InvalidOutput)reason=e.message;
      else throw e;
      if(!attempt&&!options?.once)request.emit?.("status","正在重新生成未通过检查的部分");
    } finally {
      if(process.env.N2C_AI_METRICS==="1")console.info(JSON.stringify({
        version:promptVersion,model:modelName(getSettings()),tokens,task:request.task,attempt:attempt+1,valid:!reason,
        elapsedMs:Date.now()-start,inputChars:system.length+request.prompt.length,outputChars:raw.length
      }));
    }
  }
  throw Error("生成结果不完整，"+reason);
}
