"use client";
import type { HistoryItem } from "@/lib/history";

export function HistorySidebar({
  items,
  activeId,
  open,
  onClose,
  onSelect,
  onDelete,
  onClear,
  onNew,
}: {
  items: HistoryItem[];
  activeId?: string;
  open: boolean;
  onClose: () => void;
  onSelect: (item: HistoryItem) => void;
  onDelete: (id: string) => void;
  onClear: () => void;
  onNew: () => void;
}) {
  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={onClose} aria-hidden />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-line bg-surface transition-transform lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
        aria-label="Session history"
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <span className="text-sm font-semibold">History</span>
          <button onClick={onClose} className="text-muted hover:text-ink lg:hidden" aria-label="Close history">
            ✕
          </button>
        </div>
        <div className="p-3">
          <button
            onClick={onNew}
            className="w-full rounded-lg border border-line px-3 py-2 text-sm font-medium hover:border-accent/60 hover:text-accent"
          >
            + New question
          </button>
        </div>
        <ul className="flex-1 space-y-1 overflow-y-auto px-2 pb-3">
          {items.length === 0 && <li className="px-2 py-4 text-xs text-muted">Past sessions are saved in this browser.</li>}
          {items.map((h) => (
            <li key={h.id} className="group relative">
              <button
                onClick={() => onSelect(h)}
                className={`w-full rounded-lg px-3 py-2 pr-8 text-left text-sm transition ${
                  h.id === activeId ? "bg-surface-2 text-ink" : "text-muted hover:bg-surface-2 hover:text-ink"
                }`}
              >
                <span className="line-clamp-2">{h.question}</span>
                <span className="mt-0.5 block text-[11px] opacity-70">
                  {new Date(h.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                  {h.session.phase !== "done" ? ` · ${h.session.phase}` : ""}
                </span>
              </button>
              <button
                onClick={() => onDelete(h.id)}
                className="absolute right-2 top-2 rounded px-1 text-xs text-muted opacity-0 hover:text-rose-400 focus:opacity-100 group-hover:opacity-100"
                aria-label="Delete session"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
        {items.length > 0 && (
          <div className="border-t border-line p-3">
            <button
              onClick={() => {
                if (confirm("Delete all saved sessions from this browser?")) onClear();
              }}
              className="text-xs text-muted hover:text-rose-400"
            >
              Clear history
            </button>
          </div>
        )}
      </aside>
    </>
  );
}
