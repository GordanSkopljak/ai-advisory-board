/**
 * On-off switches for board members during one debate.
 *
 * The orchestrator asks `isOn(id)` at the start of every round and before the
 * verdict, and registers an AbortController for each running call. Switching
 * a member off aborts its running call at once with a SwitchedOffError, so no
 * more tokens are spent. Switching it back on takes effect from the next round.
 */

export class SwitchedOffError extends Error {
  constructor(memberId: string) {
    super(`${memberId} was switched off`);
    this.name = "SwitchedOffError";
  }
}

export type SwitchListener = (memberId: string, on: boolean) => void;

export class Switchboard {
  private off: Set<string>;
  private running = new Map<string, Set<AbortController>>();
  private listeners = new Set<SwitchListener>();

  constructor(initiallyOff: Iterable<string> = []) {
    this.off = new Set(initiallyOff);
  }

  isOn(memberId: string): boolean {
    return !this.off.has(memberId);
  }

  offIds(): string[] {
    return [...this.off];
  }

  /** Returns true when the state actually changed. */
  set(memberId: string, on: boolean): boolean {
    if (this.isOn(memberId) === on) return false;
    if (on) this.off.delete(memberId);
    else this.off.add(memberId);
    if (!on) {
      for (const c of this.running.get(memberId) ?? []) c.abort(new SwitchedOffError(memberId));
    }
    for (const l of this.listeners) l(memberId, on);
    return true;
  }

  /** Track a running call so switching off can abort it. Returns an unregister function. */
  track(memberId: string, controller: AbortController): () => void {
    if (!this.isOn(memberId)) controller.abort(new SwitchedOffError(memberId));
    let set = this.running.get(memberId);
    if (!set) this.running.set(memberId, (set = new Set()));
    set.add(controller);
    return () => {
      set!.delete(controller);
    };
  }

  subscribe(l: SwitchListener): () => void {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  }
}
