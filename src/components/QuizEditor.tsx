"use client";
import {useEffect,useRef,useState} from "react";
import Versions from "./Versions";
import ExportPaper from "./ExportPaper";
import {useUndo} from "./Undo";
import {GripVertical,Check,Save,History,Trash2,Plus,X,Printer} from "lucide-react";
import type {QuizQuestion,AdaptedArticleRecord,QuizRecord} from "@/lib/db/types";
import {labels,correct,letter,option,stem,removeQuestion,type Paper,type Revision,type Part} from "@/lib/paper";

const flushers=new Map<number,()=>void>();
export async function flushPaper(id:number){flushers.get(id)?.();await saves.get(id)}
const saves=new Map<number,Promise<void>>();
export function persist(articleId:number,paper:Paper,label:string){
  const job=(saves.get(articleId)??Promise.resolve()).catch(()=>{}).then(async()=>{
    const body=JSON.stringify({articleId,paper,label});
    const res=await fetch("/api/papers",{method:"POST",headers:{"Content-Type":"application/json"},body,keepalive:new Blob([body]).size<60000});
    if(!res.ok)throw Error("保存失败");
  });
  saves.set(articleId,job);
  const clear=()=>{if(saves.get(articleId)===job)saves.delete(articleId)};
  job.then(clear,clear);
  return job;
}
export default function QuizEditor({article,date="",source=article.source_name||"",wanted,busy,scroll,draftChanged}:{date?:string;source?:string;draftChanged?:boolean;article:AdaptedArticleRecord;wanted:number;busy:boolean;scroll:boolean}){
  const id=article.id,key="paper-"+id+"-"+article.created_at;
  const undo=useUndo(id);
  const latest=useRef<Paper>([]);
  const previewRef=useRef<()=>void>(null);
  const [paper,setPaper]=useState<Paper>();
  const [tab,setTab]=useState("");
  const [versions,setVersions]=useState<Revision[]>();
  const [carried,warnCarry]=useState(false);
  const [status,setStatus]=useState("已保存");
  const [failed,fail]=useState(false);
  const pending=useRef<Paper|null>(null);
  const timer=useRef<ReturnType<typeof setTimeout>>(undefined);
  async function load(){
    await saves.get(id);
    const res=await fetch("/api/papers?articleId="+id,{cache:"no-store"});
    if(!res.ok)throw Error();
    return await res.json() as Revision[];
  }
  function flush(label="自动保存"){
    clearTimeout(timer.current);
    const value=pending.current;
    if(!value)return;
    pending.current=null;
    setStatus("正在保存…");
    persist(id,value,label).then(()=>{
      try{if(localStorage.getItem(key)===JSON.stringify(value))localStorage.removeItem(key)}catch{}
      if(!pending.current&&!saves.has(id))setStatus(label==="自动保存"?"已自动保存":"已保存");
    },()=>{
      if(!pending.current&&!saves.has(id)){pending.current=value;setStatus("保存失败，请重试")}
    });
  }
  function edit(value:Paper,label?:string){
    latest.current=value;
    setPaper(value);setVersions(undefined);
    pending.current=value;
    try{localStorage.setItem(key,JSON.stringify(value))}catch{}
    clearTimeout(timer.current);
    if(label)flush(label);
    else{setStatus("正在保存…");timer.current=setTimeout(()=>flush(),500)}
  }
  useEffect(()=>{
    let live=true;
    load().then(list=>{
      if(!live)return;
      const match=list.find(r=>wanted&&r.value.some(q=>(q as QuizRecord).id===wanted));
      const value=match?.value??list[0]?.value;
      if(value)latest.current=value;
      warnCarry(!!list[0]?.label.includes("沿用旧卷"));setPaper(value);
      setTab(match?.value.find(q=>(q as QuizRecord).id===wanted)?.quiz_type??new URLSearchParams(location.search).get("kind")??"");
      try{
        const cache=localStorage.getItem(key);
        if(cache&&!scroll)edit(JSON.parse(cache));
      }catch{}
      if(scroll||location.hash==="#questions"||location.hash==="#export-sec"||wanted)requestAnimationFrame(()=>document.getElementById(location.hash==="#export-sec"?"export-sec":"questions")?.scrollIntoView());
    }).catch(()=>{if(live)fail(true)});
    const leave=()=>flush();
    flushers.set(id,leave);window.addEventListener("pagehide",leave);
    return ()=>{live=false;flushers.delete(id);window.removeEventListener("pagehide",leave);flush()};
  },[key]);
  useEffect(()=>{if(busy)flush()},[busy]);
  async function history(){
    if(versions){setVersions(undefined);return}
    try{flush();setVersions(await load())}catch{setStatus("读取历史失败")}
  }
  if(failed)return <p role="alert">试卷加载失败，请刷新重试</p>;
  if(!paper)return <section className="journal-paper paper no-print locked-preview" id="questions"><p>生成后可在这里编辑、预览并导出试卷。</p></section>;
  const quiz=paper.find(p=>p.quiz_type===tab)??paper[0];
  function remove(index:number,bank=false){
    const type=quiz.quiz_type;
    const updated=bank?{...quiz,word_bank:quiz.word_bank!.filter((_,j)=>j!==index)}:removeQuestion(quiz,index);
    const prevIndex=latest.current.indexOf(quiz);
    edit(latest.current.map(p=>p===quiz?updated:p).filter(p=>p.questions.length),"删除题目");
    undo(bank?"已删除备选词":"已删除"+labels[type]+"第 "+(index+1)+" 题",()=>{
      const next=[...latest.current],idx=next.findIndex(p=>p.quiz_type===type);
      if(idx<0)next.splice(prevIndex,0,quiz);
      else{
        const part=next[idx];
        if(bank){
          const words=[...(part.word_bank||[])];words.splice(index,0,quiz.word_bank![index]);
          next[idx]={...part,word_bank:words};
        }else{
          if(part.passage_with_blanks!==updated.passage_with_blanks)throw Error();
          const restored=[...part.questions];restored.splice(index,0,quiz.questions[index]);
          next[idx]={...part,passage_with_blanks:quiz.passage_with_blanks,questions:restored.map((q,i)=>q.blank_index?{...q,blank_index:i+1,question:stem(q)||"Blank ("+(i+1)+")"}:q)};
        }
      }
      edit(next,"恢复版本");setTab(type);
    });
  }
  return <>
    <fieldset disabled={busy} className="journal-paper paper no-print" id="questions">
      {carried&&!draftChanged&&<div className="caution">这份试卷沿用了上一版文章的题目。请核对改过的段落与答案依据。</div>}
      {draftChanged&&<div className="caution">下方试卷和导出仍使用已保存正文。另存新版时可沿用试卷，请核对涉及改动的题目。 <button onClick={()=>previewRef.current?.()}>检查试题</button></div>}
      <div className="tools stage-head"><h2 className="journal-heading"><i className="journal-tape">3</i>题目编辑</h2><small role="status">{status}</small>
        <button className="journal-btn" aria-expanded={!!versions} onClick={history}><History size={16}/>试卷历史</button>
        {status!=="已保存"&&<button className="primary journal-btn journal-primary" disabled={status==="正在保存…"} onClick={()=>edit(paper,"手动保存")}><Save size={16}/>保存试卷</button>}
        {!!paper.length&&<button className="primary journal-btn journal-primary" id="preview-paper" onClick={()=>previewRef.current?.()}><Printer size={16}/>预览与导出</button>}
      </div>
      {versions&&<Versions versions={versions} current={paper} format={historyText} render={v=><PaperHistory paper={v}/>} restore={v=>{edit(v,"恢复版本");setTab("")}}/>}
      {paper.length>1&&<nav className="part-tabs journal-tabs">{paper.length>1&&paper.map(p=><button key={p.quiz_type} aria-pressed={p===quiz} onClick={()=>setTab(p.quiz_type)}>{labels[p.quiz_type]}<span>{p.questions.length}</span></button>)}</nav>}
      {quiz?<Section remove={remove} key={quiz.quiz_type} quiz={quiz} single={paper.length===1} edit={(value,label)=>edit(paper.map(p=>p===quiz?value:p).filter(p=>p.questions.length),label)}/>:<p>试题已全部删除，可从试卷历史恢复。</p>}
    </fieldset>
    {!!paper.length&&<ExportPaper previewRef={previewRef} date={date} source={source} article={article} paper={paper}/>}
  </>;
}

