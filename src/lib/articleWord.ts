import {Document,Paragraph,TextRun,Table,TableRow,TableCell,PageNumber,Footer,ImageRun,Packer,WidthType,BorderStyle,AlignmentType,TableLayoutType,TextWrappingType,TextWrappingSide,HorizontalPositionRelativeFrom,HorizontalPositionAlign,VerticalPositionRelativeFrom} from "docx";

type Options={
  heading:string;source:string;logoUrl:string;orgName:string;pictures:{url:string;before:number}[];
  margin:number;font:number;leading:number;footer:boolean;en:string[];zh:string[];titleZh:string;
  sections:{term:string;ipa:string;pos:string;meaning:string}[][];
};

async function pictureRun(url:string,width:number,logo=false){
  const img=new Image();img.src=url;await img.decode();
  const canvas=document.createElement("canvas");
  const ratio=Math.min(1,1400/Math.max(img.naturalWidth,img.naturalHeight));
  canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));
  canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));
  canvas.getContext("2d")!.drawImage(img,0,0,canvas.width,canvas.height);
  const scale=Math.min(width/canvas.width,(logo?30:300)/canvas.height);
  return new ImageRun({type:"png",data:canvas.toDataURL(),transformation:{width:Math.floor(canvas.width*scale),height:Math.floor(canvas.height*scale)},
    floating:logo?undefined:{allowOverlap:false,
      horizontalPosition:{relative:HorizontalPositionRelativeFrom.MARGIN,align:HorizontalPositionAlign.RIGHT},
      verticalPosition:{relative:VerticalPositionRelativeFrom.PARAGRAPH,offset:0},
      wrap:{type:TextWrappingType.SQUARE,side:TextWrappingSide.LEFT},
      margins:{left:120000,bottom:75000,top:0,right:0}
    }});
}

export async function articleWord(o:Options){
  const margin=Math.round(o.margin*1440/25.4),width=11906-2*margin;
  const children:(Paragraph|Table)[]=[];
  const green="21594D";
  function line(text:string,size=o.font,bold=false,keepNext=false,picture?:ImageRun){
    if(text||picture)children.push(new Paragraph({keepNext,children:[...(picture?[picture]:[]),new TextRun({text,bold,size:size*2,color:bold?green:"22322D"})]}));
  }
  line([o.orgName,o.source].filter(Boolean).join("　·　"),9,false,true,o.logoUrl?await pictureRun(o.logoUrl,94,true):undefined);
  line(o.heading,o.font+5,true,true);
  line(o.titleZh,11,false,true);
  const images=await Promise.all(o.pictures.map(async p=>({index:p.before,run:await pictureRun(p.url,Math.floor(width/15*.38))})));
  function insert(index:number,text:string){
    const anchored=images.filter(img=>img.index===index);
    if(!anchored.length)line(text);
    else anchored.forEach((img,j)=>line(j===anchored.length-1?text:"",o.font,false,false,img.run));
  }
  o.en.forEach((v,i)=>{
    insert(i,v);
    if(o.zh.length===o.en.length)line(o.zh[i],o.font-1);
  });
  insert(o.en.length,"");
  if(o.zh.length!==o.en.length)o.zh.forEach(v=>line(v,o.font-1));
  const none={style:BorderStyle.NONE,size:0,color:"FFFFFF"};
  const borders={top:none,bottom:none,left:none,right:none,insideHorizontal:none,insideVertical:none};
  o.sections.forEach((terms,k)=>{
    if(!terms.length)return;
    children.push(new Paragraph({keepNext:true,spacing:{before:o.leading>=1.5?290:120},children:[new TextRun({text:k?"实用短语":"重点词汇",bold:true,color:green})]}));
    const col=Math.floor(width/2);
    children.push(new Table({width:{type:WidthType.DXA,size:2*col},columnWidths:[col,col],layout:TableLayoutType.FIXED,borders,
      rows:Array.from({length:Math.ceil(terms.length/2)},(_,i)=>new TableRow({cantSplit:true,children:[0,1].map(j=>{
        const item=terms[2*i+j];
        const size=Math.round(o.font*1.74);
        return new TableCell({width:{type:WidthType.DXA,size:col},children:[new Paragraph({children:item?[
          new TextRun({text:item.term+" ",bold:true,color:green,size}),new TextRun({text:item.ipa+" ",size,font:"Arial"}),
          new TextRun({text:item.pos+" ",italics:true,size,break:k?1:0}),new TextRun({text:item.meaning,size})
        ]:[]})]});
      })}))}));
  });
  return Packer.toBlob(new Document({styles:{default:{document:{run:{font:{ascii:"Georgia",eastAsia:"宋体"},size:o.font*2},paragraph:{spacing:{line:Math.round(o.leading*240),after:o.leading>=1.5?110:60}}}}},
    sections:[{properties:{page:{size:{width:11906,height:16838},margin:{top:margin,bottom:margin,left:margin,right:margin,footer:380}}},
      footers:o.footer?{default:new Footer({children:[new Paragraph({alignment:AlignmentType.CENTER,children:[new TextRun({children:["第 ",PageNumber.CURRENT," 页 / 共 ",PageNumber.TOTAL_PAGES," 页"]})]})]})}:undefined,children}]}));
}
