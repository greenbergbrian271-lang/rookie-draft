import type { KtcDataset, KtcPlayer } from "@/lib/ktc";

// KeepTradeCut values come through Dynasty Daddy's daily feed. KTC's own site moved its player list to a file its
// robots.txt closes to automated readers, and its terms don't allow automated collection, so it is not read directly.
export const KTC_FEED_URL = "https://dynasty-daddy.com/api/v1/player/all/today";
export const KTC_FEED_SOURCE = "KeepTradeCut via Dynasty Daddy";
const DAY = 86400000;
const nameKey = (name: string, position: string) =>
  String(name || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, "")
    .replace(/[^a-z0-9]/g, "") +
  "|" +
  position;

// KTC raises tight ends along a fixed curve for TE-premium leagues. Measured from 80 tight ends on Nov 16, 2026 (the feed's
// standard value next to the site's own KTC snapshot): [standard, TE+, TE++]. Straight lines between points land within about 1%.
const TE_CURVE = [
  [448, 791, 956],
  [643, 994, 1173],
  [833, 1194, 1387],
  [1081, 1449, 1660],
  [1361, 1739, 1969],
  [1665, 2047, 2299],
  [1985, 2369, 2642],
  [2541, 2946, 3262],
  [3060, 3486, 3841],
  [3446, 3890, 4277],
  [4030, 4535, 4977],
  [4666, 5217, 5718],
  [5615, 6248, 6837],
  [7379, 8174, 8935],
  [8279, 9154, 9999],
];
function alongCurve(x: number, from: 0 | 1, to: 0 | 2) {
  const c = TE_CURVE,
    i = Math.min(
      Math.max(
        c.findIndex(p => p[from] >= x),
        1,
      ),
      c.length - 1,
    ),
    k = x > c[c.length - 1][from] ? c.length - 1 : i;
  const [a, b] = [c[k - 1], c[k]];
  return Math.round(a[to] + ((x - a[from]) * (b[to] - a[to])) / (b[from] - a[from]));
}
/** Standard value -> the TE++ value the site uses for its TE-premium leagues. */
export const tePremiumValue = (standard: number) => Math.min(9999, Math.max(standard, alongCurve(standard, 0, 2)));
/** Until Nov 23, 2026 the site saved KTC's TE+ number as a tight end's standard value. This converts it back. */
export const LAST_TE_PLUS_DAY = "2026-11-23";
export const standardFromTePlus = (tePlus: number) => Math.max(0, alongCurve(tePlus, 1, 0));

/**
 * Turn the feed into the site's KTC shape. `reference` is the last dataset read from KTC itself; it supplies KTC's exact
 * player names, so value history stays one continuous line per player.
 */
export function parseKtcFeed(raw: any, reference: KtcDataset | null, now = Date.now()): KtcPlayer[] {
  if (!Array.isArray(raw) || !raw.length) throw new Error("The KTC value feed returned no players");
  const at = (p: any) => Date.parse(String(p?.most_recent_data_point || p?.date || "")) || 0;
  const newest = raw.reduce((m: number, p: any) => Math.max(m, at(p)), 0);
  if (now - newest > 3 * DAY)
    throw new Error(
      "The KTC value feed itself hasn't updated since " +
        (newest ? new Date(newest).toISOString().slice(0, 10) : "an unknown date"),
    );
  const ref = new Map<string, KtcPlayer>();
  for (const p of reference?.players || [])
    ref.set(nameKey(p.name, ["PICK", "RDP"].includes(p.position) ? "RDP" : p.position), p);
  // Nicknames ("Chig" / "Chigoziem" Okonkwo, "Bam" / "Zonovan" Knight): the one leftover on each side with the same last
  // name and position is the same player. With several leftovers, the first initial has to match too.
  const last = (name: string) =>
    nameKey(
      name
        .trim()
        .replace(/\s+(jr|sr|ii|iii|iv|v)\.?$/i, "")
        .split(/\s+/)
        .pop() || "",
      "",
    );
  const feedKeys = new Set(raw.map((p: any) => nameKey(p?.full_name, String(p?.position || ""))));
  const leftovers = (reference?.players || []).filter(
    p => !["PICK", "RDP"].includes(p.position) && !feedKeys.has(nameKey(p.name, p.position)),
  );
  const nickname = (name: string, position: string) => {
    const c = leftovers.filter(p => p.position === position && last(p.name) === last(name)),
      same = c.filter(p => p.name[0]?.toLowerCase() === name[0]?.toLowerCase());
    return same.length === 1 ? same[0] : c.length === 1 && newcomers(name, position) === 1 ? c[0] : undefined;
  };
  const newcomers = (name: string, position: string) =>
    raw.filter(
      (p: any) =>
        p?.position === position &&
        Number(p.sf_trade_value) > 0 &&
        last(String(p.full_name || "")) === last(name) &&
        !ref.has(nameKey(p.full_name, position)),
    ).length;
  const players: KtcPlayer[] = [],
    seen = new Set<string>();
  for (const p of [...raw].sort((a: any, b: any) => Number(b?.sf_trade_value || 0) - Number(a?.sf_trade_value || 0))) {
    const position = p?.position === "PI" ? "RDP" : String(p?.position || "");
    if (!["QB", "RB", "WR", "TE", "RDP"].includes(position)) continue;
    const value = Number(p.sf_trade_value),
      name = String(p.full_name || "").trim();
    // Players KTC has dropped stay in the feed with an old date; leave them out, as KTC's own list does.
    if (!name || !Number.isFinite(value) || value <= 0 || newest - at(p) > 3 * DAY) continue;
    const key = nameKey(name, position);
    if (seen.has(key)) continue;
    seen.add(key);
    const known = ref.get(key) || (position === "RDP" ? undefined : nickname(name, position));
    players.push({
      name: known?.name || name,
      position: known?.position || position,
      team: String(p.team || known?.team || ""),
      value,
      tepValue: position === "TE" ? tePremiumValue(value) : value,
      ktcId: known?.ktcId,
      slug: known?.slug,
    });
  }
  if (players.length < 200)
    throw new Error("The KTC value feed only had " + players.length + " current players, so it was not used");
  return players;
}
