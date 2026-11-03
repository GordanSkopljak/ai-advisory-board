"use client";
import type { SessionState } from "./session";

const KEY = "aab.history.v1";
const MAX = 50;

export interface HistoryItem {
  id: string;
  createdAt: number;
  question: string;
  session: SessionState;
}

export function loadHistory(): HistoryItem[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as HistoryItem[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveSession(session: SessionState): HistoryItem[] {
  const list = loadHistory().filter((h) => h.id !== session.id);
  list.unshift({ id: session.id, createdAt: session.createdAt, question: session.question, session });
  return persist(list.slice(0, MAX));
}

export function deleteSession(id: string): HistoryItem[] {
  return persist(loadHistory().filter((h) => h.id !== id));
}

export function clearHistory(): HistoryItem[] {
  return persist([]);
}

function persist(list: HistoryItem[]): HistoryItem[] {
  // On quota errors drop the oldest sessions until it fits.
  for (let n = list.length; n >= 0; n--) {
    try {
      localStorage.setItem(KEY, JSON.stringify(list.slice(0, n)));
      return list.slice(0, n);
    } catch {
      continue;
    }
  }
  return list;
}
