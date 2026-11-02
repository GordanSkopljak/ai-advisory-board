import Anthropic from "@anthropic-ai/sdk";
import type { ProviderAdapter, StreamRequest, StreamResult } from "./types";

export function createAnthropicAdapter(memberId: string, apiKey: string, model: string): ProviderAdapter {
  const client = new Anthropic({ apiKey, maxRetries: 1 });
  return {
    memberId,
    model,
    async stream(req: StreamRequest): Promise<StreamResult> {
      const stream = client.messages.stream(
        {
          model,
          max_tokens: req.maxTokens,
          system: req.system,
          messages: req.messages,
        },
        { signal: req.signal },
      );
      let text = "";
      stream.on("text", (delta: string) => {
        text += delta;
        req.onToken(delta);
      });
      const final = await stream.finalMessage();
      return {
        text,
        usage: { inputTokens: final.usage?.input_tokens, outputTokens: final.usage?.output_tokens },
      };
    },
  };
}
