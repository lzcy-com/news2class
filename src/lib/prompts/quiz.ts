import {z} from "zod";
import type {AdaptedArticleRecord} from "../db/types";
import {getGradeProfile} from "../curriculum/grades";
import {labels,type Part} from "../paper";
import {numbered} from "../checkPaper";
import {requireOutput} from "../ai/validated";
import {boundary,fidelity,level} from "./common";

export const kinds=z.enum(["reading_choice","vocab_fill","cloze","grammar_fill"]);
type Kind=z.infer<typeof kinds>;
const text=z.string().trim().min(1);
const question=z.object({
  question:text,answer:text,explanation_zh:text.regex(/[\u3400-\u9fff]/),
  blank_index:z.number().int().positive().optional(),
  options:z.array(text).length(4).optional(),base:text.optional()
});
const rules={
  reading_choice:"英文设问。根据材料和题量灵活分配细节、主旨、推断、指代或词义。推断必须由文章支持。正确项尽量同义改述，错误项可混淆人物、时间、因果或范围。",
  vocab_fill:"使用连贯短文。词库放打乱的原形，每词限用一次，另加两个同主题干扰词。base 写词库原词，answer 写实际填入形式，解析说明词形变化。",
  cloze:"保持首句完整。考查上下文照应、逻辑关系、情感或固定搭配，避免集中考介词。四项词性、形式平行，结合前后文才能区分。",
  grammar_fill:"在学段允许范围内分散考点。实词空写 (1) ____ (focus) 这类原形提示，虚词空不提示且只填一词。确保时态有充分线索，解析说明语法依据。"
};
export function quizRequest(article:AdaptedArticleRecord,type:Kind,count:number,teacher:string|undefined,allowRepeat=true){
  const p=getGradeProfile(article.grade_level,article.region_mode);
  const choice=type==="reading_choice"||type==="cloze";
  const fill=type!=="reading_choice";
  const paragraphs=article.paragraphs.map(p=>p.en);
  const spec = [
    type+"（"+labels[type]+"）恰好 "+count+" 题。"+rules[type],
    choice?"四个英文选项不带字母前缀，结构与长度相近，三个合理但可排除，正确位置分散。answer 只写 A/B/C/D 中一个。":"",
    fill?"可直接使用原文或改写，约 "+(count<=3?"50–90":count<=5?"80–130":count<=8?"120–170":"150–220")+" 词的连贯短文。从 (1) ____ 起连续编号，分散挖空。":"",
    type==="vocab_fill"?"word_bank 恰好 "+(count+2)+" 个词。":""
  ].filter(Boolean).join("");
  const example = {
    quiz_type:type,
    ...(fill?{passage_with_blanks:"完整填空短文"}:{}),
    ...(type==="vocab_fill"?{word_bank:["原形"]}:{}),
    questions:[{question:fill?"第 (1) 空":"英文题干",...(fill?{blank_index:1}:{}),
      ...(choice?{options:["选项","选项","选项","选项"]}:{}),
      ...(type==="vocab_fill"?{base:"原形"}:{}),answer:choice?"B":"实际填入的词",explanation_zh:"中文依据"}]
  };
  const common = [boundary,fidelity,level(p,article.region_mode),
    allowRepeat?"允许不同题型重复考查同一知识点、词汇或句子。":"尽量避免不同题型重复考查相同知识点，扩大覆盖范围，避免题型之间直接透露答案。",
    "统筹整份试卷，按指定顺序和题量出题。题干、选项、考点均符合学段，答案唯一。中文解析用一两句话给出依据，不写选项字母。"
  ].join("\n");
  return {
    common,spec,example,request:{task:type,system:[common,spec,JSON.stringify(example)].join("\n"),prompt:JSON.stringify({teacher,title:article.title,paragraphs})},
    parse(v:unknown,issues:string[]=[]){
      const data=z.object({
        questions:z.array(z.unknown()),passage_with_blanks:text.nullish(),word_bank:z.array(text).nullish()
      }).parse(v);
      const passage=fill?data.passage_with_blanks:undefined;
      requireOutput(!fill||passage,"缺少填空短文");
      const bank=type==="vocab_fill"?data.word_bank:undefined;
      requireOutput(type!=="vocab_fill"||bank?.length,"缺少备选词");
      const questions:Part["questions"]=[];
      const gaps=new Map<number,number>();
      const indices=Array.from((passage||"").matchAll(numbered),m=>Number(m[1]));
      for(const [i,row] of data.questions.entries()){
        if(questions.length>=count)break;
        const parsed=question.safeParse(row);
        if(!parsed.success){
          const field=parsed.error.issues[0].path[0];
          const names:Record<string,string>={answer:"答案",options:"选项",question:"题干",explanation_zh:"中文解析",blank_index:"空号"};
          issues.push("第 "+(i+1)+" 题"+(names[String(field)]||"内容")+"缺失或格式有误");
          continue;
        }
        const {base,...q}=parsed.data;
        const index=q.blank_index??i+1;
        if(fill&&(!indices.includes(index)||gaps.has(index))){
          issues.push("第 "+(i+1)+" 题与短文空号不对应");continue;
        }
        if(choice){
          const options=q.options?.map((s,j)=>s.replace(new RegExp("^"+"ABCD"[j]+"[.、)．:]\\s*"),"").trim());
          if(!options||options.some(s=>!s)||new Set(options.map(s=>s.toLowerCase())).size!==4||!/^([A-D])$/i.test(q.answer)){
            issues.push("第 "+(i+1)+" 题缺少四个不同的选项或有效答案");continue;
          }
          q.answer=q.answer.toUpperCase();q.options=options;
        }else delete q.options;
        if(fill)gaps.set(index,questions.length+1);
        questions.push({...q,id:String(questions.length+1),blank_index:fill?questions.length+1:undefined});
      }
      requireOutput(questions.length,issues[0]||"未收到题目");
      // Keep the passage editable without shifting answers onto the wrong gaps.
      const body=passage?.replace(numbered,(gap,n)=>{
        const id=gaps.get(Number(n));
        return id?gap.replace("("+n+")","("+id+")"):"〔待补〕";
      });
      return {quiz_type:type,title:labels[type],questions,passage_with_blanks:body,word_bank:bank??undefined};
    }
  };
}
