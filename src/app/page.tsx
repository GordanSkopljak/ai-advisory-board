"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { HistorySidebar } from "@/components/HistorySidebar";
import { Landing, type BoardInfo } from "@/components/Landing";
import { MemberPanel } from "@/components/MemberPanel";
import { RoundIndicator } from "@/components/RoundIndicator";
import { VerdictPanel } from "@/components/VerdictPanel";
import { sessionToMarkdown } from "@/lib/exportMarkdown";
import { clearHistory, deleteSession, loadHistory, saveSession, type HistoryItem } from "@/lib/history";
import { saveUsageRecord } from "@/lib/usageLedger";
import { isOff, type SessionState } from "@/lib/session";
import { useSwitches } from "@/lib/switches";
import { useDebate } from "@/lib/useDebate";

export default function Home() {
  const [board, setBoard] = useState<BoardInfo | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">("dark");

  const onFinished = useCallback((s: SessionState) => {
    if (!s.members.length) return;
    setHistory(saveSession(s));
    saveUsageRecord(s);
  }, []);
  const { session, start, stop, show, setMemberOn } = useDebate(onFinished);
  const { off, setOn } = useSwitches();
  const [switchErrors, setSwitchErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setHistory(loadHistory());
    setTheme(document.documentElement.dataset.theme === "light" ? "light" : "dark");
    fetch("/api/board")
      .then((r) => r.json())
      .then(setBoard)
      .catch(() => setBoard(null));
  }, []);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("aab.theme", next);
    } catch {}
  };

  const running = !!session && (session.phase === "connecting" || session.phase === "debating" || session.phase === "verdict");

  const toggleMember = async (memberId: string, on: boolean) => {
    setOn(memberId, on);
    setSwitchErrors(({ [memberId]: _old, ...rest }) => rest);
    if (!running) return;
    const err = await setMemberOn(memberId, on);
    if (err) {
      setOn(memberId, !on);
      setSwitchErrors((e) => ({ ...e, [memberId]: `Could not switch ${on ? "on" : "off"}: ${err}` }));
    }
  };

  const exportMd = () => {
    if (!session) return;
    const blob = new Blob([sessionToMarkdown(session)], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = session.question.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "session";
    a.href = url;
    a.download = `advisory-board-${new Date(session.createdAt).toISOString().slice(0, 10)}-${slug}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="flex min-h-dvh">
      <HistorySidebar
        items={history}
        activeId={session?.id}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onSelect={(h) => {
          show(h.session);
          setSidebarOpen(false);
        }}
        onDelete={(id) => {
          setHistory(deleteSession(id));
          if (session?.id === id && !running) show(null);
        }}
        onClear={() => setHistory(clearHistory())}
        onNew={() => {
          show(null);
          setSidebarOpen(false);
        }}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-line bg-bg/85 px-4 py-2.5 backdrop-blur">
          <button
            onClick={() => setSidebarOpen(true)}
            className="rounded-md border border-line px-2 py-1 text-sm text-muted hover:text-ink lg:hidden"
            aria-label="Open history"
          >
            ☰
          </button>
          <button onClick={() => show(null)} className="font-serif text-lg leading-none">
            AI Advisory Board
          </button>
          {session?.mock && (
            <span className="rounded-full border border-amber-400/40 px-2 py-0.5 text-[10px] font-semibold text-amber-300 light:text-amber-700">
              MOCK
            </span>
          )}
          <div className="ml-auto flex items-center gap-2">
            <Link href="/usage" className="rounded-md px-2 py-1.5 text-sm text-muted hover:text-ink">
              Usage
            </Link>
            {session && (
              <>
                {running ? (
                  <button onClick={stop} className="rounded-md border border-line px-3 py-1.5 text-sm text-muted hover:border-rose-400/60 hover:text-rose-400">
                    Stop
                  </button>
                ) : (
                  <button
                    onClick={exportMd}
                    className="rounded-md border border-line px-3 py-1.5 text-sm hover:border-accent/60 hover:text-accent"
                  >
                    Export .md
                  </button>
                )}
                <button
                  onClick={() => show(null)}
                  className="hidden rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white hover:brightness-110 sm:block"
                >
                  New question
                </button>
              </>
            )}
            <button
              onClick={toggleTheme}
              className="rounded-md border border-line px-2 py-1.5 text-sm text-muted hover:text-ink"
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
              title="Toggle theme"
            >
              {theme === "dark" ? "☀" : "☾"}
            </button>
          </div>
        </header>

        <main className="flex-1">
          {!session ? (
            <Landing board={board} off={off} onToggle={toggleMember} onSubmit={(q, r) => start(q, r, off)} />
          ) : (
            <BoardView
              session={session}
              running={running}
              off={off}
              onToggle={toggleMember}
              switchErrors={switchErrors}
            />
          )}
        </main>
      </div>
    </div>
  );
}

function BoardView({
  session,
  running,
  off,
  onToggle,
  switchErrors,
}: {
  session: SessionState;
  running: boolean;
  off: string[];
  onToggle: (memberId: string, on: boolean) => void;
  switchErrors: Record<string, string>;
}) {
  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-5 px-4 py-5 sm:px-6">
      <div className="space-y-3">
        <div className="rounded-xl border border-line bg-surface px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">The question</p>
          <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed sm:text-base">{session.question}</p>
        </div>
        <RoundIndicator session={session} />
        {session.phase === "connecting" && <p className="text-sm text-muted">Convening the board...</p>}
        {session.phase === "halted" && session.error && (
          <p className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-4 py-2 text-sm text-amber-200 light:text-amber-800">
            {session.error}
          </p>
        )}
        {(session.phase === "error" || session.phase === "cancelled") && session.error && (
          <p className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-4 py-2 text-sm text-rose-300 light:text-rose-700">
            {session.error}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {session.members.map((m) => (
          <MemberPanel
            key={`${session.id}-${m.id}`}
            member={m}
            session={session}
            switchOn={running ? !off.includes(m.id) : !isOff(session, m.id)}
            onToggle={running ? (on) => onToggle(m.id, on) : undefined}
            switchDisabledReason={running ? undefined : "Debate finished. Switches apply to the next question."}
            switchError={switchErrors[m.id]}
          />
        ))}
      </div>

      <VerdictPanel session={session} />
      <p className="pb-6 text-center text-[11px] text-muted">
        AI advisors can be wrong. Token counts are approximate and only shown when a provider reports them. Costs are on the{" "}
        <Link href="/usage" className="underline underline-offset-2 hover:text-ink">
          usage page
        </Link>
        .
      </p>
    </div>
  );
}
