import { NextResponse } from "next/server";
import { apiKeyOk } from "@/lib/auth";
import { applyAction, buildReport, describeCard, getBoard, monthRange, searchDone, type Action } from "@/lib/board";
import { store } from "@/lib/store";

/**
 * Minimal MCP server (streamable HTTP, stateless, JSON responses).
 * Add it in Claude → Settings → Connectors → Add custom connector with the URL
 *   https://<your-app>.vercel.app/api/mcp/<API_KEY>
 */
export const dynamic = "force-dynamic";

const COLS = "ideas | todo | wyatt | both | sam | done";
const str = (description: string) => ({ type: "string", description });

const TOOLS = [
  {
    name: "get_board",
    description: "List every open card (everything not finished), grouped by column, plus the type and level tags. Call this first to find card ids.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "search_finished",
    description: "Search the finished-card archive by words in title, description, type, level or who finished it. Empty query = most recent.",
    inputSchema: { type: "object", properties: { query: str("words to match"), limit: { type: "number", description: "max results, default 30" } } },
  },
  {
    name: "create_card",
    description: `Create a card. Columns: ${COLS} (default ideas). type/level are tag names, e.g. "Audio", "Level 0".`,
    inputSchema: {
      type: "object",
      required: ["title"],
      properties: { title: str("short card title"), description: str("details, markdown ok"), column: str(COLS), type: str("type tag name"), level: str("level tag name") },
    },
  },
  {
    name: "update_card",
    description: "Edit a card's title, description, type or level. Pass an empty string for type/level to clear it.",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: { id: str("card id"), title: str("new title"), description: str("new description"), type: str("type tag name or ''"), level: str("level tag name or ''") },
    },
  },
  {
    name: "move_card",
    description: `Move a whole card to a column (${COLS}). For a split card, use move_part instead.`,
    inputSchema: { type: "object", required: ["id", "column"], properties: { id: str("card id"), column: str(COLS) } },
  },
  {
    name: "split_card",
    description: "Split a card into attached parts that can sit in different columns (e.g. one for wyatt, one for sam). The card finishes on its own once every part reaches done. Calling it on an already-split card adds more parts.",
    inputSchema: {
      type: "object",
      required: ["id", "parts"],
      properties: {
        id: str("card id"),
        parts: { type: "array", items: { type: "object", required: ["title"], properties: { title: str("part title"), column: str(COLS) } } },
      },
    },
  },
  {
    name: "move_part",
    description: "Move one part of a split card to a column. Moving the last open part to done finishes the whole card.",
    inputSchema: { type: "object", required: ["id", "part_id", "column"], properties: { id: str("card id"), part_id: str("part id"), column: str(COLS) } },
  },
  {
    name: "merge_card",
    description: "Fold a split card's parts back into one ordinary card (without finishing it).",
    inputSchema: { type: "object", required: ["id"], properties: { id: str("card id"), column: str("column for the merged card (optional)") } },
  },
  {
    name: "delete_card",
    description: "Permanently delete a card. Only do this when the user explicitly asks.",
    inputSchema: { type: "object", required: ["id"], properties: { id: str("card id") } },
  },
  {
    name: "add_tag",
    description: "Create or recolour a type tag (card fill colour) or level tag (card border colour).",
    inputSchema: {
      type: "object",
      required: ["kind", "name", "color"],
      properties: { kind: { type: "string", enum: ["type", "level"] }, name: str("tag name"), color: str("hex colour like #ffcc00") },
    },
  },
  {
    name: "report",
    description: "Metrics for a period: finished count, by person/type/level, cycle time, ideas added, list of finished cards, and a ready markdown summary. Default is last calendar month.",
    inputSchema: {
      type: "object",
      properties: { month: str("YYYY-MM"), from: str("start date YYYY-MM-DD (use with to)"), to: str("end date YYYY-MM-DD, exclusive") },
    },
  },
];

type Args = Record<string, any>;

