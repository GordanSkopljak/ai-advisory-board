import { describe, expect, it } from "vitest";
import { MEMBERS } from "@config/board";
import { runDebate, describeError } from "@/lib/debate/orchestrator";
import type { DebateEvent } from "@/lib/debate/events";
import type { Seat } from "@/lib/providers/registry";
import { buildSeats } from "@/lib/providers/registry";
import { createMockAdapter } from "@/lib/providers/mock";
import type { ProviderAdapter, StreamRequest } from "@/lib/providers/types";

type Behaviour = "ok" | "fail" | "hang" | "empty";

interface Call {
  memberId: string;
  kind: "round1" | "critique" | "verdict";
  start: number;
  end?: number;
}

function fakeAdapter(memberId: string, calls: Call[], behaviour: Behaviour | ((kind: Call["kind"]) => Behaviour) = "ok", delay = 20): ProviderAdapter {
  return {
    memberId,
    model: `fake-${memberId}`,
    async stream(req: StreamRequest) {
      const prompt = req.messages[0].content;
      const kind: Call["kind"] = /final verdict/i.test(req.system) ? "verdict" : /critique and revise/i.test(prompt) ? "critique" : "round1";
      const call: Call = { memberId, kind, start: performance.now() };
      calls.push(call);
      const b = typeof behaviour === "function" ? behaviour(kind) : behaviour;
      if (b === "hang") {
        await new Promise((_, reject) => req.signal.addEventListener("abort", () => reject(new Error("aborted"))));
      }
      await new Promise((r) => setTimeout(r, delay));
      if (b === "fail") {
        call.end = performance.now();
        throw Object.assign(new Error("Too many requests"), { status: 429 });
      }
      const text = b === "empty" ? "" : `${memberId} ${kind} answer`;
      for (const w of text.split(" ")) req.onToken(w + " ");
      call.end = performance.now();
      return { text, usage: { inputTokens: 10, outputTokens: 5 } };
    },
  };
}

function seats(calls: Call[], overrides: Record<string, Behaviour | "nokey" | ((k: Call["kind"]) => Behaviour)> = {}): Seat[] {
  return MEMBERS.map((member) => {
    const o = overrides[member.id];
    if (o === "nokey") return { member, adapter: null, model: null, missing: "key" as const };
    return { member, adapter: fakeAdapter(member.id, calls, o ?? "ok"), model: `fake-${member.id}` };
  });
}

async function run(s: Seat[], extra: Partial<Parameters<typeof runDebate>[0]> = {}) {
  const events: DebateEvent[] = [];
  const outcome = await runDebate({
    question: "Should I quit my job to start a company?",
    seats: s,
    rounds: 2,
    timeoutMs: 2000,
    maxTokens: 500,
    emit: (e) => events.push(e),
    ...extra,
  });
  return { events, outcome };
}

