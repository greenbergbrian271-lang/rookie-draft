"use client";
import {useEffect,useState} from "react";
// Photos for locked classes. Their player records can't be updated, so photos found later live in a cache, one list per class.
const photos=new Map<number,Record<string,string>>(),loading=new Set<number>(),listeners=new Set<()=>void>();
async function load(draftClass:number){
  if(loading.has(draftClass))return;loading.add(draftClass);
  try{
    for(let i=0;i<20;i++){
      const r=await fetch("/api/player-photos?draftClass="+draftClass);if(!r.ok)return;
      const j=await r.json();photos.set(draftClass,j.photos||{});listeners.forEach(fn=>fn());
      if(!j.remaining)return;
    }
  }catch{}
}
/** The found photo for a locked-class player who has none saved, or "" (still looking, none found, or not needed). */
export function useArchivePhoto(player:{id?:string|number;draft_class?:number;headshot_url?:string|null}|undefined):string{
  const year=Number(player?.draft_class),needed=Boolean(player?.id)&&!player?.headshot_url&&year>=2020&&year<2027,[,redraw]=useState(0);
  useEffect(()=>{if(!needed)return;const fn=()=>redraw(n=>n+1);listeners.add(fn);void load(year);return()=>{listeners.delete(fn)}},[needed,year]);
  return needed?photos.get(year)?.[String(player!.id)]||"":"";
}