function historyText(paper:Paper){
  return paper.flatMap(p=>{
    const title=p.title||labels[p.quiz_type];
    const fields=[title,p.instruction_zh,p.word_bank?.join(" · "),p.passage_with_blanks].filter(Boolean);
    return [...fields,...p.questions.flatMap((q,i)=>{
      const prefix=title+" · 第 "+(i+1)+" 题　";
      return [stem(q),...(q.options||[]).map(option),"答案 "+q.answer,q.explanation_zh&&"解析 "+q.explanation_zh]
        .filter(Boolean).map(field=>prefix+field);
    })];
  }).join("\n");
}

function PaperHistory({paper}:{paper:Paper}){
  return <>{paper.map(p=><section className="past-part" key={p.quiz_type}>
    <h4>{p.title||labels[p.quiz_type]} · {p.questions.length} 题</h4>
    {p.instruction_zh&&<p>{p.instruction_zh}</p>}
    {!!p.word_bank?.length&&<p className="past-bank">{p.word_bank.join("　")}</p>}
    {p.passage_with_blanks&&<p>{p.passage_with_blanks}</p>}
    {p.questions.map((q,i)=><div className="past-question" key={i}>
      <strong><span className="journal-tape">{i+1}</span> {stem(q)}</strong>
      {q.options?.map((v,j)=><p key={j} className="past-choice" data-correct={correct(q)===j}>{option(v,j)}</p>)}
      <p className="past-answer"><b>答案　{q.answer}</b> {q.explanation_zh}</p>
    </div>)}
  </section>)}</>;
}

