"use client";
import type {SelectionRef} from "@/lib/db/types";

import {useUndo} from "@/components/Undo";
import ArticlePrint from "@/components/ArticlePrint";
import {Printer} from "lucide-react";
import {Projection,SelectedTerms} from "@/components/Lesson";
import {withProgress} from "@/lib/news/progress";
import {useApp} from "@/components/AppProvider";
import {useSpeech} from "@/components/Speech";
import {Clock,Newspaper,Volume2,Pause,Play,Square,Loader2,Download,Lock,FileText} from "lucide-react";
import {useEffect,useMemo,useRef,useState} from "react";
import {useParams} from "next/navigation";
import Link from "next/link";
import {BookOpen,NotebookPen,GraduationCap,MapPin,ListChecks,Minus,Plus,History,Save,Quote,Languages,ExternalLink,Sparkles} from "lucide-react";
import {TaskProgress} from "@/components/TaskProgress";
import {FilterMenu} from "@/components/FilterMenu";
import Versions,{stamp} from "@/components/Versions";
import {TermLinks,termHits,Paragraph,renderWithSpoken,type Hit} from "@/components/TermLinks";
import {types,type Paper} from "@/lib/paper";
import {Generation,useGeneration} from "@/components/Generation";
import {assess} from "@/lib/curriculum/assess";
import QuizEditor,{persist,flushPaper} from "@/components/QuizEditor";
import {GRADE_PROFILES} from "@/lib/curriculum/grades";
import {themes,classify} from "@/lib/news/themes";
import type {AdaptedArticleRecord,RawArticleRecord,ReadingNotes} from "@/lib/db/types";
import type {ReadingProgress} from "@/lib/news/reading";
import "./reader.css";

