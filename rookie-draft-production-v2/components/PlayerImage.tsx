"use client";
import { useEffect, useState, type CSSProperties } from "react";
import { usePhotoFix } from "@/lib/player-photos";

type PlayerLike = { id?: string | number; name?: string; headshot_url?: string | null; draft_class?: number };
/** Saved headshot, else a photo found elsewhere, else his school's logo, else initials. */
export default function PlayerImage({
  player,
  fallbackUrl = "",
  className = "",
  initialsClassName = "",
  style,
  alt = "",
  autoResolve = false,
}: {
  player: PlayerLike;
  autoResolve?: boolean;
  fallbackUrl?: string;
  className?: string;
  initialsClassName?: string;
  style?: CSSProperties;
  alt?: string;
}) {
  const saved = String(player?.headshot_url || ""),
    [failed, setFailed] = useState<string[]>([]),
    [resolved, setResolved] = useState({ url: "", logo: "" });
  useEffect(() => {
    setFailed([]);
    setResolved({ url: "", logo: "" });
  }, [player?.id, saved]);
  const needed = !saved || failed.includes(saved),
    fix = usePhotoFix(player, needed);
  // Classes still being scouted: ask ESPN for a fresh headshot, which is also saved to the player.
  const year = Number(player?.draft_class),
    current = !year || year >= 2027,
    lookup = Boolean(player?.id) && current && ((failed.includes(saved) && saved !== "") || (autoResolve && !saved));
  useEffect(() => {
    if (!lookup) return;
    let live = true;
    fetch("/api/player-headshot?id=" + encodeURIComponent(String(player.id)) + "&refresh=1", { cache: "no-store" })
      .then(r => r.json())
      .then(j => {
        if (live) setResolved({ url: String(j?.url || ""), logo: String(j?.logo || "") });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [lookup, player?.id]);
  const logos = [fix?.logo, resolved.logo, fallbackUrl].filter((u): u is string => Boolean(u));
  const src = [saved, fix?.url, resolved.url, ...logos].find(u => u && !failed.includes(u));
  if (src)
    return (
      <img
        src={src}
        alt={alt}
        className={className}
        style={style}
        data-school-logo={logos.includes(src) || undefined}
        onError={() => setFailed(f => (f.includes(src) ? f : [...f, src]))}
      />
    );
  const initials = String(player?.name || "")
    .split(/\s+/)
    .filter(Boolean)
    .map(x => x[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <span className={initialsClassName || className} style={style} aria-label={alt || String(player?.name || "Player")}>
      {initials || "—"}
    </span>
  );
}
