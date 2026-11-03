import { costUsd, findPrice, usdToEur } from "@config/pricing";
import type { SessionState, SwitchRecord, UsageEntry } from "./session";
import { usageEntries } from "./session";

/** What the usage dashboard keeps per debate. Small, so it outlives the session history. */
export interface UsageRecord {
  id: string;
  createdAt: number;
  question: string;
  rounds: number;
  mock: boolean;
  phase: SessionState["phase"];
  members: { id: string; name: string; color: string; model: string | null }[];
  entries: UsageEntry[];
  switchLog?: SwitchRecord[];
}

export function recordFromSession(s: SessionState): UsageRecord {
  return {
    id: s.id,
    createdAt: s.createdAt,
    question: s.question,
    rounds: s.rounds,
    mock: s.mock,
    phase: s.phase,
    members: s.members.map((m) => ({ id: m.id, name: m.name, color: m.color, model: m.model })),
    entries: usageEntries(s),
    switchLog: s.switchLog,
  };
}

export interface PricedEntry extends UsageEntry {
  memberName: string;
  color: string;
  model: string | null;
  /** Model the price was taken from, if any. */
  pricedAs?: string;
  /** Undefined when there is no usage data or no price for the model. */
  costUsd?: number;
}

export function priceEntries(r: UsageRecord): PricedEntry[] {
  return r.entries.map((e) => {
    const m = r.members.find((x) => x.id === e.memberId);
    const base = { ...e, memberName: m?.name ?? e.memberId, color: m?.color ?? "#888", model: m?.model ?? null };
    if (!e.reported) return base;
    const p = findPrice(e.memberId, m?.model);
    if (!p) return base;
    return { ...base, pricedAs: p.model, costUsd: costUsd(p.price, e.inputTokens ?? 0, e.outputTokens ?? 0) };
  });
}

export type Range = "7d" | "30d" | "all";

export const RANGE_LABEL: Record<Range, string> = { "7d": "Last 7 days", "30d": "Last 30 days", all: "All time" };

const DAY = 86_400_000;

export function inRange(records: UsageRecord[], range: Range, now = Date.now()): UsageRecord[] {
  if (range === "all") return records;
  const days = range === "7d" ? 7 : 30;
  return records.filter((r) => r.createdAt > now - days * DAY);
}

/** A sum that knows the difference between "zero" and "no data". */
export interface Tally {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  /** Calls with token numbers. */
  reported: number;
  /** Calls whose provider sent no usage. Not counted as zero. */
  noUsage: number;
  /** Calls with usage but no price for the model. Tokens count, cost does not. */
  unpriced: number;
  /** Calls whose numbers were estimated (cut short by a switch off). */
  estimated: number;
}

export function emptyTally(): Tally {
  return { inputTokens: 0, outputTokens: 0, costUsd: 0, reported: 0, noUsage: 0, unpriced: 0, estimated: 0 };
}

export function addEntry(t: Tally, e: PricedEntry): Tally {
  if (!e.reported) return { ...t, noUsage: t.noUsage + 1 };
  return {
    inputTokens: t.inputTokens + (e.inputTokens ?? 0),
    outputTokens: t.outputTokens + (e.outputTokens ?? 0),
    costUsd: t.costUsd + (e.costUsd ?? 0),
    reported: t.reported + 1,
    noUsage: t.noUsage,
    unpriced: t.unpriced + (e.costUsd === undefined ? 1 : 0),
    estimated: t.estimated + (e.estimated ? 1 : 0),
  };
}

export function hasUsage(t: Tally) {
  return t.reported > 0;
}

export function stageLabel(stage: number | "verdict") {
  return stage === "verdict" ? "Verdict" : `Round ${stage}`;
}

export interface Summary {
  totals: Tally & { debates: number };
  perMember: (Tally & { memberId: string; name: string; color: string; models: string[] })[];
  perStage: (Tally & { stage: number | "verdict"; label: string })[];
  perDay: (Tally & { day: string })[];
  perDebate: (Tally & { record: UsageRecord })[];
}

