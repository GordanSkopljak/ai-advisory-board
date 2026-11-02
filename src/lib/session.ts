import type { ChairInfo, DebateEvent, MemberInfo } from "./debate/events";
import type { Citation, Usage } from "./providers/types";

export type PanelStatus = "waiting" | "thinking" | "streaming" | "done" | "error" | "no-key" | "skipped";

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
  failures: { memberId: string | null; error: string }[];
}

export interface SessionState {
  id: string;
  createdAt: number;
  question: string;
  rounds: number;
  mock: boolean;
  members: MemberInfo[];
  currentRound: number;
  phase: "connecting" | "debating" | "verdict" | "done" | "error" | "cancelled";
  answers: Record<string, Record<number, RoundAnswer>>;
  verdict: VerdictState;
  error?: string;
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
  };
}

function setAnswer(s: SessionState, memberId: string, round: number, patch: (a: RoundAnswer) => RoundAnswer): SessionState {
  const byRound = s.answers[memberId] ?? {};
  const prev = byRound[round] ?? { status: "waiting", text: "" };
  return { ...s, answers: { ...s.answers, [memberId]: { ...byRound, [round]: patch(prev) } } };
}

export function applyEvent(s: SessionState, e: DebateEvent): SessionState {
  switch (e.type) {
    case "session":
      return { ...s, question: e.question, rounds: e.rounds, mock: e.mock, members: e.members, phase: "debating" };
    case "round":
      return { ...s, currentRound: e.round, phase: "debating" };
    case "member_status":
      return setAnswer(s, e.memberId, e.round, (a) => ({ ...a, status: "thinking" }));
    case "token":
      return setAnswer(s, e.memberId, e.round, (a) => ({ ...a, status: "streaming", text: a.text + e.delta }));
    case "member_done":
      return setAnswer(s, e.memberId, e.round, (a) => ({
        ...a,
        status: "done",
        text: e.text,
        usage: e.usage,
        citations: e.citations,
        ms: e.ms,
      }));
    case "member_error":
      return setAnswer(s, e.memberId, e.round, (a) => ({ ...a, status: "error", error: e.error, text: e.partial ?? a.text }));
    case "verdict_start":
      return { ...s, phase: "verdict", verdict: { ...s.verdict, status: "streaming", chair: e.chair, text: "", error: undefined } };
    case "verdict_token":
      return { ...s, verdict: { ...s.verdict, status: "streaming", text: s.verdict.text + e.delta } };
    case "verdict_done":
      return { ...s, verdict: { ...s.verdict, status: "done", text: e.text, usage: e.usage } };
    case "verdict_error":
      return {
        ...s,
        verdict: {
          ...s.verdict,
          status: "error",
          error: e.error,
          failures: [...s.verdict.failures, { memberId: e.memberId, error: e.error }],
        },
      };
    case "done":
      return { ...s, phase: "done" };
    case "fatal":
      return { ...s, phase: e.error === "Session cancelled" ? "cancelled" : "error", error: e.error };
  }
}

/** Status shown on a panel for a given round. */
export function panelStatus(s: SessionState, m: MemberInfo, round: number): PanelStatus {
  if (m.missing) return "no-key";
  const a = s.answers[m.id]?.[round];
  if (a) return a.status;
  // Rounds that never ran (session finished or round skipped).
  if (s.phase === "done" || s.phase === "error" || s.phase === "cancelled" || round < s.currentRound) return "skipped";
  return "waiting";
}

export function totalUsage(s: SessionState, memberId: string): Usage | undefined {
  let input = 0;
  let output = 0;
  let any = false;
  for (const a of Object.values(s.answers[memberId] ?? {})) {
    if (a.usage) {
      any = true;
      input += a.usage.inputTokens ?? 0;
      output += a.usage.outputTokens ?? 0;
    }
  }
  if (s.verdict.chair?.memberId === memberId && s.verdict.usage) {
    any = true;
    input += s.verdict.usage.inputTokens ?? 0;
    output += s.verdict.usage.outputTokens ?? 0;
  }
  return any ? { inputTokens: input, outputTokens: output } : undefined;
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
