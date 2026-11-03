import type { SessionState } from "./session";

export function sessionToMarkdown(s: SessionState): string {
  const out: string[] = [];
  out.push("# AI Advisory Board session", "");
  out.push(`*Date:* ${new Date(s.createdAt).toISOString()}  `);
  out.push(`*Rounds:* ${s.rounds}${s.mock ? "  \n*Mode:* mock (fake answers)" : ""}`, "");
  out.push("## Question", "", s.question, "");

  out.push("## Board", "");
  for (const m of s.members) {
    const state = m.missing ? (m.missing === "model" ? "no model configured" : "no key configured") : (m.model ?? "");
    out.push(`* **${m.name}** (${m.vendor})${m.isHead ? ", Head of the Board" : ""}: ${state}`);
  }
  out.push("");

  for (let r = 1; r <= s.rounds; r++) {
    const any = s.members.some((m) => s.answers[m.id]?.[r]);
    if (!any) continue;
    out.push(`## Round ${r}${r === 1 ? ": independent answers" : ": critique and revise"}`, "");
    for (const m of s.members) {
      const a = s.answers[m.id]?.[r];
      if (!a) continue;
      out.push(`### ${m.name}`, "");
      if (a.status === "error") out.push(`> Error: ${a.error ?? "unknown"}`, "");
      if (a.text) out.push(a.text.trim(), "");
      if (a.citations?.length) {
        out.push("**Sources**", "");
        a.citations.forEach((c, i) => out.push(`${i + 1}. [${c.title ?? c.url}](${c.url})`));
        out.push("");
      }
    }
  }

  out.push("## Verdict", "");
  const v = s.verdict;
  if (v.chair) {
    out.push(
      `*Written by ${v.chair.name}${v.chair.fallback ? ` as acting Head of the Board${v.chair.reason ? ` (${v.chair.reason})` : ""}` : ", Head of the Board"}*`,
      "",
    );
  }
  if (v.text) out.push(v.text.trim(), "");
  else out.push(`> ${v.error ?? "No verdict was produced."}`, "");

  const usageLines = s.members
    .map((m) => {
      let i = 0;
      let o = 0;
      let any = false;
      for (const a of Object.values(s.answers[m.id] ?? {})) {
        if (a.usage) {
          any = true;
          i += a.usage.inputTokens ?? 0;
          o += a.usage.outputTokens ?? 0;
        }
      }
      if (v.chair?.memberId === m.id && v.usage) {
        any = true;
        i += v.usage.inputTokens ?? 0;
        o += v.usage.outputTokens ?? 0;
      }
      return any ? `| ${m.name} | ${i} | ${o} |` : null;
    })
    .filter(Boolean);
  if (usageLines.length) {
    out.push("## Approximate token usage", "", "| Member | Input | Output |", "| --- | --- | --- |", ...(usageLines as string[]), "");
  }
  return out.join("\n");
}
