"use client";
import {GRADE_PROFILES} from "@/lib/curriculum/grades";

import { useRef, useLayoutEffect, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CloudSun, ArrowDownWideNarrow, ArrowUpWideNarrow, ArrowLeft, Bookmark, Loader2, Search, Newspaper, LayoutGrid, CalendarDays, RotateCcw, X, FileText, ChevronLeft, ChevronRight } from "lucide-react";
import { FilterMenu } from "@/components/FilterMenu";
import {themes} from "@/lib/news/themes";
import type { NewsSourceRecord, RawArticleRecord } from "@/lib/db/types";

interface WordCloudItem {
  keyword_en: string;
  keyword_zh: string;
  count: number;
  score: number;
  example: string;
  example_en: string;
}

const dateLabel = new Intl.DateTimeFormat("zh-CN", { month:"2-digit", day:"2-digit" });

function highlight(text:string,query:string){
  if(!query)return text;
  const escaped=query.replace(/[.*+?^\x24{}()|[\]\\]/g,m=>"\\"+m);
  return text.split(new RegExp("("+escaped+")","ig")).map((part,i)=>i%2?<mark key={i}>{part}</mark>:part);
}

function preview(a:RawArticleRecord,english:boolean,query:string){
  const summary=english?a.summary:(a.summary_zh?.trim()||a.summary);
  const base=summary&&summary!==a.title?summary:a.title;
  if(!query)return base;
  const offset=base.toLowerCase().indexOf(query.toLowerCase());
  const start=Math.max(0,offset-18);
  return highlight((start?"…":"")+base.slice(start),query);
}

