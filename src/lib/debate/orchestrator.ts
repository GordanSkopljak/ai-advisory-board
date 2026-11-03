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
import type { ProviderAdapter, StreamResult, Usage } from "../providers/types";
import type { DebateEvent, MemberInfo } from "./events";
import { SwitchedOffError, Switchboard } from "./switchboard";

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
  /** Member on-off switches. Members off at the start never take part. */
  switchboard?: Switchboard;
  /** Echoed in the session event so the browser can use the control endpoint. */
  sessionId?: string;
  controlToken?: string;
}

export interface DebateOutcome {
  rounds: { round: number; answers: Record<string, { text?: string; error?: string; cancelled?: boolean }> }[];
  verdict: { memberId: string; text: string; fallback: boolean } | null;
  halted?: string;
}

export const ALL_OFF_MESSAGE = "Every board member is switched off, so the debate stopped. Switch at least one member on and ask again.";
export const SINGLE_MEMBER_SKIP = "Only one member is active, so there is no one to critique.";

/**
 * Runs the full board session:
 *   Round 1: every switched on seat answers independently, all in parallel.
 *   Round 2..N: every switched on seat sees the previous round and critiques/revises, in parallel.
 *   Verdict: the Head of the Board (or a fallback seat) synthesises the debate.
 * A failing seat only ever produces a member_error event; it never stops the session.
 * A seat switched off mid call is aborted at once (member_cancelled); one switched
 * back on rejoins from the next round.
 */
