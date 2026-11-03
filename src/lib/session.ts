import type { ChairInfo, DebateEvent, MemberInfo, SwitchStage } from "./debate/events";
import type { Citation, Usage } from "./providers/types";

export type PanelStatus = "waiting" | "thinking" | "streaming" | "done" | "error" | "no-key" | "skipped" | "off";

/** One provider call and the tokens it used. Saved with the session for the usage dashboard. */
export interface UsageEntry {
  memberId: string;
  /** Round number, or "verdict". */
  stage: number | "verdict";
  inputTokens?: number;
  outputTokens?: number;
  /** False when the provider sent no usage: shown as "No usage data", never as zero. */
  reported: boolean;
  /** Estimated by the app (call cut short by a switch off), not reported by the provider. */
  estimated?: boolean;
  outcome: "done" | "error" | "off";
  at: number;
}

export interface SwitchRecord {
  memberId: string;
  on: boolean;
  at: number;
  /** Round in progress when flipped (0 before the debate started). */
  round: number;
  stage: SwitchStage;
}

export interface RoundAnswer {
  status: PanelStatus;
  text: string;
  error?: string;
  usage?: Usage;
  citations?: Citation[];
  ms?: number;
}

export interface VerdictState {
  status: "waiting" | "streaming" | "done" | "error";
  chair?: ChairInfo;
  text: string;
  usage?: Usage;
  error?: string;
  /** Earlier chairs that failed, for transparency. */
  failures: { memberId: string | null; error: string; usage?: Usage; switchedOff?: boolean }[];
}

export interface SessionState {
  id: string;
  createdAt: number;
  question: string;
  rounds: number;
  mock: boolean;
  members: MemberInfo[];
  currentRound: number;
  phase: "connecting" | "debating" | "verdict" | "done" | "error" | "cancelled" | "halted";
  answers: Record<string, Record<number, RoundAnswer>>;
  verdict: VerdictState;
  error?: string;
  /** Members switched off right now (in this debate). Missing on sessions saved before switches existed. */
  off?: string[];
  /** Every switch flip during this debate, including members off from the start. */
  switchLog?: SwitchRecord[];
  /** Token usage per call. Missing on old sessions; see usageEntries(). */
  usage?: UsageEntry[];
  /** Rounds that were skipped on purpose, with the reason. */
  skippedRounds?: { round: number; reason: string }[];
}

export function newSession(id: string, question: string, rounds: number): SessionState {
  return {
    id,
    createdAt: Date.now(),
    question,
    rounds,
    mock: false,
    members: [],
    currentRound: 0,
    phase: "connecting",
    answers: {},
    verdict: { status: "waiting", text: "", failures: [] },
    off: [],
    switchLog: [],
    usage: [],
    skippedRounds: [],
  };
}

function hasNumbers(u?: Usage) {
  return !!u && (typeof u.inputTokens === "number" || typeof u.outputTokens === "number");
}

function logUsage(s: SessionState, memberId: string, stage: number | "verdict", usage: Usage | undefined, outcome: UsageEntry["outcome"]): SessionState {
  const entry: UsageEntry = hasNumbers(usage)
    ? {
        memberId,
        stage,
        inputTokens: usage!.inputTokens,
        outputTokens: usage!.outputTokens,
        reported: true,
        estimated: usage!.estimated || undefined,
        outcome,
        at: Date.now(),
      }
    : { memberId, stage, reported: false, outcome, at: Date.now() };
  return { ...s, usage: [...(s.usage ?? []), entry] };
}

function setAnswer(s: SessionState, memberId: string, round: number, patch: (a: RoundAnswer) => RoundAnswer): SessionState {
  const byRound = s.answers[memberId] ?? {};
  const prev = byRound[round] ?? { status: "waiting", text: "" };
  return { ...s, answers: { ...s.answers, [memberId]: { ...byRound, [round]: patch(prev) } } };
}

