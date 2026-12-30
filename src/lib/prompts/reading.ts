import {z} from "zod";
import {boundary,fidelity,translation,groups,segments} from "./common";
import {validated,requireOutput} from "../ai/validated";
import type {ReadingNotes,ReadingTerm} from "../db/types";

const text=z.string().trim().min(1);
const zh=text.regex(/\p{Script=Han}/u);
export const termSchema=z.object({
  term:text.max(80),pos:text.regex(/[a-z]/i),meaning_zh:zh,
  phonetic:text.transform(v=>"/"+v.replace(/^\/|\/$/g,"").replace(/:/g,"ː").replace(/'/g,"ˈ")+"/"),
  cefr:z.enum(["A1","A2","B1","B2","C1"])
});
export const lexical="按本句义项确定难度和中文释义。term 为词典原形，保留专名大小写；pos 为英文词性缩写或短语类型，phonetic 为原形对应的英式 IPA，cefr 限 A1/A2/B1/B2/C1。";
export const selectedPrompt=boundary+lexical+"输入每项 before、selected、after 组成原句。辨别熟词生义。复数、三单、不规则过去式和分词还原原形。区分动名词、进行时、分词和独立名词：building a school 取 build，a tall building 保留 building。news 不去 s。短语保留固定搭配并还原动词。专名、缩写和含专名的短语 proper=true，其余小写。逐项返回相同数字 id，仅返回 JSON {items:[{id,term,proper,kind,pos,phonetic,meaning_zh,cefr}]}，kind 为 word 或 phrase。";

type Progress=(label:string,percent:number)=>void;
export async function readArticle(title:string,paragraphs:string[],need:{title:boolean;text:boolean;notes:boolean},limit:number,report:Progress){
  const blocks=groups(segments(paragraphs,limit),s=>s.text.length+20,limit);
  if(blocks.length>1&&blocks.at(-1)!.reduce((n,s)=>n+s.text.length,0)<Math.min(250,limit/5)){
    const tail=blocks.pop()!;
    blocks.at(-1)!.push(...tail);
  }
  const translations=paragraphs.map(()=>"");
  let heading="";
  const notes:ReadingNotes[]=[];
  const total=(need.text?blocks.length:need.title?1:0)+(need.notes?blocks.length:0);
  let done=0;
  async function run(label:string,system:string,prompt:string,parse:(v:unknown)=>void){
    let chars=0;
    const progress=()=>Math.round(10+84*done/total);
    report(label,progress());
    await validated({task:label.startsWith("翻译")?"translation":"terms",system:boundary+system,prompt,timeoutMs:180000,
      emit:(type,chunk)=>{
        if(type==="status")report(chunk,progress());
        if(type==="output"){
          const last=chars;chars+=chunk.length;
          if(!last||Math.floor(last/120)!==Math.floor(chars/120))report(label+" · 已接收 "+chars+" 字符",progress());
        }
      }
    },parse);
    done++;
    report(label+" · 已完成",progress());
  }
  if(need.text||need.title)for(const [i,block] of (need.text?blocks:[[]]).entries()){
    const askTitle=need.title&&i===0;
    await run(need.text?"翻译正文 "+(i+1)+" / "+blocks.length:"翻译标题",
      fidelity+translation+"每段逐一对应，按原顺序返回 "+block.length+" 条 translations 字符串数组。正文内网页提示也保持段落。"+
      (askTitle?"同时将标题译为 title_zh。":"")+"返回 JSON 对象。",
      JSON.stringify({title,paragraphs:block.map(s=>s.text)}),v=>{
        const result=z.object({title_zh:askTitle?zh:z.unknown(),translations:z.array(text).length(block.length).default([])}).parse(v);
        if(askTitle)heading=zh.parse(result.title_zh);
        block.forEach(({index},j)=>{translations[index]+=result.translations[j].replace(/\s*\n+\s*/g," ")});
      });
  }
  if(need.notes)for(const [i,block] of blocks.entries()){
    const content=block.map(s=>s.text).join("\n");
    await run("提炼词汇与短语 "+(i+1)+" / "+blocks.length,
      lexical+"按教学价值排序，优先主旨关键词、常见考点、熟词生义和可迁移搭配，排除基础虚词及偶然专名。每项 form 必须为正文实际连续词形。最多 10 个词和 5 个短语，简讯可少选，无合适短语可为空。返回 JSON {words:[{term,form,pos,phonetic,meaning_zh,cefr}],phrases:[]}",
      JSON.stringify({title,content}),v=>{
        const list=z.array(termSchema.extend({form:text.optional()}));
        const result=z.object({words:list,phrases:list}).parse(v);
        const valid=(items:typeof result.words)=>items.filter(t=>{
          const form=(t.form||t.term).replace(/[.*+?^${()|[\]\\]/g,"\\$&").replace(/\s+/g,"\\s+");
          return new RegExp("\\b"+form+"\\b","i").test(content);
        }).map(({form,...item})=>({...item,forms:[form||item.term]}));
        const words=valid(result.words),phrases=valid(result.phrases);
        requireOutput(words.length+phrases.length>0,"form 需提供正文中的真实词形");
        notes.push({words,phrases});
      });
  }
  function unique(key:keyof ReadingNotes,n:number){
    const list=notes.flatMap(row=>row[key].map((item,rank)=>({item,rank}))).sort((a,b)=>a.rank-b.rank).map(v=>v.item);
    const map=new Map<string,ReadingTerm>();
    // Interleave equally ranked candidates from across a long article.
    for(const t of list){
      const key=t.term.toLowerCase(),old=map.get(key);
      if(old)old.forms=[...new Set([...(old.forms||[]),...(t.forms||[])])];
      else map.set(key,t);
    }
    return [...map.values()].slice(0,n);
  }
  return {heading,translations,words:unique("words",10),phrases:unique("phrases",5)};
}
