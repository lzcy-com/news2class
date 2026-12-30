import { Fragment, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, type LucideIcon } from "lucide-react";

type Props = {
  icon: LucideIcon;
  name: string;
  options: {id:string; label:string; group?:string;count?:number}[];
  selected: string[];
  change: (ids:string[])=>void;
  multiple?: boolean;
};

export function FilterMenu({icon:Icon,name,options,selected,change,multiple=false}:Props) {
  const box=useRef<HTMLDivElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const [open,setOpen]=useState(false);
  useEffect(()=>{
    if(!open) return;
    function outside(e:PointerEvent){
      if(!box.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown",outside);
    return ()=>document.removeEventListener("pointerdown",outside);
  },[open]);
  function close(){
    setOpen(false);
    trigger.current?.focus();
  }
  const picked=options.filter(o=>selected.includes(o.id));
  const title=picked.length>1 ? name+" · "+picked.length : picked[0]?.label || options[0].label;
  return <div ref={box} className="choice-menu"
    onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false)}}
    onKeyDown={e=>{if(e.key==="Escape") close()}}>
    <button ref={trigger} className="choice-trigger journal-field" aria-expanded={open} aria-label={name}
      title={picked.map(o=>o.label).join("、")||title}
      data-on={multiple ? !!selected.length : selected[0]!==options[0].id}
      onClick={()=>setOpen(!open)}><Icon size={16}/><span>{title}</span><ChevronDown size={15}/></button>
    {open && <div className={options.some(o=>o.group)||name==="文章分类"?"choices-list journal-menu grouped":"choices-list journal-menu"} role="group" aria-label={name}>
      {options.map((o,i)=>{
        const checked=o.id==="all" ? selected.length===0 : selected.includes(o.id);
        return <Fragment key={o.id}>
          {o.group && options[i-1]?.group!==o.group && <strong>{o.group}</strong>}
          <button role={multiple?"checkbox":"radio"} aria-checked={checked} onClick={()=>{
          if(!multiple){change([o.id]);close();return;}
          if(o.id==="all"){change([]);return;}
          const next=checked?selected.filter(s=>s!==o.id):[...selected,o.id];
          change(next.length===options.length-1 ? [] : next);
        }}>
          <i>{checked && <Check size={14}/>}</i>{o.label}{o.count!=null&&<span className="category-total">{o.count}<span className="sr-only">篇</span></span>}
        </button></Fragment>
      })}
    </div>}
  </div>
}
