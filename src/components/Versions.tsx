import {History,RotateCcw} from "lucide-react";
import {useState,type ReactNode} from "react";

export function stamp(value:string){
  return new Date(value).toLocaleString("zh-CN",{month:"2-digit",day:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false});
}
type Version<T>={id:number;saved:string;value:T;label?:string};
function compare(a:string,b:string){
  const split=(v:string)=>v.split("\n").map(line=>line.trim()).filter(Boolean);
  const left=split(a),right=split(b);
  const lines:{kind:string;text:string}[]=[];
  // Align unchanged paragraphs and question fields before displaying edits.
  const table=Array.from({length:left.length+1},()=>new Uint32Array(right.length+1));
  for(let i=left.length-1;i>=0;i--)for(let j=right.length-1;j>=0;j--)
    table[i][j]=left[i]===right[j]?1+table[i+1][j+1]:Math.max(table[i+1][j],table[i][j+1]);
  let i=0,j=0;
  while(i<left.length||j<right.length){
    if(left[i]===right[j]){lines.push({kind:"same",text:left[i++]});j++}
    else if(j===right.length||(i<left.length&&table[i+1][j]>=table[i][j+1]))lines.push({kind:"removed",text:left[i++]});
    else lines.push({kind:"added",text:right[j++]});
  }
  return lines;
}
export default function Versions<T>({versions,format,current,restore,render}:{render?:(v:T)=>ReactNode;versions:Version<T>[];format:(v:T)=>string;current:T;restore:(v:T,id:number)=>void}){
  const [picked,pick]=useState(versions[0]?.id);
  const [only,filter]=useState(false);
  const selected=versions.find(v=>v.id===picked)??versions[0];
  if(!selected)return <p>保存后可查看版本。</p>;
  const lines=compare(format(selected.value),format(current));
  const changed=lines.some(l=>l.kind!=="same");
  const number=versions.length-versions.indexOf(selected);
  return <section className="versions">
    <div className="timeline"><h4><History size={17}/>保存记录 · {versions.length}</h4>
      <div>{versions.map((v,i)=><button className="journal-option" type="button" key={v.id} aria-pressed={selected.id===v.id} onClick={()=>pick(v.id)}>
        <b>第 {versions.length-i} 版</b><span title={v.label}>{v.label}</span><time>{stamp(v.saved)}</time>
      </button>)}</div>
    </div>
    <div className="comparison">
      <div className="compare-top"><b>第 {number} 版</b>
        <div className="journal-switch history-switch">
          <button type="button" aria-pressed={!only} onClick={()=>filter(false)}>版本预览</button>
          <button type="button" aria-pressed={only} onClick={()=>filter(true)}>只看变化</button>
        </div>
      </div>
      <div className="changes" key={selected.id+"-"+only}>
        {!only?render?.(selected.value)??format(selected.value).split("\n").map((line,i)=>
          i?<p className="past-paragraph" key={i}>{line}</p>:<h4 key={i}>{line}</h4>):
          changed?lines.filter(l=>l.kind!=="same").map((l,i)=><div key={i} className={l.kind}>
            <small>{l.kind==="added"?"当前稿":"第 "+number+" 版"}</small><p>{l.text}</p>
          </div>):<p>与当前内容相同</p>}
      </div>
      <div className="restore-row"><small>{changed?"恢复后仍可查看其他版本":"与当前内容相同"}</small>
        <button type="button" disabled={!changed} className="journal-btn" onClick={()=>restore(selected.value,selected.id)}><RotateCcw size={14}/>恢复第 {number} 版</button>
      </div>
    </div>
  </section>;
}
