import {z} from "zod";
import {validated,requireOutput} from "../ai/validated";
import {cleanKeywords} from "../news/keywords";
import {boundary,fidelity,translation,cleanSource} from "./common";

const zh=z.string().trim().regex(/\p{Script=Han}/u);
const item=z.object({id:z.number().int(),title_zh:zh,summary_zh:zh,
  keywords:z.array(z.object({en:z.string().trim().regex(/[A-Za-z]/),zh})).max(3).optional()});
export function opening(text:string){
  const first=cleanSource(text).split("\n")[0];
  return first.match(/^.*?[.!?](?=\s|$)(?:\s+.*?[.!?](?=\s|$))?/)?.[0]||first;
}
export function news(items:{id:number;title:string;summary:string}[],withTopics=true){
  return validated({task:"news",
    system:[boundary,fidelity,translation,
      "逐篇保留数字 id，标题直译后润色，摘要一至两句，缺摘要时仅概括标题，信息不足宁短勿编。",
      withTopics?"keywords 提取一至三个具体议题短语，如校园手机管理。中文尽量 3 至 7 字，英文简洁，双语对应。同义话题统一名称，不单列地点、人物、媒体或宽泛分类。":"",
      JSON.stringify({items:[{id:1,title_zh:"中文标题",summary_zh:"中文摘要",...(withTopics?{keywords:[{en:"School Phone Rules",zh:"校园手机管理"}]}:{})}]})
    ].join("\n"),prompt:JSON.stringify(items)
  },v=>{
    const rows=z.object({items:z.array(item).length(items.length)}).parse(v).items;
    return items.map(({id})=>{
      const row=rows.find(r=>r.id===id);
      requireOutput(row,"原样返回每个 id 各一次");
      const keywords=cleanKeywords((row.keywords??[]).map(k=>({
        ...k,en:k.en.replace(/\s+/g," ").replace(/^(?:AI|Artificial Intelligence)$/i,"Artificial Intelligence")
      })));
      requireOutput(!withTopics||keywords.length,"缺少具体双语话题");
      return {...row,keywords};
    });
  });
}
