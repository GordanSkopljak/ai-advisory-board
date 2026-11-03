import OpenAI from "openai";
import type { Citation, ProviderAdapter, StreamRequest, StreamResult, Usage } from "./types";

/**
 * Perplexity Agent API adapter (POST /v1/responses, the Open Responses shape).
 *
 * Perplexity retired Sonar on /chat/completions: those calls now fail with
 * "403 Sonar is now the Agent API. Use /v1/responses instead of
 * /chat/completions". See
 * https://docs.perplexity.ai/docs/agent-api/migrate-from-sonar/how-to
 *
 * PERPLEXITY_MODEL accepts three forms:
 * - an old Sonar name (sonar, sonar-pro, sonar-reasoning-pro,
 *   sonar-deep-research): mapped to the effort level Perplexity recommends;
 * - an effort level (fast, low, medium, high, xhigh), sent as `effort`;
 * - a third party model id with a slash (e.g. openai/gpt-5.6-luna), sent as
 *   `model`.
 */

const SONAR_TO_EFFORT: Record<string, string> = {
  sonar: "fast",
  "sonar-pro": "fast",
  "sonar-reasoning": "low",
  "sonar-reasoning-pro": "low",
  "sonar-deep-research": "high",
};

const EFFORTS = new Set(["fast", "low", "medium", "high", "xhigh"]);

export type PerplexityTarget = { effort: string } | { model: string };

export function perplexityTarget(model: string): PerplexityTarget {
  const m = model.trim();
  const lower = m.toLowerCase();
  if (m.includes("/")) return { model: m };
  if (SONAR_TO_EFFORT[lower]) return { effort: SONAR_TO_EFFORT[lower] };
  const base = lower.split("@")[0];
  if (EFFORTS.has(base)) return { effort: lower };
  // Unknown bare name: safest working default.
  return { effort: "fast" };
}

/** The Agent API lives under /v1. Accept an older base URL without it. */
export function perplexityBaseUrl(url: string): string {
  const u = url.trim().replace(/\/+$/, "");
  return /\/v1$/.test(u) ? u : `${u}/v1`;
}

type AgentEvent = {
  type?: string;
  delta?: string;
  results?: unknown;
  usage?: { input_tokens?: number; output_tokens?: number };
  response?: {
    usage?: { input_tokens?: number; output_tokens?: number };
    error?: { message?: string } | null;
    output?: Array<{ type?: string; results?: unknown }>;
  };
  error?: { message?: string } | string;
};

export function createPerplexityAgentAdapter(opts: {
  memberId: string;
  apiKey: string;
  model: string;
  baseURL: string;
}): ProviderAdapter {
  const client = new OpenAI({ apiKey: opts.apiKey, baseURL: perplexityBaseUrl(opts.baseURL), maxRetries: 1 });
  const target = perplexityTarget(opts.model);
  return {
    memberId: opts.memberId,
    model: opts.model,
    async stream(req: StreamRequest): Promise<StreamResult> {
      const body = {
        ...target,
        instructions: req.system,
        input: req.messages.map((m) => ({ type: "message", role: m.role, content: m.content })),
        stream: true,
        // max_output_tokens is required for anthropic/* models; harmless elsewhere.
        ...("model" in target && target.model.startsWith("anthropic/") ? { max_output_tokens: req.maxTokens } : {}),
      };
      // The Agent API adds fields (effort, reasoning events) the OpenAI types do not know.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const stream = (await client.responses.create(body as any, { signal: req.signal })) as unknown as AsyncIterable<AgentEvent>;
      let text = "";
      let usage: Usage | undefined;
      const citations = new Map<string, Citation>();
      for await (const ev of stream) {
        handleAgentEvent(ev, {
          onText(delta) {
            text += delta;
            req.onToken(delta);
          },
          onUsage(u) {
            usage = u;
          },
          citations,
        });
      }
      return { text, usage, citations: citations.size ? [...citations.values()] : undefined };
    },
  };
}

/** Pure event handler, exported for tests. Throws on a failed response. */
export function handleAgentEvent(
  ev: AgentEvent,
  sink: { onText: (d: string) => void; onUsage: (u: Usage) => void; citations: Map<string, Citation> },
) {
  switch (ev.type) {
    case "response.output_text.delta":
      if (typeof ev.delta === "string" && ev.delta) sink.onText(ev.delta);
      break;
    case "response.reasoning.search_results":
      addResults(ev.results, sink.citations);
      break;
    case "response.completed": {
      const u = ev.response?.usage;
      if (u) sink.onUsage({ inputTokens: u.input_tokens, outputTokens: u.output_tokens });
      for (const item of ev.response?.output ?? []) {
        if (item?.type === "search_results") addResults(item.results, sink.citations);
      }
      break;
    }
    case "response.failed":
    case "error": {
      const msg =
        ev.response?.error?.message ??
        (typeof ev.error === "string" ? ev.error : ev.error?.message) ??
        "Perplexity response failed";
      throw new Error(msg);
    }
  }
}

function addResults(results: unknown, into: Map<string, Citation>) {
  if (!Array.isArray(results)) return;
  for (const r of results) {
    if (r && typeof r === "object" && typeof (r as Citation).url === "string") {
      const c = r as Citation;
      if (!into.has(c.url)) into.set(c.url, { url: c.url, title: c.title });
    }
  }
}
