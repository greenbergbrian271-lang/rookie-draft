"use client";
import { useEffect } from "react";

// Holds the page still behind an open popup. On iPhones a swipe inside a popup otherwise scrolls the page under it,
// which slides the browser's bars in and out and leaves the page somewhere else when the popup closes. Hiding overflow
// isn't enough there, so the page is pinned in place and put back exactly where it was.
let locks = 0,
  restore = () => {};
export function useScrollLock(on: boolean) {
  useEffect(() => {
    if (!on) return;
    if (!locks++) {
      const y = window.scrollY,
        s = document.body.style,
        before = { position: s.position, top: s.top, left: s.left, right: s.right, overflow: s.overflow };
      Object.assign(s, { position: "fixed", top: `-${y}px`, left: "0", right: "0", overflow: "hidden" });
      restore = () => {
        Object.assign(s, before);
        window.scrollTo({ top: y, behavior: "instant" });
      };
    }
    return () => {
      if (!--locks) restore();
    };
  }, [on]);
}
