import { searchDone } from "@/lib/board";
import { handle } from "@/lib/http";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const u = new URL(req.url);
  return handle(() => searchDone(u.searchParams.get("q") ?? "", Number(u.searchParams.get("limit") ?? 60)));
}
