"use client";
import { useCallback, useEffect, useState } from "react";

const KEY = "aab.switches.v1";

/** Ids of members the owner switched off. Remembered in localStorage between sessions. */
export function loadOff(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function saveOff(off: string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(off));
  } catch {}
}

export function useSwitches() {
  const [off, setOffState] = useState<string[]>([]);
  useEffect(() => setOffState(loadOff()), []);
  const setOn = useCallback((id: string, on: boolean) => {
    setOffState((prev) => {
      const next = on ? prev.filter((x) => x !== id) : prev.includes(id) ? prev : [...prev, id];
      saveOff(next);
      return next;
    });
  }, []);
  return { off, setOn };
}
