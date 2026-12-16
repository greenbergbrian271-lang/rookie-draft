// Which team owns each rookie-draft slot. Sleeper's "list drafts" endpoint leaves out slot_to_roster_id, so reading it
// from there silently credits picks to the wrong team. The single-draft endpoint has it; draft_order is the fallback.
type Json=any;

export async function withSlotOwners(draft:Json,getJson:(url:string)=>Promise<Json>):Promise<Json>{
  if(!draft?.draft_id||(draft.slot_to_roster_id&&Object.keys(draft.slot_to_roster_id).length))return draft;
  const full=await getJson(`https://api.sleeper.app/v1/draft/${draft.draft_id}`).catch(()=>null);
  return full?{...draft,slot_to_roster_id:full.slot_to_roster_id||null,draft_order:draft.draft_order||full.draft_order||null}:draft;
}

/** Original owner (roster id) of a draft slot, before trades. */
export function slotOwner(draft:Json,rosters:Json[],slot:number):number{
  const direct=Number(draft?.slot_to_roster_id?.[slot]||0);
  if(direct)return direct;
  for(const [uid,s] of Object.entries(draft?.draft_order||{})){
    if(Number(s)!==slot)continue;
    const r=(rosters||[]).find((x:Json)=>String(x.owner_id)===uid||(x.co_owners||[]).map(String).includes(uid));
    if(r)return Number(r.roster_id);
  }
  return slot;
}

/** Next year's projected order: reverse standings (win %, then points for, then roster id). Worst team first. */
export function projectedOrder(rosters:Json[]){
  return [...(rosters||[])].map((r:Json)=>{
    const st=r.settings||{};
    return{rosterId:Number(r.roster_id),wins:Number(st.wins||0),ties:Number(st.ties||0),losses:Number(st.losses||0),pf:Number(st.fpts||0)+Number(st.fpts_decimal||0)/100};
  }).sort((a,b)=>{
    const ga=a.wins+a.ties+a.losses,gb=b.wins+b.ties+b.losses;
    const pa=ga?(a.wins+a.ties/2)/ga:0,pb=gb?(b.wins+b.ties/2)/gb:0;
    return pa-pb||a.pf-b.pf||a.rosterId-b.rosterId;
  });
}

/** True when the latest draft is finished, so Draft Day is showing next season's projected picks. */
export function showsProjection(draft:Json,league:Json){
  const season=Number(league?.season||0);
  return draft?.status==="complete"&&!!season&&Number(draft?.season||0)<=season;
}
