import { cookies } from "next/headers";
import {
  ADMIN_COOKIE,
  adminCookieOptions,
  authConfigured,
  createAdminToken,
  verifyAdminPassword,
} from "@/lib/admin-auth";
import { cacheDelete, cacheGet, cacheIncr } from "@/lib/cache";

// Failed sign-ins are limited per IP address (and overall, to slow attacks spread across many addresses).
const WINDOW_SECONDS = 15 * 60,
  MAX_FAILS_PER_IP = 5,
  MAX_FAILS_TOTAL = 50;
const ipKey = (ip: string) => "auth:fail:ip:" + ip,
  TOTAL_KEY = "auth:fail:total";
function clientIp(req: Request) {
  return (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
}
const lockedOut = () =>
  Response.json(
    { error: "Too many incorrect attempts. Try again in 15 minutes." },
    { status: 429, headers: { "retry-after": String(WINDOW_SECONDS) } },
  );

export async function POST(req: Request) {
  if (!authConfigured()) return Response.json({ error: "Admin authentication is not configured." }, { status: 503 });
  const ip = clientIp(req);
  const [ipFails, totalFails] = await Promise.all([cacheGet<number>(ipKey(ip)), cacheGet<number>(TOTAL_KEY)]);
  if (Number(ipFails || 0) >= MAX_FAILS_PER_IP || Number(totalFails || 0) >= MAX_FAILS_TOTAL) return lockedOut();
  const body = await req.json().catch(() => ({}));
  if (!verifyAdminPassword(String(body?.password || ""))) {
    await Promise.all([cacheIncr(ipKey(ip), WINDOW_SECONDS), cacheIncr(TOTAL_KEY, WINDOW_SECONDS)]);
    await new Promise(r => setTimeout(r, 500)); // slow down guessing
    return Response.json({ error: "Incorrect admin password." }, { status: 401 });
  }
  await cacheDelete(ipKey(ip));
  const jar = await cookies();
  jar.set(ADMIN_COOKIE, createAdminToken(), adminCookieOptions);
  return Response.json({ ok: true });
}
