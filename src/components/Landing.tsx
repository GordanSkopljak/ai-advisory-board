"use client";
import { useEffect, useRef, useState } from "react";
import { activeSeats, boardSubtitle, expectedChair } from "@/lib/boardCopy";
import { MemberSwitch } from "./MemberSwitch";

export interface BoardInfo {
  mock: boolean;
  rounds: number;
  /** USD to EUR rate for cost estimates. */
  usdToEurRate?: number;
  /** "env" when USD_TO_EUR_RATE is set, "default" when the built in rate is used. */
  usdToEurRateSource?: "env" | "default";
  members: { id: string; name: string; vendor: string; color: string; model: string | null; isHead: boolean; configured: boolean; missing?: "key" | "model" }[];
}

export function missingReason(m: { missing?: "key" | "model" }) {
  return m.missing === "model" ? "No model configured" : "No key configured";
}

const EXAMPLES = [
  "Should I leave my stable job to start a company in the next six months?",
  "We have 12 months of runway. Raise now at a lower valuation, or cut burn and wait?",
  "Is it smarter to rent or buy a home in a big city in 2027?",
];

export function Landing({
  board,
  off,
  onToggle,
  onSubmit,
}: {
  board: BoardInfo | null;
  off: string[];
  onToggle: (memberId: string, on: boolean) => void;
  onSubmit: (q: string, rounds: number) => void;
}) {
  const [question, setQuestion] = useState("");
  const [rounds, setRounds] = useState<number | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  const effectiveRounds = rounds ?? board?.rounds ?? 2;
  const configured = board?.members.filter((m) => m.configured).length ?? 0;
  const active = board ? activeSeats(board.members, off) : [];
  const chair = expectedChair(active);
  const canSubmit = question.trim().length > 0 && (board === null || active.length > 0);

  useEffect(() => ref.current?.focus(), []);

  const submit = () => {
    if (canSubmit) onSubmit(question.trim(), effectiveRounds);
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col items-center px-4 py-12 sm:py-20">
      <p className="text-[11px] font-semibold uppercase tracking-[0.25em] text-accent">AI Advisory Board</p>
      <h1 className="mt-3 text-center font-serif text-4xl leading-tight sm:text-5xl">What should the board decide?</h1>
      <p className="mt-3 max-w-xl text-center text-sm text-muted" aria-live="polite">
        {board
          ? boardSubtitle(active, board.members.find((m) => m.isHead)?.name)
          : "AI advisors answer on their own, then critique each other, and the Head of the Board delivers the verdict."}
      </p>

      <form
        className="mt-10 w-full"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label htmlFor="question" className="sr-only">
          Your problem or question
        </label>
        <textarea
          id="question"
          ref={ref}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              submit();
            }
          }}
          rows={6}
          maxLength={8000}
          placeholder="Describe your problem, the context and what you are trying to decide..."
          className="w-full resize-y rounded-2xl border border-line bg-surface px-5 py-4 text-base leading-relaxed text-ink shadow-sm outline-none placeholder:text-muted/70 focus:border-accent/70 focus:ring-4 focus:ring-accent/10"
        />
        <div className="mt-4 flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-sm text-muted">
            <span>Debate rounds</span>
            <div className="inline-flex rounded-lg border border-line bg-surface p-0.5" role="radiogroup" aria-label="Debate rounds">
              {[1, 2, 3].map((n) => (
                <button
                  type="button"
                  key={n}
                  role="radio"
                  aria-checked={effectiveRounds === n}
                  onClick={() => setRounds(n)}
                  className={`rounded-md px-3 py-1 text-sm font-medium ${
                    effectiveRounds === n ? "bg-accent text-white" : "text-muted hover:text-ink"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <button
            type="submit"
            disabled={!canSubmit}
            className="rounded-xl bg-accent px-6 py-3 text-base font-semibold text-white shadow-lg shadow-accent/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Convene the Board
          </button>
        </div>
        {active.length === 1 && effectiveRounds > 1 && (
          <p className="mt-2 text-xs text-muted">Only one advisor is active, so the critique rounds will be skipped.</p>
        )}
        <p className="mt-2 hidden text-right text-xs text-muted sm:block">Ctrl or ⌘ + Enter to submit</p>
      </form>

      {board && (
        <div className="mt-10 w-full">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>
              {active.length} of {board.members.length} seats active
              {configured > active.length ? ` · ${configured - active.length} switched off` : ""}
            </span>
            {board.mock && (
              <span className="rounded-full border border-amber-400/40 bg-amber-500/10 px-2 py-0.5 font-semibold text-amber-300 light:text-amber-700">
                MOCK MODE: fake answers
              </span>
            )}
          </div>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7" aria-label="Board seats">
            {board.members.map((m) => {
              const isOff = off.includes(m.id);
              const dim = !m.configured || isOff;
              const label = !m.configured
                ? missingReason(m)
                : isOff
                  ? "Switched off"
                  : chair?.id === m.id && !m.isHead
                    ? "Acting Head"
                    : m.isHead
                      ? "Head of the Board"
                      : m.vendor;
              return (
                <li
                  key={m.id}
                  className={`rounded-lg border px-3 py-2 transition-opacity ${dim ? "border-dashed border-line opacity-55" : "border-line bg-surface"}`}
                  title={m.model ?? undefined}
                >
                  <div className="flex items-center gap-1.5 text-sm font-medium">
                    <span className="h-2 w-2 rounded-full" style={{ background: m.color }} />
                    {m.name}
                  </div>
                  <div className="truncate text-[11px] text-muted">{label}</div>
                  <div className="mt-1.5">
                    <MemberSwitch
                      name={m.name}
                      on={m.configured && !isOff}
                      onChange={(on) => onToggle(m.id, on)}
                      disabledReason={m.configured ? undefined : m.missing === "model" ? "No model" : "No key"}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
          {configured === 0 ? (
            <p className="mt-4 rounded-lg border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300 light:text-rose-700">
              No board members are configured. Add API keys and model names to <code>.env.local</code>, or set{" "}
              <code>MOCK_MODE=true</code> to try the app with fake answers.
            </p>
          ) : active.length === 0 ? (
            <p className="mt-4 rounded-lg border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200 light:text-amber-800">
              Every configured member is switched off. Switch at least one on to convene the board.
            </p>
          ) : null}
        </div>
      )}

      <div className="mt-10 w-full">
        <p className="mb-2 text-xs text-muted">Try an example</p>
        <div className="flex flex-col gap-2">
          {EXAMPLES.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => {
                setQuestion(ex);
                ref.current?.focus();
              }}
              className="rounded-lg border border-line px-3 py-2 text-left text-sm text-muted transition hover:border-accent/50 hover:text-ink"
            >
              {ex}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
