import type { SessionState } from "@/lib/session";

export function RoundIndicator({ session }: { session: SessionState }) {
  const steps = [
    ...Array.from({ length: session.rounds }, (_, i) => {
      const skipped = session.skippedRounds?.some((r) => r.round === i + 1);
      return {
        key: `r${i + 1}`,
        label: `Round ${i + 1}`,
        sub: skipped ? "Skipped: one advisor" : i === 0 ? "Independent answers" : "Critique and revise",
      };
    }),
    { key: "v", label: "Verdict", sub: "Head of the Board" },
  ];
  const finished = session.phase === "done";
  const activeIndex =
    session.phase === "verdict" || (finished && session.verdict.status !== "waiting")
      ? steps.length - 1
      : Math.max(0, session.currentRound - 1);

  return (
    <ol className="flex w-full items-stretch gap-1.5 sm:gap-2" aria-label="Debate progress">
      {steps.map((s, i) => {
        const done = i < activeIndex || (finished && i === activeIndex);
        const active = i === activeIndex && !finished && session.phase !== "connecting";
        return (
          <li
            key={s.key}
            aria-current={active ? "step" : undefined}
            className={`flex-1 rounded-lg border px-2.5 py-2 transition-colors sm:px-3 ${
              active ? "border-accent bg-accent/10" : done ? "border-line bg-surface" : "border-line/60 opacity-60"
            }`}
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold sm:text-sm">
              {done ? (
                <span className="text-emerald-400" aria-hidden>✓</span>
              ) : active ? (
                <span className="h-2 w-2 animate-pulse rounded-full bg-accent" aria-hidden />
              ) : (
                <span className="h-2 w-2 rounded-full border border-muted" aria-hidden />
              )}
              {s.label}
            </div>
            <div className="hidden text-[11px] text-muted sm:block">{s.sub}</div>
          </li>
        );
      })}
    </ol>
  );
}