export function applyEvent(s: SessionState, e: DebateEvent): SessionState {
  switch (e.type) {
    case "session": {
      const off = e.off ?? [];
      return {
        ...s,
        question: e.question,
        rounds: e.rounds,
        mock: e.mock,
        members: e.members,
        phase: "debating",
        off,
        switchLog: off.map((memberId) => ({ memberId, on: false, at: s.createdAt, round: 0, stage: "before" as const })),
      };
    }
    case "round":
      return { ...s, currentRound: e.round, phase: "debating" };
    case "round_skipped":
      return { ...s, skippedRounds: [...(s.skippedRounds ?? []), { round: e.round, reason: e.reason }] };
    case "member_switch": {
      const off = new Set(s.off ?? []);
      if (e.on) off.delete(e.memberId);
      else off.add(e.memberId);
      const rec: SwitchRecord = { memberId: e.memberId, on: e.on, at: e.at, round: e.round, stage: e.stage };
      return { ...s, off: [...off], switchLog: [...(s.switchLog ?? []), rec] };
    }
    case "member_cancelled":
      return logUsage(
        setAnswer(s, e.memberId, e.round, (a) => ({ ...a, status: "off", text: e.partial ?? a.text, usage: e.usage, ms: e.ms })),
        e.memberId,
        e.round,
        e.usage,
        "off",
      );
    case "halted":
      return { ...s, phase: "halted", error: e.reason };
    case "member_status":
      return setAnswer(s, e.memberId, e.round, (a) => ({ ...a, status: "thinking" }));
    case "token":
      return setAnswer(s, e.memberId, e.round, (a) => ({ ...a, status: "streaming", text: a.text + e.delta }));
    case "member_done":
      return logUsage(
        setAnswer(s, e.memberId, e.round, (a) => ({
          ...a,
          status: "done",
          text: e.text,
          usage: e.usage,
          citations: e.citations,
          ms: e.ms,
        })),
        e.memberId,
        e.round,
        e.usage,
        "done",
      );
    case "member_error":
      return logUsage(
        setAnswer(s, e.memberId, e.round, (a) => ({ ...a, status: "error", error: e.error, text: e.partial ?? a.text })),
        e.memberId,
        e.round,
        undefined,
        "error",
      );
    case "verdict_start":
      return { ...s, phase: "verdict", verdict: { ...s.verdict, status: "streaming", chair: e.chair, text: "", error: undefined } };
    case "verdict_token":
      return { ...s, verdict: { ...s.verdict, status: "streaming", text: s.verdict.text + e.delta } };
    case "verdict_done":
      return logUsage({ ...s, verdict: { ...s.verdict, status: "done", text: e.text, usage: e.usage } }, e.memberId, "verdict", e.usage, "done");
    case "verdict_error": {
      const next: SessionState = {
        ...s,
        verdict: {
          ...s.verdict,
          status: "error",
          error: e.error,
          failures: [...s.verdict.failures, { memberId: e.memberId, error: e.error, usage: e.usage, switchedOff: e.switchedOff }],
        },
      };
      return e.memberId ? logUsage(next, e.memberId, "verdict", e.usage, e.switchedOff ? "off" : "error") : next;
    }
    case "done":
      return { ...s, phase: "done" };
    case "fatal":
      return { ...s, phase: e.error === "Session cancelled" ? "cancelled" : "error", error: e.error };
  }
}

export function isFinished(s: SessionState) {
  return s.phase === "done" || s.phase === "error" || s.phase === "cancelled" || s.phase === "halted";
}

export function isOff(s: SessionState, memberId: string) {
  return (s.off ?? []).includes(memberId);
}

/** True if the member was switched off at some point in this session. */
export function wasSwitchedOff(s: SessionState, memberId: string) {
  return (s.switchLog ?? []).some((r) => r.memberId === memberId && !r.on);
}

/** Status shown on a panel for a given round. */
export function panelStatus(s: SessionState, m: MemberInfo, round: number): PanelStatus {
  if (m.missing) return "no-key";
  const a = s.answers[m.id]?.[round];
  if (a) return a.status;
  if (isOff(s, m.id)) return "off";
  // Rounds that never ran (session finished, round skipped, or member was off).
  if (isFinished(s) || round < s.currentRound) return wasSwitchedOff(s, m.id) ? "off" : "skipped";
  return "waiting";
}

/**
 * Usage entries for a session. Sessions saved before the usage log existed
 * are rebuilt from their per round answers and the verdict.
 */
export function usageEntries(s: SessionState): UsageEntry[] {
  if (s.usage) return s.usage;
  const out: UsageEntry[] = [];
  for (const [memberId, byRound] of Object.entries(s.answers ?? {})) {
    for (const [round, a] of Object.entries(byRound)) {
      if (a.status !== "done" && a.status !== "error") continue;
      const u = a.usage;
      out.push(
        hasNumbers(u)
          ? { memberId, stage: Number(round), inputTokens: u!.inputTokens, outputTokens: u!.outputTokens, reported: true, outcome: a.status, at: s.createdAt }
          : { memberId, stage: Number(round), reported: false, outcome: a.status, at: s.createdAt },
      );
    }
  }
  const v = s.verdict;
  if (v?.chair && v.status === "done") {
    out.push(
      hasNumbers(v.usage)
        ? { memberId: v.chair.memberId, stage: "verdict", inputTokens: v.usage!.inputTokens, outputTokens: v.usage!.outputTokens, reported: true, outcome: "done", at: s.createdAt }
        : { memberId: v.chair.memberId, stage: "verdict", reported: false, outcome: "done", at: s.createdAt },
    );
  }
  return out;
}

/** Sum of reported (and estimated) tokens for one member. Undefined when nothing was reported. */
export function totalUsage(s: SessionState, memberId: string): (Usage & { missing: number }) | undefined {
  let input = 0;
  let output = 0;
  let any = false;
  let estimated = false;
  let missing = 0;
  for (const e of usageEntries(s)) {
    if (e.memberId !== memberId) continue;
    if (!e.reported) {
      missing++;
      continue;
    }
    any = true;
    estimated ||= !!e.estimated;
    input += e.inputTokens ?? 0;
    output += e.outputTokens ?? 0;
  }
  return any ? { inputTokens: input, outputTokens: output, estimated: estimated || undefined, missing } : undefined;
}

/** Parse a chunk of SSE text. Returns complete events and the unconsumed remainder. */
export function parseSSE(buffer: string): { events: DebateEvent[]; rest: string } {
  const events: DebateEvent[] = [];
  const blocks = buffer.split(/\r?\n\r?\n/);
  const rest = blocks.pop() ?? "";
  for (const block of blocks) {
    const data = block
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).replace(/^ /, ""))
      .join("\n");
    if (!data) continue;
    try {
      events.push(JSON.parse(data) as DebateEvent);
    } catch {
      // ignore malformed block
    }
  }
  return { events, rest };
}