async function callTool(name: string, a: Args) {
  const tags = await store().getTags();
  const out = async (action: Action) => {
    const r = await applyAction(action);
    const t = await store().getTags();
    return { ok: true, ...(r.card ? { card: describeCard(r.card, t) } : {}), ...(r.merged ? { merged: "all parts done — card finished" } : {}) };
  };
  switch (name) {
    case "get_board": {
      const b = await getBoard();
      const byCol: Record<string, unknown[]> = { ideas: [], todo: [], wyatt: [], both: [], sam: [] };
      for (const c of b.cards.sort((x, y) => x.order - y.order)) {
        if (c.column === "split") {
          for (const p of c.parts ?? [])
            if (p.column !== "done") byCol[p.column]?.push({ part_of: c.id, part_id: p.id, title: `${c.title} → ${p.title}` });
        } else byCol[c.column]?.push(describeCard(c, b.tags));
      }
      const split = b.cards.filter((c) => c.column === "split").map((c) => describeCard(c, b.tags));
      return { columns: byCol, split_cards: split, finished_total: b.doneCount, types: b.tags.types.map((t) => t.name), levels: b.tags.levels.map((t) => t.name) };
    }
    case "search_finished":
      return (await searchDone(a.query ?? "", a.limit ?? 30)).map((c) => describeCard(c, tags));
    case "create_card":
      return out({ type: "create", title: a.title, description: a.description, column: a.column, typeId: a.type, levelId: a.level });
    case "update_card":
      return out({ type: "update", id: a.id, title: a.title, description: a.description, typeId: a.type, levelId: a.level });
    case "move_card":
      return out({ type: "move", id: a.id, column: a.column });
    case "split_card":
      return out({ type: "split", id: a.id, parts: a.parts });
    case "move_part":
      return out({ type: "movePart", id: a.id, partId: a.part_id, column: a.column });
    case "merge_card":
      return out({ type: "merge", id: a.id, column: a.column });
    case "delete_card":
      return out({ type: "delete", id: a.id });
    case "add_tag": {
      const list = a.kind === "level" ? tags.levels : tags.types;
      const hit = list.find((t) => t.name.toLowerCase() === String(a.name).toLowerCase());
      if (hit) hit.color = a.color;
      else list.push({ id: "", name: a.name, color: a.color });
      return out({ type: "saveTags", tags });
    }
    case "report": {
      const range = a.from && a.to ? { from: Date.parse(a.from), to: Date.parse(a.to) } : monthRange(a.month);
      return buildReport(range.from, range.to);
    }
    default:
      throw new Error(`Unknown tool ${name}`);
  }
}

const rpc = (id: unknown, result: unknown) => NextResponse.json({ jsonrpc: "2.0", id, result });
const rpcErr = (id: unknown, code: number, message: string) => NextResponse.json({ jsonrpc: "2.0", id, error: { code, message } });

export async function POST(req: Request, ctx: { params: Promise<{ key: string }> }) {
  const { key } = await ctx.params;
  if (!apiKeyOk(key)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const msg = await req.json().catch(() => null);
  if (!msg || Array.isArray(msg)) return rpcErr(null, -32600, "Invalid request");
  const { id, method, params } = msg;
  if (id === undefined) return new Response(null, { status: 202 }); // notification

  switch (method) {
    case "initialize":
      return rpc(id, {
        protocolVersion: params?.protocolVersion ?? "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "devboard", version: "1.0.0" },
        instructions: "Task board for Wyatt and Sam's Unreal Engine game. Use get_board to see cards and ids before changing anything.",
      });
    case "ping":
      return rpc(id, {});
    case "tools/list":
      return rpc(id, { tools: TOOLS });
    case "tools/call":
      try {
        const result = await callTool(params?.name, params?.arguments ?? {});
        return rpc(id, { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] });
      } catch (e) {
        return rpc(id, { content: [{ type: "text", text: `Error: ${(e as Error).message}` }], isError: true });
      }
    default:
      return rpcErr(id, -32601, `Method not found: ${method}`);
  }
}

export async function GET() {
  return new Response("Method not allowed", { status: 405 });
}
