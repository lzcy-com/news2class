import {useLayoutEffect,useRef,useState} from "react";
import {formatIpa,formatPos} from "./TermLinks";
import {LayoutControls,PrintControls,usePrintHeading} from "./PrintHeading";
import {A4Pages} from "./A4Pages";
import type {InlinePhoto,RawArticleRecord,ReadingTerm} from "@/lib/db/types";

type Props={article:RawArticleRecord;en:string[];zh:string[];groups:ReadingTerm[][];close:()=>void};

export default function ArticlePrint({article,en,zh,groups,close}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const [pages,total]=useState(1);
  const heading=article.title;
  const {controls,orgName,logoUrl,source,footer}=usePrintHeading("",article.source_name_zh||article.source_name||"",article.published_at);
  const [loadingPicture,loading]=useState(false);
  const [pictures,setPictures]=useState<InlinePhoto[]>([]),[busy,setBusy]=useState(false),[notice,report]=useState("");
  const [translation,translate]=useState(false),[words,showWords]=useState(false),[phrases,showPhrases]=useState(false);
  const [font,resize]=useState(12),[leading,space]=useState(1.75),[margin,pad]=useState(18);
  const sections=groups.map((terms,i)=>(i?phrases:words)?terms.map(item=>{
    const prefix=item.meaning_zh.match(/^(?:n|v|vt|vi|adj|adv|prep|conj|pron|phr)\.\s*/i)?.[0];
    const pos=formatPos(item.pos||prefix,item.term);
    return {term:item.term,ipa:formatIpa(item.phonetic),pos:i&&!pos.includes("phr")?(pos+" phr.").trim():pos,meaning:item.meaning_zh.slice(prefix?.length||0)};
  }):[]);
  async function togglePicture(){
    report("");
    if(pictures.length){setPictures([]);return}
    loading(true);setBusy(true);
    try{
      const response=await fetch("/api/news/"+article.id+"/picture");
      if(!response.ok)throw Error();
      const {photos,missing}=await response.json();
      if(!photos.length)throw Error();
      await Promise.all(photos.map(async(p:InlinePhoto)=>{const img=new Image();img.src=p.url;await img.decode()}));
      setPictures(photos);
      if(missing)report(missing+" 张配图未能载入");
    }catch{report("配图未能载入，请重试。")}finally{loading(false);setBusy(false)}
  }
  async function download(){
    setBusy(true);report("正在生成 Word…");
    try{
      const {articleWord}=await import("@/lib/articleWord");
      const blob=await articleWord({heading,source,logoUrl,orgName,pictures,margin,font,leading,footer,en,
        zh:translation?zh:[],titleZh:heading&&translation?article.title_zh||"":"",sections});
      const a=document.createElement("a");
      a.href=URL.createObjectURL(blob);a.download=article.title+".docx";a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),5000);report("");
    }catch{report("Word 导出失败，请检查图片后重试。")}finally{setBusy(false)}
  }
  useLayoutEffect(()=>{dialog.current?.showModal()},[]);
  const at=(index:number)=>pictures.filter(p=>p.before===index).map(p=><img key={p.url} className="copy-picture" alt="" src={p.url}/>);
  const content=<div className="reading-copy" data-comfort={leading>=1.5} style={{fontSize:font+"pt",lineHeight:leading}}>
    <div className="copy-heading">
      <div className="copy-source">
        {logoUrl&&<img alt="" src={logoUrl}/>}
        {orgName&&<b>{orgName}</b>}
        <span>{source}</span>
      </div>
      {heading&&<div className="copy-title">{heading}</div>}
      {heading&&translation&&article.title_zh&&<div className="copy-zh">{article.title_zh}</div>}
    </div>
    {en.map((line,i)=><div className="copy-block" key={i}>
      {at(i)}<div>{line}</div>
      {translation&&en.length===zh.length&&<div className="copy-zh">{zh[i]}</div>}
    </div>)}
    {at(en.length)}
    {translation&&en.length!==zh.length&&zh.map((line,i)=><div className="copy-zh" key={i}>{line}</div>)}
    {sections.map((terms,i)=>!!terms.length&&<div className="copy-glossary" key={i}>
      <div className="copy-section">{i?"实用短语":"重点词汇"}</div>
      {terms.map((t,j)=>j%2===0&&<div className="copy-row" key={j}>
        {terms.slice(j,j+2).map(item=><div key={item.term}><b>{item.term}</b> {item.ipa} {i===1&&<br/>}<em>{item.pos}</em> {item.meaning}</div>)}
      </div>)}
    </div>)}
  </div>;
  const pageProps={margin,pages,showFooter:footer,children:content};
  const text=[orgName,heading,translation&&article.title_zh,source,...en.flatMap((p,i)=>translation&&en.length===zh.length?[p,zh[i]]:[p]),
    ...(translation&&en.length!==zh.length?zh:[]),...sections.flatMap((list,i)=>list.length?[i?"实用短语":"重点词汇",...list.map(t=>[t.term,t.ipa,t.pos,t.meaning].join(" "))]:[])].filter(Boolean).join("\n\n");
  return <>
    <dialog ref={dialog} onClose={close} className="sheet-dialog no-print article-dialog" aria-label="文章打印预览">
      <PrintControls close={close} text={text} name={heading} word={download} busy={busy} notice={notice||(loadingPicture?"正在加载配图…":"")} pages={pages}>
        {controls}
        <LayoutControls font={font} resize={resize} leading={leading} space={space} margin={margin} pad={pad} presets={
          <div className="version-switch journal-switch">
            <button aria-pressed={font===12&&leading===1.75&&margin===18} onClick={()=>{resize(12);space(1.75);pad(18)}}>舒适阅读</button>
            <button aria-pressed={font===11&&leading===1.4&&margin===13} onClick={()=>{resize(11);space(1.4);pad(13)}}>紧凑省纸</button>
          </div>
        }/>
        <section>
          <h3>随文附加</h3>
          <div className="tick-pair">
            <label><input type="checkbox" disabled={!article.photos?.length||busy} checked={loadingPicture||!!pictures.length} onChange={togglePicture}/>文章配图</label>
            <label><input type="checkbox" disabled={!zh.length} checked={translation} onChange={()=>translate(!translation)}/>中文译文</label>
            <label><input type="checkbox" disabled={!groups[0].length} checked={words} onChange={()=>showWords(!words)}/>重点词汇</label>
            <label><input type="checkbox" disabled={!groups[1].length} checked={phrases} onChange={()=>showPhrases(!phrases)}/>实用短语</label>
          </div>
          {(!zh.length||groups.some(g=>!g.length))&&<small>缺少的内容可在阅读页翻译或提炼后添加。</small>}
        </section>
      </PrintControls>
      <div className="page-scroll"><A4Pages {...pageProps} total={total}/></div>
    </dialog>
    <style>{"@media print{@page{margin:0;@bottom-center{content:none}}.reader .quiz-print{display:none!important}}"}</style>
    <div className="hidden print-only"><A4Pages {...pageProps}/></div>
  </>;
}
