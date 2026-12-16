"use client";
import {useEffect,useState} from "react";
/** Previews only: try each type choice on the real pages. The pick is remembered in this browser. */
export const FONT_KEY="rookie-draft:font-preview";
const SETS=[["broadcast","Broadcast"],["stadium","Stadium"],["varsity","Varsity"],["playful","Playful"],["","Current"]] as const;
export default function FontPicker(){
  const [open,setOpen]=useState(false),[font,setFont]=useState("broadcast");
  useEffect(()=>{setFont(document.documentElement.dataset.font||"")},[]);
  const pick=(value:string)=>{
    setFont(value);
    if(value)document.documentElement.dataset.font=value;else delete document.documentElement.dataset.font;
    try{localStorage.setItem(FONT_KEY,value||"current")}catch{}
  };
  return <div className="font-picker">
    {open&&<div className="chips" role="group" aria-label="Font">{SETS.map(([value,label])=><button key={label} type="button" data-font={value||"current"} aria-pressed={font===value} className={font===value?"active":""} onClick={()=>pick(value)}>{label}</button>)}</div>}
    <button type="button" className="ghost" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?"Close":"Aa Fonts"}</button>
  </div>;
}
