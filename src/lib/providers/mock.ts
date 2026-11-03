import type { ProviderAdapter, StreamRequest, StreamResult } from "./types";

const OPENERS: Record<string, string[]> = {
  claude: ["Let me weigh the real trade off here.", "The strongest version of each option matters more than the first instinct."],
  gemini: ["Looking at this as a system, three forces interact.", "The second order effects are where this gets interesting."],
  deepseek: ["Step by step: first, the assumptions.", "The numbers only work if one hidden assumption holds."],
  kimi: ["Everyone will say the obvious thing. I won't.", "Consider the option nobody is putting on the table."],
  perplexity: ["Current data points in a clear direction [1].", "Recent sources suggest the market has shifted [2]."],
  openai: ["Practically, what can you do this week?", "Execution beats strategy here; here is the plan."],
  grok: ["Bluntly: here is how this fails.", "The uncomfortable risk nobody wants to name is this."],
};

const POINTS = [
  "Start with the smallest reversible experiment that tests your riskiest assumption.",
  "Quantify the downside before you commit: what does failure cost in money, time and reputation?",
  "Talk to five people who already made this decision and ask what they would do differently.",
  "Set a clear deadline and a kill criterion so the decision does not drift.",
  "Your constraint is probably time, not money; plan around it.",
  "The opportunity cost is larger than it looks; compare against your best alternative, not against doing nothing.",
  "Separate what is urgent from what is important; most of this is important, little is urgent.",
  "Protect your downside first; upside takes care of itself if you survive long enough.",
];

const CRITIQUES = [
  "I think {other} underestimates the execution risk.",
  "{other} makes a fair point on timing that changed my view.",
  "{other} skips the cost side entirely, which is a real gap.",
  "I disagree with {other}: the evidence does not support that claim.",
  "{other} is right, and I am revising my position accordingly.",
];

function pick<T>(arr: T[], rand: () => number): T {
  return arr[Math.floor(rand() * arr.length)];
}

function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function hash(str: string) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

const NAMES = ["Claude", "Gemini", "DeepSeek", "Kimi", "Perplexity", "ChatGPT", "Grok"];

export function buildMockAnswer(memberId: string, prompt: string, system: string): string {
  const rand = seeded(hash(memberId + prompt.length + system.length));
  const isVerdict = /Head of an AI Advisory Board/.test(system) && /verdict/i.test(system);
  if (isVerdict) {
    return [
      "## Recommendation",
      "Run a small, time boxed experiment before committing fully. The board's strongest arguments favour testing the riskiest assumption first.",
      "",
      "## Where the board agrees",
      "* The downside must be quantified before any big commitment.",
      "* A clear deadline and kill criterion are essential.",
      "* The decision is reversible if staged correctly.",
      "",
      "## Where the board still disagrees, and why",
      "* **Speed:** Grok and Kimi argue for moving fast; DeepSeek wants more data first. The disagreement is about how costly delay really is.",
      "* **Evidence:** Perplexity's sources point one way, Gemini thinks second order effects outweigh them.",
      "",
      "## Confidence",
      "**Medium**: the direction is clear, but key numbers are still estimates.",
      "",
      "## Next steps",
      "1. Write down the single riskiest assumption today.",
      "2. Design a two week test that could prove it wrong.",
      "3. Set the kill criterion and share it with someone who will hold you to it.",
      "4. Reconvene the board with the results.",
    ].join("\n");
  }
  const isCritique = /critique and revise/i.test(prompt);
  const opener = pick(OPENERS[memberId] ?? ["Here is my view."], rand);
  const lines: string[] = [opener, ""];
  if (isCritique) {
    lines.push("**Critique**");
    for (let i = 0; i < 2; i++) {
      const other = pick(NAMES.filter((n) => n.toLowerCase() !== memberId), rand);
      lines.push(`* ${pick(CRITIQUES, rand).replace("{other}", other)}`);
    }
    lines.push("", "**Revised position**");
  } else {
    lines.push("**My view**");
  }
  const used = new Set<string>();
  while (used.size < 3) used.add(pick(POINTS, rand));
  for (const p of used) lines.push(`* ${p}`);
  lines.push("", `Bottom line: ${pick(POINTS, rand)}`);
  return lines.join("\n");
}

export interface MockOptions {
  fail?: boolean;
  /** Simulate a provider that sends no usage report. */
  noUsage?: boolean;
  /** Multiplier for delays; tests use 0 for speed. */
  speed?: number;
}

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (ms <= 0) return resolve();
    const t = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(signal.reason ?? new Error("Aborted"));
      },
      { once: true },
    );
  });
}

export function mockUsage(input: string, output: string) {
  return { inputTokens: Math.ceil(input.length / 4) + 12, outputTokens: Math.ceil(output.length / 4) };
}

export function createMockAdapter(memberId: string, opts: MockOptions = {}): ProviderAdapter {
  const speed = opts.speed ?? 1;
  return {
    memberId,
    model: `mock-${memberId}`,
    async stream(req: StreamRequest): Promise<StreamResult> {
      const prompt = req.messages.map((m) => m.content).join("\n");
      const full = buildMockAnswer(memberId, prompt, req.system);
      await sleep(speed * (300 + Math.random() * 1200), req.signal);
      const tokens = full.match(/\S+\s*/g) ?? [];
      let text = "";
      const failAt = opts.fail ? Math.floor(tokens.length / 3) : -1;
      for (let i = 0; i < tokens.length; i++) {
        if (i === failAt) throw new Error("Mock failure: simulated 429 rate limit");
        text += tokens[i];
        req.onToken(tokens[i]);
        if (i % 3 === 0) await sleep(speed * (15 + Math.random() * 45), req.signal);
      }
      const citations =
        memberId === "perplexity"
          ? [
              { url: "https://example.com/market-report-2026", title: "Market report 2026 (mock)" },
              { url: "https://example.org/industry-survey", title: "Industry survey (mock)" },
            ]
          : undefined;
      return {
        text,
        // Roughly how real tokenizers count English: about 4 characters per token.
        usage: opts.noUsage ? undefined : mockUsage(req.system + prompt, text),
        citations,
      };
    },
  };
}
