import {z} from "zod";
import type {GradeProfile} from "../curriculum/grades";
import type {RegionMode} from "../db/types";
import {validated,requireOutput} from "../ai/validated";
import type {Emit} from "../ai/stream";
import {boundary,cleanSource,fidelity,groups,level,segments,translation} from "./common";

const english=z.string().trim().regex(/[a-z]/i);
const chinese=z.string().trim().regex(/\p{Script=Han}/u);
const schema=z.object({title:english,title_zh:chinese,paragraphs:z.array(z.object({en:english,zh:chinese})).min(1)});
const examples={
  primary:"The city wants clean air. More people can take the bus.",
  junior:"The city hopes to make the air cleaner by helping more people travel by bus.",
  senior:"To improve air quality, the city is encouraging residents to use public transport."
};
const wordCount=(s:string)=>s.split(/[^a-zA-Z0-9'’-]+/).filter(w=>/[a-z]/i.test(w)).length;

// Extract verbatim evidence by index. No model-written intermediate facts.
export async function reduceSource(source:string,limit:number,emit?:Emit){
  while(source.length>limit){
    const units=segments(source.split(/\n+|(?<=[.!?])\s+(?=[A-Z“"])/),Math.floor(limit/6)).map(s=>s.text);
    const batches=groups(units,s=>s.length+8,limit);
    const chosen:string[]=[];
    for(const [i,batch] of batches.entries()){
      emit?.("status","梳理长文关键事实 "+(i+1)+" / "+batches.length);
      const n=Math.max(1,Math.ceil(batch.length/3));
      const ids=await validated({task:"facts",
        system:boundary+fidelity+"从编号为 1 到 "+batch.length+" 的句子中选取至多 "+n+" 个关键句，兼顾事件、不同观点、限定条件与最终结论。仅返回 {\"ids\":[1]}。",
        prompt:JSON.stringify(batch.map((text,j)=>({id:j+1,text})))
      },v=>z.object({ids:z.array(z.number().int().min(1).max(batch.length)).min(1).max(n)}).parse(v).ids);
      chosen.push(...[...new Set(ids)].sort((a,b)=>a-b).map(id=>batch[id-1]));
    }
    const next=chosen.join("\n");
    if(next.length>=source.length)throw Error("原文过长，未能提取关键事实");
    source=next;
  }
  return source;
}
export async function adapt(input:{
  title:string;content:string;profile:GradeProfile;region:RegionMode;limit:number;
  target?:number;instructions?:string;calibration?:"easier"|"harder";emit?:Emit
}){
  const {profile:p,region,emit,target,instructions}=input;
  const source=cleanSource(input.content);
  const words=wordCount(source);
  if(!words)throw Error("未获取到英文正文，请重新拉取");
  const content=await reduceSource(source,input.limit,emit);
  if(source!==content)emit?.("status","开始改写分级正文");
  const max=target?Math.ceil(target*1.1):Math.min(words,p.max_words);
  const aim=target?"约 "+target:words<p.min_words?"不超过 "+words:p.min_words+" 至 "+max;
  return validated({task:"adapt",emit,timeoutMs:120000,
    system:[boundary,fidelity,level(p,region),p.distillation_strategy,
      "改写成地道英文时文，保留主线与结论。事实准确优先，不虚构细节、背景、对话或教育总结。简讯保留简讯形式。篇幅目标 "+aim+" 词，最多 "+max+" 词，材料不足允许更短。",
      "仅作句式示例，禁止引用示例内容："+examples[p.stage],
      input.calibration==="easier"?"缩短句子，优先使用常用词。":input.calibration==="harder"?"在年级范围内增加衔接与句式变化。":"",
      translation,'逐段对译，仅返回 {"title":"英文标题","title_zh":"中文标题","paragraphs":[{"en":"英文段落","zh":"中文译文"}]}'
    ].join("\n"),
    prompt:JSON.stringify({teacher:instructions,title:input.title,content})
  },v=>{
    const article=schema.parse(v);
    const body=article.paragraphs.map(p=>p.en).join(" ");
    requireOutput(wordCount(body)<=max,"英文正文超过 "+max+" 词，请压缩");
    const numbers=(s:string)=>s.replace(/(\d),(?=\d{3}\b)/g,"$1").match(/\d+(?:\.\d+)?/g)||[];
    const known=new Set(numbers(input.title+" "+source));
    requireOutput(numbers(body+" "+article.title).every(n=>known.has(n)),"请勿新增数字，保留原始数值和写法");
    return article;
  });
}
