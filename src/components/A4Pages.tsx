import {useLayoutEffect,useRef,type ReactNode} from "react";

// Keep adjacent columns apart so ink from the preceding page cannot leak through the clip.
const gap=48;
export function A4Pages({margin,showFooter,children:sheet,pages,total}:{pages:number;total?:(n:number)=>void;margin:number;showFooter:boolean;children:ReactNode}){
  const flow=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const el=flow.current;
    if(!el||!total)return;
    const measure=()=>{
      if(!el.clientWidth)return;
      total(Math.max(1,Math.round((el.scrollWidth+gap)/(el.clientWidth+gap))));
    };
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(el);
    document.fonts.ready.then(measure);
    el.addEventListener("load",measure,true);
    return ()=>{observer.disconnect();el.removeEventListener("load",measure,true)};
  },[margin,sheet,total]);
  return Array.from({length:pages},(_,index)=>
          <div key={index} className="a4" style={{padding:margin+"mm"}} aria-label={"第 "+(index+1)+" 页"}>
            <div style={{overflow:"clip",height:"100%"}}>
              <div className="page-flow" ref={index===0?flow:undefined} aria-hidden={index>0}
                style={{columnGap:gap,transform:"translateX(calc("+(-100*index)+"% - "+(gap*index)+"px))"}}>{sheet}</div>
            </div>
            {showFooter&&<div style={{textAlign:"center",marginTop:"4mm",fontSize:"10pt"}}>第 {index+1} 页 / 共 {pages} 页</div>}
          </div>);
}
