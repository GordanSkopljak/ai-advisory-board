"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { DEFAULT_USD_TO_EUR_RATE, usdToEur } from "@config/pricing";
import { HBarChart, LineChart } from "@/components/UsageCharts";
import { describeSwitch } from "@/lib/exportMarkdown";
import {
  RANGE_LABEL,
  debateBreakdown,
  hasUsage,
  stageLabel,
  summarize,
  usageCsv,
  type Range,
  type Tally,
  type UsageRecord,
} from "@/lib/usage";
import { clearUsageRecords, loadUsageRecords } from "@/lib/usageLedger";

export default function UsagePage() {
  const [records, setRecords] = useState<UsageRecord[] | null>(null);
  const [range, setRange] = useState<Range>("30d");
  const [rate, setRate] = useState<{ value: number; source: "env" | "default" }>({ value: DEFAULT_USD_TO_EUR_RATE, source: "default" });
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    setRecords(loadUsageRecords());
    try {
      const r = localStorage.getItem("aab.usage.range");
      if (r === "7d" || r === "30d" || r === "all") setRange(r);
    } catch {}
    fetch("/api/board")
      .then((r) => r.json())
      .then((b) => {
        if (typeof b.usdToEurRate === "number") setRate({ value: b.usdToEurRate, source: b.usdToEurRateSource === "env" ? "env" : "default" });
      })
      .catch(() => {});
  }, []);

  const summary = useMemo(() => (records ? summarize(records, range) : null), [records, range]);
  const eur = (usd: number) => fmtMoney(usdToEur(usd, rate.value), "EUR");

  const pickRange = (r: Range) => {
    setRange(r);
    try {
      localStorage.setItem("aab.usage.range", r);
    } catch {}
  };

  const exportCsv = () => {
    if (!summary) return;
    const csv = usageCsv(
      summary.perDebate.map((d) => d.record),
      rate.value,
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `advisory-board-usage-${range}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-line bg-bg/85 px-4 py-2.5 backdrop-blur">
        <Link href="/" className="font-serif text-lg leading-none">
          AI Advisory Board
        </Link>
        <span className="text-sm text-muted">/ Usage</span>
        <Link href="/" className="ml-auto rounded-md border border-line px-3 py-1.5 text-sm text-muted hover:text-ink">
          Back to the board
        </Link>
      </header>

      <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-serif text-3xl">Usage and estimated cost</h1>
            <p className="mt-1 max-w-2xl text-sm text-muted">
              Tokens each debate used, per member, round and verdict. All costs are <strong>estimated</strong> from{" "}
              <code>config/pricing.ts</code> (prices marked verify before use). Data lives in this browser.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-line bg-surface p-0.5" role="radiogroup" aria-label="Date range">
              {(Object.keys(RANGE_LABEL) as Range[]).map((r) => (
                <button
                  key={r}
                  role="radio"
                  aria-checked={range === r}
                  onClick={() => pickRange(r)}
                  className={`rounded-md px-3 py-1 text-sm font-medium ${range === r ? "bg-accent text-white" : "text-muted hover:text-ink"}`}
                >
                  {RANGE_LABEL[r]}
                </button>
              ))}
            </div>
            <button
              onClick={exportCsv}
              disabled={!summary?.perDebate.length}
              className="rounded-md border border-line px-3 py-1.5 text-sm hover:border-accent/60 hover:text-accent disabled:opacity-40"
            >
              Export CSV
            </button>
          </div>
        </div>

        <p className="rounded-lg border border-line bg-surface px-4 py-2 text-xs text-muted">
          Exchange rate in use: <strong className="text-ink">1 USD = {rate.value} EUR</strong>
          {rate.source === "env" ? " (from USD_TO_EUR_RATE)" : " (built in default; set USD_TO_EUR_RATE in .env.local to change it)"}.
          Estimates exclude caching, batch discounts and per search fees.
        </p>

        {!summary ? (
          <p className="text-sm text-muted">Loading...</p>
        ) : (
          <>
            {/* 1. Totals */}
            <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Totals">
              <Tile label="Estimated cost">
                <span className="text-2xl font-semibold tabular-nums">{eur(summary.totals.costUsd)}</span>
                <span className="ml-2 text-xs text-muted tabular-nums">{fmtMoney(summary.totals.costUsd, "USD")}</span>
              </Tile>
              <Tile label="Debates">
                <span className="text-2xl font-semibold tabular-nums">{summary.totals.debates}</span>
              </Tile>
              <Tile label="Tokens in / out">
                <span className="text-2xl font-semibold tabular-nums">{fmtTok(summary.totals.inputTokens)}</span>
                <span className="text-sm text-muted tabular-nums"> / {fmtTok(summary.totals.outputTokens)}</span>
              </Tile>
              <Tile label="Calls without usage data">
                <span className="text-2xl font-semibold tabular-nums">{summary.totals.noUsage}</span>
                <span className="ml-2 text-xs text-muted">not counted as zero</span>
              </Tile>
            </section>
            {(summary.totals.unpriced > 0 || summary.totals.estimated > 0) && (
              <ul className="space-y-1 text-xs text-muted">
                {summary.totals.unpriced > 0 && (
                  <li>
                    {summary.totals.unpriced} call(s) used a model with no price in <code>config/pricing.ts</code>: tokens are counted, cost
                    is not.
                  </li>
                )}
                {summary.totals.estimated > 0 && (
                  <li>{summary.totals.estimated} call(s) were cut short by a switch off; their tokens are estimated (about 4 characters per token).</li>
                )}
              </ul>
            )}

            {summary.totals.debates === 0 ? (
              <p className="rounded-lg border border-line bg-surface px-4 py-6 text-center text-sm text-muted">
                No debates in {RANGE_LABEL[range].toLowerCase()}. Convene the board and come back.
              </p>
            ) : (
              <>
                {/* 2. Per model */}
                <Card title="Per board member" sub="Estimated cost per member">
                  <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
                    <HBarChart
                      label="Estimated cost per board member in EUR"
                      format={(v) => eur(v)}
                      rows={summary.perMember.map((m) => ({
                        key: m.memberId,
                        label: m.name,
                        dot: m.color,
                        value: hasUsage(m) ? m.costUsd : null,
                        note: !hasUsage(m) ? "No usage data" : m.unpriced ? "partly unpriced" : undefined,
                      }))}
                    />
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-left text-[11px] uppercase tracking-wide text-muted">
                            <th className="py-1 pr-3 font-medium">Member</th>
                            <th className="py-1 pr-3 font-medium">Model</th>
                            <th className="py-1 pr-3 text-right font-medium">Tokens in</th>
                            <th className="py-1 pr-3 text-right font-medium">Tokens out</th>
                            <th className="py-1 text-right font-medium">Est. cost</th>
                          </tr>
                        </thead>
                        <tbody>
                          {summary.perMember.map((m) => (
                            <tr key={m.memberId} className="border-t border-line">
                              <td className="py-1.5 pr-3">{m.name}</td>
                              <td className="max-w-[10rem] truncate py-1.5 pr-3 text-xs text-muted" title={m.models.join(", ")}>
                                {m.models.join(", ") || "?"}
                              </td>
                              <TallyCells t={m} eur={eur} />
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </Card>

                <div className="grid gap-6 lg:grid-cols-2">
                  {/* 4. Per round */}
                  <Card title="Per round" sub="How cost splits across rounds and the verdict">
                    <HBarChart
                      label="Estimated cost per round in EUR"
                      format={(v) => `${eur(v)} · ${pct(v, summary.totals.costUsd)}`}
                      rows={summary.perStage.map((s) => ({
                        key: String(s.stage),
                        label: s.label,
                        value: hasUsage(s) ? s.costUsd : null,
                      }))}
                    />
                    <table className="mt-4 w-full text-sm">
                      <tbody>
                        {summary.perStage.map((s) => (
                          <tr key={String(s.stage)} className="border-t border-line">
                            <td className="py-1.5 pr-3">{s.label}</td>
                            <TallyCells t={s} eur={eur} />
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </Card>

                  {/* 5. Over time */}
                  <Card title="Cost over time" sub="Estimated cost per day, EUR">
                    <LineChart
                      label="Estimated cost per day in EUR"
                      format={(v) => eur(v)}
                      points={summary.perDay.map((d) => ({ x: d.day, y: d.costUsd }))}
                    />
                  </Card>
                </div>

                {/* 3. Per debate */}
                <Card title="Per debate" sub="Click a debate for the breakdown by member and round">
                  <ul className="divide-y divide-line">
                    {summary.perDebate.map(({ record, ...t }) => {
                      const isOpen = open === record.id;
                      return (
                        <li key={record.id}>
                          <button
                            onClick={() => setOpen(isOpen ? null : record.id)}
                            aria-expanded={isOpen}
                            className="grid w-full grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 py-2.5 text-left hover:bg-surface-2/60 sm:grid-cols-[1fr_8rem_4rem_6rem_7rem]"
                          >
                            <span className="line-clamp-2 text-sm">{record.question}</span>
                            <span className="text-xs text-muted sm:text-sm">
                              {new Date(record.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                            </span>
                            <span className="text-xs text-muted sm:text-sm">
                              {record.rounds} round{record.rounds === 1 ? "" : "s"}
                            </span>
                            <span className="text-xs tabular-nums text-muted sm:text-right sm:text-sm">
                              {hasUsage(t) ? `${fmtTok(t.inputTokens + t.outputTokens)} tok` : "No usage data"}
                            </span>
                            <span className="text-right text-sm font-medium tabular-nums">
                              {hasUsage(t) ? `${eur(t.costUsd)} est.` : "?"}
                              {record.mock && <span className="ml-1 text-[10px] text-amber-400">mock</span>}
                            </span>
                          </button>
                          {isOpen && <DebateDetail record={record} eur={eur} />}
                        </li>
                      );
                    })}
                  </ul>
                </Card>
              </>
            )}

            <div className="flex justify-end pb-8">
              <button
                onClick={() => {
                  if (confirm("Delete all usage records from this browser? Saved sessions in the history stay.")) {
                    clearUsageRecords();
                    setRecords(loadUsageRecords());
                  }
                }}
                className="text-xs text-muted hover:text-rose-400"
              >
                Clear usage records
              </button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

function DebateDetail({ record, eur }: { record: UsageRecord; eur: (usd: number) => string }) {
  const b = debateBreakdown(record);
  const nameOf = (id: string) => record.members.find((m) => m.id === id)?.name ?? id;
  return (
    <div className="mb-3 rounded-lg border border-line bg-surface-2/40 p-3">
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left uppercase tracking-wide text-muted">
              <th className="py-1 pr-3 font-medium">Member</th>
              {b.stages.map((s) => (
                <th key={String(s)} className="py-1 pr-3 text-right font-medium">
                  {stageLabel(s)}
                </th>
              ))}
              <th className="py-1 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {b.rows.map((r) => (
              <tr key={r.member.id} className="border-t border-line">
                <td className="py-1.5 pr-3">
                  <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: r.member.color }} />
                  {r.member.name}
                  <span className="ml-1 text-muted">{r.member.model}</span>
                </td>
                {b.stages.map((s) => (
                  <td key={String(s)} className="py-1.5 pr-3 text-right tabular-nums">
                    <Cell t={r.cells.get(String(s))} eur={eur} />
                  </td>
                ))}
                <td className="py-1.5 text-right font-medium tabular-nums">
                  <Cell t={r.total} eur={eur} />
                </td>
              </tr>
            ))}
            <tr className="border-t border-line font-medium">
              <td className="py-1.5 pr-3">All members</td>
              {b.stageTotals.map((t, i) => (
                <td key={i} className="py-1.5 pr-3 text-right tabular-nums">
                  <Cell t={t} eur={eur} />
                </td>
              ))}
              <td className="py-1.5 text-right tabular-nums">
                <Cell t={b.total} eur={eur} />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      {record.switchLog && record.switchLog.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-[11px] text-muted">
          {record.switchLog.map((s, i) => (
            <li key={i}>
              {nameOf(s.memberId)} switched {s.on ? "back on" : "off"} {describeSwitch(s)} at{" "}
              {new Date(s.at).toLocaleTimeString()}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Cell({ t, eur }: { t?: Tally; eur: (usd: number) => string }) {
  if (!t) return <span className="text-muted">·</span>;
  if (!hasUsage(t)) return <span className="text-muted">No usage data</span>;
  return (
    <span title={`${t.inputTokens} in, ${t.outputTokens} out${t.estimated ? " (estimated)" : ""}`}>
      {eur(t.costUsd)}
      {t.unpriced ? "*" : ""}
      <span className="block text-[10px] text-muted">
        {fmtTok(t.inputTokens)} / {fmtTok(t.outputTokens)}
        {t.estimated ? " est." : ""}
        {t.noUsage ? ` +${t.noUsage} no data` : ""}
      </span>
    </span>
  );
}

function TallyCells({ t, eur }: { t: Tally; eur: (usd: number) => string }) {
  if (!hasUsage(t)) {
    return (
      <td colSpan={3} className="py-1.5 text-right text-xs text-muted">
        No usage data
      </td>
    );
  }
  return (
    <>
      <td className="py-1.5 pr-3 text-right tabular-nums">{fmtTok(t.inputTokens)}</td>
      <td className="py-1.5 pr-3 text-right tabular-nums">{fmtTok(t.outputTokens)}</td>
      <td className="py-1.5 text-right tabular-nums">
        {eur(t.costUsd)}
        <span className="block text-[10px] text-muted">
          {fmtMoney(t.costUsd, "USD")}
          {t.noUsage ? ` · ${t.noUsage} call(s) no data` : ""}
          {t.unpriced ? ` · ${t.unpriced} unpriced` : ""}
        </span>
      </td>
    </>
  );
}

function Tile({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1">{children}</p>
    </div>
  );
}

function Card({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-surface p-4 sm:p-5">
      <h2 className="font-semibold">{title}</h2>
      {sub && <p className="mb-4 text-xs text-muted">{sub} (estimated)</p>}
      {children}
    </section>
  );
}

function fmtMoney(v: number, currency: "EUR" | "USD") {
  const digits = v !== 0 && Math.abs(v) < 1 ? 4 : 2;
  return new Intl.NumberFormat(undefined, { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: digits }).format(v);
}

function fmtTok(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function pct(part: number, total: number) {
  return total > 0 ? `${Math.round((part / total) * 100)}%` : "0%";
}
