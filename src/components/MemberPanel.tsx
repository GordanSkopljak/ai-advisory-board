"use client";
import { useEffect, useRef, useState } from "react";
import type { MemberInfo } from "@/lib/debate/events";
import { isFinished, isOff, panelStatus, totalUsage, usageEntries, type SessionState } from "@/lib/session";
import { Markdown } from "./Markdown";
import { MemberSwitch } from "./MemberSwitch";
import { StatusPill } from "./StatusPill";

export function MemberPanel({
  member,
  session,
  switchOn,
  onToggle,
  switchDisabledReason,
  switchError,
}: {
  member: MemberInfo;
  session: SessionState;
  /** Position of the switch knob. */
  switchOn: boolean;
  onToggle?: (on: boolean) => void;
  /** Shown instead of a working switch, e.g. "No key configured". */
  switchDisabledReason?: string;
  switchError?: string;
}) {
  const [pinned, setPinned] = useState<number | null>(null);
  // Follow the live round unless the user picked a tab.
  const round = pinned ?? Math.max(1, session.currentRound);
  const status = panelStatus(session, member, round);
  const answer = session.answers[member.id]?.[round];
  const usage = totalUsage(session, member.id);
  const calls = usageEntries(session).filter((e) => e.memberId === member.id).length;
  const bodyRef = useRef<HTMLDivElement>(null);
  const live = status === "streaming";
  const off = isOff(session, member.id);

  useEffect(() => {
    const el = bodyRef.current;
    if (!el || !live) return;
    // Auto scroll while streaming, unless the reader scrolled up.
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) el.scrollTop = el.scrollHeight;
  }, [answer?.text, live]);

  const rounds = Array.from({ length: session.rounds }, (_, i) => i + 1);

  return (
    <section
      className={`flex min-h-[260px] flex-col rounded-xl border bg-surface transition-colors ${
        member.missing ? "border-dashed border-line opacity-60" : off ? "border-dashed border-line opacity-60 grayscale" : "border-line"
      }`}
      aria-label={`${member.name} panel`}
    >
      <header className="flex items-start justify-between gap-2 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: member.color }} aria-hidden />
            <h3 className="truncate font-semibold">{member.name}</h3>
            {member.isHead && (
              <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent">
                Head
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-xs text-muted" title={member.model ?? undefined}>
            {member.vendor}
            {member.model ? ` · ${member.model}` : ""}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <StatusPill status={member.missing ? "no-key" : off ? "off" : status} />
          <MemberSwitch
            name={member.name}
            on={!member.missing && switchOn}
            onChange={onToggle}
            disabledReason={member.missing ? (member.missing === "model" ? "No model configured" : "No key configured") : switchDisabledReason}
            showLabel={!!member.missing}
          />
        </div>
      </header>
      {switchError && (
        <p className="border-b border-line bg-rose-500/10 px-4 py-1.5 text-[11px] text-rose-300 light:text-rose-700">{switchError}</p>
      )}

      {!member.missing && session.rounds > 1 && (
        <div className="flex gap-1 border-b border-line px-3 pt-2" role="tablist">
          {rounds.map((r) => {
            const active = r === round;
            const st = panelStatus(session, member, r);
            return (
              <button
                key={r}
                role="tab"
                aria-selected={active}
                onClick={() => setPinned(r)}
                disabled={st === "waiting" && r > session.currentRound}
                className={`-mb-px rounded-t-md border-b-2 px-2.5 pb-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  active ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"
                }`}
              >
                Round {r}
                {st === "error" && <span className="ml-1 text-rose-400">!</span>}
                {st === "off" && <span className="ml-1 text-muted">off</span>}
              </button>
            );
          })}
          {pinned !== null && (
            <button onClick={() => setPinned(null)} className="ml-auto pb-1.5 text-[11px] text-muted hover:text-ink">
              Follow live
            </button>
          )}
        </div>
      )}

      <div ref={bodyRef} className="max-h-[420px] flex-1 overflow-y-auto px-4 py-3">
        {member.missing ? (
          <p className="text-sm text-muted">
            {member.missing === "model" ? "No model configured." : "No key configured."}
            <br />
            <span className="text-xs">This seat sits out; the debate continues without it.</span>
          </p>
        ) : status === "off" && !answer?.text ? (
          <p className="text-sm text-muted">
            Switched off.
            <br />
            <span className="text-xs">
              {off
                ? "This member sits out. Switch it back on and it rejoins from the next round."
                : `It was switched off for round ${round}.`}
            </span>
          </p>
        ) : status === "waiting" ? (
          <p className="text-sm text-muted">Waiting for round {round}.</p>
        ) : status === "skipped" ? (
          <p className="text-sm text-muted">Round {round} did not run for this member.</p>
        ) : status === "thinking" && !answer?.text ? (
          <p className="thinking-dots text-sm text-muted" aria-live="polite">
            Thinking<span>.</span>
            <span>.</span>
            <span>.</span>
          </p>
        ) : (
          <>
            {answer?.text && <Markdown text={answer.text} />}
            {live && <span className="caret text-muted" aria-hidden />}
            {status === "off" && (
              <div className="mt-3 rounded-lg border border-line bg-surface-2 px-3 py-2 text-xs text-muted">
                <strong className="font-semibold">Switched off</strong> while answering. This partial answer is not used in later
                rounds or the verdict.
              </div>
            )}
            {status === "error" && (
              <div className="mt-3 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300 light:text-rose-700">
                <strong className="font-semibold">Error:</strong> {answer?.error}
                {answer?.text ? <div className="mt-1 text-muted">Partial answer shown above.</div> : null}
              </div>
            )}
            {answer?.citations && answer.citations.length > 0 && (
              <div className="mt-4 border-t border-line pt-3">
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Sources</p>
                <ol className="space-y-1 text-xs">
                  {answer.citations.map((c, i) => (
                    <li key={c.url} className="flex gap-1.5">
                      <span className="text-muted">[{i + 1}]</span>
                      <a
                        href={c.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="truncate text-accent underline-offset-2 hover:underline"
                        title={c.url}
                      >
                        {c.title || c.url.replace(/^https?:\/\//, "")}
                      </a>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </>
        )}
      </div>

      {!member.missing && (
        <footer className="flex items-center justify-between border-t border-line px-4 py-2 text-[11px] text-muted">
          <span>
            {usage
              ? `≈ ${fmt(usage.inputTokens)} in · ${fmt(usage.outputTokens)} out tokens${usage.estimated ? " (partly estimated)" : ""}`
              : calls > 0
                ? "No usage data"
                : isFinished(session)
                  ? "Did not take part"
                  : ""}
          </span>
          {answer?.ms ? <span>{(answer.ms / 1000).toFixed(1)}s</span> : null}
        </footer>
      )}
    </section>
  );
}

function fmt(n?: number) {
  if (n === undefined) return "?";
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}
