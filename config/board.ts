/**
 * Board configuration. Edit this file to change seat names, roles and the
 * prompts each member receives. Model names, keys and base URLs live in
 * environment variables (see .env.example), never here.
 */

export type ProviderKind = "anthropic" | "gemini" | "openai-compatible" | "perplexity-agent";

export interface MemberConfig {
  /** Stable id used in URLs, events, tests and MOCK_FAIL_MEMBERS. */
  id: string;
  /** Display name on the panel. */
  name: string;
  /** Company shown under the name. */
  vendor: string;
  provider: ProviderKind;
  /** Env var names. */
  env: { apiKey: string; model: string; baseUrl?: string };
  /** Base URL used when the baseUrl env var is empty. */
  defaultBaseUrl?: string;
  /** Ask the OpenAI compatible API for usage in the stream. */
  streamUsage?: boolean;
  /**
   * How the output limit is sent to an OpenAI compatible API. Reasoning
   * models on OpenAI reject max_tokens, and a low max_completion_tokens can
   * be eaten by hidden reasoning, so OpenAI defaults to "none".
   */
  tokenLimitParam?: "max_tokens" | "max_completion_tokens" | "none";
  /**
   * Extra fields sent with every request (OpenAI compatible seats only).
   * DeepSeek thinks by default, and the hidden reasoning can use up the
   * whole token budget, leaving an empty answer; so it is switched off.
   */
  extraBody?: Record<string, unknown> | ((model: string) => Record<string, unknown> | undefined);
  /** Short role description, injected into the system prompt. */
  role: string;
  /** Accent color for the panel (Tailwind friendly hex). */
  color: string;
}

export const HEAD_MEMBER_ID = "claude";

export const MEMBERS: MemberConfig[] = [
  {
    id: "claude",
    name: "Claude",
    vendor: "Anthropic",
    provider: "anthropic",
    env: { apiKey: "ANTHROPIC_API_KEY", model: "ANTHROPIC_MODEL" },
    role:
      "Head of the Board. You weigh trade offs carefully, look for the strongest version of every argument and care about what the user should actually do.",
    color: "#d97757",
  },
  {
    id: "gemini",
    name: "Gemini",
    vendor: "Google",
    provider: "gemini",
    env: { apiKey: "GEMINI_API_KEY", model: "GEMINI_MODEL" },
    role:
      "Systems thinker. You map second order effects, dependencies and how the pieces of the problem interact.",
    color: "#4f8ff7",
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    vendor: "DeepSeek",
    provider: "openai-compatible",
    env: { apiKey: "DEEPSEEK_API_KEY", model: "DEEPSEEK_MODEL", baseUrl: "DEEPSEEK_BASE_URL" },
    defaultBaseUrl: "https://api.deepseek.com",
    streamUsage: true,
    extraBody: { thinking: { type: "disabled" } },
    role:
      "Rigorous analyst. You reason step by step, check the logic and numbers, and expose hidden assumptions.",
    color: "#5b6cff",
  },
  {
    id: "kimi",
    name: "Kimi",
    vendor: "Moonshot AI",
    provider: "openai-compatible",
    env: { apiKey: "MOONSHOT_API_KEY", model: "MOONSHOT_MODEL", baseUrl: "MOONSHOT_BASE_URL" },
    defaultBaseUrl: "https://api.moonshot.ai/v1",
    streamUsage: false,
    // Kimi K3 always thinks (default effort "max"); a 1500 token cap would be
    // eaten by reasoning, so no cap is sent and effort is lowered to "low".
    tokenLimitParam: "none",
    extraBody: (model) => (/^kimi-k3/i.test(model) ? { reasoning_effort: "low" } : undefined),
    role:
      "Contrarian. You deliberately look for the option nobody else is considering and argue against the obvious answer when it is weak.",
    color: "#a78bfa",
  },
  {
    id: "perplexity",
    name: "Perplexity",
    vendor: "Perplexity",
    provider: "perplexity-agent",
    env: { apiKey: "PERPLEXITY_API_KEY", model: "PERPLEXITY_MODEL", baseUrl: "PERPLEXITY_BASE_URL" },
    defaultBaseUrl: "https://api.perplexity.ai/v1",
    streamUsage: false,
    role:
      "Fact checker and researcher. You bring in current facts, data and sources from the web, and flag claims by others that the evidence does not support. Cite your sources.",
    color: "#20b8a6",
  },
  {
    id: "openai",
    name: "ChatGPT",
    vendor: "OpenAI",
    provider: "openai-compatible",
    env: { apiKey: "OPENAI_API_KEY", model: "OPENAI_MODEL", baseUrl: "OPENAI_BASE_URL" },
    defaultBaseUrl: "https://api.openai.com/v1",
    streamUsage: true,
    tokenLimitParam: "none",
    role:
      "Pragmatic operator. You focus on execution, practical constraints, cost and what can be done this week.",
    color: "#10a37f",
  },
  {
    id: "grok",
    name: "Grok",
    vendor: "xAI",
    provider: "openai-compatible",
    env: { apiKey: "XAI_API_KEY", model: "XAI_MODEL", baseUrl: "XAI_BASE_URL" },
    defaultBaseUrl: "https://api.x.ai/v1",
    streamUsage: true,
    role:
      "Blunt risk assessor. You name the uncomfortable risks, failure modes and downside scenarios without softening them.",
    color: "#e5e7eb",
  },
];

