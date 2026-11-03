"use client";
import { loadHistory } from "./history";
import type { SessionState } from "./session";
import { recordFromSession, type UsageRecord } from "./usage";

/**
 * Usage records live in their own localStorage key, separate from the session
 * history: history keeps the last 50 sessions and can be deleted item by item,
 * but spending should still add up after that. A record is a few hundred bytes.
 */
const KEY = "aab.usage.v1";
const MAX = 5000;

function read(): UsageRecord[] {
  try {
    const raw = localStorage.getItem(KEY);
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function write(list: UsageRecord[]) {
  for (let n = Math.min(list.length, MAX); n >= 0; n = n === 0 ? -1 : Math.floor(n * 0.9)) {
    try {
      localStorage.setItem(KEY, JSON.stringify(list.slice(0, n)));
      return;
    } catch {
      continue;
    }
  }
}

export function saveUsageRecord(s: SessionState) {
  const list = read().filter((r) => r.id !== s.id);
  list.unshift(recordFromSession(s));
  write(list);
}

/** Ledger records, plus any saved session from before the ledger existed. */
export function loadUsageRecords(): UsageRecord[] {
  const list = read();
  const ids = new Set(list.map((r) => r.id));
  for (const h of loadHistory()) {
    if (!ids.has(h.id) && h.session?.members?.length) list.push(recordFromSession(h.session));
  }
  return list.sort((a, b) => b.createdAt - a.createdAt);
}

export function clearUsageRecords() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}
