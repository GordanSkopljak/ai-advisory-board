# Decisions made during the overnight build

Each item is a call I made without the owner. Revisit any of them freely.

## Stack and versions

1. **Next.js 16 (App Router), React 19, TypeScript 5, Tailwind CSS 4.** Latest stable versions on npm at build time. TypeScript is pinned to 5.x because the new 7.x line is not yet what Next's type checking expects.
2. **Official SDKs:** `@anthropic-ai/sdk` for Claude, `@google/genai` for Gemini, `openai` for OpenAI and every OpenAI compatible provider (DeepSeek, Kimi, Perplexity, Grok), with different base URLs.
3. **Vitest** for tests: fast, TypeScript native, no extra config.
4. **System fonts instead of `next/font/google`.** Google Fonts are fetched at build time; that fails on offline or locked down machines. System font stacks avoid that risk.
5. **`react-markdown` + `remark-gfm`** to render answers. It does not render raw HTML, so model output cannot inject markup.

## Streaming

6. **Server-Sent Events over a POST `fetch`**, not `EventSource`. `EventSource` only supports GET, and the question can be long. The client reads the stream with `fetch` and a small SSE parser (`src/lib/session.ts`).
7. **One typed event stream** (`src/lib/debate/events.ts`) for the whole session: `session`, `round`, `member_status`, `token`, `member_done`, `member_error`, `verdict_start`, `verdict_token`, `verdict_done`, `verdict_error`, `done`, `fatal`. The server stays stateless; the browser rebuilds state with a pure reducer, which is also unit tested.
8. **Client batches events per animation frame** so seven parallel token streams do not cause seven re-renders per token.
9. **A 15 second keep alive comment** is sent so proxies do not drop the connection while models think.
10. **Browser disconnect or Stop aborts every provider call**, so you do not pay for tokens nobody reads.

## Configuration

11. **Model names are required env vars with no code defaults** (as the spec asks). A seat with a key but no model shows "No model configured" and sits out.
12. **Base URLs have code defaults** (the providers' public endpoints) and can be overridden by env vars. They are not model names, and defaulting them removes a common setup mistake. `.env.example` lists every base URL variable, empty.
13. **Example model ids appear only as comments in `.env.example`.** I checked current ids online (Nov 2026) but provider docs disagreed or were unreachable for some, so they are marked "verify before use".
14. **All board content (names, roles, colors, prompts, fallback order) is in one file, `config/board.ts`.** TypeScript instead of JSON/YAML so prompts can be functions with typed inputs.
15. **Output length:** `MAX_OUTPUT_TOKENS` default 1500 per answer, double for the verdict. Prompts also ask for about 350 words so seven panels stay readable.
16. **OpenAI gets no output token limit parameter** (`tokenLimitParam: "none"`). Current OpenAI reasoning models reject `max_tokens`, and a small `max_completion_tokens` can be consumed entirely by hidden reasoning, giving empty answers. Gemini gets no `maxOutputTokens` for the same reason. The other OpenAI compatible providers get `max_tokens`. Adjust per seat in `config/board.ts`.
17. **Usage in streams:** `stream_options.include_usage` is requested only from OpenAI, DeepSeek and Grok. Kimi and Perplexity report usage without it, and sending unknown options to some compatible APIs can cause a 400. Usage is read from `chunk.usage` or `choices[0].usage`.
18. **Timeout default 120 s per call** (`PROVIDER_TIMEOUT_MS`, clamped 5 s to 10 min). Reasoning models can take over a minute on a long critique round. The timeout both aborts the request and races it, in case an SDK ignores the abort signal. SDK retries are set to 1.

## Debate logic

19. **Round N (N > 1) receives the successful answers from round N minus 1 only**, not the whole history, to keep prompts short. The verdict receives every round.
20. **A seat that failed in round 1 still takes part in round 2** (it may have been a transient error). Its own answer is just absent from the prompt.
21. **If no seat answers in a round, later rounds are skipped** and the verdict reports that there is nothing to synthesize.
22. **Empty answers count as errors.**
23. **Verdict fallback:** Claude first. If Claude has no key, or fails while writing, the next seat in `VERDICT_FALLBACK_ORDER` (ChatGPT, Gemini, DeepSeek, Grok, Kimi, Perplexity) takes over, preferring seats that succeeded in the last round. Every attempt and reason is shown in the UI and the export. Perplexity is last because its search grounding is less suited to pure synthesis.
24. **Per panel errors are short and redacted.** HTTP status codes are mapped to plain hints (401 "Invalid API key", 429 "Rate limited or out of credits") and anything that looks like a key is replaced with `[redacted]`.
25. **Partial text is kept when a stream fails mid answer**, shown above the error, but it is not passed to later rounds.

## Mock mode

26. **`MOCK_MODE=true` replaces every seat with a mock adapter**, regardless of keys, so the whole app runs with zero keys. Answers are deterministic per member and prompt, streamed word by word with random delays. Perplexity returns example.com citations.
27. **Two extra mock switches**, `MOCK_FAIL_MEMBERS` and `MOCK_MISSING_MEMBERS`, so failure isolation, "No key" panels and the verdict fallback can be seen without real keys.

## UI

28. **History in browser localStorage, not SQLite.** No native module to compile, works on any host, and sessions are personal to the browser anyway. Up to 50 sessions; on quota errors the oldest are dropped. Downside: history does not follow you across browsers (see TODO).
29. **Only finished, stopped or failed sessions are saved**, when the stream ends. Opening a history item while a debate runs cancels that debate.
30. **Panel tabs follow the live round** until the user clicks a tab; a "Follow live" link restores that.
31. **Grid:** 1 column on phones, 2 on tablets, 3 on laptops, 4 on very wide screens. The verdict sits full width below.
32. **Dark by default with a light mode toggle**, stored in localStorage and applied before paint to avoid a flash.
33. **Rounds can be chosen on the landing screen** (1, 2, 3), defaulting to `DEBATE_ROUNDS`.
34. **Question limit 8000 characters**, validated on the server.

## Process

35. **Real provider calls were not tested** because the build ran without real keys and the sandbox blocks provider hosts. With fake keys the app correctly showed per panel connection errors, marked the other seats "No key configured", and finished the session. Everything else was verified in mock mode, including a headless browser run on desktop and mobile widths.
