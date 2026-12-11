// NFL headshot URLs for a Sleeper player: ESPN's NFL headshot when Sleeper knows the player's
// ESPN id (same photo style as the college cards), with Sleeper's own photo as the fallback.
export function nflHeadshots(sleeperId:string,espnId:unknown){
  const sleeper=`https://sleepercdn.com/content/nfl/players/${sleeperId}.jpg`;
  const espn=/^\d+$/.test(String(espnId??""))?`https://a.espncdn.com/i/headshots/nfl/players/full/${espnId}.png`:"";
  return {headshot:espn||sleeper,headshotFallback:sleeper};
}
