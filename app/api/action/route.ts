import { applyAction, getBoard, type Action } from "@/lib/board";
import { handle } from "@/lib/http";

export const dynamic = "force-dynamic";

/** POST one action (see lib/board.ts → Action). Returns the result plus the fresh board. */
export async function POST(req: Request) {
  return handle(async () => {
    const action = (await req.json()) as Action;
    const result = await applyAction(action);
    return { ...result, board: await getBoard() };
  });
}
