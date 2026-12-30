import {GRADE_PROFILES} from "./grades";

const segmenter=new Intl.Segmenter("en",{granularity:"sentence"});
const thresholds=GRADE_PROFILES.map(p=>Number(p.avg_sentence_len.match(/\d+/g)?.[1]));
const clauses=/^(although|because|unless|whose|whether|while|whereas|which|despite|whenever|since|that|though|until)$/i;

// Use sentence structure and word complexity, independently of article length.
export function analyzeFit(article:string){
  let sentences=0,words=0,long=0,complex=0,links=0;
  for(const {segment} of segmenter.segment(article)){
    const tokens=segment.match(/[a-z]+(?:['’-][a-z]+)*/gi)??[];
    if(!tokens.length)continue;
    sentences++;words+=tokens.length;
    if(tokens.length>20)long++;
    for(const word of tokens){
      if(clauses.test(word))links++;
      if(word.length>=7&&(word.toLowerCase().replace(/(?:ed|es|e)$/,"").match(/[aeiouy]+/g)?.length??0)>=3)complex++;
    }
  }
  if(!words)throw Error("缺少英文正文");
  const average=words/sentences;
  const score=average*.72+Math.min(6,complex/words*30)+Math.min(2,links/sentences*3)+long/sentences*3;
  const index=thresholds.findIndex(max=>score<=max);
  return {grade:GRADE_PROFILES[index<0?thresholds.length-1:index].id,
    reason:"平均每句 "+average.toFixed(1)+" 词，长句占 "+Math.round(long/sentences*100)+"%，多音节长词占 "+Math.round(complex/words*100)+"%"};
}
