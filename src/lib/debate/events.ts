import type { ProviderKind } from "@config/board";
import type { Citation, Usage } from "../providers/types";

export type MemberStatus = "waiting" | "thinking" | "streaming" | "done" | "error" | "no-key";

export interface MemberInfo {
  id: string;
  name: string;
  vendor: string;
  color: string;
  model: string | null;
  isHead: boolean;
  /** Used to look up prices. Optional because sessions saved before it existed lack it. */
  provider?: ProviderKind;
  /** Present when the seat is empty. */
  missing?: "key" | "model";
}

export interface ChairInfo {
  memberId: string;
  name: string;
  fallback: boolean;
  reason?: string;
}

/** Where the debate was when a switch was flipped. */
export type SwitchStage = "before" | "round" | "verdict";

export type DebateEvent =
  | {
      type: "session";
      question: string;
      rounds: number;
      mock: boolean;
      members: MemberInfo[];
      /** Server id of this debate, used with the control endpoint. */
      sessionId?: string;
      /** Secret for the control endpoint. Never saved by the client. */
      controlToken?: string;
      /** Members switched off before the debate started. */
      off?: string[];
    }
  | { type: "round"; round: number }
  | { type: "round_skipped"; round: number; reason: string }
  | { type: "member_status"; memberId: string; round: number; status: "thinking" }
  | { type: "token"; memberId: string; round: number; delta: string }
  | { type: "member_done"; memberId: string; round: number; text: string; usage?: Usage; citations?: Citation[]; ms: number }
  | { type: "member_error"; memberId: string; round: number; error: string; partial?: string }
  /** The member was switched off while answering; its call was aborted. */
  | { type: "member_cancelled"; memberId: string; round: number; partial?: string; usage?: Usage; ms: number }
  | { type: "member_switch"; memberId: string; on: boolean; at: number; round: number; stage: SwitchStage }
  | { type: "verdict_start"; chair: ChairInfo }
  | { type: "verdict_token"; delta: string }
  | { type: "verdict_done"; memberId: string; text: string; usage?: Usage }
  | { type: "verdict_error"; memberId: string | null; error: string; usage?: Usage; switchedOff?: boolean }
  /** The debate stopped on purpose, e.g. every member is switched off. */
  | { type: "halted"; reason: string }
  | { type: "done" }
  | { type: "fatal"; error: string };
