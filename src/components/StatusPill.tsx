import type { PanelStatus } from "@/lib/session";

const STYLES: Record<PanelStatus, { label: string; cls: string }> = {
  waiting: { label: "Waiting", cls: "text-muted border-line" },
  thinking: { label: "Thinking", cls: "text-amber-300 border-amber-300/40 light:text-amber-700 light:border-amber-700/40" },
  streaming: { label: "Streaming", cls: "text-sky-300 border-sky-300/40 light:text-sky-700 light:border-sky-700/40" },
  done: { label: "Done", cls: "text-emerald-300 border-emerald-300/40 light:text-emerald-700 light:border-emerald-700/40" },
  error: { label: "Error", cls: "text-rose-300 border-rose-300/40 light:text-rose-700 light:border-rose-700/40" },
  "no-key": { label: "No key", cls: "text-muted border-line border-dashed" },
  skipped: { label: "Skipped", cls: "text-muted border-line" },
  off: { label: "Switched off", cls: "text-muted border-line border-dashed" },
};

export function StatusPill({ status }: { status: PanelStatus }) {
  const s = STYLES[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide ${s.cls}`}
    >
      {(status === "thinking" || status === "streaming") && (
        <span className="h-1.5 w-1.5 rounded-full bg-current animate-pulse" aria-hidden />
      )}
      {s.label}
    </span>
  );
}
