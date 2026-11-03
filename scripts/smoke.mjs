// End to end smoke test against a running server (default http://localhost:3000).
// Usage: MOCK_MODE=true npm run dev   (in another terminal), then: npm run smoke
const base = process.env.SMOKE_URL ?? "http://localhost:3000";

const board = await fetch(`${base}/api/board`).then((r) => r.json());
console.log(`Board: ${board.members.filter((m) => m.configured).length}/${board.members.length} seats ready, mock=${board.mock}`);

const res = await fetch(`${base}/api/debate`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ question: "Should we expand to a second city next year?", rounds: 2 }),
});
if (!res.ok) throw new Error(`HTTP ${res.status}`);

// Switch one member off mid debate through the control endpoint.
const SWITCH_OFF = process.env.SMOKE_SWITCH_OFF ?? "grok";
let control = null;
let switched = false;
let cancelled = null;

const decoder = new TextDecoder();
let buf = "";
const counts = {};
const order = [];
let verdict = "";
const t0 = Date.now();
for await (const chunk of res.body) {
  buf += decoder.decode(chunk, { stream: true });
  const blocks = buf.split("\n\n");
  buf = blocks.pop();
  for (const b of blocks) {
    const line = b.split("\n").find((l) => l.startsWith("data:"));
    if (!line) continue;
    const e = JSON.parse(line.slice(5));
    counts[e.type] = (counts[e.type] ?? 0) + 1;
    if (e.type === "session" && e.sessionId) control = { sessionId: e.sessionId, token: e.controlToken };
    if (e.type === "token" && e.memberId === SWITCH_OFF && control && !switched) {
      switched = true;
      const r = await fetch(`${base}/api/debate/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...control, memberId: SWITCH_OFF, on: false }),
      });
      console.log(`  switched ${SWITCH_OFF} off: HTTP ${r.status}`);
    }
    if (e.type === "member_cancelled") cancelled = e;
    if (e.type === "halted") order.push(`halted: ${e.reason}`);
    if (e.type === "round") order.push(`round ${e.round}`);
    if (e.type === "verdict_start") order.push(`verdict by ${e.chair.name}${e.chair.fallback ? " (fallback)" : ""}`);
    if (e.type === "member_error") console.log(`  error: ${e.memberId} round ${e.round}: ${e.error}`);
    if (e.type === "verdict_done") verdict = e.text;
    if (e.type === "done" || e.type === "fatal") order.push(e.type);
  }
}
console.log("Flow:", order.join(" -> "));
console.log("Event counts:", counts);
console.log(`Took ${((Date.now() - t0) / 1000).toFixed(1)}s`);
if (switched && !cancelled) {
  console.error(`FAIL: ${SWITCH_OFF} was switched off but its call was not cancelled`);
  process.exit(1);
}
if (cancelled) console.log(`  ${cancelled.memberId} cancelled in round ${cancelled.round}, estimated usage`, cancelled.usage);
if (!verdict) {
  console.error("FAIL: no verdict produced");
  process.exit(1);
}
console.log("Verdict preview:\n" + verdict.split("\n").slice(0, 4).join("\n"));
console.log("PASS");
