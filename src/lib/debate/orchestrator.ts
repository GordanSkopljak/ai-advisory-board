import {
  HEAD_MEMBER_ID,
  VERDICT_FALLBACK_ORDER,
  critiquePrompt,
  memberSystemPrompt,
  round1Prompt,
  verdictPrompt,
  verdictSystemPrompt,
} from "@config/board";
import type { Seat } from "../providers/registry";
import type { ProviderAdapter, StreamResult } from "../providers/types";
import type { DebateEvent, MemberInfo } from "./events";

export interface DebateOptions {
  question: string;
  seats: Seat[];
  rounds: number;
  timeoutMs: number;
  maxTokens: number;
  mock?: boolean;
  emit: (e: DebateEvent) => void;
  /** Aborts every in flight call, e.g. when the browser disconnects. */
  signal?: AbortSignal;
}

export interface DebateOutcome {
  rounds: { round: number; answers: Record<string, { text?: string; error?: string }> }[];
  verdict: { memberId: string; text: string; fallback: boolean } | null;
}

/**
 * Runs the full board session:
 *   Round 1: every seat answers independently, all in parallel.
 *   Round 2..N: every seat sees the previous round and critiques/revises, in parallel.
 *   Verdict: the Head of the Board (or a fallback seat) synthesises the debate.
 * A failing seat only ever produces a member_error event; it never stops the session.
 */
export async function runDebate(opts: DebateOptions): Promise<DebateOutcome> {
  const { question, seats, emit, timeoutMs } = opts;
  const rounds = Math.min(3, Math.max(1, Math.trunc(opts.rounds) || 2));
  const parent = opts.signal ?? new AbortController().signal;
  const active = seats.filter((s) => s.adapter);
  const nameOf = (id: string) => seats.find((s) => s.member.id === id)?.member.name ?? id;

  emit({
    type: "session",
    question,
    rounds,
    mock: !!opts.mock,
    members: seats.map(
      (s): MemberInfo => ({
        id: s.member.id,
        name: s.member.name,
        vendor: s.member.vendor,
        color: s.member.color,
        model: s.model,
        isHead: s.member.id === HEAD_MEMBER_ID,
        missing: s.adapter ? undefined : (s.missing ?? "key"),
      }),
    ),
  });

  const outcome: DebateOutcome = { rounds: [], verdict: null };
  const completed: { round: number; answers: { name: string; text: string }[] }[] = [];

  for (let round = 1; round <= rounds; round++) {
    if (parent.aborted) break;
    const previous = completed[completed.length - 1];
    // No usable answers from the previous round: further critique rounds make no sense.
    if (round > 1 && (!previous || previous.answers.length === 0)) break;

    emit({ type: "round", round });
    const record: DebateOutcome["rounds"][number] = { round, answers: {} };
    outcome.rounds.push(record);

    const results = await Promise.all(
      active.map(async (seat) => {
        const id = seat.member.id;
        const prompt =
          round === 1 ? round1Prompt(question) : critiquePrompt(question, round, seat.member.name, previous!.answers);
        emit({ type: "member_status", memberId: id, round, status: "thinking" });
        const started = Date.now();
        let partial = "";
        try {
          const res = await callWithTimeout(seat.adapter!, parent, timeoutMs, {
            system: memberSystemPrompt(seat.member, seats.length),
            prompt,
            maxTokens: opts.maxTokens,
            onToken: (delta) => {
              partial += delta;
              emit({ type: "token", memberId: id, round, delta });
            },
          });
          const text = (res.text || partial).trim();
          if (!text) throw new Error("Empty response from model");
          emit({
            type: "member_done",
            memberId: id,
            round,
            text,
            usage: res.usage,
            citations: res.citations,
            ms: Date.now() - started,
          });
          record.answers[id] = { text };
          return { name: seat.member.name, text };
        } catch (err) {
          const error = describeError(err, timeoutMs, parent);
          emit({ type: "member_error", memberId: id, round, error, partial: partial || undefined });
          record.answers[id] = { error };
          return null;
        }
      }),
    );
    completed.push({ round, answers: results.filter((r): r is { name: string; text: string } => r !== null) });
  }

  if (parent.aborted) {
    emit({ type: "fatal", error: "Session cancelled" });
    return outcome;
  }

  // ---------------- Verdict ----------------
  const debate = completed.filter((r) => r.answers.length > 0);
  if (debate.length === 0) {
    emit({ type: "verdict_error", memberId: null, error: "No board member produced an answer, so there is nothing to synthesise." });
    emit({ type: "done" });
    return outcome;
  }

  const lastRound = outcome.rounds[outcome.rounds.length - 1];
  const candidates = verdictCandidates(active, lastRound);
  const head = seats.find((s) => s.member.id === HEAD_MEMBER_ID);
  let reason: string | undefined;
  if (!head?.adapter) reason = `${head?.member.name ?? "Claude"} has no API key configured`;

  for (const seat of candidates) {
    if (parent.aborted) break;
    const fallback = seat.member.id !== HEAD_MEMBER_ID;
    emit({
      type: "verdict_start",
      chair: { memberId: seat.member.id, name: seat.member.name, fallback, reason: fallback ? reason : undefined },
    });
    let partial = "";
    try {
      const res = await callWithTimeout(seat.adapter!, parent, timeoutMs, {
        system: verdictSystemPrompt(seat.member.name, fallback),
        prompt: verdictPrompt(question, debate),
        maxTokens: opts.maxTokens * 2,
        onToken: (delta) => {
          partial += delta;
          emit({ type: "verdict_token", delta });
        },
      });
      const text = (res.text || partial).trim();
      if (!text) throw new Error("Empty response from model");
      emit({ type: "verdict_done", memberId: seat.member.id, text, usage: res.usage });
      outcome.verdict = { memberId: seat.member.id, text, fallback };
      break;
    } catch (err) {
      const error = describeError(err, timeoutMs, parent);
      emit({ type: "verdict_error", memberId: seat.member.id, error });
      reason = `${nameOf(seat.member.id)} failed to write the verdict (${error})`;
    }
  }

  if (!outcome.verdict && candidates.length === 0) {
    emit({ type: "verdict_error", memberId: null, error: "No configured member is available to write the verdict." });
  }
  emit(parent.aborted ? { type: "fatal", error: "Session cancelled" } : { type: "done" });
  return outcome;
}

