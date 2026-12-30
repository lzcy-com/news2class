import {analyzeFit} from "../curriculum/fit";
import {modelName,policyFor} from "../ai/policy";
import {readArticle} from "../prompts/reading";
import {getRemotePreset} from "@/lib/ai/providers";
import {getDb,getRawArticleById,getSettings,updateRawArticleContent} from "@/lib/db";
import type {ReadingNotes,ReadingTerm} from "@/lib/db/types";
import type {TaskLogItem} from "@/lib/tasks/manager";
import {saveOpening,fetchArticlePage,fetchArticleFullContent} from "./fetcher";

export function ready(){
  const s=getSettings();
  if(getRemotePreset(s.active_provider)){
    return !!(s.provider_configs?.[s.active_provider]?.apiKey||"").trim();
  }
  return true;
}

export function notesFor(id:number):ReadingNotes|null{
  const row=getDb().prepare("SELECT notes FROM reading_notes WHERE article_id=?").get(id);
  return row?JSON.parse(String(row.notes)):null;
}

export async function originalFor(id:number,checkImage=false){
  const a=getRawArticleById(id);
  if(!a)throw Error("文章不存在");
  if(a.original_content?.trim()){
    if(checkImage&&(!a.image_url||!a.summary||a.summary===a.title)){
      const page=await fetchArticlePage(a.url).catch(()=>null);
      if(page?.description&&page.description!==a.title)getDb().prepare("UPDATE raw_articles SET summary=? WHERE id=?").run(page.description,id);
      if(page?.image)getDb().prepare("UPDATE raw_articles SET image_url=? WHERE id=? AND image_url IS NULL").run(page.image,id);
    }
    if(!a.summary||a.summary===a.title)saveOpening(id,a.original_content);
    return a.original_content;
  }
  const content=await fetchArticleFullContent(a.url,id);
  if(content.trim().length<160)throw Error("未能提取完整正文");
  updateRawArticleContent(id,{original_content:content});
  return content;
}

export interface ReadingProgress{
  headline:string;
  percent:number;
  items:TaskLogItem[];
}

type Report=(progress:ReadingProgress)=>void;
type Job={status:ReadingProgress;listeners:Set<Report>;done:Promise<void>};
// Collection and reader requests may run in separate Next route bundles.
const shared=globalThis as typeof globalThis & {readingJobs?:Map<number,Job>};
const pending=shared.readingJobs??=new Map<number,Job>();
export function prepareReading(id:number,report?:Report){
  let job=pending.get(id);
  if(!job){
    const initial:ReadingProgress={
      headline:"准备文章原文",
      percent:8,
      items:[{status:"running",text:"正在读取英文原文段落…"}],
    };
    const current:Job={status:initial,listeners:new Set(),done:Promise.resolve()};
    current.done=Promise.resolve().then(()=>translate(id,progress=>{
      current.status=progress;
      current.listeners.forEach(listener=>listener(progress));
    })).finally(()=>pending.delete(id));
    pending.set(id,current);
    job=current;
  }
  if(report){job.listeners.add(report);report(job.status)}
  return job.done;
}

export async function translate(id:number,report:Report,mode:"both"|"text"|"terms"="both"){
  const a=getRawArticleById(id);
  if(!a)throw Error("文章不存在");
  const needText=mode!=="terms"&&!a.translated_content?.trim(),needNotes=mode!=="text"&&!notesFor(id);
  const needTitle=mode!=="terms"&&!a.title_zh?.trim();
  if(!needText&&!needNotes&&!needTitle)return;
  if(!ready())throw Error("请先在设置中配置 AI 服务");
  const original=await originalFor(id,mode==="both");
  const paragraphs=original.trim().split(/\n+/);
  const result=await readArticle(a.title,paragraphs,{title:needTitle,text:needText,notes:needNotes},
    policyFor(modelName(getSettings())).translateChars,(headline,percent)=>report({
      headline,percent,items:[{status:"done",text:"已读取 "+paragraphs.length+" 段原文"},{status:"running",text:headline}]
    }));
  const db=getDb();
  if(needTitle)db.prepare("UPDATE raw_articles SET title_zh=? WHERE id=? AND trim(COALESCE(title_zh,''))=''").run(result.heading,id);
  if(needText)updateRawArticleContent(id,{translated_content:result.translations.join("\n\n")});
  if(needNotes)db.prepare("INSERT OR REPLACE INTO reading_notes VALUES (?,?)").run(id,JSON.stringify({words:result.words,phrases:result.phrases}));
  report({headline:"已保存",percent:100,items:[{status:"done",text:"已保存"}]});
}

export function selectedTerms(id:number){
  const extra:ReadingNotes={words:[],phrases:[]};
  for(const row of getDb().prepare("SELECT kind,item FROM selected_terms WHERE article_id=? ORDER BY rowid DESC").all(id)){
    extra[row.kind==="word"?"words":"phrases"].push(JSON.parse(String(row.item)));
  }
  return extra;
}

// originalFor stores fresh text and its local grade together.
export async function ensureGrade(id:number){
  const db=getDb();
  const cached=db.prepare("SELECT 1 FROM local_grade_v1 WHERE article_id=?");
  if(cached.get(id))return;
  const text=await originalFor(id);
  if(cached.get(id))return;
  const fit=analyzeFit(text);
  db.prepare("INSERT OR IGNORE INTO local_grade_v1(article_id,grade,reason) VALUES(?,?,?)").run(id,fit.grade,fit.reason);
}
