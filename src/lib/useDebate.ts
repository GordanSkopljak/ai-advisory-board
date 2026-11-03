"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DebateEvent } from "./debate/events";
import { applyEvent, newSession, parseSSE, type SessionState } from "./session";

async function postSwitch(c: { sessionId: string; token: string }, memberId: string, on: boolean): Promise<string | null> {
  try {
    const res = await fetch("/api/debate/control", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: c.sessionId, token: c.token, memberId, on }),
    });
    // 404: the debate just finished; the switch still applies to the next one.
    if (res.ok || res.status === 404) return null;
    const j = await res.json().catch(() => ({}));
    return (j as { error?: string }).error ?? `Switch failed (${res.status})`;
  } catch (err) {
    return err instanceof Error ? err.message : "Network error";
  }
}

function uid() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Starts a debate on the server and folds the SSE stream into SessionState.
 * Events are batched per animation frame so seven parallel streams stay smooth.
 */
export function useDebate(onFinished: (s: SessionState) => void) {
  const [session, setSession] = useState<SessionState | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  /** Control channel for the running debate. Kept out of SessionState so it is never saved. */
  const controlRef = useRef<{ sessionId: string; token: string } | null>(null);
  /** Flips made after Convene but before the server sent its control token. */
  const pendingRef = useRef<Map<string, boolean>>(new Map());
  const runningRef = useRef(false);
  const queue = useRef<DebateEvent[]>([]);
  const frame = useRef<number | null>(null);
  const finishedRef = useRef(onFinished);
  finishedRef.current = onFinished;

  const flush = useCallback(() => {
    frame.current = null;
    const batch = queue.current;
    queue.current = [];
    if (batch.length) setSession((s) => (s ? batch.reduce(applyEvent, s) : s));
  }, []);

  const enqueue = useCallback(
    (e: DebateEvent) => {
      queue.current.push(e);
      if (frame.current === null) frame.current = requestAnimationFrame(flush);
    },
    [flush],
  );

  const start = useCallback(
    async (question: string, rounds: number, off: string[] = []) => {
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      controlRef.current = null;
      pendingRef.current.clear();
      runningRef.current = true;
      queue.current = [];
      const initial = newSession(uid(), question, rounds);
      setSession(initial);
      let ended = false;
      try {
        const res = await fetch("/api/debate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question, rounds, off }),
          signal: ac.signal,
        });
        if (!res.ok || !res.body) {
          const msg = await res.json().then((j) => j.error).catch(() => res.statusText);
          enqueue({ type: "fatal", error: msg || `Request failed (${res.status})` });
          ended = true;
          return;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          const parsed = parseSSE(buf + decoder.decode(value, { stream: true }));
          buf = parsed.rest;
          for (const e of parsed.events) {
            if (e.type === "done" || e.type === "fatal" || e.type === "halted") ended = true;
            if (e.type === "session") {
              if (e.sessionId && e.controlToken) {
                const c = { sessionId: e.sessionId, token: e.controlToken };
                controlRef.current = c;
                for (const [memberId, on] of pendingRef.current) void postSwitch(c, memberId, on);
                pendingRef.current.clear();
              }
              const { controlToken: _secret, ...safe } = e;
              void _secret;
              enqueue(safe);
              continue;
            }
            enqueue(e);
          }
        }
        if (!ended) {
          enqueue({ type: "fatal", error: "The connection closed before the board finished." });
          ended = true;
        }
      } catch (err) {
        if (!ended) {
          enqueue({
            type: "fatal",
            error: ac.signal.aborted ? "Session cancelled" : err instanceof Error ? err.message : "Network error",
          });
          ended = true;
        }
      } finally {
        if (abortRef.current === ac) {
          controlRef.current = null;
          runningRef.current = false;
        }
        // Let the last frame flush, then report the final state.
        requestAnimationFrame(() => {
          flush();
          setSession((s) => {
            if (s && s.id === initial.id && abortRef.current === ac) {
              queueMicrotask(() => finishedRef.current(s));
            }
            return s;
          });
        });
      }
    },
    [enqueue, flush],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  /**
   * Flip a member's switch in the running debate. Resolves to an error message,
   * or null on success (also when no debate is running: nothing to tell the server).
   */
  const setMemberOn = useCallback(async (memberId: string, on: boolean): Promise<string | null> => {
    const c = controlRef.current;
    if (!c) {
      if (runningRef.current) pendingRef.current.set(memberId, on);
      return null;
    }
    return postSwitch(c, memberId, on);
  }, []);

  const show = useCallback((s: SessionState | null) => {
    abortRef.current?.abort();
    abortRef.current = null;
    controlRef.current = null;
    runningRef.current = false;
    pendingRef.current.clear();
    queue.current = [];
    setSession(s);
  }, []);

  useEffect(() => () => abortRef.current?.abort(), []);

  return { session, start, stop, show, setMemberOn };
}
