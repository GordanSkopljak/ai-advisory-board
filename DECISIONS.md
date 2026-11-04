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

## Member on-off switches (second build)

36. **Cancel channel: a session id plus a separate control token, and `POST /api/debate/control`.** The SSE stream stays one way. When a debate starts, the server creates a random session id (UUID) and a separate random 192 bit control token, and sends both in the `session` event. The browser keeps the token in memory only (it is stripped before the event reaches saved state, so it never lands in history or exports) and sends `{ sessionId, token, memberId, on }` to the control endpoint. The token is compared in constant time. Without it nobody else can switch members in your debate, even if they learn the session id. Alternatives rejected: a WebSocket (a second transport for one button), and a fresh request per round (would lose live streaming and the server side abort). I did not add user authentication; that gap already exists for `/api/debate` (see TODO).
37. **Running debates live in an in-memory map on `globalThis`.** It is shared by every route bundle in one Node process, which is what `next dev` and `next start` give you. It does **not** work on serverless hosts that may route the control request to another instance; there the endpoint returns 404 and the UI shows the error and reverts the switch. A shared store (Redis) would fix that (see TODO).
38. **Switching off aborts the member's own AbortController at once** with a `SwitchedOffError`, and the call is also raced against that abort, so SDKs that ignore the signal cannot keep the round waiting. Tokens that arrive after the abort are dropped.
39. **Partial text of a switched off member stays on its panel but never reaches later rounds or the verdict.** Answers it *completed* before being switched off stay in the record: other members may already have critiqued them, and removing them would make those critiques refer to text that is not there.
40. **Switching on mid round rejoins from the next round.** Each round takes its participant list when it starts; nothing is restarted.
41. **One active member skips the critique rounds** (`round_skipped` event, shown in the round indicator and the export) but still writes the verdict, so the output keeps the same structure. The rule is "fewer than two members switched on when a critique round would start", which also covers members switched off mid debate.
42. **All members off stops the debate** with a `halted` event and a plain message, both before a round starts and when the last member is switched off mid round. The landing screen also disables Convene when nobody is active.
43. **Claude off triggers the normal verdict fallback**, with the reason "Claude is switched off". If the chair is switched off while writing the verdict, that call is aborted and the next candidate takes over. Candidates are re-checked before each attempt.
44. **Switch settings are one list of switched off member ids in localStorage** (`aab.switches.v1`). The same list is used for the next debate and for flips during a debate. If a flip fails on the server, the switch reverts and the panel shows why.
45. **After a debate ends, panel switches are disabled.** Flipping them would not change the finished debate. The landing screen is where the next board is set up.
46. **Flips made between pressing Convene and the server's first event are queued** and sent as soon as the control token arrives, so they are not lost.
47. **The system prompt counts active members**, not seats ("one of 4 active members"), and uses separate wording for a single member.

## Usage dashboard (second build)

48. **Every saved session now has a usage log**: one entry per provider call (member, round or verdict, tokens in and out, outcome). Calls whose provider sent no usage are logged with `reported: false` and shown as "No usage data", never as zero. Sessions saved before this change are rebuilt from their per round answers.
49. **Tokens of a call cut short by a switch off are estimated** (about 4 characters per token, prompt in and partial text out) and marked *estimated* everywhere. The provider was billing while it worked but never sends a usage report for an aborted stream, so the alternative was counting nothing, which understates cost. Calls that fail for other reasons (timeouts, errors) are not estimated; see TODO.
50. **Usage records are kept in their own localStorage key** (`aab.usage.v1`, up to 5000 debates), separate from the 50 session history. Deleting a history item should not make past spending disappear. The dashboard has its own "Clear usage records" button.
51. **Prices are a TypeScript table in `config/pricing.ts`**, USD per 1M input and output tokens at the standard tier, each marked `verify: "verify before use"`. I could not reach the providers' official pricing pages, and third party trackers disagreed for several models (Gemini 3.1 Pro, DeepSeek V4 Pro, Kimi); the entries note those conflicts. Cache discounts, batch rates, long context surcharges and Perplexity's per search fees are not modelled.
52. **Model to price matching:** exact id, or the longest listed id followed by `-` (dated snapshots). `gpt-5` never prices `gpt-5.5`. An unknown model gets **no** cost rather than a guessed one; its tokens still count and the page says it is unpriced.
53. **Mock models are priced as each provider's main model**, so the dashboard shows realistic numbers in mock mode. Mock sessions are tagged "mock" in the debate list.
54. **`USD_TO_EUR_RATE` is read on the server and sent with `/api/board`**, so the dashboard can stay a client page reading browser storage, and changing the rate needs only a restart, not a rebuild. Default 0.87 (EUR/USD was about 1.14 in mid 2026 per third party sources; verify). The page shows the rate in use and whether it is the default.
55. **Charts are hand written** (CSS bars and one SVG line), no chart library. Every chart is a single series in the accent color with direct labels and a table beside it; member colors appear only as small identity dots, because Grok's near white would vanish as a bar in light mode.
56. **Date ranges are rolling windows** (last 7 or 30 times 24 hours); days on the line chart are local calendar days and quiet days show as zero, which they are.
57. **CSV has one row per provider call.** Empty token and cost cells mean "no data"; costs are columns named `cost_usd_estimated` and `cost_eur_estimated`, with the rate on every row.

## Perplexity Agent API migration

* **Perplexity moved from `/chat/completions` (Sonar) to its Agent API (`/v1/responses`).** Sonar chat completion calls now fail with a 403 that points to the migration guide. Perplexity has its own adapter (`src/lib/providers/perplexityAgent.ts`), using the OpenAI SDK's `responses.create` against `https://api.perplexity.ai/v1`, which Perplexity documents as compatible.
* **`PERPLEXITY_MODEL` keeps working with old values.** `sonar` and `sonar-pro` map to effort `fast`, `sonar-reasoning-pro` to `low`, `sonar-deep-research` to `high`, as Perplexity's migration guide recommends. An effort level (`fast`, `low`, `medium`, `high`, `xhigh`) or a `provider/model` id is passed through. An older base URL without `/v1` is fixed automatically.
* **Sources** come from `response.reasoning.search_results` events and the final `search_results` output item; **usage** from `response.completed`.
* Verified against a local fake server that mimics the documented event stream; not yet against the live API from the build sandbox.

## DeepSeek and Kimi thinking models

* **DeepSeek thinks by default** (effort high). With a 1500 token cap the hidden reasoning used the whole budget and the answer came back empty. DeepSeek requests now send `thinking: {type: "disabled"}` (set in `config/board.ts` via `extraBody`). Recommended model name is `deepseek-flash`; `deepseek-v4-flash` is a legacy alias.
* **Kimi K2 is closed to new accounts** since 31 Oct 2026, which returns `404 Not found the model kimi-k2.6 or Permission denied`. Use `kimi-k3` or `kimi-k3.1-pro`. K3 always thinks (default effort `max`), so Kimi gets no output cap and `reasoning_effort: "low"`.
* **Clearer error** when a model returns only reasoning: the panel now says the budget went on hidden reasoning instead of "Empty response from model".
* Kimi K3 prices were not published in a form I could read, so the usage dashboard shows no price for it until one is added to `config/pricing.ts`.
