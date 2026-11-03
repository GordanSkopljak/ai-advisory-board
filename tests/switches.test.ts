import { describe, expect, it } from "vitest";
import { MEMBERS } from "@config/board";
import { controlDebate, registerDebate } from "@/lib/debate/control";
import type { DebateEvent } from "@/lib/debate/events";
import { ALL_OFF_MESSAGE, runDebate } from "@/lib/debate/orchestrator";
import { Switchboard } from "@/lib/debate/switchboard";
import type { Seat } from "@/lib/providers/registry";
import type { ProviderAdapter, StreamRequest } from "@/lib/providers/types";
import { applyEvent, newSession, panelStatus, totalUsage } from "@/lib/session";
import { sessionToMarkdown } from "@/lib/exportMarkdown";

interface Call {
  memberId: string;
  kind: "round1" | "critique" | "verdict";
  prompt: string;
  signal: AbortSignal;
}

const PARTIAL_MARK = "SECRET-PARTIAL-WORDS";

/**
 * Streams `words` tokens, one every `tick` ms. Slow members let a test flip a
 * switch while the call is running. Honours the abort signal like a real SDK.
 */
function adapter(memberId: string, calls: Call[], slow: Record<string, number>): ProviderAdapter {
  return {
    memberId,
    model: `fake-${memberId}`,
    async stream(req: StreamRequest) {
      const prompt = req.messages[0].content;
      const kind: Call["kind"] = /final verdict/i.test(req.system) ? "verdict" : /critique and revise/i.test(prompt) ? "critique" : "round1";
      calls.push({ memberId, kind, prompt, signal: req.signal });
      const words = slow[memberId] ?? 3;
      let text = "";
      for (let i = 0; i < words; i++) {
        await new Promise<void>((resolve, reject) => {
          const t = setTimeout(resolve, 5);
          req.signal.addEventListener("abort", () => {
            clearTimeout(t);
            reject(new Error("aborted by signal"));
          });
        });
        const w = `${PARTIAL_MARK}-${memberId} `;
        text += w;
        req.onToken(w);
      }
      // Fast members return a clean final answer without the marker.
      return { text: slow[memberId] ? text : `${memberId} ${kind} answer`, usage: { inputTokens: 100, outputTokens: 50 } };
    },
  };
}

function seats(calls: Call[], slow: Record<string, number> = {}, nokey: string[] = []): Seat[] {
  return MEMBERS.map((member) =>
    nokey.includes(member.id)
      ? { member, adapter: null, model: null, missing: "key" as const }
      : { member, adapter: adapter(member.id, calls, slow), model: `fake-${member.id}` },
  );
}

async function run(s: Seat[], board: Switchboard, rounds = 2) {
  const events: DebateEvent[] = [];
  const outcome = await runDebate({
    question: "Should we open a second office?",
    seats: s,
    rounds,
    timeoutMs: 5000,
    maxTokens: 500,
    emit: (e) => events.push(e),
    switchboard: board,
  });
  return { events, outcome };
}

function whenCalled(calls: Call[], memberId: string, kind: Call["kind"]) {
  return new Promise<Call>((resolve) => {
    const iv = setInterval(() => {
      const c = calls.find((x) => x.memberId === memberId && x.kind === kind);
      if (c) {
        clearInterval(iv);
        // Give the member time to stream a few words.
        setTimeout(() => resolve(c), 30);
      }
    }, 2);
  });
}

