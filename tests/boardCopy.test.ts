import { describe, expect, it } from "vitest";
import { MEMBERS } from "@config/board";
import { activeSeats, boardSubtitle, countWord, expectedChair } from "@/lib/boardCopy";

const seats = MEMBERS.map((m) => ({ id: m.id, name: m.name, configured: true }));

describe("dynamic member count wording", () => {
  it("counts only configured, switched on members", () => {
    const s = seats.map((x) => (x.id === "grok" ? { ...x, configured: false } : x));
    expect(activeSeats(s, ["kimi"]).map((x) => x.id)).toEqual(["claude", "gemini", "deepseek", "perplexity", "openai"]);
  });

  it("never hardcodes seven", () => {
    expect(boardSubtitle(activeSeats(seats, []))).toBe(
      "Seven AI advisors answer on their own, then critique each other. Claude, as Head of the Board, delivers the verdict.",
    );
    expect(boardSubtitle(activeSeats(seats, ["gemini", "deepseek", "kimi", "perplexity", "grok"]))).toBe(
      "Two AI advisors answer on their own, then critique each other. Claude, as Head of the Board, delivers the verdict.",
    );
  });

  it("names the stand in chair when Claude is not active", () => {
    const text = boardSubtitle(activeSeats(seats, ["claude", "openai", "kimi"]));
    expect(text).toBe(
      "Four AI advisors answer on their own, then critique each other. Claude is not active, so Gemini delivers the verdict as acting Head of the Board.",
    );
    expect(expectedChair(activeSeats(seats, ["claude"]))?.id).toBe("openai");
  });

  it("uses single advisor wording and mentions no critique round", () => {
    const text = boardSubtitle(activeSeats(seats, MEMBERS.map((m) => m.id).filter((id) => id !== "deepseek")));
    expect(text).toMatch(/^One AI advisor, DeepSeek, answers on its own\./);
    expect(text).toMatch(/no critique round/);
    expect(text).not.toMatch(/each other/);
  });

  it("explains an empty board", () => {
    expect(boardSubtitle([])).toMatch(/No AI advisors are active/);
  });

  it("spells small numbers", () => {
    expect([1, 2, 7, 12, 15].map(countWord)).toEqual(["One", "Two", "Seven", "Twelve", "15"]);
  });
});
