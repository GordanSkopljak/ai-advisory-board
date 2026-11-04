import { describe, expect, it } from "vitest";
import { handleAgentEvent, perplexityBaseUrl, perplexityTarget } from "../src/lib/providers/perplexityAgent";
import type { Citation, Usage } from "../src/lib/providers/types";

describe("perplexityTarget", () => {
  it("maps old Sonar names to effort levels", () => {
    expect(perplexityTarget("sonar-pro")).toEqual({ effort: "fast" });
    expect(perplexityTarget("Sonar")).toEqual({ effort: "fast" });
    expect(perplexityTarget("sonar-reasoning-pro")).toEqual({ effort: "low" });
    expect(perplexityTarget("sonar-deep-research")).toEqual({ effort: "high" });
  });
  it("passes effort levels and provider model ids through", () => {
    expect(perplexityTarget("medium")).toEqual({ effort: "medium" });
    expect(perplexityTarget("fast@latest")).toEqual({ effort: "fast@latest" });
    expect(perplexityTarget("openai/gpt-5.6-luna")).toEqual({ model: "openai/gpt-5.6-luna" });
  });
  it("falls back to fast for unknown bare names", () => {
    expect(perplexityTarget("something-else")).toEqual({ effort: "fast" });
  });
});

describe("perplexityBaseUrl", () => {
  it("adds /v1 when missing", () => {
    expect(perplexityBaseUrl("https://api.perplexity.ai")).toBe("https://api.perplexity.ai/v1");
    expect(perplexityBaseUrl("https://api.perplexity.ai/")).toBe("https://api.perplexity.ai/v1");
    expect(perplexityBaseUrl("https://api.perplexity.ai/v1")).toBe("https://api.perplexity.ai/v1");
  });
});

describe("handleAgentEvent", () => {
  function sink() {
    const s = { text: "", usage: undefined as Usage | undefined, citations: new Map<string, Citation>() };
    return {
      s,
      api: { onText: (d: string) => (s.text += d), onUsage: (u: Usage) => (s.usage = u), citations: s.citations },
    };
  }

  it("streams text, collects sources and reads usage", () => {
    const { s, api } = sink();
    handleAgentEvent({ type: "response.created" }, api);
    handleAgentEvent({ type: "response.reasoning.search_results", results: [{ id: 1, title: "A", url: "https://a.example" }] }, api);
    handleAgentEvent({ type: "response.output_text.delta", delta: "Hello " }, api);
    handleAgentEvent({ type: "response.output_text.delta", delta: "world [1]" }, api);
    handleAgentEvent(
      {
        type: "response.completed",
        response: {
          usage: { input_tokens: 120, output_tokens: 40 },
          output: [{ type: "search_results", results: [{ url: "https://a.example" }, { url: "https://b.example", title: "B" }] }],
        },
      },
      api,
    );
    expect(s.text).toBe("Hello world [1]");
    expect(s.usage).toEqual({ inputTokens: 120, outputTokens: 40 });
    expect([...s.citations.values()]).toEqual([
      { url: "https://a.example", title: "A" },
      { url: "https://b.example", title: "B" },
    ]);
  });

  it("throws on a failed response", () => {
    const { api } = sink();
    expect(() => handleAgentEvent({ type: "response.failed", response: { error: { message: "quota" } } }, api)).toThrow("quota");
  });
});

import { emptyAnswerMessage } from "../src/lib/providers/openaiCompatible";
import { buildSeats } from "../src/lib/providers/registry";
import { MEMBERS } from "../config/board";

describe("emptyAnswerMessage", () => {
  it("explains a token budget spent on reasoning", () => {
    expect(emptyAnswerMessage(500, "length")).toMatch(/token budget/);
    expect(emptyAnswerMessage(0, "stop")).toBe("Empty response from model");
  });
});

describe("thinking settings", () => {
  it("switches DeepSeek thinking off and lowers Kimi K3 effort", () => {
    const ds = MEMBERS.find((m) => m.id === "deepseek")!;
    expect(ds.extraBody).toEqual({ thinking: { type: "disabled" } });
    const kimi = MEMBERS.find((m) => m.id === "kimi")!;
    const fn = kimi.extraBody as (m: string) => Record<string, unknown> | undefined;
    expect(fn("kimi-k3")).toEqual({ reasoning_effort: "low" });
    expect(fn("kimi-k2.6")).toBeUndefined();
    const seats = buildSeats({ MOONSHOT_API_KEY: "k", MOONSHOT_MODEL: "kimi-k3", DEEPSEEK_API_KEY: "k", DEEPSEEK_MODEL: "deepseek-flash" });
    expect(seats.find((s) => s.member.id === "kimi")?.adapter).toBeTruthy();
    expect(seats.find((s) => s.member.id === "deepseek")?.adapter).toBeTruthy();
  });
});
