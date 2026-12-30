import {AsyncLocalStorage} from "node:async_hooks";
import {listAllTasks,type BackgroundTask} from "./manager";

const root=globalThis as typeof globalThis & {
  n2cControl?:{context:AsyncLocalStorage<AbortSignal>;controllers:Map<string,AbortController>}
};
const {context,controllers}=root.n2cControl??={context:new AsyncLocalStorage<AbortSignal>(),controllers:new Map()};
export function taskSignal(){return context.getStore()}
export function checkpoint(){taskSignal()?.throwIfAborted()}
export function withStop(signal:AbortSignal){
  const active=taskSignal();
  return active?AbortSignal.any([signal,active]):signal;
}
export async function controlled<T>(task:BackgroundTask,run:()=>Promise<T>){
  const controller=new AbortController();
  controllers.set(task.id,controller);
  try{return await context.run(controller.signal,run)}
  finally{
    controllers.delete(task.id);
    if(controller.signal.aborted){
      task.status="stopped";task.finishedAt=Date.now();
      task.headline="任务已停止";task.detail="已保存的内容会保留";
      task.items=[];task.steps=[];delete task.error;
    }
  }
}
export function stopTask(id:string){
  const tasks=listAllTasks();
  const task=tasks.find(t=>t.id===id);
  if(!task||task.status!=="running")return false;
  for(const entry of tasks){
    if(entry.id!==id&&(!task.group||entry.group!==task.group))continue;
    const controller=controllers.get(entry.id);
    if(!controller)continue;
    entry.headline="正在停止…";
    controller.abort(Error("任务已停止"));
  }
  return true;
}
