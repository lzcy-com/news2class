"use client";
import {useEffect,useRef,useState} from "react";
import type {ReadingNotes,ReadingTerm,SelectionRef} from "@/lib/db/types";
import {Paragraph,termHits,renderWithSpoken} from "./TermLinks";
import type {useSpeech} from "./Speech";
import {withProgress} from "@/lib/news/progress";
import {Sparkles,Presentation} from "lucide-react";

type LessonProps={title:string;en:string[];zh:string[];terms:ReadingTerm[];voice:ReturnType<typeof useSpeech>};
export function Projection({title,en,zh,terms,voice}:LessonProps){
  const dialog=useRef<HTMLDialogElement>(null);
  const [size,resize]=useState(30),[shown,reveal]=useState<number[]>([]);
  const reading=voice.active==="project";
  const entries=terms.map(item=>({item,hits:termHits(item,en)}));
  useEffect(()=>{
    if(dialog.current?.open)dialog.current.querySelector(".spoken-word")?.scrollIntoView({block:"nearest"});
  },[voice.wordRange]);
  return <>
    <button className="toolbox-link-btn journal-btn" disabled={!en.length} onClick={()=>{voice.stop();reveal([]);dialog.current?.showModal();dialog.current?.scrollTo(0,0)}}><Presentation size={16}/>课堂投屏</button>
    <dialog ref={dialog} className="projection" aria-label="课堂投屏" onClose={voice.stop}>
      <div className="lesson-tools">
        <button onClick={()=>resize(Math.max(20,size-2))}>A−</button><button onClick={()=>resize(Math.min(56,size+2))}>A＋</button>
        <button onClick={()=>reading?voice.toggle():voice.play("project",[title,...en])}>{reading?voice.paused?"继续":"暂停":"朗读全文"}</button>
        {!!voice.active&&<button onClick={voice.stop}>停止</button>}
        {!!zh.length&&<button onClick={()=>reveal(shown.length?[]:zh.map((_,i)=>i))}>{shown.length?"隐藏译文":"显示译文"}</button>}
        <button className="primary journal-btn journal-primary" onClick={()=>dialog.current?.close()}>退出投屏</button>
      </div>
      <div style={{fontSize:size}}>
        <strong>{renderWithSpoken(title,0,title.length,reading&&voice.index===0?voice.wordRange:null)}</strong>
        {en.map((line,i)=>{
          const active=voice.active==="lesson"+i||reading&&voice.index===i+1;
          return <div key={i} className="lesson-line" data-active={active}>
            <Paragraph text={line} index={i} entries={entries} voice={voice} spokenRange={active?voice.wordRange:null}/>
            <div className="lesson-tools">
              <button onClick={()=>voice.play("lesson"+i,[line])}>朗读本段</button>
              <button onClick={()=>voice.play("lesson"+i,[line,line])}>连读两遍</button>
              {zh.length===en.length&&<button onClick={()=>reveal(shown.includes(i)?shown.filter(n=>n!==i):[...shown,i])}>{shown.includes(i)?"收起":"看译文"}</button>}
            </div>
            {shown.includes(i)&&zh.length===en.length&&<p>{zh[i]}</p>}
          </div>
        })}
        {!!shown.length&&zh.length!==en.length&&<p>{zh.join(" ")}</p>}
      </div>
    </dialog>
  </>;
}


export function SelectedTerms({id,terms,remove,update}:{id:string;terms:SelectionRef[];remove:(v:SelectionRef[])=>void;update:(v:ReadingNotes,added:string[])=>void}){
  const [busy,setBusy]=useState(false),[message,report]=useState("");
  const [count,setCount]=useState(0),[total,setTotal]=useState(0),[seconds,tick]=useState(0);
  useEffect(()=>{
    if(!busy)return;
    const start=Date.now();
    const timer=setInterval(()=>tick(Math.floor((Date.now()-start)/1000)),1000);
    return ()=>clearInterval(timer);
  },[busy]);
  async function analyze(){
    setBusy(true);setTotal(terms.length);setCount(0);tick(0);report("正在读取原句");
    try{
      for(let i=0;i<terms.length;i+=10){
        const batch=terms.slice(i,i+10);
        const result=await withProgress("/api/news/"+id+"/terms",{terms:batch},value=>{
          const event=JSON.parse(value);
          report(event.label);setCount(i+event.count);
        });
        update(result.extra,result.added);remove(batch);setCount(i+batch.length);
      }
      report("");
    }catch(e){report(e instanceof Error?e.message:"请重试")}finally{setBusy(false)}
  }
  if(!terms.length&&!busy)return null;
  return <section className="journal-paper paper selected-terms">
    <h2 className="journal-heading"><Sparkles size={18}/>自选单词与词组 <small>{terms.length}</small></h2>
    <div>{terms.map(t=><button key={t.index+"-"+t.start+t.term} title={t.index<0?"标题":"第 "+(t.index+1)+" 段"} disabled={busy} onClick={()=>remove([t])} aria-label={"移除 "+t.term}>{t.term} ×</button>)}</div>
    {busy?<section className="term-progress" role="status">
      <b>{message}</b><span>{count} / {total} 项</span>
      <progress aria-label="分析进度" value={count||undefined} max={total}/>
      <small>已用 {seconds} 秒</small>
    </section>:<>
      <button className="primary journal-btn journal-primary" onClick={analyze}>AI 分析并添加至核心词汇与词组列表</button>
      {message&&<small role="alert">{message}</small>}
    </>}
  </section>;
}
