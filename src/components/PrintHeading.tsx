import {useState,type ReactNode} from "react";
import {Printer,Download,FileText,Copy} from "lucide-react";
import {useApp} from "./AppProvider";

export function usePrintHeading(grade:string,source:string,date:string,quiz=false){
  const {settings}=useApp();
  const org=settings?.paper_org_name?.trim()||"",logo=settings?.paper_logo?.trim()||"";
  const values={org,logo,grade,source,date:date.slice(0,10),footer:true,student:quiz};
  const [shown,toggle]=useState({org:true,logo:true,grade:true,source:!quiz,date:!quiz,footer:true,student:true});
  const names={org:"机构名称",logo:"机构 Logo",grade:"年级信息",source:"文章来源",date:"发布日期",footer:"页码",student:"学生信息"};
  const controls=<section><h3>文件信息</h3><div className="tick-pair">
    {(Object.keys(values) as (keyof typeof values)[]).filter(key=>quiz||(key!=="student"&&key!=="grade")).map(key=><label key={key} title={key==="grade"&&!grade?"原文尚未分析年级":names[key]}>
      <input type="checkbox" checked={!!values[key]&&shown[key]} disabled={!values[key]} onChange={()=>toggle(prev=>({...prev,[key]:!prev[key]}))}/>{names[key]}
    </label>)}
  </div>{(!org||!logo)&&<a href="/settings" target="_blank" rel="noreferrer">去设置补充机构信息 ↗</a>}</section>;
  return {controls,orgName:shown.org?org:"",logoUrl:shown.logo?logo:"",footer:shown.footer,student:shown.student,info:quiz&&shown.grade?grade:"",
    source:[shown.source&&source,shown.date&&values.date].filter(Boolean).join("　")};
}

export function PrintControls({quiz=false,close,children,word,text,name,busy,notice,pages}:{
  quiz?:boolean;close:()=>void;children:ReactNode;word:()=>Promise<void>;text:string;name:string;busy?:boolean;notice:string;pages:number
}){
  const [feedback,report]=useState("");
  async function copy(){
    try{await navigator.clipboard.writeText(text);report("已复制")}catch{report("请允许访问剪贴板")}
    setTimeout(()=>report(""),2000);
  }
  function txt(){
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob(["\ufeff",text],{type:"text/plain;charset=utf-8"}));
    a.download=name+".txt";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  }
  function print(){
    const prev=document.title;document.title=name;
    try{window.print()}finally{document.title=prev}
  }
  return <aside className="print-controls">
    <div className="preview-top"><b>{quiz?"试卷打印":"文章打印"}</b><span className="preview-count" aria-live="polite">A4 · {pages} 页</span><button className="journal-btn" onClick={close}>返回{quiz?"编辑":"阅读"} ×</button></div>
    {children}
    <fieldset className="preview-actions" disabled={busy}>
      <button className="export-word-btn journal-btn" onClick={word}><FileText size={15}/>下载 Word</button>
      <button className="primary journal-btn journal-primary" onClick={print}><Printer size={15}/>打印 / PDF</button>
      <button className="journal-btn" onClick={copy}><Copy size={14}/>复制全文</button>
      <button className="journal-btn" onClick={txt}><Download size={14}/>下载 TXT</button>
    </fieldset>
    {(feedback||notice)&&<small role="status">{feedback||notice}</small>}
  </aside>
}

export function LayoutControls({font,resize,margin,pad,leading,space,children,presets}:{
  font:number;resize:(n:number)=>void;margin:number;pad:(n:number)=>void;leading:number;space:(n:number)=>void;children?:ReactNode;presets?:ReactNode
}){
  return <section><h3>排版设置</h3>{presets}
    {[
      {name:"字号",value:font,set:resize,opts:[10.5,11,12,14],unit:" 磅"},
      {name:"行距",value:leading,set:space,opts:[1.25,1.4,1.5,1.75,2],unit:" 倍"},
      {name:"页边距",value:margin,set:pad,opts:[10,12,13,16,18,20,24],unit:" mm"}
    ].map(v=><label key={v.name} className="format-row">{v.name}<select value={v.value} onChange={e=>v.set(+e.target.value)}>{v.opts.map(n=><option key={n} value={n}>{n}{v.unit}</option>)}</select></label>)}
    {children}
  </section>
}
