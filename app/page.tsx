import Board from "@/components/Board";
export const dynamic = "force-dynamic";
export default function Page() {
  return <Board boardName={process.env.NEXT_PUBLIC_BOARD_NAME || "Dev Board"} canLogout={Boolean(process.env.BOARD_PASSWORD)} />;
}