/** Head first, then the configured fallback order; seats that failed the last round go to the back. */
export function verdictCandidates(active: Seat[], lastRound?: DebateOutcome["rounds"][number]): Seat[] {
  const rank = (id: string) => {
    const i = VERDICT_FALLBACK_ORDER.indexOf(id);
    return i === -1 ? VERDICT_FALLBACK_ORDER.length : i;
  };
  const failed = (id: string) => (id === HEAD_MEMBER_ID ? 0 : lastRound?.answers[id]?.error ? 1 : 0);
  return [...active].sort((a, b) => failed(a.member.id) - failed(b.member.id) || rank(a.member.id) - rank(b.member.id));
}

class TimeoutError extends Error {}

async function callWithTimeout(
  adapter: ProviderAdapter,
  parent: AbortSignal,
  timeoutMs: number,
  args: { system: string; prompt: string; maxTokens: number; onToken: (d: string) => void },
): Promise<StreamResult> {
  const controller = new AbortController();
  const onParentAbort = () => controller.abort(parent.reason);
  if (parent.aborted) controller.abort(parent.reason);
  else parent.addEventListener("abort", onParentAbort, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const e = new TimeoutError(`Timed out after ${Math.round(timeoutMs / 1000)}s`);
      controller.abort(e);
      reject(e);
    }, timeoutMs);
  });
  try {
    // Race guards against SDKs that ignore the abort signal.
    return await Promise.race([
      adapter.stream({
        system: args.system,
        messages: [{ role: "user", content: args.prompt }],
        maxTokens: args.maxTokens,
        signal: controller.signal,
        onToken: (d) => {
          if (!controller.signal.aborted) args.onToken(d);
        },
      }),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
    parent.removeEventListener("abort", onParentAbort);
  }
}

/** Turn any provider error into a short, key free message for the panel. */
export function describeError(err: unknown, timeoutMs: number, parent?: AbortSignal): string {
  if (err instanceof TimeoutError) return err.message;
  if (parent?.aborted) return "Cancelled";
  const e = err as { status?: number; code?: number | string; message?: string; name?: string };
  const status = typeof e?.status === "number" ? e.status : typeof e?.code === "number" ? e.code : undefined;
  const hints: Record<number, string> = {
    400: "Bad request (check the model name)",
    401: "Invalid API key",
    403: "Access denied for this key or model",
    404: "Model or endpoint not found",
    408: "Request timed out",
    429: "Rate limited or out of credits",
    500: "Provider server error",
    502: "Provider unavailable",
    503: "Provider overloaded",
    529: "Provider overloaded",
  };
  let msg = (e?.message ?? String(err)).replace(/\s+/g, " ").trim();
  // Never echo anything that looks like a secret.
  msg = msg.replace(/(sk|xai|pplx|AIza)[-_A-Za-z0-9]{8,}/g, "[redacted]");
  if (e?.name === "AbortError" && !status) msg = `Timed out after ${Math.round(timeoutMs / 1000)}s`;
  if (msg.length > 240) msg = msg.slice(0, 240) + "...";
  if (status && hints[status]) return `${hints[status]} (${status}): ${msg}`;
  return msg || "Unknown error";
}
