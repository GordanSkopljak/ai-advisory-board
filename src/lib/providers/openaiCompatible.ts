import OpenAI from "openai";
import type { Citation, ProviderAdapter, StreamRequest, StreamResult, Usage } from "./types";

interface Options {
  memberId: string;
  apiKey: string;
  model: string;
  baseURL: string;
  streamUsage?: boolean;
  tokenLimitParam?: "max_tokens" | "max_completion_tokens" | "none";
}

/**
 * One adapter for every OpenAI compatible API: OpenAI, DeepSeek, Kimi
 * (Moonshot), Perplexity and Grok (xAI). Only the base URL differs.
 */
export function createOpenAICompatibleAdapter(opts: Options): ProviderAdapter {
  const client = new OpenAI({ apiKey: opts.apiKey, baseURL: opts.baseURL, maxRetries: 1 });
  return {
    memberId: opts.memberId,
    model: opts.model,
    async stream(req: StreamRequest): Promise<StreamResult> {
      const stream = await client.chat.completions.create(
        {
          model: opts.model,
          stream: true,
          ...tokenLimit(opts.tokenLimitParam ?? "max_tokens", req.maxTokens),
          messages: [{ role: "system", content: req.system }, ...req.messages],
          ...(opts.streamUsage ? { stream_options: { include_usage: true } } : {}),
        },
        { signal: req.signal },
      );
      let text = "";
      let usage: Usage | undefined;
      const citations = new Map<string, Citation>();
      for await (const chunk of stream) {
        const delta = chunk.choices?.[0]?.delta?.content;
        if (delta) {
          text += delta;
          req.onToken(delta);
        }
        const u = chunk.usage ?? (chunk.choices?.[0] as { usage?: OpenAI.CompletionUsage } | undefined)?.usage;
        if (u) usage = { inputTokens: u.prompt_tokens, outputTokens: u.completion_tokens };
        collectCitations(chunk as unknown as Record<string, unknown>, citations);
      }
      return { text, usage, citations: citations.size ? [...citations.values()] : undefined };
    },
  };
}

/** Perplexity returns `citations` (URL strings) and/or `search_results` ({title,url}). */
export function collectCitations(chunk: Record<string, unknown>, into: Map<string, Citation>) {
  const results = chunk.search_results;
  if (Array.isArray(results)) {
    for (const r of results) {
      if (r && typeof r === "object" && typeof (r as Citation).url === "string") {
        const c = r as Citation;
        into.set(c.url, { url: c.url, title: c.title ?? into.get(c.url)?.title });
      }
    }
  }
  const cites = chunk.citations;
  if (Array.isArray(cites)) {
    for (const c of cites) {
      if (typeof c === "string" && !into.has(c)) into.set(c, { url: c });
    }
  }
}

function tokenLimit(param: "max_tokens" | "max_completion_tokens" | "none", n: number) {
  if (param === "none") return {};
  return { [param]: n } as { max_tokens?: number; max_completion_tokens?: number };
}
