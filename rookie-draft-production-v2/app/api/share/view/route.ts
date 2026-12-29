import { GET as getBoard } from "@/app/api/final-board/live/route";
import { resolveManagedShareToken } from "@/lib/share-links";

function esc(v: unknown) {
  return String(v ?? "").replace(
    /[&<>"']/g,
    c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] || c,
  );
}
function fmt(v: any) {
  const n = Number(v);
  return v == null || v === "" || !Number.isFinite(n) ? "—" : n.toFixed(2);
}
async function board(year: number) {
  const res = await getBoard(new Request("http://internal/api/final-board/live?view=base&draftClass=" + year)),
    data = await res.json();
  if (!res.ok) throw new Error(data?.error || "Could not load " + year + " rankings");
  return Array.isArray(data?.rows) ? data.rows : [];
}
function posClass(pos: string) {
  return "pos pos-" + String(pos || "").toLowerCase();
}
function page(title: string, content: string, status = 200) {
  const css = `
  :root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#06111f;color:#e8f1fb;font:14px/1.45 ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}.wrap{max-width:1180px;margin:auto;padding:34px 20px 60px}.ey,.shared-ey{color:#5ea9ff;font-size:11px;font-weight:900;text-transform:uppercase;letter-spacing:.12em}h1{margin:4px 0 6px;font-size:34px}.sub,.shared-muted{color:#8299b8}.badge{display:inline-flex;margin-top:12px;padding:6px 9px;border:1px solid #236b60;border-radius:999px;background:rgba(32,206,183,.08);color:#72dfcd;font-size:10px;font-weight:900}.years{display:flex;gap:8px;flex-wrap:wrap;margin:20px 0}.years a{color:#b8cee8;text-decoration:none;border:1px solid #29476e;border-radius:8px;padding:7px 10px;background:#0d2038}.panel{margin-top:18px;border:1px solid #20395f;border-radius:14px;overflow:hidden;background:#081426}.panel h2{margin:0;padding:16px 18px;background:linear-gradient(#10223d,#0b1a30);border-bottom:1px solid #20395f}.table-wrap,.shared-table-wrap{overflow:auto}table{width:100%;min-width:820px;border-collapse:collapse}th{background:#10223d;color:#8fa7c8;font-size:10px;text-transform:uppercase;letter-spacing:.07em;text-align:left;padding:10px 12px}td{padding:10px 12px;border-top:1px solid #172d4d;color:#dce7f6}tr:nth-child(even) td{background:#0a192c}.rank{font-weight:950;font-size:17px}.pos{display:inline-grid;place-items:center;min-width:44px;padding:4px 7px;border-radius:6px;color:#06101e;font-weight:950}.pos-qb{background:#fc2b6d;color:#fff}.pos-rb{background:#20ceb7}.pos-wr{background:#58a7ff}.pos-te{background:#fead58}.grade{font-weight:950;color:#71dfce}.tier{color:#91a8c7}.empty,.shared-empty{padding:28px;color:#8399b7}.foot{margin-top:24px;color:#607a9d;font-size:11px}.error{color:#ffc0c8}.prospect-link{appearance:none;border:0;background:none;padding:0;color:#eef6ff;font:inherit;font-weight:850;cursor:pointer;text-align:left}.prospect-link:hover{text-decoration:underline;color:#71dfce}.prospect-link:focus-visible{outline:2px solid #71dfce;outline-offset:3px;border-radius:3px}.shared-hint{font-size:10px;color:#68cfc0;margin-top:2px}
  body.shared-modal-open{overflow:hidden}.shared-backdrop{position:fixed;inset:0;z-index:50;background:rgba(1,7,15,.82);backdrop-filter:blur(7px);display:grid;place-items:center;padding:24px}.shared-backdrop[hidden]{display:none}.shared-card-shell{position:relative;width:min(1060px,96vw);max-height:92vh;overflow:auto;border:1px solid #2c4f7d;border-radius:18px;background:#071426;box-shadow:0 28px 80px rgba(0,0,0,.55)}.shared-close{position:sticky;float:right;top:10px;right:12px;z-index:3;margin:10px 12px 0 0;width:36px;height:36px;border-radius:50%;border:1px solid #38577d;background:#0b1c31;color:#eaf3ff;font-size:23px;cursor:pointer}.shared-profile{clear:both}.shared-profile-hero{display:grid;grid-template-columns:112px 1fr auto;align-items:center;gap:20px;padding:24px 28px 20px;background:linear-gradient(135deg,#0e2645,#09172b);border-bottom:1px solid #213b61}.shared-photo{width:112px;height:112px;border-radius:15px;overflow:hidden;background:#0d2037;display:grid;place-items:center}.shared-photo img{width:100%;height:100%;object-fit:cover}.shared-photo-fallback{font-size:32px;font-weight:950;color:#6fa7da}.shared-profile-copy h2{margin:5px 0 4px;font-size:31px}.shared-final{text-align:right}.shared-final span{display:block;color:#7f98ba;font-size:10px;text-transform:uppercase;font-weight:900}.shared-final strong{display:block;color:#71dfce;font-size:34px}.shared-tabs{display:flex;gap:4px;padding:10px 18px;border-bottom:1px solid #213b61;background:#08182c;position:sticky;top:0;z-index:2}.shared-tabs button{border:0;border-radius:7px;background:transparent;color:#8ca3c0;padding:8px 13px;font-weight:850;cursor:pointer}.shared-tabs button.active{background:#173657;color:#fff}.shared-pane{padding:22px 26px 30px}.shared-pane h3{margin:0 0 12px}.shared-grade-grid{display:grid;grid-template-columns:repeat(5,1fr);gap:9px}.shared-grade{padding:12px;border:1px solid #203b60;border-radius:10px;background:#0a192d}.shared-grade span{display:block;color:#8098b8;font-size:9px;text-transform:uppercase;font-weight:900}.shared-grade strong{font-size:22px}.shared-grade i,.shared-factor i{display:block;height:3px;margin-top:8px;background:#172a45;border-radius:4px;overflow:hidden}.shared-grade i b,.shared-factor i b{display:block;height:100%;background:#57cfc2}.shared-two{display:grid;grid-template-columns:.8fr 1.2fr;gap:12px;margin-top:16px}.shared-two section{padding:15px;border:1px solid #203b60;border-radius:10px;background:#09182b}.shared-two p{margin:0;color:#becde0}.shared-draft-result{display:grid;gap:4px}.shared-draft-result span{color:#91a8c5}.shared-intro{margin-bottom:18px}.shared-intro>span,.shared-factor-head span{color:#5ea9ff;font-size:9px;font-weight:900;letter-spacing:.1em}.shared-intro h3{margin:3px 0}.shared-intro p{margin:0;color:#8399b6}.shared-factor-section{margin-top:18px}.shared-factor-head{display:flex;justify-content:space-between;align-items:end}.shared-factor-head h3{margin:2px 0}.shared-factor-head>b{color:#7891af;font-size:10px}.shared-factor-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.shared-factor{padding:11px;border:1px solid #1e385b;border-radius:9px;background:#09182b}.shared-factor>div{display:flex;justify-content:space-between;gap:8px}.shared-factor span{color:#a9bad0;font-size:10px}.shared-factor small{color:#64cdbf;font-size:9px}.shared-factor strong{display:block;margin-top:5px;font-size:18px}.shared-stat-section{margin-top:18px}.shared-stat-section h4{margin:0 0 7px}.shared-stat-section table{min-width:680px}.shared-stat-section .career td{font-weight:900;background:#10213a}.shared-team-prospects{display:flex;gap:7px;flex-wrap:wrap;margin-bottom:20px}.shared-team-prospect{display:flex;gap:7px;align-items:center;border:1px solid #2a4770;border-radius:999px;padding:7px 10px;background:#0c1e35;color:#e9f3ff;cursor:pointer}.shared-team-prospect b{font-size:10px}.shared-history{display:grid;gap:7px;margin-bottom:20px}.shared-history>div,.shared-schedule>div{display:flex;gap:14px;align-items:flex-start;padding:9px 0;border-top:1px solid #183052}.shared-history span,.shared-schedule>div>span{width:60px;color:#7890af;font-size:10px}.shared-schedule section{display:grid}.shared-schedule small{color:#6fcfc3;margin-top:2px}.shared-loading{padding:80px 24px;text-align:center;color:#96abc7}
  @media(max-width:760px){.wrap{padding:24px 12px 50px}.shared-backdrop{padding:0}.shared-card-shell{width:100vw;max-height:100vh;height:100vh;border-radius:0}.shared-profile-hero{grid-template-columns:78px 1fr;padding:20px 16px}.shared-photo{width:78px;height:78px}.shared-final{grid-column:1/-1;text-align:left;display:flex;align-items:baseline;gap:8px}.shared-final strong{font-size:26px}.shared-pane{padding:17px 14px}.shared-grade-grid{grid-template-columns:repeat(2,1fr)}.shared-two{grid-template-columns:1fr}.shared-factor-grid{grid-template-columns:1fr 1fr}.shared-tabs{overflow:auto}.panel table{min-width:760px}}
  `;
  const html =
    '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>' +
    esc(title) +
    " · Rookie Draft</title><style>" +
    css +
    '</style><script src="/share-card.js" defer></script></head><body>' +
    content +
    "</body></html>";
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
      "referrer-policy": "no-referrer",
      "x-robots-tag": "noindex",
    },
  });
}

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token"),
    scope = await resolveManagedShareToken(token, { touch: true });
  if (!scope)
    return page(
      "Share link unavailable",
      '<div class="error" style="max-width:720px;margin:80px auto;padding:28px;border:1px solid #7a3341;border-radius:14px;background:#24131a"><h1>Share link unavailable</h1><p>This link is invalid, expired, revoked, or predates the current sharing system.</p></div>',
      403,
    );
  try {
    const groups = await Promise.all(scope.years.map(async year => ({ year, rows: await board(year) }))),
      nav = groups.map(g => '<a href="#year-' + g.year + '">' + g.year + "</a>").join("");
    const sections = groups
      .map(g => {
        const body = g.rows.length
          ? g.rows
              .map(
                (r: any) =>
                  '<tr><td class="rank">' +
                  (r.overallRank ?? "—") +
                  "</td><td>" +
                  (r.positionRank ? esc(r.position + " " + r.positionRank) : "—") +
                  '</td><td><span class="' +
                  posClass(r.position) +
                  '">' +
                  esc(r.position) +
                  '</span></td><td><button class="prospect-link" data-player-id="' +
                  esc(r.id) +
                  '">' +
                  esc(r.name) +
                  '</button><div class="sub">' +
                  esc(r.college || "") +
                  '</div><div class="shared-hint">Open player card</div></td><td class="grade">' +
                  fmt(r.boardGrade) +
                  '</td><td class="tier">' +
                  (r.tier ? "Tier " + r.tier : "—") +
                  "</td><td>" +
                  esc(r.draftResult || "—") +
                  "</td></tr>",
              )
              .join("")
          : '<tr><td colspan="7" class="empty">No rankings are available for this class.</td></tr>';
        return (
          '<section class="panel" id="year-' +
          g.year +
          '"><h2>' +
          g.year +
          ' Rookie Rankings</h2><div class="table-wrap"><table><thead><tr><th>Rank</th><th>Pos Rank</th><th>Pos</th><th>Prospect</th><th>Grade</th><th>Tier</th><th>NFL Draft Result</th></tr></thead><tbody>' +
          body +
          "</tbody></table></div></section>"
        );
      })
      .join("");
    const heading = scope.title || scope.years.join(", ") + " Rookie Rankings",
      expires = new Date(scope.expiresAt).toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
    const modal =
      '<div class="shared-backdrop" id="sharedPlayerBackdrop" hidden><div class="shared-card-shell"><button class="shared-close" id="sharedPlayerClose" aria-label="Close player card">×</button><div class="shared-profile" id="sharedPlayerCard"></div></div></div>';
    return page(
      heading,
      '<main class="wrap"><div class="ey">Rookie Draft · Shared View</div><h1>' +
        esc(heading) +
        '</h1><div class="sub">Read-only rankings shared by the owner. Click any prospect name to open the player card.</div><div class="badge">Read only · Player cards enabled · Expires ' +
        esc(expires) +
        '</div><nav class="years">' +
        nav +
        "</nav>" +
        sections +
        '<div class="foot">This shared view cannot edit data, access scouting tools, or navigate to other draft classes.</div></main>' +
        modal,
    );
  } catch (e: unknown) {
    return page(
      "Shared rankings unavailable",
      '<div class="error" style="max-width:720px;margin:80px auto;padding:28px"><h1>Could not load shared rankings</h1><p>' +
        esc(e instanceof Error ? e.message : "Unknown error") +
        "</p></div>",
      500,
    );
  }
}
