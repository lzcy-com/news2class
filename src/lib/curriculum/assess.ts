const segmenter=new Intl.Segmenter("en",{granularity:"sentence"});

export function assess(text:string){
  let words=0,sentences=0,long=0;
  for(const {segment} of segmenter.segment(text)){
    const count=segment.match(/[a-z0-9]+(?:['’-][a-z0-9]+)*/gi)?.filter(w=>/[a-z]/i.test(w)).length??0;
    if(!count)continue;
    words+=count;
    sentences++;
    if(count>20)long++;
  }
  return {minutes:Math.ceil(words/110),words,avg:sentences?Number((words/sentences).toFixed(1)):0,long};
}
