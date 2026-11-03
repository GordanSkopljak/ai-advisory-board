import type { SessionState, SwitchRecord } from "./session";
import { totalUsage } from "./session";

export function describeSwitch(r: SwitchRecord): string {
  if (r.stage === "before") return "before the debate";
  if (r.stage === "verdict") return "while the verdict was being written";
  return `during round ${r.round}`;
}

export function sessionToMarkdown(s: SessionState): string {
  const out: string[] = [];
  const nameOf = (id: string) => s.members.find((m) => m.id === id)?.name ?? id;
  out.push("# AI Advisory Board session", "");
  out.push(`*Date:* ${new Date(s.createdAt).toISOString()}  `);
  out.push(`*Rounds:* ${s.rounds}${s.mock ? "  \n*Mode:* mock (fake answers)" : ""}`, "");
  out.push("## Question", "", s.question, "");

  out.push("## Board", "");
  const offAtEnd = new Set(s.off ?? []);
  for (const m of s.members) {
    const state = m.missing ? (m.missing === "model" ? "no model configured" : "no key configured") : (m.model ?? "");
    const off = offAtEnd.has(m.id) ? " (switched off)" : "";
    out.push(`* **${m.name}** (${m.vendor})${m.isHead ? ", Head of the Board" : ""}: ${state}${off}`);
  }
  out.push("");

  const log = s.switchLog ?? [];
  if (log.length) {
    out.push("## Switched off", "");
    for (const r of log) {
      const time = new Date(r.at).toISOString();
      out.push(`* **${nameOf(r.memberId)}** switched ${r.on ? "back on" : "off"} ${describeSwitch(r)} (${time})`);
    }
    out.push("");
  }

  if (s.phase === "halted" && s.error) out.push(`> Debate stopped: ${s.error}`, "");

  for (let r = 1; r <= s.rounds; r++) {
    const skipped = s.skippedRounds?.find((x) => x.round === r);
    if (skipped) {
      out.push(`## Round ${r}: skipped`, "", `> ${skipped.reason}`, "");
      continue;
    }
    const any = s.members.some((m) => s.answers[m.id]?.[r]);
    if (!any) continue;
    out.push(`## Round ${r}${r === 1 ? ": independent answers" : ": critique and revise"}`, "");
    for (const m of s.members) {
      const a = s.answers[m.id]?.[r];
      if (!a) continue;
      out.push(`### ${m.name}`, "");
      if (a.status === "error") out.push(`> Error: ${a.error ?? "unknown"}`, "");
      if (a.status === "off") {
        out.push(
          `> Switched off during this round.${a.text ? " The partial answer below was not passed to later rounds or the verdict." : ""}`,
          "",
        );
      }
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
  else out.push(`> ${v.error ?? s.error ?? "No verdict was produced."}`, "");

  const usageLines = s.members
    .filter((m) => !m.missing)
    .map((m) => {
      const u = totalUsage(s, m.id);
      if (!u) {
        const touched = Object.keys(s.answers[m.id] ?? {}).length > 0 || v.chair?.memberId === m.id;
        return touched ? `| ${m.name} | No usage data | No usage data | |` : null;
      }
      const notes = [u.estimated ? "includes an estimate for a call cut short by a switch off" : "", u.missing ? `${u.missing} call(s) without usage data` : ""]
        .filter(Boolean)
        .join("; ");
      return `| ${m.name} | ${u.inputTokens} | ${u.outputTokens} | ${notes} |`;
    })
    .filter(Boolean);
  if (usageLines.length) {
    out.push(
      "## Approximate token usage",
      "",
      "| Member | Input | Output | Notes |",
      "| --- | --- | --- | --- |",
      ...(usageLines as string[]),
      "",
    );
  }
  return out.join("\n");
}
