import { MEMBERS, type MemberConfig } from "@config/board";
import { createAnthropicAdapter } from "./anthropic";
import { createGeminiAdapter } from "./gemini";
import { createMockAdapter } from "./mock";
import { createOpenAICompatibleAdapter } from "./openaiCompatible";
import { createPerplexityAgentAdapter } from "./perplexityAgent";
import type { ProviderAdapter } from "./types";

export type Env = Record<string, string | undefined>;

export interface Seat {
  member: MemberConfig;
  /** null when the member has no key or no model configured. */
  adapter: ProviderAdapter | null;
  model: string | null;
  /** Why the seat is empty, for the UI. */
  missing?: "key" | "model";
}

export function isMockMode(env: Env = process.env): boolean {
  return /^(1|true|yes|on)$/i.test(env.MOCK_MODE ?? "");
}

export function settings(env: Env = process.env) {
  const rounds = clampInt(env.DEBATE_ROUNDS, 2, 1, 3);
  const timeoutMs = clampInt(env.PROVIDER_TIMEOUT_MS, 120_000, 5_000, 600_000);
  const maxTokens = clampInt(env.MAX_OUTPUT_TOKENS, 1500, 200, 16_000);
  return { rounds, timeoutMs, maxTokens, mock: isMockMode(env) };
}

export function clampInt(v: string | undefined, def: number, min: number, max: number) {
  const n = Number.parseInt(v ?? "", 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
}

/** Build one seat per board member from the environment. Never throws. */
export function buildSeats(env: Env = process.env): Seat[] {
  const mock = isMockMode(env);
  const failing = idSet(env.MOCK_FAIL_MEMBERS);
  const absent = idSet(env.MOCK_MISSING_MEMBERS);
  const noUsage = idSet(env.MOCK_NO_USAGE_MEMBERS);
  const speed = mockSpeed(env.MOCK_SPEED);
  return MEMBERS.map((member): Seat => {
    if (mock) {
      if (absent.has(member.id)) return { member, adapter: null, model: null, missing: "key" };
      const adapter = createMockAdapter(member.id, { fail: failing.has(member.id), noUsage: noUsage.has(member.id), speed });
      return { member, adapter, model: adapter.model };
    }
    const apiKey = env[member.env.apiKey]?.trim();
    const model = env[member.env.model]?.trim();
    if (!apiKey) return { member, adapter: null, model: model || null, missing: "key" };
    if (!model) return { member, adapter: null, model: null, missing: "model" };
    try {
      return { member, adapter: createAdapter(member, apiKey, model, env), model };
    } catch {
      return { member, adapter: null, model, missing: "key" };
    }
  });
}

/** Delay multiplier for mock answers: 1 = normal, 3 = three times slower. */
export function mockSpeed(v: string | undefined): number {
  const n = Number.parseFloat(v ?? "");
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 20) : 1;
}

function idSet(v: string | undefined) {
  return new Set(
    (v ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

function createAdapter(member: MemberConfig, apiKey: string, model: string, env: Env): ProviderAdapter {
  switch (member.provider) {
    case "anthropic":
      return createAnthropicAdapter(member.id, apiKey, model);
    case "gemini":
      return createGeminiAdapter(member.id, apiKey, model);
    case "perplexity-agent": {
      const baseURL = (member.env.baseUrl && env[member.env.baseUrl]?.trim()) || member.defaultBaseUrl;
      if (!baseURL) throw new Error(`No base URL for ${member.id}`);
      return createPerplexityAgentAdapter({ memberId: member.id, apiKey, model, baseURL });
    }
    case "openai-compatible": {
      const baseURL = (member.env.baseUrl && env[member.env.baseUrl]?.trim()) || member.defaultBaseUrl;
      if (!baseURL) throw new Error(`No base URL for ${member.id}`);
      return createOpenAICompatibleAdapter({
        memberId: member.id,
        apiKey,
        model,
        baseURL,
        streamUsage: member.streamUsage,
        tokenLimitParam: member.tokenLimitParam,
        extraBody: typeof member.extraBody === "function" ? member.extraBody(model) : member.extraBody,
      });
    }
  }
}
