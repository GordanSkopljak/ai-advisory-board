"use client";
import { isFinished, type SessionState } from "@/lib/session";
import { Markdown } from "./Markdown";
import { StatusPill } from "./StatusPill";

export function VerdictPanel({ session }: { session: SessionState }) {
  const v = session.verdict;
  const chair = v.chair;
  const status =
    v.status === "streaming" ? (v.text ? "streaming" : "thinking") : v.status === "done" ? "done" : v.status === "error" ? "error" : "waiting";
  const finished = isFinished(session);
  const nameOf = (id: string | null) => (id ? (session.members.find((m) => m.id === id)?.name ?? id) : null);

  return (
    <section
      className="relative overflow-hidden rounded-2xl border border-accent/40 bg-surface shadow-[0_0_0_1px_rgba(217,119,87,0.08),0_20px_60px_-30px_rgba(217,119,87,0.45)]"
      aria-label="Head of the Board verdict"
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent to-transparent" />
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-7">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-accent">Head of the Board</p>
          <h2 className="font-serif text-2xl leading-tight">Final verdict</h2>
          {chair && (
            <p className="mt-1 text-xs text-muted">
              Written by <span className="text-ink">{chair.name}</span>
              {chair.fallback && " as acting Head of the Board"}
            </p>
          )}
        </div>
        <StatusPill status={status} />
      </header>

      {chair?.fallback && (
        <div className="border-b border-line bg-amber-500/10 px-5 py-2.5 text-xs text-amber-200 light:text-amber-800 sm:px-7">
          Fallback: {chair.reason ?? "Claude is unavailable"}. {chair.name} is writing the verdict instead.
        </div>
      )}

      <div className="px-5 py-5 sm:px-7 sm:py-6">
        {v.text ? (
          <>
            <Markdown text={v.text} className="prose-verdict" />
            {v.status === "streaming" && <span className="caret text-muted" aria-hidden />}
          </>
        ) : v.status === "streaming" ? (
          <p className="thinking-dots text-sm text-muted">
            {chair?.name ?? "The Head"} is weighing the debate<span>.</span>
            <span>.</span>
            <span>.</span>
          </p>
        ) : finished && v.status !== "done" ? (
          <p className="text-sm text-rose-300 light:text-rose-700">{v.error ?? session.error ?? "No verdict was produced."}</p>
        ) : (
          <p className="text-sm text-muted">The verdict streams here once the debate rounds are complete.</p>
        )}

        {v.failures.length > 0 && v.status !== "error" && (
          <ul className="mt-4 space-y-1 border-t border-line pt-3 text-xs text-muted">
            {v.failures.map((f, i) => (
              <li key={i}>
                {f.switchedOff ? "Earlier attempt stopped" : "Earlier attempt failed"}
                {f.memberId ? ` (${nameOf(f.memberId)})` : ""}: {f.error}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