describe("debate orchestrator", () => {
  it("runs rounds in order: all round 1, then all round 2, then the verdict", async () => {
    const calls: Call[] = [];
    const { events, outcome } = await run(seats(calls));
    const r1 = calls.filter((c) => c.kind === "round1");
    const r2 = calls.filter((c) => c.kind === "critique");
    const v = calls.filter((c) => c.kind === "verdict");
    expect(r1).toHaveLength(7);
    expect(r2).toHaveLength(7);
    expect(v).toHaveLength(1);
    const lastR1End = Math.max(...r1.map((c) => c.end!));
    const firstR2Start = Math.min(...r2.map((c) => c.start));
    expect(firstR2Start).toBeGreaterThanOrEqual(lastR1End);
    expect(v[0].start).toBeGreaterThanOrEqual(Math.max(...r2.map((c) => c.end!)));

    const types = events.map((e) => e.type);
    expect(types[0]).toBe("session");
    expect(types.indexOf("round")).toBeLessThan(types.indexOf("verdict_start"));
    expect(types.at(-1)).toBe("done");
    expect(events.filter((e) => e.type === "round").map((e) => (e as { round: number }).round)).toEqual([1, 2]);
    expect(outcome.verdict?.memberId).toBe("claude");
    expect(outcome.verdict?.fallback).toBe(false);
  });

  it("runs every member of a round in parallel", async () => {
    const calls: Call[] = [];
    const s = MEMBERS.map((member) => ({ member, adapter: fakeAdapter(member.id, calls, "ok", 100), model: "m" }));
    const t0 = performance.now();
    await run(s, { rounds: 1 });
    const r1 = calls.filter((c) => c.kind === "round1");
    // Every call starts before the first one finishes.
    const firstEnd = Math.min(...r1.map((c) => c.end!));
    expect(r1.every((c) => c.start < firstEnd)).toBe(true);
    // 7 x 100ms sequential would be 700ms+; parallel round + verdict is ~200ms.
    expect(performance.now() - t0).toBeLessThan(600);
  });

  it("streams tokens tagged with member and round", async () => {
    const { events } = await run(seats([]), { rounds: 1 });
    const tokens = events.filter((e) => e.type === "token") as Extract<DebateEvent, { type: "token" }>[];
    expect(new Set(tokens.map((t) => t.memberId)).size).toBe(7);
    expect(tokens.every((t) => t.round === 1)).toBe(true);
    expect(events.some((e) => e.type === "verdict_token")).toBe(true);
  });

  it("isolates a failing member: error in its own panel, session continues", async () => {
    const calls: Call[] = [];
    const { events, outcome } = await run(seats(calls, { grok: "fail" }));
    const errors = events.filter((e) => e.type === "member_error") as Extract<DebateEvent, { type: "member_error" }>[];
    expect(errors.map((e) => [e.memberId, e.round])).toEqual([
      ["grok", 1],
      ["grok", 2],
    ]);
    expect(errors[0].error).toMatch(/Rate limited/);
    const done = events.filter((e) => e.type === "member_done");
    expect(done).toHaveLength(12);
    // Round 2 prompts only contain successful round 1 answers.
    expect(outcome.verdict).not.toBeNull();
    expect(events.at(-1)?.type).toBe("done");
  });

  it("times out a hanging member without blocking the others", async () => {
    const { events, outcome } = await run(seats([], { kimi: "hang" }), { timeoutMs: 150, rounds: 1 });
    const err = events.find((e) => e.type === "member_error") as Extract<DebateEvent, { type: "member_error" }>;
    expect(err.memberId).toBe("kimi");
    expect(err.error).toMatch(/Timed out/);
    expect(outcome.verdict?.memberId).toBe("claude");
  });

  it("treats an empty answer as an error", async () => {
    const { events } = await run(seats([], { gemini: "empty" }), { rounds: 1 });
    expect(events.some((e) => e.type === "member_error" && e.memberId === "gemini")).toBe(true);
  });

  it("skips members with no key and marks them in the session event", async () => {
    const calls: Call[] = [];
    const { events } = await run(seats(calls, { deepseek: "nokey", perplexity: "nokey" }));
    const session = events[0] as Extract<DebateEvent, { type: "session" }>;
    expect(session.members.filter((m) => m.missing).map((m) => m.id)).toEqual(["deepseek", "perplexity"]);
    expect(calls.some((c) => c.memberId === "deepseek" || c.memberId === "perplexity")).toBe(false);
    expect(calls.filter((c) => c.kind === "round1")).toHaveLength(5);
  });

  it("falls back to another member for the verdict when Claude has no key", async () => {
    const { events, outcome } = await run(seats([], { claude: "nokey" }));
    const start = events.find((e) => e.type === "verdict_start") as Extract<DebateEvent, { type: "verdict_start" }>;
    expect(start.chair.fallback).toBe(true);
    expect(start.chair.memberId).toBe("openai");
    expect(start.chair.reason).toMatch(/no API key/);
    expect(outcome.verdict).toMatchObject({ memberId: "openai", fallback: true });
  });

  it("falls back when Claude fails while writing the verdict", async () => {
    const { events, outcome } = await run(seats([], { claude: (k) => (k === "verdict" ? "fail" : "ok") }));
    const starts = events.filter((e) => e.type === "verdict_start") as Extract<DebateEvent, { type: "verdict_start" }>[];
    expect(starts.map((s) => s.chair.memberId)).toEqual(["claude", "openai"]);
    expect(events.some((e) => e.type === "verdict_error" && e.memberId === "claude")).toBe(true);
    expect(outcome.verdict?.memberId).toBe("openai");
  });

  it("prefers a member that succeeded in the last round as fallback chair", async () => {
    const { outcome } = await run(seats([], { claude: "nokey", openai: (k) => (k === "verdict" ? "ok" : "fail") }));
    expect(outcome.verdict?.memberId).toBe("gemini");
  });

  it("reports a verdict error when nobody answered", async () => {
    const all = Object.fromEntries(MEMBERS.map((m) => [m.id, "fail" as const]));
    const { events, outcome } = await run(seats([], all));
    expect(outcome.verdict).toBeNull();
    expect(events.some((e) => e.type === "verdict_error" && e.memberId === null)).toBe(true);
    // Round 2 is skipped because round 1 produced nothing.
    expect(events.filter((e) => e.type === "round")).toHaveLength(1);
    expect(events.at(-1)?.type).toBe("done");
  });

  it("works when only one member is configured", async () => {
    const only = Object.fromEntries(MEMBERS.filter((m) => m.id !== "gemini").map((m) => [m.id, "nokey" as const]));
    const { outcome } = await run(seats([], only));
    expect(outcome.verdict?.memberId).toBe("gemini");
  });

  it("respects the number of rounds and clamps it to 1..3", async () => {
    for (const [asked, expected] of [[1, 1], [3, 3], [9, 3], [0, 2]] as const) {
      const { events } = await run(seats([]), { rounds: asked });
      expect(events.filter((e) => e.type === "round")).toHaveLength(expected);
    }
  });

  it("stops cleanly when the client aborts", async () => {
    const ac = new AbortController();
    const p = run(seats([], { claude: "hang", gemini: "hang" }), { signal: ac.signal, timeoutMs: 5000 });
    setTimeout(() => ac.abort(), 50);
    const { events, outcome } = await p;
    expect(events.at(-1)?.type).toBe("fatal");
    expect(outcome.verdict).toBeNull();
  });
});