describe("member on-off switches", () => {
  it("switching a member off mid debate aborts its call and excludes it from later rounds and the verdict", async () => {
    const calls: Call[] = [];
    const board = new Switchboard();
    const p = run(seats(calls, { grok: 200 }), board);
    const grokCall = await whenCalled(calls, "grok", "round1");
    expect(grokCall.signal.aborted).toBe(false);
    board.set("grok", false);
    expect(grokCall.signal.aborted).toBe(true);
    const { events, outcome } = await p;

    const cancelled = events.find((e) => e.type === "member_cancelled") as Extract<DebateEvent, { type: "member_cancelled" }>;
    expect(cancelled).toMatchObject({ memberId: "grok", round: 1 });
    expect(cancelled.partial).toContain(PARTIAL_MARK);
    // Tokens spent before the switch still count, as an estimate.
    expect(cancelled.usage?.estimated).toBe(true);
    expect(cancelled.usage?.outputTokens).toBeGreaterThan(0);
    // No tokens streamed after the switch.
    const lastGrokToken = events.map((e, i) => (e.type === "token" && e.memberId === "grok" ? i : -1)).reduce((a, b) => Math.max(a, b));
    expect(lastGrokToken).toBeLessThan(events.indexOf(cancelled));

    expect(calls.filter((c) => c.memberId === "grok")).toHaveLength(1);
    const later = calls.filter((c) => c.kind !== "round1");
    expect(later.length).toBe(7); // 6 critiques + 1 verdict
    for (const c of later) expect(c.prompt).not.toContain(PARTIAL_MARK);
    expect(outcome.verdict?.memberId).toBe("claude");

    const sw = events.find((e) => e.type === "member_switch") as Extract<DebateEvent, { type: "member_switch" }>;
    expect(sw).toMatchObject({ memberId: "grok", on: false, round: 1, stage: "round" });
  });

  it("a member switched on during a round rejoins from the next round, not the current one", async () => {
    const calls: Call[] = [];
    const board = new Switchboard(["kimi"]);
    const p = run(seats(calls, { claude: 30 }), board, 3);
    await whenCalled(calls, "claude", "round1");
    board.set("kimi", true);
    const { events } = await p;
    const kimi = calls.filter((c) => c.memberId === "kimi").map((c) => c.kind);
    expect(kimi).toEqual(["critique", "critique"]);
    const session = events[0] as Extract<DebateEvent, { type: "session" }>;
    expect(session.off).toEqual(["kimi"]);
  });

  it("a member switched off before the debate never takes part", async () => {
    const calls: Call[] = [];
    const { events } = await run(seats(calls), new Switchboard(["deepseek", "perplexity"]));
    expect(calls.some((c) => c.memberId === "deepseek" || c.memberId === "perplexity")).toBe(false);
    expect(calls.filter((c) => c.kind === "round1")).toHaveLength(5);
    expect(events.at(-1)?.type).toBe("done");
  });

  it("Claude switched off before the debate: the verdict falls back and says why", async () => {
    const calls: Call[] = [];
    const { events, outcome } = await run(seats(calls), new Switchboard(["claude"]));
    expect(calls.some((c) => c.memberId === "claude")).toBe(false);
    const start = events.find((e) => e.type === "verdict_start") as Extract<DebateEvent, { type: "verdict_start" }>;
    expect(start.chair).toMatchObject({ memberId: "openai", fallback: true });
    expect(start.chair.reason).toMatch(/Claude is switched off/);
    expect(outcome.verdict).toMatchObject({ memberId: "openai", fallback: true });
  });

  it("Claude switched off while writing the verdict: the call is aborted and the next member takes over", async () => {
    const calls: Call[] = [];
    const board = new Switchboard();
    const s = seats(calls);
    // Make only Claude's verdict slow.
    const real = s[0].adapter!;
    s[0] = {
      ...s[0],
      adapter: {
        ...real,
        stream: (req) => (/final verdict/i.test(req.system) ? adapter("claude", calls, { claude: 200 }).stream(req) : real.stream(req)),
      },
    };
    const p = run(s, board);
    await whenCalled(calls, "claude", "verdict");
    board.set("claude", false);
    const { events, outcome } = await p;
    const err = events.find((e) => e.type === "verdict_error") as Extract<DebateEvent, { type: "verdict_error" }>;
    expect(err).toMatchObject({ memberId: "claude", switchedOff: true });
    const starts = events.filter((e) => e.type === "verdict_start") as Extract<DebateEvent, { type: "verdict_start" }>[];
    expect(starts.map((x) => x.chair.memberId)).toEqual(["claude", "openai"]);
    expect(starts[1].chair.reason).toMatch(/switched off/);
    expect(outcome.verdict?.memberId).toBe("openai");
  });

  it("every member switched off before the start stops the debate with a clear message", async () => {
    const calls: Call[] = [];
    const { events, outcome } = await run(seats(calls), new Switchboard(MEMBERS.map((m) => m.id)));
    expect(calls).toHaveLength(0);
    expect(outcome.halted).toBe(ALL_OFF_MESSAGE);
    expect(events.at(-1)).toEqual({ type: "halted", reason: ALL_OFF_MESSAGE });
  });

  it("every member switched off mid round stops the debate before the next round", async () => {
    const calls: Call[] = [];
    const board = new Switchboard();
    const slow = Object.fromEntries(MEMBERS.map((m) => [m.id, 200]));
    const p = run(seats(calls, slow), board);
    await whenCalled(calls, "claude", "round1");
    for (const m of MEMBERS) board.set(m.id, false);
    const { events, outcome } = await p;
    expect(calls.every((c) => c.kind === "round1" && c.signal.aborted)).toBe(true);
    expect(events.filter((e) => e.type === "member_cancelled")).toHaveLength(7);
    expect(outcome.verdict).toBeNull();
    expect(events.at(-1)?.type).toBe("halted");
  });

  it("with only one active member the critique rounds are skipped", async () => {
    const calls: Call[] = [];
    const others = MEMBERS.map((m) => m.id).filter((id) => id !== "gemini");
    const { events, outcome } = await run(seats(calls), new Switchboard(others), 3);
    expect(calls.map((c) => c.kind)).toEqual(["round1", "verdict"]);
    const skipped = events.filter((e) => e.type === "round_skipped") as Extract<DebateEvent, { type: "round_skipped" }>[];
    expect(skipped.map((e) => e.round)).toEqual([2, 3]);
    expect(outcome.verdict?.memberId).toBe("gemini");
  });

  it("the client session records switches, keeps the partial text and counts its tokens", async () => {
    const calls: Call[] = [];
    const board = new Switchboard(["kimi"]);
    const p = run(seats(calls, { grok: 200 }), board);
    await whenCalled(calls, "grok", "round1");
    board.set("grok", false);
    const { events } = await p;
    const s = events.reduce(applyEvent, newSession("x", "Q", 2));
    const grok = s.members.find((m) => m.id === "grok")!;
    expect(panelStatus(s, grok, 1)).toBe("off");
    expect(panelStatus(s, grok, 2)).toBe("off");
    expect(s.answers.grok[1].text).toContain(PARTIAL_MARK);
    expect(s.switchLog?.map((r) => [r.memberId, r.on, r.stage])).toEqual([
      ["kimi", false, "before"],
      ["grok", false, "round"],
    ]);
    expect(totalUsage(s, "grok")).toMatchObject({ estimated: true });
    expect(totalUsage(s, "grok")!.outputTokens).toBeGreaterThan(0);
    const md = sessionToMarkdown(s);
    expect(md).toContain("## Switched off");
    expect(md).toMatch(/Kimi.*before the debate/);
    expect(md).toMatch(/Grok.*during round 1/);
  });
});

describe("control endpoint registry", () => {
  it("requires the right token and a configured member", () => {
    const board = new Switchboard();
    const unregister = registerDebate("s1", "tok", board, ["claude", "grok"]);
    expect(controlDebate("nope", "tok", "grok", false)).toMatchObject({ ok: false, status: 404 });
    expect(controlDebate("s1", "wrong", "grok", false)).toMatchObject({ ok: false, status: 403 });
    expect(controlDebate("s1", "tok", "kimi", false)).toMatchObject({ ok: false, status: 400 });
    expect(controlDebate("s1", "tok", "grok", false)).toEqual({ ok: true, changed: true });
    expect(controlDebate("s1", "tok", "grok", false)).toEqual({ ok: true, changed: false });
    expect(board.isOn("grok")).toBe(false);
    unregister();
    expect(controlDebate("s1", "tok", "grok", true)).toMatchObject({ ok: false, status: 404 });
  });
});
