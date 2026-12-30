import type {QuizRecord,QuizQuestion} from "./db/types";
export const labels={reading_choice:"选择题",vocab_fill:"词汇填空",cloze:"完形填空",grammar_fill:"语法填空"};
export const types=Object.entries(labels).map(([id,label])=>({id,label}));
export type Part=Pick<QuizRecord,"quiz_type"|"passage_with_blanks"|"word_bank"|"questions"|"instruction_zh"> & {title?:string};
export type Paper=Part[];
export type Revision={id:number;saved:string;value:Paper;label:string};
export const letter=(i:number)=>String.fromCharCode(65+i);
export function option(v:string,i:number){
  return letter(i)+". "+v.replace(new RegExp("^"+letter(i)+"[.、)．:]\\s*"),"");
}
export function correct(q:QuizQuestion){
  const value=q.answer.trim();
  return q.options?.findIndex((v,i)=>value.toUpperCase()===letter(i)||value.startsWith(letter(i)+".")||!!value&&option(v,i).slice(3)===value)??-1;
}
export function stem(q:QuizQuestion){
  return /^\s*(?:blank|第)?\s*[（(]?\d+[）)]?\s*空?\s*$/i.test(q.question)?"":q.question;
}
export function removeQuestion(part:Part,index:number){
  const q=part.questions[index],num=q.blank_index??index+1;
  const right=correct(q);
  const answer=right<0?q.answer:option(q.options![right],right).slice(3);
  const passage_with_blanks=part.passage_with_blanks?.replace(/(?:_{2,}\s*)?\((\d+)\)\s*_{2,}(?: *\([a-zA-Z-]+\))?/g,(all,n)=>
    +n===num?answer:+n>num?all.replace("("+n+")","("+(+n-1)+")"):all);
  const questions=part.questions.filter((_,i)=>i!==index).map((item,i)=>item.blank_index?
    {...item,blank_index:i+1,question:stem(item)||"Blank ("+(i+1)+")"}:item);
  return {...part,passage_with_blanks,questions};
}
