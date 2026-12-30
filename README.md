# AI Advisory Board

Bring a problem to a board of up to seven AI advisors and watch them debate it live. Each seat is a different model provider. They answer independently, then read and critique each other, and finally Claude, as Head of the Board, delivers one synthesized verdict.

[![A real board session: Claude, DeepSeek and Perplexity answer, critique each other, and Claude writes the verdict](docs/demo.gif)](docs/demo.mp4)

*A real session recorded on 3 November 2026, sped up to 20 seconds. Only three of the seven seats had keys that day (Claude, DeepSeek and Perplexity); the other four show "No key configured" and the debate runs without them. Click the animation for a sharper MP4.*

| Seat | Provider | Role on the board |
| --- | --- | --- |
| Claude | Anthropic | Head of the Board, debates and writes the verdict |
| Gemini | Google | Systems thinker, second order effects |
| DeepSeek | DeepSeek (OpenAI compatible) | Rigorous analyst, logic and numbers |
| Kimi | Moonshot AI (OpenAI compatible) | Contrarian, the option nobody considers |
| Perplexity | Perplexity (Agent API, `/v1/responses`) | Live facts and sources, shown as citations |
| ChatGPT | OpenAI | Pragmatic operator, execution and cost |
| Grok | xAI (OpenAI compatible) | Blunt risk assessor |

## How the debate works

1. **Round 1, independent answers.** Every seat gets your problem and answers alone. All seven run in parallel and stream at the same time.
2. **Round 2, critique and revise.** Every seat sees all Round 1 answers, names where others are wrong, weak or incomplete, and gives a revised position. With 3 rounds, Round 3 repeats this on the Round 2 answers.
3. **Final verdict.** The Head of the Board reads the full debate and writes: the recommendation, where the board agrees, where it still disagrees and why, a confidence level (Low, Medium, High) and concrete next steps.

Rounds are configurable from 1 to 3 (default 2), on the landing screen or with `DEBATE_ROUNDS`.

Every seat has an **on-off switch**, on the landing screen before the debate and on its panel during it (see below). A seat without a key sits out and shows **No key configured**. A seat that fails (timeout, rate limit, bad key) shows the error in its own panel only; the session continues. If Claude has no key or fails while writing the verdict, the next available seat writes it and the UI says so.

## Switching members on and off

* Before a debate, the landing screen shows all seven seats with a switch each. Switched off seats do not take part in any round. The subtitle counts the members that will actually take part ("Two AI advisors answer on their own...") and updates live; with one member the critique rounds are skipped, and if Claude is off it names who will write the verdict.
* During a debate, the switch sits under each panel's status label. **Off** cancels that member's running API call at once, so no more tokens are spent. Its partial text stays visible but is not passed to later rounds or the verdict; the other members carry on. **On** brings it back from the next round.
* If Claude is off, the verdict goes to the next member in `VERDICT_FALLBACK_ORDER` and the verdict panel says why. If every member is off, the debate stops with a message.
* Seats without a key or model show a disabled switch with the reason.
* Switch settings are remembered in this browser (localStorage). Saved sessions and Markdown exports list who was switched off and when.

## Usage dashboard

Open **Usage** in the header (`/usage`). It shows, for the last 7 days, 30 days or all time:

1. Totals: estimated cost, number of debates, tokens in and out, and how many calls had no usage data.
2. Per board member: tokens in, tokens out and cost, as a bar chart and a table.
3. Per debate: question, date, rounds, total tokens and cost. Click one for the breakdown by member and by round, including the verdict, plus who was switched off when.
4. Per round: how cost splits across Round 1, 2, 3 and the verdict.
5. Cost over time, by day.

**Export CSV** downloads one row per provider call. Costs are shown in euros, with dollars beside them, and are always **estimates**: prices come from [`config/pricing.ts`](config/pricing.ts) (USD per 1M input and output tokens, every entry marked *verify before use*) and the rate from `USD_TO_EUR_RATE` (default 0.87). The rate in use is shown on the page. A model missing from the price table still has its tokens counted; its cost shows as unpriced. A provider that returns no usage shows **No usage data**, never zero. When a member is switched off mid answer the provider sends no usage report, so the app estimates those tokens (about 4 characters per token) and marks them *est.*

Usage records are kept in this browser separately from the history list, so deleting a saved session does not erase its cost.

## Setup

Requires Node.js 20 or newer (tested on Node 22).

```bash
npm install
```

```bash
cp .env.example .env.local
```

Open `.env.local` and fill in an API key **and** a model name for each provider you want on the board. Any you leave empty simply sit out. Then:

```bash
npm run dev
```

Open http://localhost:3000, type your problem, press **Convene the Board**.

Keys are only read on the server (API route handlers). They are never sent to the browser. `.env.local` is git ignored.

## Mock mode (no keys needed)

```bash
MOCK_MODE=true npm run dev
```

Or put `MOCK_MODE=true` in `.env.local`. Every seat returns realistic fake answers that stream with small random delays, Perplexity returns fake citations, and the verdict follows the real structure. Two extra switches help you see failure handling:

