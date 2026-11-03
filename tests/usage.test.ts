import { describe, expect, it } from "vitest";
import { PRICING, costUsd, findPrice, parseRate, usdToEur } from "@config/pricing";
import type { UsageEntry } from "@/lib/session";
import { debateBreakdown, summarize, usageCsv, type UsageRecord } from "@/lib/usage";

const DAY = 86_400_000;
const NOW = new Date("2026-11-03T12:00:00").getTime();

function entry(memberId: string, stage: number | "verdict", tokens?: [number, number], extra: Partial<UsageEntry> = {}): UsageEntry {
  return tokens
    ? { memberId, stage, inputTokens: tokens[0], outputTokens: tokens[1], reported: true, outcome: "done", at: NOW, ...extra }
    : { memberId, stage, reported: false, outcome: "done", at: NOW, ...extra };
}

function record(id: string, daysAgo: number, entries: UsageEntry[]): UsageRecord {
  return {
    id,
    createdAt: NOW - daysAgo * DAY,
    question: `Question ${id}, with "quotes"`,
    rounds: 2,
    mock: false,
    phase: "done",
    members: [
      { id: "claude", name: "Claude", color: "#d97757", model: "claude-opus-5-5" },
      { id: "openai", name: "ChatGPT", color: "#10a37f", model: "gpt-5-2025-08-07" },
      { id: "kimi", name: "Kimi", color: "#a78bfa", model: "kimi-k2.6" },
      { id: "grok", name: "Grok", color: "#eee", model: "grok-9-unknown" },
    ],
    entries,
  };
}

describe("pricing", () => {
  it("every price is marked verify before use", () => {
    for (const p of Object.values(PRICING)) for (const m of Object.values(p.models)) expect(m.verify).toBe("verify before use");
  });

  it("computes cost from USD per million tokens", () => {
    const p = findPrice("claude", "claude-opus-5-5")!.price;
    // 1M in at $4 + 0.5M out at $20 = $14
    expect(costUsd(p, 1_000_000, 500_000)).toBeCloseTo(14, 10);
    expect(costUsd(p, 2_000, 1_000)).toBeCloseTo(0.008 + 0.02, 10);
  });

  it("matches dated snapshots but not different models with a shared prefix", () => {
    expect(findPrice("openai", "gpt-5-2025-08-07")?.model).toBe("gpt-5");
    expect(findPrice("openai", "gpt-5-mini-2025-08-07")?.model).toBe("gpt-5-mini");
    expect(findPrice("openai", "gpt-5.5")?.model).toBe("gpt-5.5");
    expect(findPrice("openai", "gpt-5.6-sol")).toBeNull();
    expect(findPrice("grok", "grok-4-fast-reasoning")?.model).toBe("grok-4-fast");
    expect(findPrice("claude", "mock-claude")?.model).toBe("claude-opus-5-5");
  });

  it("converts USD to EUR with the configured rate", () => {
    expect(usdToEur(10, 0.87)).toBeCloseTo(8.7, 10);
    expect(parseRate("0.91")).toBe(0.91);
    expect(parseRate("")).toBeNull();
    expect(parseRate("abc")).toBeNull();
    expect(parseRate("-1")).toBeNull();
  });
});

describe("usage summary", () => {
  const records = [
    record("a", 1, [
      entry("claude", 1, [1000, 500]),
      entry("openai", 1, [1000, 500]),
      entry("kimi", 1), // provider sent no usage
      entry("claude", "verdict", [4000, 1000]),
    ]),
    record("b", 10, [entry("claude", 1, [2000, 0]), entry("grok", 1, [100, 100])]), // grok model has no price
    record("c", 40, [entry("openai", 2, [1000, 1000], { estimated: true, outcome: "off" })]),
  ];

  it("filters by date range", () => {
    expect(summarize(records, "7d", NOW).totals.debates).toBe(1);
    expect(summarize(records, "30d", NOW).totals.debates).toBe(2);
    expect(summarize(records, "all", NOW).totals.debates).toBe(3);
  });

  it("sums tokens and cost per member, round and verdict", () => {
    const s = summarize(records, "7d", NOW);
    const claude = s.perMember.find((m) => m.memberId === "claude")!;
    expect(claude.inputTokens).toBe(5000);
    expect(claude.outputTokens).toBe(1500);
    // (5000 * 4 + 1500 * 20) / 1e6
    expect(claude.costUsd).toBeCloseTo(0.05, 10);
    const verdict = s.perStage.find((x) => x.stage === "verdict")!;
    expect(verdict.costUsd).toBeCloseTo((4000 * 4 + 1000 * 20) / 1e6, 10);
    expect(s.perStage.map((x) => x.label)).toEqual(["Round 1", "Verdict"]);
  });

  it("keeps members with missing usage apart instead of counting zero", () => {
    const s = summarize(records, "7d", NOW);
    const kimi = s.perMember.find((m) => m.memberId === "kimi")!;
    expect(kimi.reported).toBe(0);
    expect(kimi.noUsage).toBe(1);
    expect(s.totals.noUsage).toBe(1);
    const b = debateBreakdown(records[0]);
    expect(b.rows.find((r) => r.member.id === "kimi")!.total.reported).toBe(0);
  });

  it("counts tokens of an unpriced model but flags it", () => {
    const s = summarize(records, "30d", NOW);
    const grok = s.perMember.find((m) => m.memberId === "grok")!;
    expect(grok.outputTokens).toBe(100);
    expect(grok.costUsd).toBe(0);
    expect(grok.unpriced).toBe(1);
  });

  it("counts estimated tokens of a member switched off mid call", () => {
    const s = summarize(records, "all", NOW);
    const r2 = s.perStage.find((x) => x.stage === 2)!;
    expect(r2.outputTokens).toBe(1000);
    expect(r2.estimated).toBe(1);
    expect(r2.costUsd).toBeGreaterThan(0);
  });

  it("builds a continuous day series", () => {
    const s = summarize(records, "7d", NOW);
    expect(s.perDay).toHaveLength(7);
    expect(s.perDay.filter((d) => d.costUsd > 0)).toHaveLength(1);
  });

  it("exports CSV with blank cells for missing usage and EUR at the given rate", () => {
    const csv = usageCsv(records, 0.9);
    const lines = csv.trim().split("\n");
    expect(lines[0]).toContain("cost_eur_estimated");
    expect(lines).toHaveLength(1 + 7);
    const kimi = lines.find((l) => l.includes(",Kimi,"))!;
    expect(kimi).toContain(",no,no,,,,,0.9");
    const claude = lines.find((l) => l.includes(",Claude,") && l.includes("Verdict"))!;
    expect(claude).toContain("0.036000,0.032400");
    expect(csv).toContain('"Question a, with ""quotes"""');
  });
});
