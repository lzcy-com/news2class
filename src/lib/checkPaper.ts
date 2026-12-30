import {correct,labels,option,stem,type Paper} from "./paper";
const clean=(s:string)=>s.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g," ").trim();
export const numbered=/(?:_{2,}\s*)?\((\d+)\)\s*_{2,}(?: *\([a-zA-Z-]+\))?/g;

export function checkPaper(paper:Paper){
  const errors:string[]=[],warnings:string[]=[];
  paper.forEach((p)=>{
    const type=p.quiz_type,title=labels[type],pass=p.passage_with_blanks||"";
    const numbers=Array.from(pass.matchAll(numbered));
    if(pass||type==="cloze"||type==="grammar_fill"){
      if(numbers.length!==p.questions.length||numbers.some((m,i)=>+m[1]!==i+1)||/_{2,}/.test(pass.replace(numbered,"")))
        errors.push(title+"的空格数量或编号不符，请按 (1) ____ 依次编号");
    }
    const bank=(p.word_bank||[]).map(clean);
    if(type==="vocab_fill"&&(bank.some(w=>!w)||new Set(bank).size<Math.max(bank.length,p.questions.length)))errors.push("备选词不足、空白或重复");
    p.questions.forEach((q,i)=>{
      const name=title+"第 "+(i+1)+" 题";
      if(!q.answer.trim())errors.push(name+"缺少答案");
      if(!q.explanation_zh.trim())warnings.push(name+"未写解析");
      if(q.blank_index!=null&&q.blank_index!==i+1)errors.push(name+"空号不符");
      if(type==="cloze"||type==="reading_choice"||q.options?.length){
        const opts=q.options?.map((v,j)=>option(v,j).slice(3).trim().toLowerCase())||[];
        if(opts.length!==4||opts.includes("")||new Set(opts).size!==4||correct(q)<0)errors.push(name+"请检查四个不同的选项和唯一正确答案");
      }
      const text=stem(q).trim(),sig=clean(text);
      if(!pass&&!sig)errors.push(name+"缺少题干");
      if(!pass&&type==="vocab_fill"&&!/_{2,}/.test(text))errors.push(name+"缺少填空横线");
    });
  });
  return {errors,warnings};
}