describe("registry and mock mode", () => {
  it("marks members without keys as missing and builds adapters for the rest", () => {
    const s = buildSeats({ ANTHROPIC_API_KEY: "k", ANTHROPIC_MODEL: "m", XAI_API_KEY: "k" });
    expect(s.find((x) => x.member.id === "claude")?.adapter).not.toBeNull();
    expect(s.find((x) => x.member.id === "grok")?.missing).toBe("model");
    expect(s.find((x) => x.member.id === "gemini")?.missing).toBe("key");
  });

  it("gives every seat a mock adapter in mock mode, with zero keys", () => {
    const s = buildSeats({ MOCK_MODE: "true" });
    expect(s.every((x) => x.adapter)).toBe(true);
  });

  it("can simulate missing keys in mock mode", () => {
    const s = buildSeats({ MOCK_MODE: "true", MOCK_MISSING_MEMBERS: "claude, DeepSeek" });
    expect(s.filter((x) => !x.adapter).map((x) => x.member.id)).toEqual(["claude", "deepseek"]);
  });

  it("runs a full session end to end with mock adapters", async () => {
    const s = MEMBERS.map((member) => ({
      member,
      adapter: createMockAdapter(member.id, { speed: 0, fail: member.id === "kimi" }),
      model: "mock",
    }));
    const { events, outcome } = await run(s, { mock: true });
    expect(outcome.verdict?.text).toMatch(/## Recommendation/);
    expect(outcome.verdict?.text).toMatch(/## Confidence/);
    const p = events.find((e) => e.type === "member_done" && e.memberId === "perplexity") as Extract<DebateEvent, { type: "member_done" }>;
    expect(p.citations?.length).toBeGreaterThan(0);
    expect(events.filter((e) => e.type === "member_error").map((e) => (e as { memberId: string }).memberId)).toEqual(["kimi", "kimi"]);
  });

  it("never leaks secrets in error messages", () => {
    const msg = describeError(Object.assign(new Error("Incorrect API key provided: sk-abc123456789XYZ"), { status: 401 }), 1000);
    expect(msg).toMatch(/Invalid API key/);
    expect(msg).not.toMatch(/abc123456789/);
  });
});