export async function runDebate(opts: DebateOptions): Promise<DebateOutcome> {
  const { question, seats, emit, timeoutMs } = opts;
  const rounds = Math.min(3, Math.max(1, Math.trunc(opts.rounds) || 2));
  const parent = opts.signal ?? new AbortController().signal;
  const board = opts.switchboard ?? new Switchboard();
  const configured = seats.filter((s) => s.adapter);
  const nameOf = (id: string) => seats.find((s) => s.member.id === id)?.member.name ?? id;

  emit({
    type: "session",
    question,
    rounds,
    mock: !!opts.mock,
    sessionId: opts.sessionId,
    controlToken: opts.controlToken,
    off: seats.map((s) => s.member.id).filter((id) => !board.isOn(id)),
    members: seats.map(
      (s): MemberInfo => ({
        id: s.member.id,
        name: s.member.name,
        vendor: s.member.vendor,
        color: s.member.color,
        model: s.model,
        isHead: s.member.id === HEAD_MEMBER_ID,
        provider: s.member.provider,
        missing: s.adapter ? undefined : (s.missing ?? "key"),
      }),
    ),
  });

  let currentRound = 0;
  let stage: "round" | "verdict" = "round";
  const unsubscribe = board.subscribe((memberId, on) =>
    emit({ type: "member_switch", memberId, on, at: Date.now(), round: currentRound, stage }),
  );
  try {
    return await debate();
  } finally {
    unsubscribe();
  }

  async function debate(): Promise<DebateOutcome> {
    const outcome: DebateOutcome = { rounds: [], verdict: null };
    const completed: { round: number; answers: { name: string; text: string }[] }[] = [];
    const halt = (reason: string) => {
      outcome.halted = reason;
      emit({ type: "halted", reason });
      return outcome;
    };

    for (let round = 1; round <= rounds; round++) {
      if (parent.aborted) break;
      const participants = configured.filter((s) => board.isOn(s.member.id));
      if (participants.length === 0) return halt(ALL_OFF_MESSAGE);
      const previous = completed[completed.length - 1];
      // No usable answers from the previous round: further critique rounds make no sense.
      if (round > 1 && (!previous || previous.answers.length === 0)) break;
      if (round > 1 && participants.length < 2) {
        for (let r = round; r <= rounds; r++) emit({ type: "round_skipped", round: r, reason: SINGLE_MEMBER_SKIP });
        break;
      }

      currentRound = round;
      emit({ type: "round", round });
      const record: DebateOutcome["rounds"][number] = { round, answers: {} };
      outcome.rounds.push(record);

      const results = await Promise.all(
        participants.map(async (seat) => {
          const id = seat.member.id;
          const prompt =
            round === 1 ? round1Prompt(question) : critiquePrompt(question, round, seat.member.name, previous!.answers);
          const system = memberSystemPrompt(seat.member, participants.length);
          emit({ type: "member_status", memberId: id, round, status: "thinking" });
          const started = Date.now();
          let partial = "";
          try {
            const res = await callWithTimeout(seat.adapter!, parent, timeoutMs, board, id, {
              system,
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
            if (err instanceof SwitchedOffError) {
              // Partial text stays visible in the panel but never reaches later rounds or the verdict.
              emit({
                type: "member_cancelled",
                memberId: id,
                round,
                partial: partial || undefined,
                usage: estimateUsage(system + prompt, partial),
                ms: Date.now() - started,
              });
              record.answers[id] = { cancelled: true };
              return null;
            }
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
    stage = "verdict";
    const transcript = completed.filter((r) => r.answers.length > 0);
    if (transcript.length === 0) {
      if (!configured.some((s) => board.isOn(s.member.id))) return halt(ALL_OFF_MESSAGE);
      emit({ type: "verdict_error", memberId: null, error: "No board member produced an answer, so there is nothing to synthesise." });
      emit({ type: "done" });
      return outcome;
    }

    const lastRound = outcome.rounds[outcome.rounds.length - 1];
    const candidates = verdictCandidates(configured, lastRound);
    const head = seats.find((s) => s.member.id === HEAD_MEMBER_ID);
    const headName = head?.member.name ?? "Claude";
    let reason: string | undefined;
    if (!head?.adapter) reason = `${headName} has no API key configured`;
    else if (!board.isOn(HEAD_MEMBER_ID)) reason = `${headName} is switched off`;
    let attempted = 0;

    for (const seat of candidates) {
      if (parent.aborted) break;
      const id = seat.member.id;
      // Checked per attempt: a member can be switched off while an earlier chair is writing.
      if (!board.isOn(id)) {
        if (id === HEAD_MEMBER_ID && !reason) reason = `${headName} is switched off`;
        continue;
      }
      attempted++;
      const fallback = id !== HEAD_MEMBER_ID;
      emit({
        type: "verdict_start",
        chair: { memberId: id, name: seat.member.name, fallback, reason: fallback ? reason : undefined },
      });
      const system = verdictSystemPrompt(seat.member.name, fallback);
      const prompt = verdictPrompt(question, transcript);
      let partial = "";
      try {
        const res = await callWithTimeout(seat.adapter!, parent, timeoutMs, board, id, {
          system,
          prompt,
          maxTokens: opts.maxTokens * 2,
          onToken: (delta) => {
            partial += delta;
            emit({ type: "verdict_token", delta });
          },
        });
        const text = (res.text || partial).trim();
        if (!text) throw new Error("Empty response from model");
        emit({ type: "verdict_done", memberId: id, text, usage: res.usage });
        outcome.verdict = { memberId: id, text, fallback };
        break;
      } catch (err) {
        if (err instanceof SwitchedOffError) {
          emit({
            type: "verdict_error",
            memberId: id,
            error: "Switched off while writing the verdict",
            usage: estimateUsage(system + prompt, partial),
            switchedOff: true,
          });
          reason = `${nameOf(id)} was switched off while writing the verdict`;
          continue;
        }
        const error = describeError(err, timeoutMs, parent);
        emit({ type: "verdict_error", memberId: id, error });
        reason = `${nameOf(id)} failed to write the verdict (${error})`;
      }
    }

    if (!outcome.verdict && !parent.aborted) {
      if (!configured.some((s) => board.isOn(s.member.id))) return halt(ALL_OFF_MESSAGE);
      if (attempted === 0) {
        emit({ type: "verdict_error", memberId: null, error: "No configured member is available to write the verdict." });
      }
    }
    emit(parent.aborted ? { type: "fatal", error: "Session cancelled" } : { type: "done" });
    return outcome;
  }
}

/** About 4 characters per token. Only used when the provider could not report usage. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function estimateUsage(prompt: string, output: string): Usage {
  return { inputTokens: estimateTokens(prompt), outputTokens: estimateTokens(output), estimated: true };
}

/** Head first, then the configured fallback order; seats without an answer in the last round go to the back. */
export function verdictCandidates(active: Seat[], lastRound?: DebateOutcome["rounds"][number]): Seat[] {
  const rank = (id: string) => {
    const i = VERDICT_FALLBACK_ORDER.indexOf(id);
    return i === -1 ? VERDICT_FALLBACK_ORDER.length : i;
  };
  const failed = (id: string) => (id === HEAD_MEMBER_ID || !lastRound ? 0 : lastRound.answers[id]?.text ? 0 : 1);
  return [...active].sort((a, b) => failed(a.member.id) - failed(b.member.id) || rank(a.member.id) - rank(b.member.id));
}

class TimeoutError extends Error {}

async function callWithTimeout(
  adapter: ProviderAdapter,
  parent: AbortSignal,
  timeoutMs: number,
  board: Switchboard,
  memberId: string,
  args: { system: string; prompt: string; maxTokens: number; onToken: (d: string) => void },
): Promise<StreamResult> {
  const controller = new AbortController();
  const onParentAbort = () => controller.abort(parent.reason);
  if (parent.aborted) controller.abort(parent.reason);
  else parent.addEventListener("abort", onParentAbort, { once: true });
  const untrack = board.track(memberId, controller);
  // Rejects as soon as the call is aborted for any reason (timeout, switch off,
  // client disconnect), guarding against SDKs that ignore the abort signal.
  const aborted = new Promise<never>((_, reject) => {
    const fail = () => reject(controller.signal.reason);
    if (controller.signal.aborted) fail();
    else controller.signal.addEventListener("abort", fail, { once: true });
  });
  aborted.catch(() => {});
  const timer = setTimeout(() => {
    controller.abort(new TimeoutError(`Timed out after ${Math.round(timeoutMs / 1000)}s`));
  }, timeoutMs);
  try {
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
      aborted,
    ]);
  } catch (err) {
    const reason = controller.signal.reason;
    if (reason instanceof SwitchedOffError || reason instanceof TimeoutError) throw reason;
    throw err;
  } finally {
    clearTimeout(timer);
    untrack();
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
