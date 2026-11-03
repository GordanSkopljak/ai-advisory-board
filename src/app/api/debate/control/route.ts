import { controlDebate } from "@/lib/debate/control";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Flip one member's switch in a running debate.
 * Body: { sessionId, token, memberId, on }. The token comes from the
 * debate's `session` event and is only known to the browser that started it.
 * Switching off aborts that member's running provider call at once.
 */
export async function POST(request: Request) {
  let body: { sessionId?: unknown; token?: unknown; memberId?: unknown; on?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const { sessionId, token, memberId, on } = body;
  if (typeof sessionId !== "string" || typeof token !== "string" || typeof memberId !== "string" || typeof on !== "boolean") {
    return Response.json({ error: "Expected { sessionId, token, memberId, on }" }, { status: 400 });
  }
  const r = controlDebate(sessionId, token, memberId, on);
  if (!r.ok) return Response.json({ error: r.error }, { status: r.status });
  return Response.json({ ok: true, changed: r.changed });
}
