import { HEAD_MEMBER_ID } from "@config/board";
import { DEFAULT_USD_TO_EUR_RATE, parseRate } from "@config/pricing";
import { buildSeats, settings } from "@/lib/providers/registry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public board info for the UI. Never includes keys. */
export async function GET() {
  const cfg = settings();
  const members = buildSeats().map((s) => ({
    id: s.member.id,
    name: s.member.name,
    vendor: s.member.vendor,
    color: s.member.color,
    model: s.model,
    isHead: s.member.id === HEAD_MEMBER_ID,
    configured: !!s.adapter,
    missing: s.adapter ? undefined : s.missing,
  }));
  const rate = parseRate(process.env.USD_TO_EUR_RATE);
  return Response.json({
    mock: cfg.mock,
    rounds: cfg.rounds,
    members,
    usdToEurRate: rate ?? DEFAULT_USD_TO_EUR_RATE,
    usdToEurRateSource: rate ? "env" : "default",
  });
}
