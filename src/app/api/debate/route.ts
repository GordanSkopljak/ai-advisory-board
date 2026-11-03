import { randomBytes, randomUUID } from "node:crypto";
import { registerDebate } from "@/lib/debate/control";
import { runDebate } from "@/lib/debate/orchestrator";
import type { DebateEvent } from "@/lib/debate/events";
import { Switchboard } from "@/lib/debate/switchboard";
import { buildSeats, settings } from "@/lib/providers/registry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Allow long debates on hosts that honour this (e.g. Vercel).
export const maxDuration = 800;

const MAX_QUESTION = 8000;

export async function POST(request: Request) {
  let body: { question?: unknown; rounds?: unknown; off?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const question = typeof body.question === "string" ? body.question.trim() : "";
  if (!question) return Response.json({ error: "Question is required" }, { status: 400 });
  if (question.length > MAX_QUESTION) {
    return Response.json({ error: `Question is too long (max ${MAX_QUESTION} characters)` }, { status: 400 });
  }

  const cfg = settings();
  const rounds = typeof body.rounds === "number" ? body.rounds : cfg.rounds;
  const seats = buildSeats();
  const known = new Set(seats.map((s) => s.member.id));
  const off = Array.isArray(body.off) ? body.off.filter((x): x is string => typeof x === "string" && known.has(x)) : [];
  const switchboard = new Switchboard(off);
  const sessionId = randomUUID();
  const controlToken = randomBytes(24).toString("base64url");
  const unregister = registerDebate(
    sessionId,
    controlToken,
    switchboard,
    seats.filter((s) => s.adapter).map((s) => s.member.id),
  );
  const encoder = new TextEncoder();
  const abort = new AbortController();
  request.signal.addEventListener("abort", () => abort.abort(new Error("Client disconnected")), { once: true });

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (e: DebateEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`));
        } catch {
          closed = true;
        }
      };
      // Keep proxies from closing an idle connection while models think.
      const ping = setInterval(() => {
        if (!closed) {
          try {
            controller.enqueue(encoder.encode(`: ping\n\n`));
          } catch {
            closed = true;
          }
        }
      }, 15_000);
      try {
        await runDebate({
          question,
          seats,
          rounds,
          timeoutMs: cfg.timeoutMs,
          maxTokens: cfg.maxTokens,
          mock: cfg.mock,
          emit: send,
          signal: abort.signal,
          switchboard,
          sessionId,
          controlToken,
        });
      } catch (err) {
        send({ type: "fatal", error: err instanceof Error ? err.message : "Unexpected server error" });
      } finally {
        unregister();
        clearInterval(ping);
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {}
        }
      }
    },
    cancel() {
      abort.abort(new Error("Client disconnected"));
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
