const TEAM_ALIAS: Record<string, string> = {
  mizzou: "missouri",
  "miami fl": "miami florida",
  "ole miss": "mississippi",
  "nc state": "north carolina state",
  usc: "southern california",
  cal: "california",
  "byu cougars": "byu",
};
export const teamNorm = (s: any) => {
  const x = String(s || "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
  return TEAM_ALIAS[x] || x;
};
export function teamLogoMap(events: any[]) {
  const out: Record<string, string> = {};
  for (const e of events || [])
    for (const c of e?.competitions?.[0]?.competitors || []) {
      const logo = c.team?.logo || c.team?.logos?.[0]?.href || "";
      if (!logo) continue;
      for (const n of [
        c.team?.location,
        c.team?.displayName,
        c.team?.shortDisplayName,
        c.team?.name,
        c.team?.abbreviation,
      ].filter(Boolean))
        out[teamNorm(n)] = logo;
    }
  return out;
}
export function logoForCollege(college: any, events: any[]) {
  return teamLogoMap(events)[teamNorm(college)] || "";
}
