import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_COOKIE, verifyAdminToken } from "@/lib/admin-auth";

function sameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === req.nextUrl.host;
  } catch {
    return false;
  }
}
// Preview deployments: without the owner sign-in, only these API areas can be READ (writes always need sign-in).
// scouting-game-counts gives only how many games were watched, never the notes themselves.
// Anything not listed is private by default, including any endpoint added later. Deliberately NOT listed:
// game notes, scouting session notes, change history (audit/undo), backups, settings, integrations, share-link
// management, cron, migrations and rebuilds.
const PREVIEW_PUBLIC_READ = [
  "all-star-games",
  "analyst-takes",
  "architecture",
  "beast-match",
  "board-history",
  "college-football",
  "college-logos",
  "college-stats",
  "combine-status",
  "compare-summary",
  "comps-database",
  "data-health",
  "data-sources",
  "draft-class",
  "draft-day",
  "draft-declarations",
  "dynasty-intelligence",
  "dynasty-rosters",
  "evaluations",
  "final-board",
  "format-audit",
  "grades",
  "historical",
  "historical-colleges",
  "historical-scouting",
  "in-season",
  "mock-draft",
  "nfl-card",
  "nfl-draft",
  "nfl-draft-results",
  "nfl-fantasy-points",
  "nfl-football",
  "nfl-player-grades",
  "nfl-players",
  "nflse",
  "platform-status",
  "player-comps",
  "player-data",
  "player-headshot",
  "player-media",
  "player-photos",
  "player-profile",
  "player-x-search",
  "players",
  "production-metrics",
  "returning-player",
  "scouting-game-counts",
  "scouting-glossary",
  "scouting-sort",
  "sleeper",
  "watch-list",
  "workbook-formulas",
  "workflow-tags",
];
function previewPublicRead(path: string) {
  return PREVIEW_PUBLIC_READ.some(p => path === "/api/" + p || path.startsWith("/api/" + p + "/"));
}
function cronAuthorized(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  return Boolean(secret && req.headers.get("authorization") === `Bearer ${secret}`);
}

export function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const publicApi =
    path === "/api/auth/login" ||
    path === "/api/auth/logout" ||
    path === "/api/auth/status" ||
    path === "/api/share/view" ||
    path === "/api/share/player";
  if (publicApi) return NextResponse.next();
  if (path === "/admin") return NextResponse.next();

  const cron = path.startsWith("/api/cron/");
  if (cron && cronAuthorized(req)) return NextResponse.next();

  const token = req.cookies.get(ADMIN_COOKIE)?.value,
    admin = verifyAdminToken(token),
    preview = process.env.VERCEL_ENV === "preview";
  if (!admin) {
    if (preview) {
      const safeMethod = ["GET", "HEAD", "OPTIONS"].includes(req.method);
      const sensitiveRead =
        path === "/api/backup/export" ||
        path === "/api/integrations" ||
        path === "/api/settings" ||
        path.startsWith("/api/auth/share") ||
        path.startsWith("/api/cron/") ||
        path.startsWith("/api/rebuild") ||
        path.startsWith("/api/nfl-player-grades/export");
      if (!path.startsWith("/api/")) return NextResponse.next();
      if (safeMethod && !sensitiveRead && previewPublicRead(path)) return NextResponse.next();
      return Response.json(
        {
          error: "Owner authentication required for preview changes and sensitive data.",
          authRequired: true,
          previewReadOnly: true,
        },
        { status: 401 },
      );
    }
    if (path.startsWith("/api/"))
      return Response.json({ error: "Owner authentication required.", authRequired: true }, { status: 401 });
    const url = req.nextUrl.clone();
    url.pathname = "/admin";
    url.search = "";
    url.searchParams.set("next", path + req.nextUrl.search);
    return NextResponse.redirect(url);
  }

  if (path.startsWith("/api/") && !["GET", "HEAD", "OPTIONS"].includes(req.method) && !sameOrigin(req))
    return Response.json({ error: "Cross-site write blocked." }, { status: 403 });
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|woff|woff2)$).*)"],
};
