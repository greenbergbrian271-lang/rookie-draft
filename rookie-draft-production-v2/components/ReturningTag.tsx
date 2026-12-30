"use client";
import { useEffect, useState } from "react";
import { WATCH_TAG } from "@/lib/returning-watch-rules";
import styles from "./StillWatching.module.css";

// One shared list for every tag on the page, refreshed when a decision is saved.
let ids: Set<string> | null = null,
  loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
function refresh() {
  loading ??= fetch("/api/workflow-tags?tag=" + WATCH_TAG, { cache: "no-store" })
    .then(r => (r.ok ? r.json() : []))
    .then(list => {
      ids = new Set((Array.isArray(list) ? list : []).map((x: any) => String(x.playerId)));
    })
    .catch(() => {
      ids ??= new Set();
    })
    .finally(() => {
      loading = null;
      listeners.forEach(f => f());
    });
  return loading;
}
if (typeof window !== "undefined") window.addEventListener("rookie-draft:players-changed", () => void refresh());

/** "Returning" beside a player who is going back to school but is still being graded in this class. */
export default function ReturningTag({ id }: { id: string | number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick(n => n + 1);
    listeners.add(f);
    if (!ids) void refresh();
    return () => {
      listeners.delete(f);
    };
  }, []);
  return ids?.has(String(id)) ? (
    <span className={styles.tag} title="Returning to school. Still watching him in this class; he moves February 1.">
      Returning
    </span>
  ) : null;
}