/** Order in which seats are tried when the Head of the Board cannot write the verdict. */
export const VERDICT_FALLBACK_ORDER = ["claude", "openai", "gemini", "deepseek", "grok", "kimi", "perplexity"];

// ---------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------

export function memberSystemPrompt(m: MemberConfig, totalMembers: number): string {
  return [
    totalMembers === 1
      ? `You are ${m.name} (${m.vendor}), the only active member of an AI Advisory Board today.`
      : `You are ${m.name} (${m.vendor}), one of ${totalMembers} active members of an AI Advisory Board.`,
    `Your role on the board: ${m.role}`,
    "The user brings a real problem or question. Give honest, specific, useful advice.",
    "Be direct. Disagree when you disagree. Do not pad. Use short Markdown sections or bullets.",
    "Keep your answer under about 350 words.",
  ].join("\n");
}

export function round1Prompt(question: string): string {
  return [
    "The board has been convened on the following problem:",
    "",
    "<problem>",
    question,
    "</problem>",
    "",
    "Give your independent answer. You have not seen the other members' views.",
    "End with a one line bottom line starting with 'Bottom line:'.",
  ].join("\n");
}

export function critiquePrompt(
  question: string,
  round: number,
  selfName: string,
  previous: { name: string; text: string }[],
): string {
  const answers = previous
    .map((p) => `<answer member="${p.name}"${p.name === selfName ? ' self="true"' : ""}>\n${p.text}\n</answer>`)
    .join("\n\n");
  return [
    "The problem in front of the board:",
    "<problem>",
    question,
    "</problem>",
    "",
    `These are the board's answers from round ${round - 1} (yours is marked self="true" if present):`,
    "",
    answers,
    "",
    `Round ${round}: critique and revise.`,
    "1. Point out where other members are wrong, weak, or missing something. Name them.",
    "2. Note anything that changed your mind.",
    "3. Give your revised position.",
    "End with a one line bottom line starting with 'Bottom line:'.",
  ].join("\n");
}

export function verdictSystemPrompt(chairName: string, isFallback: boolean): string {
  return [
    `You are ${chairName}, ${isFallback ? "standing in as acting" : "the"} Head of an AI Advisory Board.`,
    "You have the full debate in front of you. Write the board's final verdict.",
    "Be decisive and specific. Do not just summarise; judge which arguments are strongest.",
  ].join("\n");
}

export function verdictPrompt(
  question: string,
  rounds: { round: number; answers: { name: string; text: string }[] }[],
): string {
  const transcript = rounds
    .map(
      (r) =>
        `## Round ${r.round}\n\n` +
        r.answers.map((a) => `<answer member="${a.name}">\n${a.text}\n</answer>`).join("\n\n"),
    )
    .join("\n\n");
  return [
    "<problem>",
    question,
    "</problem>",
    "",
    "<debate>",
    transcript,
    "</debate>",
    "",
    "Write the verdict in exactly this Markdown structure:",
    "",
    "## Recommendation",
    "(the single clear recommendation)",
    "## Where the board agrees",
    "## Where the board still disagrees, and why",
    "## Confidence",
    "(one of: Low, Medium, High, then one sentence on why)",
    "## Next steps",
    "(numbered, concrete, actionable)",
  ].join("\n");
}
