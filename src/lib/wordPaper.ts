import {Document,Paragraph,TextRun,Table,TableRow,TableCell,PageNumber,Footer,ImageRun,Packer,WidthType,BorderStyle,AlignmentType,TableLayoutType} from "docx";
import {option,stem,type Paper} from "./paper";
type Settings={title:string;orgName:string;logoUrl:string;subLine:string;studentLine:string;passage:string;paper:Paper;headings:string[];directions:string[];font:number;leading:number;margin:number;layout:string;answers:boolean;notes:boolean;showFooter:boolean};
export async function makeWord(o:Settings){
  const children:(Paragraph|Table)[]=[];
  const center=AlignmentType.CENTER;
  const margin=Math.round(o.margin*1440/25.4);
  const none={style:BorderStyle.NONE,size:0,color:"FFFFFF"};
  const borders={top:none,bottom:none,left:none,right:none,insideHorizontal:none,insideVertical:none};
  const normalize=(text:string)=>text.replace(/(?:_{2,}\s*)?\((\d+)\)\s*_{2,}/g,"($1) __________").replace(/_{3,}/g,"__________");
  function line(text:string,bold=false,centered=false,next=false,page=false,size=o.font){
    children.push(new Paragraph({alignment:centered?center:undefined,pageBreakBefore:page,keepNext:next,keepLines:true,
      children:[new TextRun({text:normalize(text),bold,size:size*2})]}));
  }
  function grid(values:string[],cols:number){
    const width=Math.floor((11906-margin*2)/cols);
    children.push(new Table({width:{size:width*cols,type:WidthType.DXA},columnWidths:Array(cols).fill(width),layout:TableLayoutType.FIXED,borders,
      rows:Array.from({length:Math.ceil(values.length/cols)},(_,i)=>new TableRow({cantSplit:true,children:Array.from({length:cols},(_,j)=>
        new TableCell({width:{size:width,type:WidthType.DXA},children:[new Paragraph({text:values[i*cols+j]||""})]}))}))}));
  }
  if(o.logoUrl){
    const img=new Image();img.src=o.logoUrl;await img.decode();
    const canvas=document.createElement("canvas");
    canvas.height=110;canvas.width=Math.max(1,Math.min(440,Math.round(110*img.naturalWidth/img.naturalHeight)));
    canvas.getContext("2d")!.drawImage(img,0,0,canvas.width,canvas.height);
    children.push(new Paragraph({alignment:center,keepNext:true,children:[new ImageRun({type:"png",data:canvas.toDataURL(),transformation:{height:32,width:Math.round(canvas.width/110*32)}})]}));
  }
  if(o.orgName)line(o.orgName,true,true,true);
  if(o.title)line(o.title,true,true,true,false,16);
  line(o.subLine,false,true,true);
  if(o.studentLine)line(o.studentLine,false,true,true,false,10);
  if(o.passage)o.passage.split(/\n+/).forEach(v=>line(v));
  o.paper.forEach((p,k)=>{
    line(o.headings[k],true,false,true);line(o.directions[k],false,false,true);
    if(p.word_bank?.length)line(p.word_bank.join("   |   "),true,true,true);
    p.passage_with_blanks?.split(/\n+/).forEach(v=>line(v));
    const longest=Math.max(...p.questions.flatMap(q=>q.options?.map(v=>v.length)||[]));
    const cols=o.layout==="auto"?longest>36?1:longest>15?2:4:+o.layout;
    if(p.quiz_type==="grammar_fill")grid(p.questions.map((_,i)=>i+1+". __________"),4);
    if(p.passage_with_blanks&&["grammar_fill","vocab_fill"].includes(p.quiz_type))return;
    p.questions.forEach((q,i)=>{
      const cloze=p.quiz_type==="cloze";
      if(!cloze)line(i+1+". "+stem(q),false,false,!!q.options?.length);
      if(q.options?.length)grid(q.options.map((v,j)=>(cloze&&!j?i+1+". ":"")+option(v,j)),cols);
    });
  });
  if(o.answers){
    line(o.notes?"参考答案与解析":"参考答案",true,true,true,true,15);
    o.paper.forEach((p,k)=>{
      line(o.headings[k],true,false,true);
      p.questions.forEach((q,i)=>line(i+1+". "+q.answer+(o.notes?"　"+q.explanation_zh:"")));
    });
  }
  const doc=new Document({styles:{default:{document:{run:{font:{ascii:"Times New Roman",hAnsi:"Times New Roman",eastAsia:"宋体"},size:o.font*2},paragraph:{spacing:{line:Math.round(o.leading*240),after:90}}}}},
    sections:[{properties:{page:{size:{width:11906,height:16838},margin:{top:margin,bottom:margin,left:margin,right:margin,footer:450}}},
    footers:o.showFooter?{default:new Footer({children:[new Paragraph({alignment:center,children:[new TextRun({children:["第 ",PageNumber.CURRENT," 页 / 共 ",PageNumber.TOTAL_PAGES," 页"]})]})]})}:undefined,children}]});
  return Packer.toBlob(doc);
}