function Section({quiz,edit,single,remove}:{remove:(index:number,bank?:boolean)=>void;quiz:Part;edit:(v:Part,label?:string)=>void;single:boolean}){
  function update(i:number,patch:Partial<QuizQuestion>){
    edit({...quiz,questions:quiz.questions.map((q,j)=>i===j?{...q,...patch}:q)});
  }
  const [moving,setMoving]=useState<number>();
  function moveQuestion(from:number,to:number){
    if(to<0||to>=quiz.questions.length||from===to)return;
    const questions=[...quiz.questions];
    questions.splice(to,0,questions.splice(from,1)[0]);
    edit({...quiz,questions});
  }
  const [drag,setDrag]=useState<{row:number;from:number;to:number}>();
  function move(row:number,from:number,to:number){
    const q=quiz.questions[row];
    if(!q.options||to<0||to>=q.options.length||to===from)return;
    const order=q.options.map((_,i)=>i);
    order.splice(to,0,order.splice(from,1)[0]);
    const answer=correct(q);
    update(row,{options:order.map((old,j)=>letter(j)+". "+option(q.options![old],old).slice(3)),
      answer:answer<0?q.answer:letter(order.indexOf(answer))});
  }

  const blanks=!!quiz.passage_with_blanks;
  return <>
    <div className="part-note">{single&&<b>{labels[quiz.quiz_type]}</b>}{quiz.questions.some(q=>q.options?.length)&&"拖动调整顺序，点圆圈标记正确答案"}</div>
    {blanks&&<label className="field passage-edit" data-kind={quiz.quiz_type}>填空短文<textarea aria-label="填空短文" rows={4} value={quiz.passage_with_blanks} onChange={e=>edit({...quiz,passage_with_blanks:e.target.value})}/></label>}
    {(quiz.quiz_type==="vocab_fill"||!!quiz.word_bank?.length)&&<div className="bank-box">
      <div className="bank-head">
        <b>备选词（{(quiz.word_bank||[]).filter(w=>w.trim()).length} 选 {quiz.questions.length}）</b>
        <button type="button" className="bank-add" onClick={()=>edit({...quiz,word_bank:[...(quiz.word_bank||[]),""]})}>
          <Plus size={14}/>添加备选词
        </button>
      </div>
      <div className="bank">
        {(quiz.word_bank||[]).map((word,i)=><span key={i} className="bank-chip">
          <input placeholder={"备选词 "+(i+1)} aria-label={"备选词 "+(i+1)} value={word}
            onChange={e=>edit({...quiz,word_bank:(quiz.word_bank||[]).map((w,j)=>j===i?e.target.value:w)})}/>
          <button type="button" className="bank-del" title="删除该备选词" aria-label={"删除备选词 "+(i+1)}
            onClick={()=>remove(i,true)}>
            <X size={13}/>
          </button>
        </span>)}
      </div>
    </div>}
      <div className={quiz.quiz_type==="cloze"||quiz.quiz_type==="grammar_fill"?"cloze-pairs":"exercise-list"}>
      {quiz.questions.map((q,i)=><section className="exercise" data-kind={quiz.quiz_type} data-compact={blanks&&!stem(q)&&!q.options?.length} data-row={i} data-moving={moving===i} key={i}>
        <div className="tools question-head">
          {(quiz.quiz_type==="reading_choice")&&<button className="question-grip" title="拖动整题排序，也可按上下键" aria-label={"移动第 "+(i+1)+" 题"}
            onKeyDown={e=>{
              if(e.key!=="ArrowUp"&&e.key!=="ArrowDown")return;
              e.preventDefault();const to=i+(e.key==="ArrowUp"?-1:1);
              moveQuestion(i,to);
              document.querySelectorAll<HTMLButtonElement>(".question-grip")[to]?.focus();
            }}
            onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);setMoving(i)}}
            onPointerMove={e=>{
              if(!e.currentTarget.hasPointerCapture(e.pointerId))return;
              if(e.clientY<65||e.clientY>innerHeight-65)window.scrollBy(0,e.clientY<65?-30:30);
              const row=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>(".exercise");
              if(row)setMoving(Number(row.dataset.row));
            }}
            onPointerCancel={()=>setMoving(undefined)}
            onPointerUp={()=>{if(moving!=null)moveQuestion(i,moving);setMoving(undefined)}}>
            <GripVertical size={18}/></button>}

          <b className="number journal-tape">{blanks?"空 ":""}{i+1}</b>
          {(!blanks||stem(q))&&<textarea rows={1} placeholder="输入题干" aria-label="题干" value={q.question} onChange={e=>update(i,{question:e.target.value})}/>}

          <button className="remove" aria-label={"删除第 "+(i+1)+" 题"} onClick={()=>remove(i)}><Trash2 size={14}/>删除</button>
        </div>
        {!!q.options?.length&&<div className="answers-grid" data-wide={q.options.some(v=>v.length>(quiz.quiz_type==="cloze"?19:42))}>{q.options.map((v,j)=><div key={j} className="answer-item" data-pos={j} data-right={correct(q)===j} data-target={drag?.row===i&&drag.to===j}>
          <button className="grip" aria-label={"移动选项 "+letter(j)} title="拖动排序，或按方向键移动"
            onKeyDown={e=>{
              if(!["ArrowUp","ArrowLeft","ArrowRight","ArrowDown"].includes(e.key))return;
              e.preventDefault();
              const to=j+(/Up|Left/.test(e.key)?-1:1);
              move(i,j,to);
              e.currentTarget.closest(".answers-grid")?.querySelectorAll<HTMLButtonElement>(".grip")[to]?.focus();
            }}
            onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);setDrag({row:i,from:j,to:j})}}
            onPointerMove={e=>{
              if(!drag||!e.currentTarget.hasPointerCapture(e.pointerId))return;
              const el=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>(".answer-item");
              if(el&&el.parentElement===e.currentTarget.closest(".answers-grid"))setDrag({...drag,to:Number(el.dataset.pos)});
            }}
            onPointerCancel={()=>setDrag(undefined)}
            onPointerUp={()=>{if(drag)move(i,drag.from,drag.to);setDrag(undefined)}}>
            <GripVertical size={17}/></button>
          <b>{letter(j)}</b>
          <textarea aria-label={"选项 "+letter(j)} placeholder="输入选项内容" rows={1} value={option(v,j).slice(3)} onChange={e=>update(i,{answer:correct(q)<0?q.answer:letter(correct(q)),options:q.options?.map((w,k)=>j===k?letter(j)+". "+e.target.value:w)})}/>
          <button role="radio" aria-label={"设 "+letter(j)+" 为正确答案"} aria-checked={correct(q)===j} className="right-answer" title="设为正确答案" onClick={()=>update(i,{answer:letter(j)})}><Check size={15}/></button>
        </div>)}</div>}
        <div className="solution">
          {!q.options?.length&&<label>答案<input aria-label="参考答案" placeholder={"单词或短语"} value={q.answer} onChange={e=>update(i,{answer:e.target.value})}/></label>}
        </div>
        <label className="question-explanation"><span><svg aria-hidden="true" width="19" height="21" viewBox="0 0 22 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
            <path d="M3 16 15 2.6Q16 1.5 17.4 2.6L20 5Q21 6 19.8 7.3L7.5 20 1.7 22Z" fill="#ffe195"/>
            <path d="m3 16 4.5 4M13 5l4.3 4.4M6.5 15.7l7-7.5M2 21l2-.5-1.6-1.3M10 22q4-1.7 10-.7"/>
          </svg>解析</span>
          <textarea rows={1} aria-label={"第 "+(i+1)+" 题答案解析"} placeholder="填写答案依据或易错点" value={q.explanation_zh||""} onChange={e=>update(i,{explanation_zh:e.target.value})}/>
        </label>
      </section>)}
      </div>
  </>;
}
