/**
 * Token prices per provider and model, in USD per 1 million tokens, as the
 * providers bill them (standard tier, no batch or cache discounts, prompts
 * under the long context threshold).
 *
 * EVERY PRICE HERE IS "VERIFY BEFORE USE". They were collected in November
 * 2026 from third party price trackers because the official pricing pages
 * were not reachable from the build machine, and the trackers disagreed for
 * several models (noted per entry). Prices change often. Check the provider's
 * own pricing page and edit this file. All costs in the app are labelled
 * "estimated" for this reason.
 *
 * Model lookup: an exact id match, or the longest listed id followed by "-"
 * (so "gpt-5-2025-08-07" uses "gpt-5", but "gpt-5.5" does not). A model not
 * listed here gets no cost: its tokens are still counted, and the usage page
 * shows "No price" instead of guessing.
 */

export interface ModelPrice {
  /** USD per 1M input tokens. */
  input: number;
  /** USD per 1M output tokens. */
  output: number;
  verify: "verify before use";
  note?: string;
}

export type PricingProvider = "anthropic" | "google" | "deepseek" | "moonshot" | "perplexity" | "openai" | "xai";

const V = "verify before use" as const;

export const PRICING: Record<PricingProvider, { label: string; pricingPage: string; models: Record<string, ModelPrice> }> = {
  anthropic: {
    label: "Anthropic",
    pricingPage: "https://www.anthropic.com/pricing",
    models: {
      "claude-opus-5-5": { input: 4, output: 20, verify: V },
      "claude-sonnet-5-5": { input: 2, output: 10, verify: V },
      "claude-haiku-5-5": { input: 0.1, output: 0.5, verify: V, note: "Trackers list a higher rate above 100K prompt tokens." },
      "claude-opus-4-6": { input: 5, output: 25, verify: V },
      "claude-sonnet-4-6": { input: 3, output: 15, verify: V },
      "claude-haiku-4-5": { input: 1, output: 5, verify: V },
    },
  },
  google: {
    label: "Google",
    pricingPage: "https://ai.google.dev/gemini-api/docs/pricing",
    models: {
      "gemini-3.1-pro-preview": { input: 2, output: 12, verify: V, note: "Trackers disagree ($2/$12 vs $2.50/$15). Higher above 200K tokens." },
      "gemini-pro-latest": { input: 2, output: 12, verify: V, note: "Alias: the price depends on which model it points to." },
      "gemini-3-flash-preview": { input: 0.5, output: 3, verify: V },
      "gemini-2.5-pro": { input: 1.25, output: 10, verify: V, note: "Higher above 200K tokens." },
      "gemini-2.5-flash": { input: 0.3, output: 2.5, verify: V },
    },
  },
  deepseek: {
    label: "DeepSeek",
    pricingPage: "https://api-docs.deepseek.com/quick_start/pricing",
    models: {
      "deepseek-v4-pro": { input: 1.74, output: 3.48, verify: V, note: "Trackers disagree widely ($0.435 to $1.74 input); off-peak discounts exist." },
      "deepseek-flash": { input: 0.3, output: 1.2, verify: V, note: "Peak price; off-peak (outside 01:00-04:00 and 06:00-10:00 UTC weekdays) is half." },
      "deepseek-v4-flash": { input: 0.14, output: 0.28, verify: V },
    },
  },
  moonshot: {
    label: "Moonshot AI",
    pricingPage: "https://platform.kimi.com/docs/pricing/chat",
    models: {
      "kimi-k2.6": { input: 0.95, output: 4, verify: V },
      "kimi-k2-0905-preview": { input: 0.6, output: 2.5, verify: V },
    },
  },
  perplexity: {
    label: "Perplexity",
    pricingPage: "https://docs.perplexity.ai/getting-started/pricing",
    models: {
      "sonar-pro": { input: 3, output: 15, verify: V, note: "Per request search fees are billed on top and are not included." },
      sonar: { input: 1, output: 1, verify: V, note: "Per request search fees are billed on top and are not included." },
    },
  },
  openai: {
    label: "OpenAI",
    pricingPage: "https://openai.com/api/pricing",
    models: {
      "gpt-5.5": { input: 5, output: 30, verify: V },
      "gpt-5": { input: 1.25, output: 10, verify: V },
      "gpt-5-mini": { input: 0.25, output: 2, verify: V },
      "gpt-5-nano": { input: 0.05, output: 0.4, verify: V },
    },
  },
  xai: {
    label: "xAI",
    pricingPage: "https://docs.x.ai/docs/models",
    models: {
      "grok-4": { input: 3, output: 15, verify: V },
      "grok-4-fast": { input: 0.2, output: 0.5, verify: V },
    },
  },
};

/** Which provider bills each board seat. */
export const MEMBER_PROVIDER: Record<string, PricingProvider> = {
  claude: "anthropic",
  gemini: "google",
  deepseek: "deepseek",
  kimi: "moonshot",
  perplexity: "perplexity",
  openai: "openai",
  grok: "xai",
};

/**
 * Mock mode models ("mock-<member>") are priced as each provider's main
 * model above, so the dashboard shows realistic numbers without keys.
 */
export const MOCK_MODEL_PRICE: Record<PricingProvider, string> = {
  anthropic: "claude-opus-5-5",
  google: "gemini-3.1-pro-preview",
  deepseek: "deepseek-v4-pro",
  moonshot: "kimi-k2.6",
  perplexity: "sonar-pro",
  openai: "gpt-5.5",
  xai: "grok-4",
};

/**
 * Used when USD_TO_EUR_RATE is not set. About 1 / 1.14 (EUR/USD in mid 2026,
 * per third party sources). Verify before use; set USD_TO_EUR_RATE instead.
 */
export const DEFAULT_USD_TO_EUR_RATE = 0.87;

export function findPrice(memberId: string, model: string | null | undefined): { model: string; price: ModelPrice } | null {
  const provider = MEMBER_PROVIDER[memberId];
  if (!provider || !model) return null;
  const table = PRICING[provider].models;
  const id = model.trim().toLowerCase();
  if (id === `mock-${memberId}`) {
    const m = MOCK_MODEL_PRICE[provider];
    return { model: m, price: table[m] };
  }
  if (table[id]) return { model: id, price: table[id] };
  let best: string | null = null;
  for (const key of Object.keys(table)) {
    if (id.startsWith(key + "-") && (!best || key.length > best.length)) best = key;
  }
  return best ? { model: best, price: table[best] } : null;
}

/** USD for a number of tokens. Missing counts are treated as unknown, not zero, by callers. */
export function costUsd(price: ModelPrice, inputTokens: number, outputTokens: number): number {
  return (inputTokens / 1_000_000) * price.input + (outputTokens / 1_000_000) * price.output;
}

export function usdToEur(usd: number, rate: number): number {
  return usd * rate;
}

/** Parse USD_TO_EUR_RATE. Returns null for empty or nonsense values. */
export function parseRate(v: string | undefined): number | null {
  const n = Number.parseFloat((v ?? "").trim());
  return Number.isFinite(n) && n > 0 && n < 10 ? n : null;
}
