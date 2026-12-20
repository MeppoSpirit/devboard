import { buildReport, monthRange } from "@/lib/board";
import { handle } from "@/lib/http";

export const dynamic = "force-dynamic";

/** /api/report?month=2026-11   or   /api/report?from=2026-11-01&to=2026-12-01   (default: last month) */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const from = u.searchParams.get("from");
  const to = u.searchParams.get("to");
  const range = from && to ? { from: Date.parse(from), to: Date.parse(to) } : monthRange(u.searchParams.get("month") ?? undefined);
  if (u.searchParams.get("format") === "md") {
    const r = await buildReport(range.from, range.to);
    return new Response(r.markdown, { headers: { "content-type": "text/markdown; charset=utf-8" } });
  }
  return handle(() => buildReport(range.from, range.to));
}
