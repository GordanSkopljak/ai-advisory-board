import { timingSafeEqual } from "node:crypto";
import type { Switchboard } from "./switchboard";

/**
 * Server side registry of running debates, so the browser can flip a member's
 * switch while the SSE stream is open. Each debate gets a random session id
 * and a separate random control token. The token is sent once in the
 * `session` event, is never saved in history or exports, and must accompany
 * every control request.
 *
 * Kept on globalThis so every route bundle in the same Node process shares
 * one map (Next can load a module once per route). This only works on a
 * single long lived server process; see DECISIONS.md.
 */

interface Entry {
  token: string;
  board: Switchboard;
  memberIds: Set<string>;
}

const g = globalThis as unknown as { __aabDebates?: Map<string, Entry> };
const debates: Map<string, Entry> = (g.__aabDebates ??= new Map());

export function registerDebate(sessionId: string, token: string, board: Switchboard, memberIds: string[]): () => void {
  debates.set(sessionId, { token, board, memberIds: new Set(memberIds) });
  return () => {
    debates.delete(sessionId);
  };
}

export type ControlResult =
  | { ok: true; changed: boolean }
  | { ok: false; status: 400 | 403 | 404; error: string };

export function controlDebate(sessionId: string, token: string, memberId: string, on: boolean): ControlResult {
  const entry = debates.get(sessionId);
  if (!entry) return { ok: false, status: 404, error: "No running debate with this id" };
  if (!safeEqual(entry.token, token)) return { ok: false, status: 403, error: "Invalid control token" };
  if (!entry.memberIds.has(memberId)) return { ok: false, status: 400, error: "Unknown or unconfigured member" };
  return { ok: true, changed: entry.board.set(memberId, on) };
}

export function runningDebateCount(): number {
  return debates.size;
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
