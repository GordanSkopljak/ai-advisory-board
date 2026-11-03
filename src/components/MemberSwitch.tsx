"use client";

/**
 * Small on-off switch for a board member. When `disabledReason` is set the
 * switch is shown disabled and the reason is given as text and tooltip.
 */
export function MemberSwitch({
  name,
  on,
  onChange,
  disabledReason,
  showLabel = true,
}: {
  name: string;
  on: boolean;
  onChange?: (on: boolean) => void;
  disabledReason?: string;
  showLabel?: boolean;
}) {
  const disabled = !!disabledReason || !onChange;
  return (
    <span className="inline-flex items-center gap-1.5" title={disabledReason}>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={`${name} on the board`}
        aria-describedby={undefined}
        disabled={disabled}
        onClick={() => onChange?.(!on)}
        className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50 ${
          on ? "border-emerald-500/60 bg-emerald-500/70" : "border-line bg-surface-2"
        }`}
      >
        <span
          className={`inline-block h-3 w-3 rounded-full bg-white shadow transition-transform ${on ? "translate-x-3.5" : "translate-x-0.5"}`}
          aria-hidden
        />
      </button>
      {showLabel && (
        <span className="text-[11px] text-muted">{disabledReason ? disabledReason : on ? "On" : "Off"}</span>
      )}
    </span>
  );
}
