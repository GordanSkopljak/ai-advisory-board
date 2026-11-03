import type { Citation, Usage } from "../providers/types";

export type MemberStatus = "waiting" | "thinking" | "streaming" | "done" | "error" | "no-key";

export interface MemberInfo {
  id: string;
  name: string;
  vendor: string;
  color: string;
  model: string | null;
  isHead: boolean;
  /** Present when the seat is empty. */
  missing?: "key" | "model";
}

export interface ChairInfo {
  memberId: string;
  name: string;
  fallback: boolean;
  reason?: string;
}

export type DebateEvent =
  | { type: "session"; question: string; rounds: number; mock: boolean; members: MemberInfo[] }
  | { type: "round"; round: number }
  | { type: "member_status"; memberId: string; round: number; status: "thinking" }
  | { type: "token"; memberId: string; round: number; delta: string }
  | { type: "member_done"; memberId: string; round: number; text: string; usage?: Usage; citations?: Citation[]; ms: number }
  | { type: "member_error"; memberId: string; round: number; error: string; partial?: string }
  | { type: "verdict_start"; chair: ChairInfo }
  | { type: "verdict_token"; delta: string }
  | { type: "verdict_done"; memberId: string; text: string; usage?: Usage }
  | { type: "verdict_error"; memberId: string | null; error: string }
  | { type: "done" }
  | { type: "fatal"; error: string };
