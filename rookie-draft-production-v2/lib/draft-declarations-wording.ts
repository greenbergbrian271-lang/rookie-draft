// The wording rules shared by every declarations check: what counts as declaring, returning, or the portal.
const RETURN_RE =
  /\b(return(s|ing)? (to|for) (school|college|campus|[a-z.&' ]{2,30}for)|will return|is returning|(he'?s|i'?m) returning|returning for (his|a|another|one|the)|run(ning)? it back|one more (year|season|ride)|another (year|season) (at|in|with)|coming back (to|for|in)|back for (his|a|another|one)|staying (in school|at|with|in)|stay(s)? in school|withdraw(s|n|ing)? from the|will not (declare|enter)|won'?t (declare|enter)|not (declaring|entering)|bypass(es|ing)? the)\b/i;
const DECLARE_RE =
  /\b(declar(e|es|ed|ing) (for )?the (20\d\d )?(nfl )?draft|declares for|has declared|enter(s|ing|ed)? the (20\d\d )?nfl draft|(intends?|intention|plans?|decided|decides) to (enter|declare for) the (20\d\d )?(nfl )?draft|forgo(es|ing)? (his )?(remaining|final|senior|last)|turn(s|ing)? pro|going pro|headed to the nfl|accepted (an|his) invit)/i;
// Entering the transfer portal counts as RETURNING (he stays in college, at a new school). Brian fixes the rare
// portal player who later declares by hand. Returning calls always wait for review.
const PORTAL_RE =
  /\b(enter(s|ing|ed)?( his name)?( in| into)? the (ncaa )?(transfer )?portal|plans? to (enter|hit) the (ncaa )?(transfer )?portal|(in|into|to) the (ncaa )?transfer portal|transfer portal entry|entering the portal|hit(s|ting)? the portal)\b/i;
// Posts as read from X: "[@TransferPortal](https://x.com/TransferPortal)" -> "transfer portal", "#TransferPortal" -> "transfer portal".
// (Hayes Fawcett writes "plans to enter the @TransferPortal", which the plain "transfer portal" wording never matched.)
export function plainPost(text: string) {
  return String(text || "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[@#]?\b(ncaa)?transfer_?portal\b/gi, "transfer portal");
}
export function isPortalEntry(text: string) {
  return PORTAL_RE.test(plainPost(text));
}

/** Entering the portal, with nothing about staying at his school. */
export function isPortalOnly(text: string) {
  return isPortalEntry(text) && !RETURN_RE.test(plainPost(text));
}

export function classifyDecision(raw: string): "DECLARED" | "RETURNING" | null {
  const text = plainPost(raw);
  const r = RETURN_RE.test(text) || PORTAL_RE.test(text),
    d = DECLARE_RE.test(text);
  if (r && !d) return "RETURNING";
  if (d && !r) return "DECLARED";
  return null; // both or neither: not clear enough to call
}

export function namesSchool(college: string, text: string) {
  const t =
      " " +
      String(text || "")
        .toLowerCase()
        .replace(/[^a-z0-9&]+/g, " ") +
      " ",
    c = String(college || "")
      .toLowerCase()
      .replace(/\(.*?\)/g, " ")
      .replace(/[^a-z0-9&]+/g, " ")
      .trim();
  if (c && t.includes(" " + c + " ")) return true; // "tcu", "lsu", "ole miss", "texas a&m"
  return schoolWords(college).some(w => t.includes(" " + w + " "));
}
const schoolWords = (college: string) =>
  String(college || "")
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/\b(university|of|the|college|state)\b/g, " ")
    .split(/[^a-z]+/)
    .filter(w => w.length >= 4);