* `MOCK_FAIL_MEMBERS=grok,kimi` makes those seats fail mid stream with a simulated rate limit.
* `MOCK_MISSING_MEMBERS=claude` makes those seats behave as if they had no key (try `claude` to see the verdict fallback).
* `MOCK_NO_USAGE_MEMBERS=kimi` makes those seats return answers without usage numbers ("No usage data" on the dashboard).
* `MOCK_SPEED=3` streams three times slower, so you have time to switch a member off mid answer.

Mock answers report realistic token counts (about 4 characters per token) and are priced as each provider's main model, so the usage dashboard shows plausible numbers without keys.

## Changing models

Model names live only in environment variables, never in code:

| Provider | Key | Model | Base URL (optional) |
| --- | --- | --- | --- |
| Anthropic | `ANTHROPIC_API_KEY` | `ANTHROPIC_MODEL` | |
| Google | `GEMINI_API_KEY` | `GEMINI_MODEL` | |
| DeepSeek | `DEEPSEEK_API_KEY` | `DEEPSEEK_MODEL` | `DEEPSEEK_BASE_URL` |
| Moonshot | `MOONSHOT_API_KEY` | `MOONSHOT_MODEL` | `MOONSHOT_BASE_URL` |
| Perplexity | `PERPLEXITY_API_KEY` | `PERPLEXITY_MODEL` | `PERPLEXITY_BASE_URL` |
| OpenAI | `OPENAI_API_KEY` | `OPENAI_MODEL` | `OPENAI_BASE_URL` |
| xAI | `XAI_API_KEY` | `XAI_MODEL` | `XAI_BASE_URL` |

Change the value and restart `npm run dev`. `.env.example` has example model ids in comments; check each provider's model list before using them, since ids change often.

Other settings: `DEBATE_ROUNDS` (1 to 3), `PROVIDER_TIMEOUT_MS` (per call, default 120000), `MAX_OUTPUT_TOKENS` (default 1500, verdict gets double), `USD_TO_EUR_RATE` (for the usage dashboard).

When you change a model, add its price to `config/pricing.ts`, or the dashboard counts its tokens without a cost.

## Changing member roles and prompts

Everything about the board itself is in one file: [`config/board.ts`](config/board.ts).

* `MEMBERS`: names, vendor labels, colors, the `role` sentence each member gets, and per provider options.
* `VERDICT_FALLBACK_ORDER`: who writes the verdict if Claude cannot.
* `memberSystemPrompt`, `round1Prompt`, `critiquePrompt`, `verdictSystemPrompt`, `verdictPrompt`: the full prompt text for every stage.

## Using the app

* Each panel shows the model, a status (Waiting, Thinking, Streaming, Done, Error, No key, Switched off), an on-off switch, the live answer, approximate token usage when the provider reports it, and Perplexity's sources.
* Round tabs on each panel switch between that member's answers per round. Panels follow the live round until you pick a tab; **Follow live** returns.
* **Stop** cancels a running session (all provider calls are aborted).
* **Export .md** downloads the question, every round, the verdict, who was switched off and when, and token usage as Markdown.
* The history sidebar keeps your last 50 sessions in this browser (localStorage). Click one to reopen it.
* Dark mode by default; the sun/moon button toggles light mode.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` / `npm start` | Production build and server |
| `npm test` | Unit tests (Vitest) for the orchestrator, switches, registry, client reducer, export, wording, pricing and usage |
| `npm run lint` | Type check |
| `npm run smoke` | End to end check against a running server: runs a full session over the real HTTP stream and switches Grok off mid answer through the control endpoint |

## Project layout

```
config/board.ts                 Seats, roles, prompts (edit me)
config/pricing.ts               Token prices per provider and model (verify and edit me)
src/lib/providers/              One adapter interface + Anthropic, Gemini, OpenAI compatible, mock
src/lib/providers/registry.ts   Builds seats from env vars, handles missing keys and mock mode
src/lib/debate/orchestrator.ts  Rounds, parallelism, timeouts, failure isolation, switches, verdict fallback
src/lib/debate/switchboard.ts   Per debate on-off state; aborts a member's running call when switched off
src/lib/debate/control.ts       Registry of running debates for the control endpoint
src/app/api/debate/route.ts     POST, streams debate events as Server-Sent Events
src/app/api/debate/control/     POST, switch one member on or off in a running debate
src/app/api/board/route.ts      GET, which seats are configured (no secrets)
src/lib/session.ts              Client side reducer that folds events into the UI state
src/lib/boardCopy.ts            Active member count and landing wording
src/lib/usage.ts                Usage and cost aggregation, CSV export
src/app/usage/page.tsx          Usage dashboard
src/components/                 Landing, panels, switches, charts, round indicator, verdict, history
tests/                          Vitest suites
```

See [`DECISIONS.md`](DECISIONS.md) for design choices and [`TODO.md`](TODO.md) for known gaps.
