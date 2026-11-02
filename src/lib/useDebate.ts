"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DebateEvent } from "./debate/events";
import { applyEvent, newSession, parseSSE, type SessionState } from "./session";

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
    async (question: string, rounds: number) => {
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      queue.current = [];
      const initial = newSession(uid(), question, rounds);
      setSession(initial);
      let ended = false;
      try {
        const res = await fetch("/api/debate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question, rounds }),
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
            if (e.type === "done" || e.type === "fatal") ended = true;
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

  const show = useCallback((s: SessionState | null) => {
    abortRef.current?.abort();
    abortRef.current = null;
    queue.current = [];
    setSession(s);
  }, []);

  useEffect(() => () => abortRef.current?.abort(), []);

  return { session, start, stop, show };
}