function dayKey(t: number) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function summarize(records: UsageRecord[], range: Range, now = Date.now()): Summary {
  const list = inRange(records, range, now).sort((a, b) => b.createdAt - a.createdAt);
  let totals = emptyTally();
  const members = new Map<string, Summary["perMember"][number]>();
  const stages = new Map<string, Summary["perStage"][number]>();
  const days = new Map<string, Tally>();
  const perDebate: Summary["perDebate"] = [];

  for (const r of list) {
    let debate = emptyTally();
    for (const e of priceEntries(r)) {
      totals = addEntry(totals, e);
      debate = addEntry(debate, e);
      const m = members.get(e.memberId) ?? { ...emptyTally(), memberId: e.memberId, name: e.memberName, color: e.color, models: [] };
      const nextM = { ...m, ...addEntry(m, e) };
      if (e.model && !nextM.models.includes(e.model)) nextM.models = [...nextM.models, e.model];
      members.set(e.memberId, nextM);
      const sk = String(e.stage);
      const st = stages.get(sk) ?? { ...emptyTally(), stage: e.stage, label: stageLabel(e.stage) };
      stages.set(sk, { ...st, ...addEntry(st, e) });
      const dk = dayKey(r.createdAt);
      days.set(dk, addEntry(days.get(dk) ?? emptyTally(), e));
    }
    perDebate.push({ ...debate, record: r });
  }

  // Continuous day axis so quiet days show as zero spend, which they are.
  const perDay: Summary["perDay"] = [];
  if (list.length || range !== "all") {
    const first =
      range === "all" ? Math.min(...list.map((r) => r.createdAt)) : now - ((range === "7d" ? 7 : 30) - 1) * DAY;
    const start = new Date(first);
    start.setHours(12, 0, 0, 0);
    for (let t = start.getTime(); dayKey(t) <= dayKey(now); t += DAY) {
      const k = dayKey(t);
      perDay.push({ ...(days.get(k) ?? emptyTally()), day: k });
      if (perDay.length > 3660) break;
    }
  }

  const order = (s: number | "verdict") => (s === "verdict" ? 99 : s);
  return {
    totals: { ...totals, debates: list.length },
    perMember: [...members.values()].sort((a, b) => b.costUsd - a.costUsd || b.outputTokens - a.outputTokens),
    perStage: [...stages.values()].sort((a, b) => order(a.stage) - order(b.stage)),
    perDay,
    perDebate,
  };
}

/** Member by stage grid for one debate's detail view. */
export function debateBreakdown(r: UsageRecord) {
  const priced = priceEntries(r);
  const stages = [...new Set(priced.map((e) => e.stage))].sort((a, b) => (a === "verdict" ? 99 : a) - (b === "verdict" ? 99 : b));
  const rows = r.members
    .map((m) => {
      const cells = new Map<string, Tally>();
      let total = emptyTally();
      for (const e of priced.filter((x) => x.memberId === m.id)) {
        cells.set(String(e.stage), addEntry(cells.get(String(e.stage)) ?? emptyTally(), e));
        total = addEntry(total, e);
      }
      return { member: m, cells, total };
    })
    .filter((row) => row.total.reported + row.total.noUsage > 0);
  const stageTotals = stages.map((s) => priced.filter((e) => e.stage === s).reduce(addEntry, emptyTally()));
  return { stages, rows, stageTotals, total: priced.reduce(addEntry, emptyTally()) };
}

function csvCell(v: string | number | undefined | null) {
  if (v === undefined || v === null) return "";
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** One row per provider call. Empty token and cost cells mean "no data", never zero. */
export function usageCsv(records: UsageRecord[], rate: number): string {
  const head = [
    "date",
    "session_id",
    "question",
    "member",
    "model",
    "priced_as",
    "stage",
    "outcome",
    "usage_reported",
    "usage_estimated",
    "input_tokens",
    "output_tokens",
    "cost_usd_estimated",
    "cost_eur_estimated",
    "usd_to_eur_rate",
  ];
  const lines = [head.join(",")];
  for (const r of [...records].sort((a, b) => a.createdAt - b.createdAt)) {
    for (const e of priceEntries(r)) {
      lines.push(
        [
          new Date(r.createdAt).toISOString(),
          r.id,
          r.question,
          e.memberName,
          e.model,
          e.pricedAs,
          stageLabel(e.stage),
          e.outcome,
          e.reported ? "yes" : "no",
          e.estimated ? "yes" : "no",
          e.reported ? e.inputTokens : undefined,
          e.reported ? e.outputTokens : undefined,
          e.costUsd === undefined ? undefined : e.costUsd.toFixed(6),
          e.costUsd === undefined ? undefined : usdToEur(e.costUsd, rate).toFixed(6),
          rate,
        ]
          .map(csvCell)
          .join(","),
      );
    }
  }
  return lines.join("\n") + "\n";
}