type SetData={article:AdaptedArticleRecord};
type Reading={hidden?:string[];extra?:ReadingNotes;fit?:{grade:string;reason:string};article:RawArticleRecord;notes:ReadingNotes|null;sets:SetData[];warning:string;ready:boolean;grade:string;region:string};
const grades=GRADE_PROFILES.map(g=>({id:g.id,label:g.label_zh}));
async function request(url:string,body?:object){
  const res=await fetch(url,body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{cache:"no-store"});
  const data=await res.json();
  if(!res.ok)throw Error(data.error||"操作失败");
  return data;
}
const errorText=(e:unknown)=>e instanceof Error?e.message:"请稍后重试";
function FriendlyError({raw,onRetry}:{raw:string;onRetry?:()=>void}){
  const config=/未配置|未找到所选模型|找不到.*CLI|未找到.*CLI|无法启动本地命令|401|403|密钥无效|登录已失效/.test(raw);
  const message=raw.includes("服务返回")?raw:/超时|timed out|aborted/i.test(raw) && !raw.includes("停止")
    ?"AI 未在规定时间内完成，请稍后重试。"
    :/429|请求过于频繁/.test(raw)?"AI 服务暂时限流，请稍后重试。"
    :/401|403/.test(raw)?"AI 服务拒绝访问，请检查密钥和模型权限。"
    :/fetch failed|Failed to fetch|network|terminated/i.test(raw)?"连接已中断，请检查网络和本机服务后重试。"
    :raw;
  return <div className="friendly-error" role="alert">
    <p>{message}</p>
    {(config||onRetry)&&<div className="friendly-error-actions">
      {config?<Link href="/settings#ai-config">检查 AI 配置 →</Link>:
        <button type="button" className="journal-btn" onClick={onRetry}>重新尝试</button>}
    </div>}
  </div>;
}
function manuscript(a:AdaptedArticleRecord){
  return {title:a.title,text:a.paragraphs.map(p=>p.en).join("\n\n")};
}
export default function Reader(){
  const {id}=useParams<{id:string}>();
  const {settings}=useApp();
  const voice=useSpeech(settings);
  const reading=voice.active==="article";
  const url="/api/news/"+id;
  const [data,setData]=useState<Reading>();
  const [grade,setGrade]=useState("junior_1");
  const [region,setRegion]=useState("standard");
  const [counts,setCounts]=useState<Record<string,string>>({reading_choice:"4",vocab_fill:"0",cloze:"0",grammar_fill:"0"});
  const [customReq,setCustomReq]=useState("");
  const [printing,printArticle]=useState(false);
  const [picked,setPicked]=useState<SelectionRef[]>([]);
  const undo=useUndo(id);
  const [termError,termFail]=useState("");
  async function hideTerm(term:string,hidden=true){
    termFail("");
    try{
      const res=await fetch(url+"/terms",{method:"PATCH",body:JSON.stringify({term,hidden})});
      if(!res.ok)throw Error();
      const key=term.toLowerCase();
      setData(d=>d&&({...d,hidden:hidden?[...(d.hidden||[]),key]:d.hidden?.filter(t=>t!==key)}));
      if(hidden)undo("已删除 "+term,()=>hideTerm(term,false));
    }catch{if(!hidden)throw Error();termFail("删除未完成，请重试")}
  }
  const [selection,offer]=useState<SelectionRef & {left:number;top:number}>();
  useEffect(()=>{
    const dismiss=()=>offer(undefined);
    const onKey=(e:KeyboardEvent)=>{if(e.key==="Escape")dismiss()};
    document.addEventListener("selectionchange",capture);
    window.addEventListener("scroll",dismiss,true);
    window.addEventListener("resize",dismiss);
    window.addEventListener("keydown",onKey);
    return ()=>{
      document.removeEventListener("selectionchange",capture);
      window.removeEventListener("scroll",dismiss,true);
      window.removeEventListener("resize",dismiss);
      window.removeEventListener("keydown",onKey);
    };
  },[id]);
  function capture(){
    offer(undefined);
    const sel=window.getSelection();
    if(!sel||sel.isCollapsed||!sel.rangeCount)return;
    const node=sel.getRangeAt(0).commonAncestorContainer;
    const element=node instanceof Element?node:node.parentElement;
    const line=element?.closest<HTMLElement>("#story-top article .paragraph p[lang=en],#story-top article h1");
    if(!line||element?.closest(".gloss-note"))return;
    const prefix=sel.getRangeAt(0).cloneRange();
    prefix.selectNodeContents(line);
    prefix.setEnd(sel.getRangeAt(0).startContainer,sel.getRangeAt(0).startOffset);
    const fragment=prefix.cloneContents();
    fragment.querySelectorAll(".gloss-note").forEach(n=>n.remove());
    const start=(fragment.textContent?.length??0)+sel.toString().search(/[a-z]/i);
    const index=Number(line.dataset.index??-1);
    const term=sel.toString().trim().replace(/^[^\w]+|[^\w]+$/g,"").replace(/\s+/g," ");
    if(!/^[a-zA-Z][a-zA-Z \-’']{0,79}$/.test(term))return;
    const rect=Array.from(sel.getRangeAt(0).getClientRects()).at(-1);
    if(rect)offer({term,index,start,left:Math.max(4,Math.min(innerWidth-128,(rect.left+rect.right)/2-60)),top:rect.top>52?rect.top-45:rect.bottom+5});
  }
  function addTerm({term,index,start}:SelectionRef){
    offer(undefined);window.getSelection()?.removeAllRanges();
    setPicked(prev=>prev.some(v=>v.index===index&&v.start===start&&v.term===term)?prev:[...prev,{term,index,start}]);
    const panel=document.querySelector<HTMLElement>(".study-notes");
    if(panel)panel.scrollTop=0;
  }
  useEffect(()=>setPicked([]),[id]);
  const [customLength,lengthChange]=useState("");
  const [quizError,setQuizError]=useState("");
  const total=Object.values(counts).reduce((sum,n)=>sum+Number(n),0);
  function quantity(id:string,value:string){
    if(/^\d*$/.test(value))setCounts(prev=>({...prev,[id]:value===""?"":String(Math.min(10,Number(value)))}));
  }
  const [chosen,choose]=useState(0);
  const [revision,refresh]=useState(0);
  type Section={type:string;count:number};
  type Job={sections:Section[];customRequirement?:string;allowRepeat:boolean};
  type PartialResult={id:number;job:Job;note:string;received:number;missing:Section[]};
  const [allowRepeat,setAllowRepeat]=useState(true);
  const [partial,setPartial]=useState<PartialResult>();
  const [requested,setRequested]=useState(0);
  const [continuing,setContinuing]=useState(false);
  const pendingSave=useRef<{key:string;paper:Paper;note:string}|null>(null);
  const writing=useGeneration(),testing=useGeneration();
  const [busy,setBusy]=useState("");
  const [error,setError]=useState("");
  const [failedPhotos,setFailedPhotos]=useState<string[]>([]);
  const [showZh,toggle]=useState(true);
  const [hit,locate]=useState<Hit>();
  const [draft,setDraft]=useState({title:"",text:""});
  const [version,setVersion]=useState(0);
  const [historyOpen,showHistory]=useState(false);
  const [generated,setGenerated]=useState<AdaptedArticleRecord>();
  const [hint,showHint]=useState(0);
  const [unsaved,setUnsaved]=useState(false);
  const [restored,restoreNotice]=useState(false),[storageError,storageFailed]=useState(false);
  const [basis,setBasis]=useState("current");
  const [target,setTarget]=useState(""),[instructions,setInstructions]=useState(""),[carry,setCarry]=useState(true);
  const draftKey="reading-draft-"+id+"-"+version;
  function editDraft(value:typeof draft,source=generated){
    setDraft(value);setUnsaved(true);
    try{localStorage.setItem(draftKey,JSON.stringify({draft:value,grade,region,version,generated:source}));storageFailed(false)}catch{storageFailed(true)}
  }
  function discard(){
    return !unsaved||window.confirm("当前文章有未保存的修改。要放弃这些修改并切换内容吗？");
  }
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    if(!window.location.hash&&!new URLSearchParams(window.location.search).get("version")){
      window.scrollTo({top:0,behavior:"instant"});
    }
  },[id]);
  useEffect(()=>{
    if(hit)document.querySelector(".paragraph mark")?.scrollIntoView({block:"center",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
  },[hit]);
  useEffect(()=>{
    if(!reading||voice.loading||voice.index<1)return;
    document.querySelector('.paragraph[data-speaking="true"]')?.scrollIntoView({block:"nearest",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
  },[reading,voice.index,voice.loading]);
  useEffect(()=>{
    if(!voice.wordRange||voice.paused)return;
    const word=document.querySelector(".reading-grid .spoken-word");
    if(!word)return;
    const box=word.getBoundingClientRect();
    if(box.top<72||box.bottom>window.innerHeight-30){
      word.scrollIntoView({block:"center",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
    }
  },[voice.wordRange,voice.paused]);
  function openArticle(article:AdaptedArticleRecord,resume=true){
    restoreNotice(false);
    setPartial(undefined);
    try{
      const cached=sessionStorage.getItem("paper-progress-"+article.id+"-"+article.created_at);
      if(cached)setPartial(JSON.parse(cached));
    }catch{}
    setGenerated(undefined);showHint(0);setCarry(true);setUnsaved(false);setVersion(article.id);setDraft(manuscript(article));setGrade(article.grade_level);setRegion(article.region_mode);
    if(resume)try{
      const cached=localStorage.getItem("reading-draft-"+id+"-"+article.id)||sessionStorage.getItem("reading-draft-"+id);
      if(cached){
        const v=JSON.parse(cached);
        if(v.version===article.id){setGrade(v.grade);setRegion(v.region);setDraft(v.draft);setUnsaved(true);restoreNotice(true)}
      }
    }catch{}
  }
  useEffect(()=>{
    let live=true;
    async function load(){
      const result:Reading=await request(url);
      if(!live)return;
      setData(result);
      const wantedVersion=Number(new URLSearchParams(location.search).get("version"));
      const latest=result.sets.find(s=>s.article.id===wantedVersion)?.article??result.sets[0]?.article;
      setGrade(latest?.grade_level??result.grade);setRegion(latest?.region_mode??result.region);
      if(latest)openArticle(latest);
      if(wantedVersion&&!["#questions","#export-sec"].includes(location.hash))requestAnimationFrame(()=>document.getElementById(location.hash==="#quiz-maker"?"quiz-maker":"create")?.scrollIntoView());
      if(!latest)try{
        const cached=localStorage.getItem("reading-draft-"+id+"-0");
        if(cached){const v=JSON.parse(cached);setDraft(v.draft);setGrade(v.grade);setRegion(v.region);setUnsaved(true);restoreNotice(true)}
      }catch{}
      if(result.article.original_content&&!result.article.photos){
        void request(url+"?photos=1").then((full:Reading)=>{
          if(live)setData(d=>d&&({...d,article:{...d.article,photos:full.article.photos}}));
        }).catch(()=>{});
      }
      if(!result.article.original_content){
        const full:Reading=await request(url+"?full=1");
        if(live)setData(d=>d&&({...d,article:full.article,warning:full.warning}));
      }
    }
    setError("");
    load().catch(e=>{if(live)setError(errorText(e))});
    return ()=>{live=false};
  },[url,attempt]);
  const en=useMemo(()=>data?.article.original_content?.trim().split(/\n+/)??[],[data?.article.original_content]);
  const groups=useMemo(()=>{
    const extra=data?.extra;
    const custom=new Set([...(extra?.words||[]),...(extra?.phrases||[])].map(t=>t.term.toLowerCase()));
    return (["words","phrases"] as const).map(key=>[
      ...(extra?.[key]||[]),...(data?.notes?.[key]||[]).filter(t=>!custom.has(t.term.toLowerCase()))
    ].filter(item=>!data?.hidden?.includes(item.term.toLowerCase())).map(item=>({item,hits:termHits(item,en)})));
  },[data?.extra,data?.notes,data?.hidden,en]);
  const [studyProgress,setStudyProgress]=useState<ReadingProgress>({
    headline:"准备文章原文",
    percent:8,
    items:[{status:"running",text:"正在连接 AI 助手准备全文翻译与核心词汇提炼…"}],
  });
  const [translating,setTranslating]=useState(false);
  const [studyStartedAt,setStudyStartedAt]=useState(0);
  const [readingError,reportError]=useState("");

  async function startStudy(){
    if(translating||!data?.ready||!en.length)return;
    setTranslating(true);
    setStudyStartedAt(Date.now());
    reportError("");
    setStudyProgress({
      headline:"准备文章原文",
      percent:8,
      items:[{status:"running",text:`正在提交全文翻译（共 ${en.length} 段）与核心词汇提炼请求…`}],
    });
    try{
      const res=await withProgress(url,{},raw=>{
        try{
          const parsed=JSON.parse(raw) as ReadingProgress;
          if(parsed&&typeof parsed.headline==="string"&&Array.isArray(parsed.items)){
            setStudyProgress(parsed);
          }
        }catch{}
      });
      setData(d=>d&&({...d,notes:res.notes,article:{...d.article,title_zh:res.title_zh??d.article.title_zh,translated_content:res.translated_content}}));
    }catch(e){
      reportError(errorText(e));
    }finally{
      setTranslating(false);
    }
  }
  if(!data)return <main className="edition">{error||"正在打开文章…"}{error&&<button onClick={()=>retry(attempt+1)}>重试</button>}</main>;
  const {article:a,sets,notes}=data;
  const zh=a.translated_content?.trim().split(/\n+/)??[];
  const isQuizBusy=busy==="正在生成试题";
  const saved=sets.find(s=>s.article.id===version)?.article;
  const dirty=!!generated||!saved||saved.grade_level!==grade||saved.region_mode!==region||JSON.stringify(manuscript(saved))!==JSON.stringify(draft);
  const before=assess(en.join(" ")),after=assess(draft.text);
  const lengthChangePct=before.words?Math.round((after.words-before.words)*100/before.words):0;
  const fromDraft=!!version&&!!draft.text.trim()&&basis==="current";
  async function adapt(manual:boolean){
    if(!manual&&!fromDraft&&!discard())return;
    if(!manual&&target==="custom"&&(!Number.isInteger(+customLength)||+customLength<40||+customLength>1500)){setError("目标词数请填写 40 到 1500 的整数");return}
    setBusy(manual?"正在保存…":"正在生成分级文章…");setError("");
    try{
      const base={rawArticleId:a.id,gradeLevel:grade,regionMode:region,sourceVersion:version,carry:carry&&grade===saved?.grade_level&&region===saved?.region_mode,
        target:Number(target==="custom"?customLength:target)||undefined,
        instructions:instructions.trim(),
        sourceDraft:fromDraft?draft.text:undefined};
      const gradeLabel=grades.find(g=>g.id===grade)?.label||grade;
      const regionLabel=region==="shanghai_jiangsu"?"上海/江苏考纲":"全国通用课标";
      if(!manual)writing.reset();
      if(manual&&saved&&base.carry)await flushPaper(saved.id);
      const {article}=manual?await request("/api/adapt",{...base,draft:{...(saved?.title===draft.title?saved:{}),...draft}}):await writing.run("/api/adapt",base,"分级文章",`${gradeLabel} · ${regionLabel}`);
      showHistory(false);setQuizError("");testing.reset();
      setData(d=>d&&({...d,sets:[{article},...d.sets]}));
      openArticle(article,false);choose(0);refresh(0);
      window.history.replaceState(window.history.state,"","/news/"+id+"?version="+article.id+"#create");
      try{localStorage.removeItem(draftKey);sessionStorage.removeItem("reading-draft-"+id)}catch{}
      
    }catch(e){setError(errorText(e))}finally{setBusy("")}
  }
  const selected=types.filter(t=>Number(counts[t.id])>0).map(t=>({type:t.id,count:Number(counts[t.id])}));
  const current=partial?.id===saved?.id?partial:undefined;
  const remaining=current?.missing.reduce((n,p)=>n+p.count,0)??0;
  async function generate(resume=false){
    if(!saved||dirty||busy||(!resume&&!total))return;
    setError("");setQuizError("");testing.reset();setContinuing(resume);
    const job=resume&&current?current.job:{sections:selected,customRequirement:customReq.trim()||undefined,allowRepeat:selected.length===1||allowRepeat};
    const sections=resume&&current?current.missing:job.sections;
    setRequested(sections.reduce((n,p)=>n+p.count,0));
    const key=JSON.stringify([saved.id,job,sections,resume]);
    try{
      setBusy("正在生成试题");
      await flushPaper(saved.id);
      if(pendingSave.current?.key!==key){
        pendingSave.current=null;
        let continueFrom;
        if(resume){
          const res=await fetch("/api/papers?articleId="+saved.id,{cache:"no-store"});
          if(!res.ok||!(continueFrom=(await res.json())[0]?.id))throw Error("无法读取当前试卷，请刷新后重试。");
        }
        const {paper,note}=await testing.run("/api/quiz",{...job,sections,adaptedArticleId:saved.id,continueFrom},
          resume?"补题":"整卷",sections.map(s=>types.find(t=>t.id===s.type)!.label+" "+s.count+" 题").join("、"));
        pendingSave.current={key,paper,note};
      }
      const {paper,note}=pendingSave.current;
      await persist(saved.id,paper,"生成试卷");
      const missing=job.sections.map(s=>({...s,count:s.count-(paper.find(p=>p.quiz_type===s.type)?.questions.length??0)})).filter(s=>s.count>0);
      const received=paper.reduce((n,p)=>n+p.questions.length,0);
      const progress=note||missing.length?{id:saved.id,job,note,received,missing}:undefined;
      setPartial(progress);
      try{
        const cacheKey="paper-progress-"+saved.id+"-"+saved.created_at;
        if(progress)sessionStorage.setItem(cacheKey,JSON.stringify(progress));
        else sessionStorage.removeItem(cacheKey);
      }catch{}
      pendingSave.current=null;
      choose(0);refresh(n=>n+1);
    }catch(e){setQuizError(pendingSave.current?"试卷已生成，但保存失败。保持当前题量重试即可重新保存。":errorText(e))}finally{setBusy("")}
  }

  const wordTotal=en.join(" ").trim().split(/\s+/).filter(Boolean).length;
  function remind(){
    showHint(n=>n+1);
    const target=document.querySelector<HTMLElement>(draft.text?".draft .primary":".grade-controls .primary");
    target?.scrollIntoView({block:"nearest",behavior:"smooth"});
    target?.animate([{boxShadow:"0 0 0 5px #efb32b99"},{boxShadow:"none"}],{duration:1400});
  }
  const setup=<Link href="/settings">配置 AI 服务 →</Link>;
  const photosAt=(i:number)=>a.photos?.filter(photo=>photo.before===i).map(photo=>failedPhotos.includes(photo.url)?
    <a key={photo.url} className="photo-link" href={a.url} target="_blank" rel="noreferrer">前往原文查看配图 <ExternalLink size={14}/></a>:
    <img key={photo.url} className="story-photo" src={photo.url} alt="" referrerPolicy="no-referrer" onError={()=>setFailedPhotos(prev=>[...prev,photo.url])}/>);
  return <main className="edition reader print-surface">
    <div className="reading-grid no-print" id="story-top">
      {selection&&<button type="button" className="add-selection" aria-label={"添加 "+selection.term+" 至自选单词与词组"} title="添加至自选单词与词组"
        style={{left:selection.left,top:selection.top}} onPointerDown={e=>e.preventDefault()} onClick={()=>addTerm(selection)}><span aria-hidden="true">📌</span>添加至自选</button>}
      <article className="journal-paper paper">
        <div className="story-head">
          <div className="story-titles">
            <h1 lang="en" data-speaking={reading&&voice.index===0&&!voice.loading}>
              {renderWithSpoken(a.title,0,a.title.length,reading&&voice.wordRange?.paragraphIndex===0?voice.wordRange:null)}
            </h1>
            {showZh&&a.title_zh&&<h3>{a.title_zh}</h3>}
          </div>
          <div className="story-info">
            <Link href={`/?source=${encodeURIComponent(a.source_id)}`} className="meta-pill meta-link" title="筛选该媒体源的所有文章">
              <Newspaper size={13}/>{showZh&&a.source_name_zh||a.source_name||new URL(a.url).hostname}
            </Link>
            {(()=>{
              const tid=classify(a)[0];
              const th=themes.find(t=>t.id===tid);
              return th?<><span className="meta-dot">·</span><Link href={`/?category=${encodeURIComponent(th.id)}`} className="meta-cat-link" title={`查看「${th.label}」分类文章`}>{th.label}</Link></>:null;
            })()}
            <span className="meta-dot">·</span>
            <span><Clock size={12}/>{new Date(a.published_at).toLocaleString("zh-CN",{year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false})}</span>
            <span className="meta-dot">·</span>
            <span><FileText size={12}/>约 {wordTotal} 词</span>
            {data.fit&&<span title={data.fit.reason}>{GRADE_PROFILES.find(g=>g.id===data.fit?.grade)?.short_zh}</span>}
          </div>
          {!!a.keywords?.length&&<div className="story-tags">{a.keywords.map((k,i)=>(
            <Link key={i} href={`/?keyword=${encodeURIComponent(k.en)}&kwLabel=${encodeURIComponent(k.zh||k.en)}`} title={`筛选包含「${k.zh||k.en}」的文章`}>
              #{showZh&&k.zh||k.en}
            </Link>
          ))}</div>}
        </div>
        {voice.error&&<p role="alert">{voice.error}</p>}
        {!en.length&&<><p>{showZh?a.summary_zh||a.summary:a.summary}</p><p>{data.warning||error||"正在获取正文…"}</p>{(data.warning||error)&&<button onClick={()=>retry(attempt+1)}>重新获取全文</button>}</>}
        {en.map((p,i)=>{
          const key="paragraph-"+i;
          const playing=voice.active===key;
          const isSpeakingThis=playing||(reading&&voice.index===i+1);
          const spokenRange=isSpeakingThis&&voice.wordRange&&((playing&&voice.wordRange.paragraphIndex===0)||(reading&&voice.wordRange.paragraphIndex===i+1))
            ?{start:voice.wordRange.start,end:voice.wordRange.end}:null;
          return <div key={i}>{photosAt(i)}<div className="paragraph" data-speaking={isSpeakingThis}>
            <button type="button" className="paragraph-play" title={playing?"停止朗读":"点击朗读本段"}
              aria-label={(playing?"停止朗读":"朗读")+"第 "+(i+1)+" 段"} onClick={()=>voice.play(key,[p])}>
              {playing?(voice.loading?<Loader2 className="animate-spin" size={16}/>:<Square size={13}/>):<Volume2 size={16}/>}
            </button>
            <Paragraph voice={voice} text={p} index={i} entries={groups.flat()} current={hit} spokenRange={spokenRange}/>
            {showZh&&en.length===zh.length&&<p>{zh[i]}</p>}
          </div></div>
        })}
        {photosAt(en.length)}
        {showZh&&en.length!==zh.length&&<p className="passage">{a.translated_content}</p>}
      </article>
      <aside className="study-notes">
        <section className="journal-paper paper reading-toolbox">
          <div className="audio-dock" data-playing={reading}>
            <button
              type="button"
              className="audio-play-fab"
              disabled={!en.length||(reading&&voice.loading)}
              onClick={()=>reading?voice.toggle():voice.play("article",[a.title,...en])}
              title={reading?(voice.paused?"继续朗读":"暂停朗读"):"朗读全文"}
            >
              {reading&&voice.loading?<Loader2 size={16} className="animate-spin"/>:reading&&!voice.paused?<Pause size={16}/>:<Play size={16} style={{marginLeft:1}}/>}
            </button>
            <div className="audio-dock-info">
              <div className="audio-dock-title">
                {reading?(voice.loading?"正在准备语音…":voice.paused?"朗读已暂停":"正在朗读全文"):"朗读全文"}
              </div>
              <div className="audio-dock-sub">
                {reading
                  ? (voice.index<=0?"标题":`第 ${voice.index} / ${en.length} 段`)+(voice.engine==="browser"?" · 本地兜底":"")
                  : `共 ${en.length} 段 · 真人跟读高亮`}
              </div>
              {reading&&en.length>0&&(
                <div className="audio-dock-bar">
                  <div style={{width:`${Math.min(100,Math.max(6,Math.round((Math.max(0,voice.index)/en.length)*100)))}%`}}/>
                </div>
              )}
            </div>
            <div className="audio-dock-icons">
              {reading&&(
                <button
                  type="button"
                  className="dock-icon-btn journal-icon"
                  disabled={voice.loading}
                  onClick={voice.toggle}
                  title={voice.paused?"继续朗读":"暂停朗读"}
                  aria-label={voice.paused?"继续朗读":"暂停朗读"}
                >
                  {voice.paused?<Play size={13}/>:<Pause size={13}/>}
                </button>
              )}
              {reading&&(
                <button type="button" className="dock-icon-btn journal-icon" onClick={voice.stop} title="停止朗读" aria-label="停止朗读">
                  <Square size={13}/>
                </button>
              )}
              {en.length>0&&(
                <button type="button" className="dock-icon-btn journal-icon" onClick={()=>voice.downloadMp3(a.title,[a.title,...en].join("\n"))} title="下载全文 MP3 音频" aria-label="下载音频">
                  <Download size={14}/>
                </button>
              )}
            </div>
          </div>

          <div className="toolbox-links">
            <Projection title={a.title} en={en} zh={zh} terms={groups.flat().map(t=>t.item)} voice={voice}/>
            {zh.length>0&&(
              <button type="button" className="toolbox-link-btn journal-btn" onClick={()=>toggle(!showZh)}>
                <Languages size={17}/>{showZh?"隐藏译文":"显示译文"}
              </button>
            )}
            <a href={a.url} target="_blank" rel="noreferrer" className="toolbox-link-btn journal-btn">
              <ExternalLink size={16}/>外刊原文
            </a>
            <button type="button" className="toolbox-link-btn journal-btn" disabled={!en.length} onClick={()=>printArticle(true)}><Printer size={16}/>文章打印</button>
          </div>
        </section>

        {termError&&<p role="alert">{termError}</p>}
        <SelectedTerms key={id} id={id} terms={picked} remove={terms=>setPicked(p=>p.filter(t=>!terms.includes(t)))} update={(extra,added)=>setData(d=>d&&({...d,extra,hidden:d.hidden?.filter(t=>!added.some(v=>v.toLowerCase()===t))}))}/>
        {(!notes||!zh.length)&&(
          !data.ready?(
            <section className="journal-paper paper study-cta-slim">
              <p className="text-xs" style={{color:"var(--n2c-text-muted)"}}>配置 AI 助手后可一键翻译全文与提炼词汇。{setup}</p>
            </section>
          ):translating?(
            <TaskProgress
              compact
              status="running"
              percent={studyProgress.percent}
              headline={studyProgress.headline}
              items={studyProgress.items}
              startedAt={studyStartedAt}
            />
          ):(
            <div className="study-cta-wrap">
              <button
                type="button"
                className="study-trigger-btn"
                disabled={!en.length}
                onClick={startStudy}
              >
                <Sparkles size={15}/>翻译全文与提炼核心词汇
              </button>
              {readingError&&<FriendlyError raw={readingError} onRetry={startStudy}/>}
            </div>
          )
        )}
        {groups.map((entries,i)=>!!entries.length&&<section className={i?"journal-paper paper phrases":"journal-paper paper words-note"} key={i}>
          <h2 className="journal-heading">{i?<><Quote size={20}/>实用短语</>:<><BookOpen size={20}/>重点词汇</>}</h2>
          {entries.map((t,j)=><TermLinks remove={()=>hideTerm(t.item.term)} key={t.item.term} entry={t} loading={voice.loading} playing={voice.active===t.item.term} play={()=>voice.play(t.item.term,[t.item.term])} current={hit} locate={locate}/>)}</section>)}
      </aside>
    </div>
    <section className="journal-paper paper no-print" id="create">
      <div className="stage-head">
        <h2 className="journal-heading"><i className="journal-tape">1</i>分级文章</h2>
      </div>
      <fieldset className="grade-controls" disabled={!!busy}>
        <div><small>目标年级</small><FilterMenu name="年级" icon={GraduationCap} options={grades} selected={[grade]} change={([v])=>setGrade(v)}/></div>
        <div><small>课程标准</small><FilterMenu name="课程标准" icon={MapPin} options={[{id:"standard",label:"全国通用"},{id:"shanghai_jiangsu",label:"上海 / 江苏"}]} selected={[region]} change={([v])=>setRegion(v)}/></div>
        <div><small>目标词数</small><select aria-label="目标词数" value={target} onChange={e=>setTarget(e.target.value)}><option value="">按年级推荐，短文不扩写</option>{[100,150,200,250,300].map(n=><option key={n}>{n}</option>)}<option value="custom">自定义</option></select>
        {target==="custom"&&<input type="number" min={40} max={1500} placeholder="输入词数" value={customLength} onChange={e=>lengthChange(e.target.value)}/>}</div>
        <label className="field rewrite-request">个性化改写要求（选填）
          <textarea rows={3} value={instructions} placeholder="例如，保留人物和地点，把长句拆开，尽量使用学生熟悉的词。" onChange={e=>setInstructions(e.target.value)}/>
        </label>
        <div className="rewrite-actions">
          {!!version&&!!draft.text.trim()&&<div className="rewrite-radio">{["current","original"].map((key,i)=><label key={key}><input type="radio" name="basis" checked={basis===key} onChange={()=>setBasis(key)}/>{i?"从原文重新改写":"在当前稿上修改"}</label>)}</div>}
          <button className="primary journal-btn journal-primary" disabled={!data.ready||!en.length} onClick={()=>adapt(false)}><NotebookPen size={17}/>{version?"重新生成":"生成分级文章"}</button>
        </div>
      </fieldset>
      {hint>0&&dirty&&<div role="status" className="caution">{draft.text?"修改后请先保存新版，再用新正文生成试题。":"先生成分级文章，保存后即可出题。"}</div>}
      {!data.ready&&setup}
      <Generation logs={writing.logs} active={busy.includes("生成分级文章")}/>
      {(!!version||unsaved||!data.ready)&&<fieldset disabled={!!busy} className="draft">
        {restored&&<div className="caution">已恢复此版本的本机草稿 <button onClick={()=>{localStorage.removeItem(draftKey);sessionStorage.removeItem("reading-draft-"+id);if(saved)openArticle(saved,false);else{setDraft({title:"",text:""});restoreNotice(false);setUnsaved(false)}}}>放弃草稿</button></div>}
        {!!version&&before.words>0&&after.words>0&&<div className="rewrite-summary">
          <div className="rewrite-heading"><NotebookPen size={18}/>改写对比</div>
          <div className="rewrite-facts">
            <div><b>{!lengthChangePct?"篇幅基本不变":(lengthChangePct>0?"篇幅增加 ":"篇幅缩短 ")+Math.abs(lengthChangePct)+"%"}</b>
              <span>原文 {before.words} 词，现为 {after.words} 词</span></div>
            <div><b>{before.avg===after.avg?"平均句长不变":"每句平均"+(after.avg<before.avg?"少 ":"多 ")+Number(Math.abs(after.avg-before.avg).toFixed(1))+" 词"}</b>
              <span>原文每句 {before.avg} 词，现为 {after.avg} 词</span></div>
            <div title="按超过 20 词的句子统计"><b>{before.long===after.long?"长句数量不变":"长句"+(before.long>after.long?"减少 ":"增加 ")+Math.abs(before.long-after.long)+" 句"}</b>
              <span>原文 {before.long} 句，现为 {after.long} 句</span></div>
          </div>
        </div>}
        <label htmlFor="draft-title">英文标题</label><input id="draft-title" aria-label="文章标题" value={draft.title} placeholder="英文标题" onChange={e=>editDraft({...draft,title:e.target.value})}/>
        <label htmlFor="draft-body">分级正文</label><textarea id="draft-body" aria-label="分级文章正文" rows={draft.text?10:4} value={draft.text} placeholder="生成后在这里修改，也可以粘贴英文正文。" onChange={e=>editDraft({...draft,text:e.target.value})}/>
        <div className="tools">
          <small>{after.words} 词　{dirty?(storageError?"本机草稿保存失败，请立即保存":unsaved?"草稿已自动保存在本机":"设置已更改"): "已保存 · 第 "+(sets.length-sets.findIndex(s=>s.article.id===version))+" 版 · "+stamp(saved!.created_at)}</small>
          {saved&&dirty&&grade===saved.grade_level&&region===saved.region_mode&&<label><input type="checkbox" checked={carry} onChange={()=>setCarry(!carry)}/>新版沿用试卷</label>}
          <button className="journal-btn" disabled={!sets.length} aria-expanded={historyOpen} onClick={()=>showHistory(!historyOpen)}><History size={16}/>文章历史（{sets.length}）</button>
          <button className="primary journal-btn journal-primary" disabled={!draft.title.trim()||!draft.text.trim()||!dirty} onClick={()=>adapt(true)}><Save size={16}/>{saved?"另存新版":"保存文章"}</button>
        </div>
        {historyOpen&&<Versions versions={sets.map(({article})=>({id:article.id,saved:article.created_at,label:grades.find(g=>g.id===article.grade_level)?.label,value:manuscript(article)}))}
          current={draft} format={v=>v.title+"\n"+v.text} restore={(_,versionId)=>{
            const target=sets.find(s=>s.article.id===versionId);
            if(target){window.history.replaceState(window.history.state,"","/news/"+id+"?version="+versionId+"#create");showHistory(false);openArticle(target.article);choose(0);setQuizError("");testing.reset();writing.reset();}
          }}/>}
      </fieldset>}
      {error&&<FriendlyError raw={error}/>}
    </section>
    <section className="journal-paper paper no-print" id="quiz-maker" data-locked={dirty}>
      <div className="stage-head">
        <h2 className="journal-heading"><i className="journal-tape">2</i>生成试题</h2>
        {dirty ? (
          <button type="button" className="lock-pill" onClick={remind}>
            <Lock size={13}/>{draft.text ? "保存上方分级文章后解锁 ↑" : "完成「① 分级文章」后解锁 ↑"}
          </button>
        ) : (
          <small>文章版本 · {stamp(saved!.created_at)}</small>
        )}
      </div>
      <fieldset className="quiz-planner" disabled={dirty||!!busy}>
        <div className="type-heading">
          <h3>题型与题量</h3>
          {selected.length>1&&<label className="repeat-choice">
            允许跨题型重复考查知识点
            <input type="checkbox" role="switch" checked={allowRepeat} onChange={e=>setAllowRepeat(e.target.checked)}/>
          </label>}
        </div>
        <div className="type-grid">{types.map(t=>{
          const n=Number(counts[t.id]||0);
          return <div key={t.id} className="type-row" data-checked={n>0}>
            <label><input type="checkbox" checked={n>0} onChange={()=>quantity(t.id,n?"0":"4")}/><svg aria-hidden="true" viewBox="0 0 20 20"><path d="M3 10.5 Q6 13 8 16 Q12 9 18 4"/></svg>{t.label}</label>
            <div className="stepper">
              <button aria-label={"减少"+t.label} disabled={!n} onClick={()=>quantity(t.id,String(n-1))}><Minus size={14}/></button>
              <input aria-label={t.label+"题量"} inputMode="numeric" value={counts[t.id]??"0"} onFocus={e=>e.target.select()} onBlur={()=>quantity(t.id,String(n))} onChange={e=>quantity(t.id,e.target.value)}/>
              <button aria-label={"增加"+t.label} disabled={n>=10} onClick={()=>quantity(t.id,String(n+1))}><Plus size={14}/></button>
            </div>
          </div>
        })}
        </div>
        <label className="field custom-quiz-req">
          <span>个性化出题要求（选填）</span>
          <textarea rows={2} value={customReq} onChange={e=>setCustomReq(e.target.value)}
            placeholder="例如，增加一道词义猜测题，难度贴近七年级期中卷。" />
        </label>
        <div className="quiz-submit-bar">
          <small>已选 {types.filter(t=>Number(counts[t.id])>0).length} 种题型，共 {total} 小题</small>
          <button className="primary journal-btn journal-primary" disabled={!data.ready||dirty||!total} onClick={()=>generate()}><ListChecks size={17}/>生成试题</button>
        </div>
      </fieldset>
      <Generation logs={testing.logs} active={isQuizBusy} total={requested||total}/>
      {quizError&&!busy&&!dirty&&<FriendlyError raw={quizError} onRetry={total||continuing?()=>generate(continuing):undefined}/>}
      {current&&!busy&&!dirty&&!quizError&&<div role="status" className="partial-paper">
        <div><strong>已保存 {current.received} 道题{remaining>0?"，还差 "+remaining+" 道":""}</strong>
          <p>{current.note}</p></div>
        {remaining>0&&<button className="journal-btn" onClick={()=>generate(true)}>继续生成剩余 {remaining} 道</button>}
      </div>}
    </section>
    {saved?<QuizEditor date={a.published_at} source={a.source_name_zh||a.source_name||""} key={saved.id+"-"+revision} article={saved} draftChanged={dirty} wanted={chosen} busy={!!busy} scroll={revision>0&&!current}/>:
      <section className="journal-paper paper no-print locked-preview" id="questions">
        <div className="stage-head"><h2 className="journal-heading"><i className="journal-tape">3</i>题目编辑</h2><small><Lock size={14}/>生成试题后可编辑、预览与导出</small></div>
      </section>}
    {printing&&<ArticlePrint article={a} en={en} zh={zh} groups={groups.map(list=>list.map(t=>t.item))} close={()=>printArticle(false)}/>}
  </main>;
}
