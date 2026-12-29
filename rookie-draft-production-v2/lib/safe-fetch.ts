import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/** True for addresses on private or internal networks, which a pasted link must never reach. */
export function isPrivateAddress(ip: string): boolean {
  const v = ip.toLowerCase();
  if (isIP(v) === 4) {
    const [a, b] = v.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  if (v.startsWith("::ffff:")) return isIP(v.slice(7)) === 4 ? isPrivateAddress(v.slice(7)) : true;
  return !/^[23]/.test(v); // only global IPv6 addresses start with 2 or 3
}
async function check(url: URL) {
  if (
    !/^https?:$/.test(url.protocol) ||
    url.username ||
    url.password ||
    (url.port && !["80", "443"].includes(url.port))
  )
    throw new Error("Use a normal web address that starts with https://");
  const host = url.hostname.replace(/^\[|\]$/g, ""),
    found = isIP(host)
      ? [{ address: host }]
      : await lookup(host, { all: true }).catch(() => {
          throw new Error("That web address doesn't exist");
        });
  if (!found.length || found.some(f => isPrivateAddress(f.address)))
    throw new Error("That address isn't a public web page");
}
/** Fetches a public page, checking every redirect, with a size and time limit. */
export async function fetchPublicPage(
  link: string,
  maxBytes = 8_000_000,
): Promise<{ status: number; type: string; body: string; url: string }> {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    throw new Error("That isn't a web address");
  }
  for (let hop = 0; hop < 6; hop++) {
    await check(url);
    const r = await fetch(url, {
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(25000),
      headers: {
        accept: "text/html,application/xhtml+xml",
        "accept-language": "en-US,en",
        "user-agent": "Mozilla/5.0 (compatible; RookieDraft/1.0; personal scouting site)",
      },
    });
    const next = r.status >= 300 && r.status < 400 && r.headers.get("location");
    if (next) {
      await r.body?.cancel();
      url = new URL(next, url);
      continue;
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (r.body)
      for (const reader = r.body.getReader(); ;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > maxBytes) {
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
    return {
      status: r.status,
      type: r.headers.get("content-type") || "",
      body: new TextDecoder().decode(Buffer.concat(chunks)),
      url: url.href,
    };
  }
  throw new Error("That link redirects too many times");
}
