import { GoogleGenAI } from "@google/genai";
import type { ProviderAdapter, StreamRequest, StreamResult } from "./types";

export function createGeminiAdapter(memberId: string, apiKey: string, model: string): ProviderAdapter {
  const ai = new GoogleGenAI({ apiKey });
  return {
    memberId,
    model,
    async stream(req: StreamRequest): Promise<StreamResult> {
      const response = await ai.models.generateContentStream({
        model,
        contents: req.messages.map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        })),
        config: {
          systemInstruction: req.system,
          // No maxOutputTokens: on thinking models it also caps the hidden
          // reasoning and can produce empty answers. Length is set in the prompt.
          abortSignal: req.signal,
        },
      });
      let text = "";
      let usage: StreamResult["usage"];
      for await (const chunk of response) {
        if (req.signal.aborted) throw req.signal.reason ?? new Error("Aborted");
        const delta = chunk.text;
        if (delta) {
          text += delta;
          req.onToken(delta);
        }
        if (chunk.usageMetadata) {
          usage = {
            inputTokens: chunk.usageMetadata.promptTokenCount,
            outputTokens: chunk.usageMetadata.candidatesTokenCount,
          };
        }
      }
      return { text, usage };
    },
  };
}
