# TODO and known gaps

## Verify first (needs real keys)

* [ ] Run one session with real keys for every provider. The adapters follow each SDK's documented streaming API but were only exercised in mock mode (the build sandbox could not reach provider hosts).
* [ ] Confirm current model ids per provider and put them in `.env.local`. Check that `stream_options.include_usage` is accepted by DeepSeek and Grok, and that Kimi and Perplexity return usage.
* [ ] Confirm Perplexity's citation format for the model you choose (`citations` URL list vs `search_results` objects; both are handled).
* [ ] Check behavior of thinking models (DeepSeek reasoner, Gemini Pro, OpenAI reasoning): reasoning text is not shown, only the final answer. Consider streaming reasoning into a collapsible section.

## Product

* [ ] Inline citation links: turn `[1]` markers in Perplexity answers into links to the matching source.
* [ ] Let the user pick which seats sit on the board per session.
* [ ] Follow up questions to the board in the same session, keeping context.
* [ ] Per session cost estimate from token usage and a price table.
* [ ] A "disagreement map" view that highlights where members changed their minds between rounds.
* [ ] Retry button on a single failed panel.
* [ ] Share link or PDF export in addition to Markdown.
* [ ] Attachments (documents, spreadsheets) as context for the question.

## Engineering

* [ ] History lives in localStorage only. Move to SQLite or a hosted DB if you want history across devices.
* [ ] A running debate is lost if you reload the page; persist partial state as it streams.
* [ ] No authentication or rate limiting on `/api/debate`. Anyone who can reach the server can spend your API credits. Add auth before deploying publicly.
* [ ] Long Round 2 and 3 prompts grow with seven full answers. Consider summarizing answers before the critique round for very long sessions.
* [ ] Add Playwright end to end tests to CI (a manual headless run was done during the build).
* [ ] Add ESLint (the `lint` script currently runs the TypeScript checker only).
* [ ] Serverless hosts may cap request duration; `maxDuration` is set to 800 s on the debate route but check your plan's limit.
