import { describe, expect, it } from "vitest";
import { MEMBERS } from "@config/board";
import { runDebate } from "@/lib/debate/orchestrator";
import type { DebateEvent } from "@/lib/debate/events";
import { createMockAdapter } from "@/lib/providers/mock";
import { applyEvent, newSession, panelStatus, parseSSE, totalUsage, usageEntries } from "@/lib/session";
import { sessionToMarkdown } from "@/lib/exportMarkdown";

describe("client session reducer and export", () => {
  it("rebuilds the full session from orchestrator events and exports Markdown", async () => {
    const events: DebateEvent[] = [];
    const seats = MEMBERS.map((member) =>
      member.id === "deepseek"
        ? { member, adapter: null, model: null, missing: "key" as const }
        : { member, adapter: createMockAdapter(member.id, { speed: 0, fail: member.id === "grok" }), model: "mock" },
    );
    await runDebate({ question: "Q?", seats, rounds: 2, timeoutMs: 2000, maxTokens: 100, emit: (e) => events.push(e) });

    // Round trip through SSE framing, split at awkward boundaries.
    const wire = events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
    let buf = "";
    const parsed: DebateEvent[] = [];
    for (let i = 0; i < wire.length; i += 37) {
      const r = parseSSE(buf + wire.slice(i, i + 37));
      parsed.push(...r.events);
      buf = r.rest;
    }
    expect(parsed).toEqual(events);

    const s = parsed.reduce(applyEvent, newSession("x", "Q?", 2));
    expect(s.phase).toBe("done");
    expect(s.verdict.status).toBe("done");
    const ds = s.members.find((m) => m.id === "deepseek")!;
    expect(panelStatus(s, ds, 1)).toBe("no-key");
    const grok = s.members.find((m) => m.id === "grok")!;
    expect(panelStatus(s, grok, 2)).toBe("error");
    expect(panelStatus(s, s.members[0], 2)).toBe("done");
    expect(totalUsage(s, "claude")?.outputTokens).toBeGreaterThan(0);

    const md = sessionToMarkdown(s);
    expect(md).toContain("## Question");
    expect(md).toContain("## Round 1: independent answers");
    expect(md).toContain("## Round 2: critique and revise");
    expect(md).toContain("## Verdict");
    expect(md).toContain("no key configured");
    expect(md).toContain("> Error:");
    expect(md).toContain("**Sources**");
  });
});

describe("missing usage", () => {
  it("records calls without usage as 'No usage data', not zero, through session, export and legacy sessions", async () => {
    const events: DebateEvent[] = [];
    const seats = MEMBERS.map((member) => ({
      member,
      adapter: createMockAdapter(member.id, { speed: 0, noUsage: member.id === "kimi" }),
      model: `mock-${member.id}`,
    }));
    await runDebate({ question: "Q?", seats, rounds: 2, timeoutMs: 2000, maxTokens: 100, emit: (e) => events.push(e) });
    const s = events.reduce(applyEvent, newSession("x", "Q?", 2));
    expect(totalUsage(s, "kimi")).toBeUndefined();
    expect(s.usage!.filter((u) => u.memberId === "kimi").every((u) => !u.reported)).toBe(true);
    expect(s.usage!.filter((u) => u.stage === "verdict")).toHaveLength(1);
    expect(sessionToMarkdown(s)).toContain("| Kimi | No usage data | No usage data |");

    // Sessions saved before the usage log existed are rebuilt from their answers.
    const legacy = { ...s, usage: undefined };
    const rebuilt = usageEntries(legacy);
    expect(rebuilt.filter((u) => u.reported)).toHaveLength(s.usage!.filter((u) => u.reported).length);
  });
});