export default function HomePage() {


  const [cloudDays,setCloudDays]=useState(30);
  const [cloudStart,setCloudStart]=useState("");
  const [cloudEnd,setCloudEnd]=useState("");
  const [days, setDays] = useState<number>(0);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [category, setCategory] = useState<string[]>([]);
  const [sourceId, setSourceId] = useState<string[]>([]);
  const [selectedKeyword, setSelectedKeyword] = useState<string[]>([]);
  const [composing,setComposing]=useState(false);
  const [gradeCounts,setGradeCounts]=useState<Record<string,number>>({}),[sourceCounts,setSourceCounts]=useState<Record<string,number>>({});
  const [counts,setCounts]=useState<Record<string,number>>({});
  const [searchInput, setSearchInput] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [emptyLibrary,setEmptyLibrary]=useState(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  type FilterSnapshot = {
    fit:string[];lengthRange:string;prep:string;
    days: number;
    start: string;
    end: string;
    category: string[];
    sourceId: string[];
    selectedKeyword: string[];
    searchInput: string;
    page: number;
    scrollY: number;
    wordLabels: Record<string, string>;
  };
  const [filterHistory, setFilterHistory] = useState<FilterSnapshot[]>([]);
  const pendingScrollY = useRef<number | null>(null);
  const skipPageReset = useRef(false);

  const [collapsed,fold]=useState(false);
  const [fit,setFit]=useState<string[]>([]);
  const [lengthRange,setLength]=useState(""),[prep,setPrep]=useState("");
  const [more,setMore]=useState(false);
  const [articles, setArticles] = useState<(RawArticleRecord & {fit?:{grade:string;reason:string};favorite?:boolean;themes:string[];word_count?:number})[]>([]);
  const [wordCloud, setWordCloud] = useState<WordCloudItem[]>([]);
  const [sources, setSources] = useState<NewsSourceRecord[]>([]);
  const request = useRef(0);
  
  useEffect(()=>{
    if(composing)return;
    const timer = setTimeout(()=>setSearchQuery(searchInput.trim()),250);
    return ()=>clearTimeout(timer);
  },[searchInput,composing]);

  const loadNews = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        days: String(Math.max(0,days)),

        cloudDays:String(Math.max(0,cloudDays)),search: searchQuery,
      });
      category.forEach(c=>qs.append("theme",c));
      sourceId.forEach(id=>qs.append("sourceId",id));
      fit.forEach(v=>qs.append("fit",v));
      if(lengthRange)qs.set("length",lengthRange);
      if(prep)qs.set("prep",prep);
      selectedKeyword.forEach(k=>qs.append("keyword",k));
      if(cloudDays===-1){
        if(cloudStart)qs.set("cloudFrom",new Date(cloudStart+"T00:00:00").toISOString());
        if(cloudEnd){const next=new Date(cloudEnd+"T00:00:00");next.setDate(next.getDate()+1);qs.set("cloudUntil",next.toISOString())}
      }
      if (days === -1) {
        if (start) qs.set("from",new Date(start+"T00:00:00").toISOString());
        if (end) {
          const until = new Date(end+"T00:00:00");
          until.setDate(until.getDate()+1);
          qs.set("until",until.toISOString());
        }
      }
      const res = await fetch(`/api/news?${qs.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (request.current !== id) return;
      if (!res.ok) throw new Error(data.error);
      setEmptyLibrary(data.stats?.totalRaw===0);
      setGradeCounts(data.gradeCounts||{});setSourceCounts(data.sourceCounts||{});
      setCounts(data.themeCounts||{});
      if (data.articles) setArticles(data.articles);
      if (data.wordCloud) setWordCloud(data.wordCloud);
      if (data.sources) setSources(data.sources);
    } catch {
      if(request.current === id) setStatusMsg("加载失败，请刷新重试");
    } finally {
      if(request.current === id) setLoading(false);
    }
  }, [fit,lengthRange,prep,cloudDays,cloudStart,cloudEnd,days, start, end, category, sourceId, selectedKeyword, searchQuery]);

  const [hydrated,setHydrated]=useState(false);
  const restore=useRef<{top:number;id:number;offset:number}|null>(null);
  useEffect(()=>{
    const sp=new URLSearchParams(window.location.search);
    const qSource=sp.get("source");
    const qCat=sp.get("category");
    const qKw=sp.get("keyword");
    const qKwLabel=sp.get("kwLabel");
    if(qSource||qCat||qKw){
      if(qSource)setSourceId([qSource]);
      if(qCat)setCategory([qCat]);
      if(qKw){
        const lower=qKw.toLowerCase();
        setSelectedKeyword([lower]);
        if(qKwLabel)setWordLabels(prev=>({...prev,[lower]:qKwLabel}));
      }
      sessionStorage.removeItem("library-return");
      window.history.replaceState(null,"","/");
      setHydrated(true);
      return;
    }
    try{
      const savedRange=localStorage.getItem("n2c-cloud-range");
      if(savedRange){
        const r=JSON.parse(savedRange);
        if(typeof r.cloudDays==="number")setCloudDays(r.cloudDays);
        if(typeof r.cloudStart==="string")setCloudStart(r.cloudStart);
        if(typeof r.cloudEnd==="string")setCloudEnd(r.cloudEnd);
      }
    }catch{}
    try{
      fold(localStorage.getItem("topic-fold")==="yes");
      const cached=sessionStorage.getItem("library-return");
      if(cached){
        const v=JSON.parse(cached);
        restore.current=v;setFit(v.fit||[]);setLength(v.lengthRange||"");setPrep(v.prep||"");
        setCloudDays(v.cloudDays);setCloudStart(v.cloudStart);setCloudEnd(v.cloudEnd);
        setDays(v.days);setStart(v.start);setEnd(v.end);setCategory(v.category);
        setSourceId(v.sourceId);setSelectedKeyword(v.selectedKeyword);setSearchInput(v.searchInput);
        setSearchQuery(v.searchInput.trim());setEnglish(v.english);setPage(v.page||1);
        setNewest(v.newest);setWordLabels(v.wordLabels);setFailed(v.failed);
      }
    }catch{}
    setHydrated(true);
  },[]);
  useEffect(()=>{
    if(!hydrated)return;
    try{
      localStorage.setItem("n2c-cloud-range",JSON.stringify({cloudDays,cloudStart,cloudEnd}));
    }catch{}
  },[hydrated,cloudDays,cloudStart,cloudEnd]);
  useEffect(()=>{if(hydrated)loadNews()},[hydrated,loadNews]);
  useEffect(()=>{
    if(loading)return;
    if(restore.current){
      const saved=restore.current;
      const frame=requestAnimationFrame(()=>{
        const node=document.getElementById("card-"+saved.id);
        window.scrollTo(0,node?window.scrollY+node.getBoundingClientRect().top-saved.offset:saved.top);
        restore.current=null;
        sessionStorage.removeItem("library-return");
      });
      return ()=>cancelAnimationFrame(frame);
    }
    if(pendingScrollY.current!==null){
      const y=pendingScrollY.current;
      pendingScrollY.current=null;
      const frame=requestAnimationFrame(()=>window.scrollTo(0,y));
      return ()=>cancelAnimationFrame(frame);
    }
  },[loading]);

  const applySnapshot = useCallback((snap: FilterSnapshot) => {
    skipPageReset.current = true;
    pendingScrollY.current = snap.scrollY;
    setComposing(false);
    setFit(snap.fit||[]);setLength(snap.lengthRange||'');setPrep(snap.prep||'');setDays(snap.days);
    setStart(snap.start);
    setEnd(snap.end);
    setCategory(snap.category);
    setSourceId(snap.sourceId);
    setSelectedKeyword(snap.selectedKeyword);
    setSearchInput(snap.searchInput);
    setSearchQuery(snap.searchInput.trim());
    setWordLabels(snap.wordLabels);
    setPage(snap.page);
  }, []);

  const currentSnapshot = (): FilterSnapshot => ({
    fit,lengthRange,prep,
    days,
    start,
    end,
    category,
    sourceId,
    selectedKeyword,
    searchInput,
    page: safePage,
    scrollY: window.scrollY,
    wordLabels,
  });

  function pushCardFilter(apply: () => void) {
    const snap = currentSnapshot();
    setFilterHistory((prev) => [...prev.slice(-9), snap]);
    try {
      window.history.pushState({ n2cCardFilter: true }, "", window.location.pathname + window.location.search);
    } catch {}
    apply();
    document.querySelector(".filter-band")?.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      block: "start",
    });
  }

  const goBackFilter = useCallback(() => {
    window.history.back();
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setFilterHistory((prev) => {
        if (!prev.length) return prev;
        const last = prev[prev.length - 1];
        applySnapshot(last);
        return prev.slice(0, -1);
      });
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [applySnapshot]);
  function remember(id:number){
    try{
      sessionStorage.setItem("library-return",JSON.stringify({
        id,fit,lengthRange,prep,top:window.scrollY,offset:document.getElementById("card-"+id)?.getBoundingClientRect().top,
        cloudDays,cloudStart,cloudEnd,days,start,end,category,sourceId,selectedKeyword,searchInput,english,page,newest,wordLabels,failed
      }));
    }catch{}
  }

  const categories=[{id:"all",label:"全部分类"},...themes].map(t=>({...t,count:counts[t.id]??0}));

  const resetAnchor=useRef<number|null>(null);
  const bar=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    if(resetAnchor.current===null||loading||!bar.current)return;
    const delta=bar.current.getBoundingClientRect().top-resetAnchor.current;
    resetAnchor.current=null;
    if(Math.abs(delta)>1)window.scrollBy(0,delta);
  },[loading,wordCloud]);
  function reset() {
    setFit([]);setLength("");setPrep("");
    resetAnchor.current=window.scrollY>0&&bar.current?bar.current.getBoundingClientRect().top:null;
    setFilterHistory([]);
    setComposing(false);
    setDays(0);
    setStart(""); setEnd("");
    setCategory([]);
    setSourceId([]);
    setSelectedKeyword([]);
    setSearchInput("");
    setSearchQuery("");
  }
  function tape(id:number){
    const seed=Math.imul(id^0x8c21,0x45d9f3b);
    const hash=Math.imul(seed^(seed>>>16),0x45d9f3b)>>>0;
    return {"--tape":["#f8bd46","#69c5af","#f79478","#9d98da","#85bcdb","#efab5b"][hash%6],
      "--tilt":((hash&64?1:-1)*(3+(hash>>>9)%6))+"deg","--place":(40+(hash>>>18)%21)+"%"} as React.CSSProperties;
  }
  const PAGE_SIZE = 18;
  const [english, setEnglish] = useState(false);
  const [page, setPage] = useState(1);
  const [failed, setFailed] = useState<number[]>([]);
  const filtered = !!(fit.length||lengthRange||prep||searchInput || selectedKeyword.length || category.length || sourceId.length || days!==0);
  const [newest, setNewest] = useState(true);
  useEffect(()=>{
    if(skipPageReset.current){skipPageReset.current=false;return;}
    if(!restore.current)setPage(1);
  },[days,start,end,sourceId,selectedKeyword,searchQuery,category,newest,fit,lengthRange,prep]);
  const [topics,setTopics]=useState(30);
  useEffect(()=>{
    const box=document.getElementById("topic-list")!;
    let width=0;
    const measure=()=>{
      if(width===box.clientWidth)return;
      width=box.clientWidth;
      setTopics(Math.max(8,Math.min(30,Math.floor(width*6/(english?165:119)))));
    };
    const observer=new ResizeObserver(measure);
    observer.observe(box);
    return ()=>observer.disconnect();
  },[english]);
  const picked=(k:string)=>selectedKeyword.includes(k.toLowerCase());
  const baseCloud = wordCloud.slice(0, Math.min(30, topics));
  const extraPicked = wordCloud.filter((w) => picked(w.keyword_en) && !baseCloud.some((b) => b.keyword_en.toLowerCase() === w.keyword_en.toLowerCase()));
  const cloud = [...baseCloud, ...extraPicked].slice(0, 30);
  const maxCount=Math.max(2,...cloud.map(w=>w.count));
  const [wordLabels,setWordLabels] = useState<Record<string,string>>({});
  function toggleWord(value:string){
    const word=value.toLowerCase();
    setSelectedKeyword(prev=>prev.includes(word)?prev.filter(k=>k!==word):[...prev,word]);
  }
  const positions = [10,13,7,3,18,15,5,11,0,20,6,16,2,9,12,17,21,4,8,19,14,1];
  const arranged = cloud.map((word,i)=>({word,order:positions[i]??i})).sort((a,b)=>a.order-b.order);
  const ordered = newest ? articles : [...articles].reverse();
  const totalPages = Math.max(1, Math.ceil(ordered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedArticles = ordered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  function goToPage(next: number) {
    const clamped = Math.max(1, Math.min(totalPages, next));
    setPage(clamped);
    document.querySelector(".collection-heading")?.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      block: "start",
    });
  }

  function pageNumbers(): Array<number | "ellipsis"> {
    if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
    const list: Array<number | "ellipsis"> = [1];
    const startP = Math.max(2, safePage - 1);
    const endP = Math.min(totalPages - 1, safePage + 1);
    if (startP > 2) list.push("ellipsis");
    for (let p = startP; p <= endP; p++) list.push(p);
    if (endP < totalPages - 1) list.push("ellipsis");
    list.push(totalPages);
    return list;
  }

  if(emptyLibrary&&!statusMsg&&!filtered)return <main className="edition notebook">
    <section className="journal-paper first-lesson">
      <span className="journal-tape">初次使用</span>
      <h1 className="journal-title">从第一篇时文开始</h1>
      <p>选一两家外刊，点「仅抓取原文」，就能先读文章，无需配置 AI。</p>
      <Link className="journal-btn" href="/collect?first=1"><Newspaper size={17}/>去拉取文章</Link>
      <div className="first-assistant">
        <h2>想翻译、改写或出题？</h2>
        <p>在「AI 备课助手配置」中选择服务，测试连通性后点击「保存配置」。</p>
        <Link href="/settings">打开系统设置 →</Link>
      </div>
      <small>
        时文工坊 · 开发与维护{" "}
        <a href="https://lzcy.com" target="_blank" rel="noopener noreferrer" className="hover:underline">
          乐在橙研（lzcy.com）
        </a>
      </small>
    </section>
  </main>;

  return <main className="edition notebook">
    <section className="journal-paper clippings" data-fold={collapsed}>
      <img className="brass" src="/v42-paperclip.png" alt=""/>
      <div className="journal-head">
      <h1><CloudSun size={25}/>时文话题</h1><button className="fold-cloud" aria-expanded={!collapsed} onClick={()=>{fold(!collapsed);localStorage.setItem("topic-fold",collapsed?"no":"yes")}}>{collapsed?"展开话题 ⌄":"收起 ⌃"}</button>
      <div className="language"><div className="journal-switch switch" role="group" aria-label="内容语言">
        <button aria-pressed={!english} onClick={()=>setEnglish(false)}>中文</button>
        <button aria-pressed={english} onClick={()=>setEnglish(true)}>英文</button>
      </div></div>
      <FilterMenu name="话题时间" icon={CalendarDays} selected={[String(cloudDays)]} change={([d])=>setCloudDays(+d)}
        options={[0,1,3,7,30,90,-1].map(d=>({id:String(d),label:d===-1?"自定义日期":d?"近 "+d+" 天":"全部时间"}))}/>
    </div>

      <div id="topic-list" className="words" lang={english?"en":"zh-CN"}>
        {arranged.map(({word:w})=><button key={w.keyword_en} className="cloud-word" title={w.count+" 篇 · "+(english?w.example_en:w.example)} aria-pressed={picked(w.keyword_en)}
          style={{"--word-size": Math.min(31,16+Math.round(15*(w.count-1)/Math.max(1,maxCount-1)))+"px",fontSize:"var(--word-size)"} as React.CSSProperties}
          onClick={()=>{setWordLabels(prev=>({...prev,[w.keyword_en.toLowerCase()]:w.keyword_zh||w.keyword_en}));toggleWord(w.keyword_en)}}>
          <span className="cloud-label">{english?w.keyword_en:w.keyword_zh||w.keyword_en}</span><span className="topic-count">{w.count}<span className="sr-only">篇</span></span>
        </button>)}
        {!cloud.length && !loading && "暂无关键词"}

      </div>
      <img className="plane" src="/v42-paper-plane.png" alt=""/>
    {cloudDays===-1 && <div className="dates col-span-full">
      <label>从<input aria-label="话题开始日期" type="date" value={cloudStart} onChange={e=>{
        const date=e.target.value;
        setCloudStart(date);
        if(cloudEnd && date>cloudEnd) setCloudEnd(date);
      }}/></label>
      <label>至<input aria-label="话题结束日期" type="date" value={cloudEnd} onChange={e=>{
        const date=e.target.value;
        setCloudEnd(date);
        if(date && date<cloudStart) setCloudStart(date);
      }}/></label>
    </div>}
    </section>
    <div className="filter-band">
    <div ref={bar} className="index-bar" role="search" aria-label="筛选文章">
      <label className="search-box">
        <Search size={17}/>
        <input aria-label="搜索文章" type="search" placeholder="搜索标题、摘要或关键词" value={searchInput}
          onCompositionStart={()=>setComposing(true)}
          onCompositionEnd={e=>{setSearchInput(e.currentTarget.value);setComposing(false)}}
          onChange={e=>setSearchInput(e.target.value)}/>
      </label>
      <FilterMenu name="适用年级" icon={LayoutGrid} multiple selected={fit} change={setFit} options={[{id:"all",label:"全部年级"},...GRADE_PROFILES.map(g=>({id:g.id,label:g.label_zh})),{id:"none",label:"未分析"}].map(o=>({...o,count:gradeCounts[o.id]??0}))}/>
      <FilterMenu name="文章分类" icon={LayoutGrid} multiple selected={category} change={setCategory}
        options={categories}/>
      <FilterMenu name="文章日期" icon={CalendarDays} selected={[String(days)]} change={([d])=>setDays(+d)}
        options={[0,1,3,7,30,90,-1].map(d=>({id:String(d),label:d===-1?"自定义日期":d?"近 "+d+" 天":"全部日期"}))}/>
      <button className="journal-btn extra-toggle" aria-expanded={more} onClick={()=>setMore(!more)}>更多筛选{(sourceId.length+Number(!!lengthRange)+Number(!!prep))||""} {more?"⌃":"⌄"}</button>
      <button className="journal-btn reset" aria-disabled={!filtered} onMouseDown={e=>e.preventDefault()} onClick={()=>{if(filtered)reset()}}><RotateCcw size={15}/>重置</button>
      {more&&<div className="extra-filters">
      <FilterMenu name="来源" icon={Newspaper} multiple selected={sourceId} change={setSourceId}
        options={[{id:"all",label:"全部来源"},...sources.map(s=>({id:s.id,label:s.name_zh||s.name}))].map(o=>({...o,count:sourceCounts[o.id]??0}))}/>
      <FilterMenu name="文章长度" icon={FileText} selected={[lengthRange||"all"]} change={([v])=>setLength(v==="all"?"":v)} options={[{id:"all",label:"全部篇幅"},{id:"short",label:"≤200 词"},{id:"300",label:"201–300 词"},{id:"400",label:"301–400 词"},{id:"500",label:"401–500 词"},{id:"800",label:"501–800 词"},{id:"long",label:"801 词及以上"}]}/>
      <FilterMenu name="备课状态" icon={Bookmark} selected={[prep||"all"]} change={([v])=>setPrep(v==="all"?"":v)} options={[{id:"all",label:"备课状态"},{id:"yes",label:"已备课"},{id:"no",label:"未备课"},{id:"star",label:"已收藏备课"}]}/>
      </div>}
    </div>
    {days===-1 && <div className="dates col-span-full">
      <label>从<input aria-label="开始日期" type="date" value={start} onChange={e=>{
        const date=e.target.value;
        setStart(date);
        if(end && date>end) setEnd(date);
      }}/></label>
      <label>至<input aria-label="结束日期" type="date" value={end} onChange={e=>{
        const date=e.target.value;
        setEnd(date);
        if(date && date<start) setStart(date);
      }}/></label>
    </div>}
    </div>
    <div className="collection-heading">
      <h2 className="journal-heading"><Bookmark size={20} fill="currentColor"/>{filtered?"筛选结果":"全部文章"}</h2>
      <span aria-live="polite">{loading?"筛选中…":`${articles.length} 篇`}</span>
      {filterHistory.length > 0 && (
        <button
          type="button"
          className="journal-btn back-filter-btn"
          onClick={goBackFilter}
          title="返回点击前的列表与位置"
        >
          <ArrowLeft size={13}/>返回上一步
        </button>
      )}
      {selectedKeyword.map(w=><button key={w} className="selected-word" onClick={()=>toggleWord(w)}>{english?wordCloud.find(x=>x.keyword_en.toLowerCase()===w)?.keyword_en||w:wordLabels[w]}<X size={14}/></button>)}
      <span className="ruling"/>
      <div role="group" aria-label="文章排序" className="journal-switch switch chronology">
        <button aria-pressed={newest} onClick={()=>setNewest(true)}><ArrowDownWideNarrow size={15}/>最新</button>
        <button aria-pressed={!newest} onClick={()=>setNewest(false)}><ArrowUpWideNarrow size={15}/>最早</button>
      </div>
    </div>
    {statusMsg && <div role="status">{statusMsg}<button onClick={()=>setStatusMsg(null)}><X size={16}/></button></div>}
    {loading&&!articles.length ? <Loader2 className="animate-spin m-auto"/> :
      <section className="sheets">
        {pagedArticles.map(a=><article className="journal-paper" key={a.id} id={"card-"+a.id} onClickCapture={e=>{if((e.target as Element).closest("a"))remember(a.id)}} style={tape(a.id)} data-group={themes.find(t=>t.id===a.themes[0])?.tone}>
          <section className="sheet" lang={english?"en":"zh-CN"}>
            {a.image_url && !failed.includes(a.id)?(
              <img
                className="sheet-cover"
                src={a.image_url}
                loading="lazy"
                referrerPolicy="no-referrer"
                alt=""
                onLoad={(e)=>{
                  const img=e.currentTarget;
                  if(img.naturalWidth<320||img.naturalHeight<170){
                    setFailed(f=>f.includes(a.id)?f:[...f,a.id]);
                  }
                }}
                onError={()=>setFailed(f=>f.includes(a.id)?f:[...f,a.id])}
              />
            ):(
              <div className="sheet-cover-fallback" aria-hidden="true">
                <Newspaper size={26}/>
                <span>{(a.source_name_zh||a.source_name||"时文工坊").split(/[·|]/)[0].trim()}</span>
              </div>
            )}
            <div className="sheet-eyebrow" lang="zh-CN">
              {(a.source_name_zh||a.source_name)&&(
                <button
                  type="button"
                  className="card-source"
                  aria-pressed={sourceId.includes(a.source_id)}
                  title={`筛选「${(a.source_name_zh||a.source_name||"").split(/[·|]/)[0].trim()}」来源的文章`}
                  onClick={(e)=>{
                    e.stopPropagation();
                    pushCardFilter(()=>setSourceId(prev=>prev.length===1&&prev[0]===a.source_id?[]:[a.source_id]));
                  }}
                >
                  {(a.source_name_zh||a.source_name||"").split(/[·|]/)[0].trim()}
                </button>
              )}
              {(()=>{
                const matchedTheme=themes.find(t=>category.includes(t.id)&&a.themes.includes(t.id))||themes.find(t=>t.id===a.themes[0]);
                return matchedTheme?(
                  <button
                    type="button"
                    className="subject"
                    aria-pressed={category.includes(matchedTheme.id)}
                    title={`筛选「${matchedTheme.label}」分类的文章`}
                    onClick={(e)=>{
                      e.stopPropagation();
                      pushCardFilter(()=>setCategory(prev=>prev.length===1&&prev[0]===matchedTheme.id?[]:[matchedTheme.id]));
                    }}
                  >
                    {matchedTheme.label}
                  </button>
                ):null;
              })()}
              <span className="sheet-eyebrow-right">
                <time dateTime={a.published_at} title={new Date(a.published_at).toLocaleDateString("zh-CN")}>
                  <CalendarDays size={12}/>{dateLabel.format(new Date(a.published_at)).replace("/", "-")}
                </time>
                {!!a.word_count&&<span className="card-words"><FileText size={12}/>{a.word_count} 词</span>}
              </span>
            </div>
            <strong><Link href={`/news/${a.id}`} prefetch={false}>{highlight(english?a.title:a.title_zh?.trim()||a.title,searchQuery)}</Link></strong>
            <span className="brief">{preview(a,english,searchQuery)}</span>
            {searchQuery&&![english?a.title:a.title_zh||a.title,english?a.summary:a.summary_zh,...a.keywords.map(k=>english?k.en:k.zh)].some(v=>v?.toLowerCase().includes(searchQuery.toLowerCase()))&&
              <small className="mx-1 mb-2 text-stone-600">{highlight([a.title,a.title_zh,a.summary,a.summary_zh,...a.keywords.flatMap(k=>[k.en,k.zh])].find(v=>v?.toLowerCase().includes(searchQuery.toLowerCase()))||"",searchQuery)}</small>}
            {(!!a.fit||a.keywords.some(k=>k.en))&&<div className="sheet-footer" lang="zh-CN">
              <div className="card-tags">
                {a.keywords.filter(k=>k.en).slice(0,3).map(k=><button key={k.en} type="button" aria-pressed={picked(k.en)}
                  title={`筛选包含「${english?k.en:k.zh||k.en}」的文章`}
                  onClick={(e)=>{
                    e.stopPropagation();
                    pushCardFilter(()=>{
                      setWordLabels(prev=>({...prev,[k.en.toLowerCase()]:k.zh||k.en}));
                      toggleWord(k.en);
                    });
                  }}>{highlight(english?k.en:k.zh||k.en,searchQuery)}</button>)}
              </div>
              {a.fit&&<b className="card-grade" title={a.fit.reason}>{GRADE_PROFILES.find(g=>g.id===a.fit?.grade)?.short_zh}</b>}
            </div>}
          </section>
        </article>)}
      </section>}
    {!loading && !articles.length && <div className="py-12 text-center">{filtered?"暂无匹配的文章，请调整筛选条件":"暂无文章"}</div>}
    {!loading && totalPages > 1 && (
      <nav className="pager" aria-label="文章分页">
        <button type="button" className="journal-btn pager-nav" disabled={safePage <= 1} onClick={() => goToPage(safePage - 1)}>
          <ChevronLeft size={15}/>上一页
        </button>
        <div className="pager-nums">
          {pageNumbers().map((item, idx) =>
            item === "ellipsis" ? (
              <span key={`e-${idx}`} className="pager-ellipsis">…</span>
            ) : (
              <button
                key={item}
                type="button"
                className="pager-num"
                aria-current={item === safePage ? "page" : undefined}
                onClick={() => goToPage(item)}
              >
                {item}
              </button>
            )
          )}
        </div>
        <button type="button" className="journal-btn pager-nav" disabled={safePage >= totalPages} onClick={() => goToPage(safePage + 1)}>
          下一页<ChevronRight size={15}/>
        </button>
        <span className="pager-meta">第 {safePage} / {totalPages} 页</span>
      </nav>
    )}
  </main>;
}
