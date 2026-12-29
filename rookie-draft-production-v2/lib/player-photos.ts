"use client";
import { useEffect, useState } from "react";
// Photo fixes per draft class (see /api/player-photos). Loaded only when a player on screen is missing a photo.
export type PhotoFix = { url: string; logo: string };
const fixes = new Map<number, Record<string, PhotoFix>>(),
  loading = new Set<number>(),
  listeners = new Set<() => void>();
async function load(draftClass: number) {
  if (loading.has(draftClass)) return;
  loading.add(draftClass);
  try {
    for (let i = 0; i < 12; i++) {
      const r = await fetch("/api/player-photos?draftClass=" + draftClass);
      if (!r.ok) return;
      const j = await r.json();
      fixes.set(draftClass, j.fixes || {});
      listeners.forEach(fn => fn());
      if (!j.remaining) return;
    }
  } catch {}
}
/** Replacement photo and school logo for a player whose saved headshot is missing or broken. */
export function usePhotoFix(
  player: { id?: string | number; draft_class?: number } | undefined,
  needed: boolean,
): PhotoFix | undefined {
  const year = Number(player?.draft_class),
    active = needed && Boolean(player?.id) && year >= 2000,
    [, redraw] = useState(0);
  useEffect(() => {
    if (!active) return;
    const fn = () => redraw(n => n + 1);
    listeners.add(fn);
    void load(year);
    return () => {
      listeners.delete(fn);
    };
  }, [active, year]);
  return active ? fixes.get(year)?.[String(player!.id)] : undefined;
}
