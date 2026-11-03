# AI Advisory Board

Bring a problem to a board of seven AI advisors and watch them debate it live. Each seat is a different model provider. They answer independently, then read and critique each other, and finally Claude, as Head of the Board, delivers one synthesized verdict.

| Seat | Provider | Role on the board |
| --- | --- | --- |
| Claude | Anthropic | Head of the Board, debates and writes the verdict |
| Gemini | Google | Systems thinker, second order effects |
| DeepSeek | DeepSeek (OpenAI compatible) | Rigorous analyst, logic and numbers |
| Kimi | Moonshot AI (OpenAI compatible) | Contrarian, the option nobody considers |
| Perplexity | Perplexity (OpenAI compatible) | Live facts and sources, shown as citations |
| ChatGPT | OpenAI | Pragmatic operator, execution and cost |
| Grok | xAI (OpenAI compatible) | Blunt risk assessor |

## How the debate works

1. **Round 1, independent answers.** Every seat gets your problem and answers alone. All seven run in parallel and stream at the same time.
2. **Round 2, critique and revise.** Every seat sees all Round 1 answers, names where others are wrong, weak or incomplete, and gives a revised position. With 3 rounds, Round 3 repeats this on the Round 2 answers.
3. **Final verdict.** The Head of the Board reads the full debate and writes: the recommendation, where the board agrees, where it still disagrees and why, a confidence level (Low, Medium, High) and concrete next steps.

Rounds are configurable from 1 to 3 (default 2), on the landing screen or with `DEBATE_ROUNDS`.

A seat without a key sits out and shows **No key configured**. A seat that fails (timeout, rate limit, bad key) shows the error in its own panel only; the session continues. If Claude has no key or fails while writing the verdict, the next available seat writes it and the UI says so.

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

Other settings: `DEBATE_ROUNDS` (1 to 3), `PROVIDER_TIMEOUT_MS` (per call, default 120000), `MAX_OUTPUT_TOKENS` (default 1500, verdict gets double).

## Changing member roles and prompts

Everything about the board itself is in one file: [`config/board.ts`](config/board.ts).

* `MEMBERS`: names, vendor labels, colors, the `role` sentence each member gets, and per provider options.
* `VERDICT_FALLBACK_ORDER`: who writes the verdict if Claude cannot.
* `memberSystemPrompt`, `round1Prompt`, `critiquePrompt`, `verdictSystemPrompt`, `verdictPrompt`: the full prompt text for every stage.

## Using the app

* Each panel shows the model, a status (Waiting, Thinking, Streaming, Done, Error, No key), the live answer, approximate token usage when the provider reports it, and Perplexity's sources.
* Round tabs on each panel switch between that member's answers per round. Panels follow the live round until you pick a tab; **Follow live** returns.
* **Stop** cancels a running session (all provider calls are aborted).
* **Export .md** downloads the question, every round, the verdict and token usage as Markdown.
* The history sidebar keeps your last 50 sessions in this browser (localStorage). Click one to reopen it.
* Dark mode by default; the sun/moon button toggles light mode.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` / `npm start` | Production build and server |
| `npm test` | Unit tests (Vitest) for the orchestrator, registry, client reducer and export |
| `npm run lint` | Type check |
| `npm run smoke` | End to end check against a running server: runs a full session over the real HTTP stream |

## Project layout

```
config/board.ts                 Seats, roles, prompts (edit me)
src/lib/providers/              One adapter interface + Anthropic, Gemini, OpenAI compatible, mock
src/lib/providers/registry.ts   Builds seats from env vars, handles missing keys and mock mode
src/lib/debate/orchestrator.ts  Rounds, parallelism, timeouts, failure isolation, verdict fallback
src/app/api/debate/route.ts     POST, streams debate events as Server-Sent Events
src/app/api/board/route.ts      GET, which seats are configured (no secrets)
src/lib/session.ts              Client side reducer that folds events into the UI state
src/components/                 Landing, panels, round indicator, verdict, history
tests/                          Vitest suites
```

See [`DECISIONS.md`](DECISIONS.md) for design choices and [`TODO.md`](TODO.md) for known gaps.
