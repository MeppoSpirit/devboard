import { getBoard } from "@/lib/board";
import { handle } from "@/lib/http";

export const dynamic = "force-dynamic";
export const GET = () => handle(getBoard);
