"use client";
import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from "react";
import {Undo2} from "lucide-react";

type Undo={scope:symbol;label:string;until:number;restore:()=>void|Promise<void>};
const Context=createContext<(scope:symbol,entry?:Undo)=>void>(()=>{});
export function useUndo(key:string|number){
  const enqueue=useContext(Context);
  const scope=useRef(Symbol());
  useEffect(()=>{
    const owner=scope.current;
    return ()=>enqueue(owner);
  },[key,enqueue]);
  return (label:string,restore:Undo["restore"])=>enqueue(scope.current,{scope:scope.current,label,restore,until:Date.now()+30000});
}

export function UndoProvider({children}:{children:ReactNode}){
  const [stack,setStack]=useState<Undo[]>([]);
  const enqueue=useCallback((scope:symbol,entry?:Undo)=>setStack(prev=>entry?[...prev,entry]:prev.filter(x=>x.scope!==scope)),[]);
  const current=stack.at(-1);
  const [now,tick]=useState(Date.now),[waiting,wait]=useState(false),[error,fail]=useState(false);
  useEffect(()=>{
    if(!current)return;
    tick(Date.now());fail(false);
    const timer=setInterval(()=>{
      const time=Date.now();tick(time);
      if(time>=current.until)setStack(prev=>prev.filter(x=>x.until>time));
    },200);
    return ()=>clearInterval(timer);
  },[current]);
  const remaining=Math.max(0,Math.min(30,((current?.until||0)-now)/1000));
  async function undo(){
    if(!current||waiting||Date.now()>=current.until)return;
    wait(true);
    try{await current.restore();setStack(prev=>prev.filter(x=>x!==current&&x.until>Date.now()))}
    catch{fail(true)}finally{wait(false)}
  }
  return <Context.Provider value={enqueue}>{children}
    {current&&<div className="undo-pop no-print">
      <div className="undo-clock"><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15"/><circle cx="18" cy="18" r="15" pathLength="30" strokeDasharray={remaining+" 30"}/></svg>{Math.ceil(remaining)}</div>
      <span role="status">{error?"撤销失败，请重试":current.label}</span>
      <button disabled={waiting} onClick={undo}><Undo2 size={16}/>撤销操作</button>
    </div>}
  </Context.Provider>;
}
