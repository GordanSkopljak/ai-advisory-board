# TODO and known gaps

## Verify first (needs real keys)

* [ ] Run one session with real keys for every provider. The adapters follow each SDK's documented streaming API but were only exercised in mock mode (the build sandbox could not reach provider hosts).
* [ ] Confirm current model ids per provider and put them in `.env.local`. Check that `stream_options.include_usage` is accepted by DeepSeek and Grok, and that Kimi and Perplexity return usage.
* [ ] Confirm Perplexity's citation format for the model you choose (`citations` URL list vs `search_results` objects; both are handled).
* [ ] Check behavior of thinking models (DeepSeek reasoner, Gemini Pro, OpenAI reasoning): reasoning text is not shown, only the final answer. Consider streaming reasoning into a collapsible section.

## Verify first: prices

* [ ] Check every price in `config/pricing.ts` against the providers' official pricing pages; all are marked "verify before use" and several third party sources disagreed. Add prices for the exact model ids you use (for example `grok-4.6` from `.env.example` has no price yet).
* [ ] Set `USD_TO_EUR_RATE` to a current rate; the 0.87 default is from mid 2026.
* [ ] Perplexity per search fees, cache discounts and long context surcharges are not in the estimate.

## Product

* [ ] Inline citation links: turn `[1]` markers in Perplexity answers into links to the matching source.
* [ ] Follow up questions to the board in the same session, keeping context.
* [ ] A "disagreement map" view that highlights where members changed their minds between rounds.
* [ ] Retry button on a single failed panel.
* [ ] Share link or PDF export in addition to Markdown.
* [ ] Attachments (documents, spreadsheets) as context for the question.

* [ ] Estimate tokens for calls that time out or fail mid stream too (only switched off calls are estimated now).
* [ ] Read usage from the stream start where a provider sends it (Anthropic's `message_start` carries input tokens), so a switched off call can report real input tokens instead of an estimate.
* [ ] Usage dashboard: a budget alert, and grouping by model id when a member's model changes over time.

## Engineering

* [ ] The control endpoint keeps running debates in memory. On serverless or multi instance hosts a switch request can land on another instance and fail (the UI reverts the switch and shows the error). Use a shared store such as Redis, or sticky sessions.
* [ ] Usage data lives in localStorage like the history; it does not follow you across browsers.

* [ ] History lives in localStorage only. Move to SQLite or a hosted DB if you want history across devices.
* [ ] A running debate is lost if you reload the page; persist partial state as it streams.
* [ ] No authentication or rate limiting on `/api/debate`. Anyone who can reach the server can spend your API credits. Add auth before deploying publicly.
* [ ] Long Round 2 and 3 prompts grow with seven full answers. Consider summarizing answers before the critique round for very long sessions.
* [ ] Add Playwright end to end tests to CI (a manual headless run was done during the build).
* [ ] Add ESLint (the `lint` script currently runs the TypeScript checker only).
* [ ] Serverless hosts may cap request duration; `maxDuration` is set to 800 s on the debate route but check your plan's limit.
