export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface Usage {
  inputTokens?: number;
  outputTokens?: number;
  /**
   * True when the numbers are an estimate made by this app (about 4
   * characters per token), not reported by the provider. Used for calls that
   * were cancelled because the member was switched off: the provider was
   * still working and billing, but never sent a usage report.
   */
  estimated?: boolean;
}

export interface Citation {
  url: string;
  title?: string;
}

export interface StreamRequest {
  system: string;
  messages: ChatMessage[];
  maxTokens: number;
  signal: AbortSignal;
  /** Called with every text delta as it arrives. */
  onToken: (delta: string) => void;
}

export interface StreamResult {
  text: string;
  usage?: Usage;
  citations?: Citation[];
}

/**
 * Shared shape every provider implements. Errors are reported by throwing
 * (or rejecting); the orchestrator turns them into per panel errors.
 */
export interface ProviderAdapter {
  /** Member id this adapter serves. */
  memberId: string;
  /** Model name shown in the UI. */
  model: string;
  stream(req: StreamRequest): Promise<StreamResult>;
}
