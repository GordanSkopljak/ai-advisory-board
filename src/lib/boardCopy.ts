import { HEAD_MEMBER_ID, VERDICT_FALLBACK_ORDER } from "@config/board";

export interface SeatLike {
  id: string;
  name: string;
  /** Has a key and a model. */
  configured: boolean;
}

const WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];

export function countWord(n: number): string {
  return WORDS[n] ?? String(n);
}

/** Members that will take part: configured with a key and model, and switched on. */
export function activeSeats<T extends SeatLike>(seats: T[], off: Iterable<string>): T[] {
  const o = new Set(off);
  return seats.filter((s) => s.configured && !o.has(s.id));
}

/** Who writes the verdict: the Head if active, else the first active member in VERDICT_FALLBACK_ORDER. */
export function expectedChair<T extends SeatLike>(active: T[]): T | null {
  if (active.length === 0) return null;
  const rank = (id: string) => {
    const i = VERDICT_FALLBACK_ORDER.indexOf(id);
    return i === -1 ? VERDICT_FALLBACK_ORDER.length : i;
  };
  return [...active].sort((a, b) => (a.id === HEAD_MEMBER_ID ? -1 : b.id === HEAD_MEMBER_ID ? 1 : rank(a.id) - rank(b.id)))[0];
}

/** Landing page subtitle, worded for the real number of active members. */
export function boardSubtitle(active: SeatLike[], headName = "Claude"): string {
  const n = active.length;
  if (n === 0) return "No AI advisors are active. Switch a member on, or add an API key and model, to convene the board.";
  const chair = expectedChair(active)!;
  const headActive = chair.id === HEAD_MEMBER_ID;
  if (n === 1) {
    const only = active[0];
    return `One AI advisor, ${only.name}, answers on its own. With a single advisor there is no critique round, and ${only.name} also writes the verdict.`;
  }
  const verdict = headActive
    ? `${chair.name}, as Head of the Board, delivers the verdict.`
    : `${headName} is not active, so ${chair.name} delivers the verdict as acting Head of the Board.`;
  return `${countWord(n)} AI advisors answer on their own, then critique each other. ${verdict}`;
}
