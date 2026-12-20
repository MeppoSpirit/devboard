"use client";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  pointerWithin,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { itemsInColumn, orderFor } from "@/lib/order";
import { COLUMN_LABELS, type BoardState, type Card, type ColumnId, type Part, type Tags } from "@/lib/types";
import { ThemeCtx, api, tagStyle, useTheme, type Theme } from "./client";
import CardModal from "./CardModal";
import { ArchivePanel, ReportPanel, TagsPanel } from "./Panels";

const OPEN_COLS: ColumnId[] = ["ideas", "todo", "wyatt", "both", "sam"];
const PEOPLE: Partial<Record<ColumnId, string>> = { wyatt: "W", both: "W+S", sam: "S" };

const COPY: Record<Theme, { empty: Record<string, string>; done: string; doneSub: string; add: string }> = {
  kawaii: {
    empty: { ideas: "dream something up ✧", todo: "all clear (˶ᵔ ᵕ ᵔ˶)", wyatt: "free as a bird ♡", both: "nothing shared yet ♡", sam: "free as a bird ♡" },
    done: "done jar",
    doneSub: "drop finished work here",
    add: "+ add card",
  },
  liminal: {
    empty: { ideas: "no signal.", todo: "empty corridor.", wyatt: "nobody's here.", both: "nobody's here.", sam: "nobody's here." },
    done: "FINISHED",
    doneSub: "finished work goes through here",
    add: "+ new entry",
  },
};

type Drop = { col: ColumnId; beforeKey: string | null } | null;

/* ---------------- drag helpers ---------------- */

function parseKey(key: string) {
  const [cardId, partId] = key.split(":");
  return { cardId, partId };
}

function itemColumn(cards: Card[], key: string): ColumnId | null {
  const { cardId, partId } = parseKey(key);
  const c = cards.find((x) => x.id === cardId);
  if (!c) return null;
  if (partId) return c.parts?.find((p) => p.id === partId)?.column ?? null;
  return c.column === "split" ? null : c.column;
}

/** Local optimistic version of the server move so drops feel instant. */
function optimisticMove(board: BoardState, key: string, to: ColumnId, beforeKey: string | null): BoardState {
  const { cardId, partId } = parseKey(key);
  const others = board.cards.flatMap((c) =>
    c.id !== cardId ? [c] : partId ? [{ ...c, parts: c.parts?.filter((p) => p.id !== partId) ?? null }] : []
  );
  const order = orderFor(others, to, beforeKey);
  let doneCount = board.doneCount;
  const cards = board.cards
    .map((c) => {
      if (c.id !== cardId) return c;
      if (!partId) return { ...c, column: to, order };
      const parts = c.parts!.map((p) => (p.id === partId ? { ...p, column: to, order } : p));
      return { ...c, parts };
    })
    .filter((c) => {
      const finished = c.column === "done" || (c.column === "split" && c.parts?.every((p) => p.column === "done"));
      if (finished && c.id === cardId) doneCount++;
      return !finished;
    });
  return { ...board, cards, doneCount };
}

/* ---------------- main ---------------- */

export default function Board({ boardName, canLogout }: { boardName: string; canLogout: boolean }) {
  const [board, setBoard] = useState<BoardState | null>(null);
  const [theme, setTheme] = useState<Theme>("kawaii");
  const [err, setErr] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [openCard, setOpenCard] = useState<Card | null>(null);
  const [panel, setPanel] = useState<"archive" | "tags" | "report" | null>(null);
  const [filter, setFilter] = useState("");
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop>(null);
  const [gulp, setGulp] = useState(0);
  const busy = useRef(0);
  const filterRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTheme((document.documentElement.dataset.theme as Theme) || "kawaii");
  }, []);

  const refresh = useCallback(async () => {
    if (busy.current > 0) return;
    try {
      setBoard(await api.board());
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(() => document.visibilityState === "visible" && !dragKey && refresh(), 12000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh, dragKey]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA") {
        e.preventDefault();
        filterRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2400);
  };

  /** Send an action; optionally apply an optimistic state first. */
  const act = useCallback(async (a: Parameters<typeof api.act>[0], optimistic?: (b: BoardState) => BoardState) => {
    busy.current++;
    if (optimistic) setBoard((b) => (b ? optimistic(b) : b));
    try {
      const r = await api.act(a);
      setBoard(r.board);
      if (r.merged) flash("All parts finished — merged and done ✓");
      return r;
    } catch (e) {
      flash((e as Error).message);
      refresh();
      return null;
    } finally {
      busy.current--;
    }
  }, [refresh]);

  const switchTheme = () => {
    const next: Theme = theme === "kawaii" ? "liminal" : "kawaii";
    const root = document.documentElement;
    root.classList.add("theme-anim");
    root.dataset.theme = next;
    try {
      localStorage.setItem("devboard-theme", next);
    } catch {}
    setTheme(next);
    setTimeout(() => root.classList.remove("theme-anim"), 260);
  };

  /* ---------- drag & drop ---------- */
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 160, tolerance: 6 } })
  );

  const collide: CollisionDetection = useCallback(
    (args) => {
      const hits = pointerWithin(args).filter((h) => h.id !== `item:${args.active.id}`);
      const item = hits.find((h) => String(h.id).startsWith("item:"));
      if (item) return [item];
      if (hits.length) return [hits[0]];
      return rectIntersection(args).filter((h) => String(h.id).startsWith("col:"));
    },
    []
  );

  function dropTarget(e: DragMoveEvent | DragEndEvent): Drop {
    if (!board || !e.over) return null;
    const id = String(e.over.id);
    if (id.startsWith("col:")) return { col: id.slice(4) as ColumnId, beforeKey: null };
    const key = id.slice(5);
    const col = itemColumn(board.cards, key);
    if (!col) return null;
    const a = e.active.rect.current.translated;
    const below = a ? a.top + a.height / 2 > e.over.rect.top + e.over.rect.height / 2 : false;
    if (!below) return { col, beforeKey: key };
    const items = itemsInColumn(board.cards, col).filter((i) => i.key !== e.active.id);
    const idx = items.findIndex((i) => i.key === key);
    return { col, beforeKey: items[idx + 1]?.key ?? null };
  }

  const onMove = (e: DragMoveEvent) => {
    const d = dropTarget(e);
    setDrop((p) => (p?.col === d?.col && p?.beforeKey === d?.beforeKey ? p : d));
  };

  const onEnd = (e: DragEndEvent) => {
    const d = dropTarget(e);
    const key = String(e.active.id);
    setDragKey(null);
    setDrop(null);
    if (!board || !d) return;
    const from = itemColumn(board.cards, key);
    if (d.beforeKey === key) return;
    const { cardId, partId } = parseKey(key);
    if (d.col === "done") {
      setGulp((g) => g + 1);
    }
    if (from === d.col && d.col === "done") return;
    const action = partId
      ? { type: "movePart" as const, id: cardId, partId, column: d.col, beforeKey: d.beforeKey }
      : { type: "move" as const, id: cardId, column: d.col, beforeKey: d.beforeKey };
    act(action, (b) => optimisticMove(b, key, d.col, d.beforeKey));
  };

  const dragged = useMemo(() => {
    if (!dragKey || !board) return null;
    const { cardId, partId } = parseKey(dragKey);
    const card = board.cards.find((c) => c.id === cardId);
    if (!card) return null;
    return { card, part: partId ? card.parts?.find((p) => p.id === partId) ?? null : null };
  }, [dragKey, board]);

  const matches = useCallback(
    (c: Card, p?: Part | null) => {
      if (!filter.trim() || !board) return true;
      const t = board.tags.types.find((x) => x.id === c.typeId)?.name ?? "";
      const l = board.tags.levels.find((x) => x.id === c.levelId)?.name ?? "";
      const hay = `${c.title} ${p?.title ?? ""} ${c.description} ${t} ${l}`.toLowerCase();
      return filter.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
    },
    [filter, board]
  );

  const copy = COPY[theme];

  return (
    <ThemeCtx.Provider value={theme}>
      <div className="app">
        <header className="topbar">
          <div className="brand">
            <span className="brand-mark" aria-hidden>
              {theme === "kawaii" ? "✿" : <span className="tube" />}
            </span>
            <span className="brand-name">{boardName}</span>
          </div>
          <div className="search">
            <input ref={filterRef} value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter cards  /" />
            {filter && (
              <button className="x" onClick={() => setFilter("")} aria-label="Clear filter">
                ×
              </button>
            )}
          </div>
          <nav className="actions">
            <button className="btn ghost" onClick={() => setPanel("report")}>Report</button>
            <button className="btn ghost" onClick={() => setPanel("tags")}>Tags</button>
            <button className={`theme-switch ${theme}`} onClick={switchTheme} aria-label="Switch theme" title={theme === "kawaii" ? "Go liminal" : "Go kawaii"}>
              <span className="ts-icon left">✿</span>
              <span className="ts-icon right">▮</span>
              <span className="ts-knob" />
            </button>
            {canLogout && (
              <button className="btn ghost small" onClick={() => fetch("/api/logout", { method: "POST" }).then(() => (location.href = "/login"))}>
                Log out
              </button>
            )}
          </nav>
        </header>

        {err && <div className="banner">{err}</div>}

        {!board ? (
          <div className="loading">{theme === "kawaii" ? "loading ♡" : "loading…"}</div>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={collide}
            onDragStart={(e: DragStartEvent) => setDragKey(String(e.active.id))}
            onDragMove={onMove}
            onDragOver={onMove}
            onDragEnd={onEnd}
            onDragCancel={() => {
              setDragKey(null);
              setDrop(null);
            }}
          >
            <main className="columns">
              {OPEN_COLS.map((col, i) => (
                <Column
                  key={col}
                  col={col}
                  index={i}
                  board={board}
                  drop={drop}
                  dragKey={dragKey}
                  emptyText={copy.empty[col]}
                  addLabel={copy.add}
                  matches={matches}
                  onOpen={setOpenCard}
                  onAdd={(title) => act({ type: "create", title, column: col })}
                />
              ))}
              <DoneVortex
                count={board.doneCount}
                label={copy.done}
                sub={copy.doneSub}
                dragging={!!dragKey}
                gulp={gulp}
                onOpen={() => setPanel("archive")}
              />
            </main>
            <DragOverlay dropAnimation={{ duration: 140, easing: "cubic-bezier(.2,.8,.2,1)" }}>
              {dragged && <CardFace card={dragged.card} part={dragged.part} tags={board.tags} lifted />}
            </DragOverlay>
          </DndContext>
        )}

        {board && openCard && (
          <CardModal
            card={board.cards.find((c) => c.id === openCard.id) ?? openCard}
            tags={board.tags}
            act={async (a, o) => {
              const r = await act(a, o);
              if (r?.card && r.card.id === openCard.id) setOpenCard(r.card);
              return r;
            }}
            onClose={() => setOpenCard(null)}
          />
        )}
        {board && panel === "archive" && <ArchivePanel tags={board.tags} onClose={() => setPanel(null)} onOpen={(c) => setOpenCard(c)} />}
        {board && panel === "tags" && <TagsPanel tags={board.tags} act={act} onClose={() => setPanel(null)} />}
        {board && panel === "report" && <ReportPanel onClose={() => setPanel(null)} />}
        {toast && <div className="toast">{toast}</div>}
      </div>
    </ThemeCtx.Provider>
  );
}

/* ---------------- column ---------------- */

function Column(props: {
  col: ColumnId;
  index: number;
  board: BoardState;
  drop: Drop;
  dragKey: string | null;
  emptyText: string;
  addLabel: string;
  matches: (c: Card, p?: Part | null) => boolean;
  onOpen: (c: Card) => void;
  onAdd: (title: string) => void;
}) {
  const { col, index, board, drop, dragKey } = props;
  const theme = useTheme();
  const { setNodeRef, isOver } = useDroppable({ id: `col:${col}` });
  const items = itemsInColumn(board.cards, col);
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const hot = drop?.col === col;

  const submit = () => {
    const t = text.trim();
    if (t) props.onAdd(t);
    setText("");
  };

  return (
    <section ref={setNodeRef} className={`column col-${col} ${hot || isOver ? "hot" : ""}`}>
      <div className="col-head">
        {theme === "liminal" && <span className="col-num">{String(index).padStart(2, "0")}</span>}
        {PEOPLE[col] && <span className={`avatar av-${col}`}>{PEOPLE[col]}</span>}
        <span className="col-name">{COLUMN_LABELS[col]}</span>
        <span className="col-count">{items.length}</span>
      </div>
      <div className="col-body">
        {items.map((it) => {
          const card = board.cards.find((c) => c.id === it.cardId)!;
          const part = it.partId ? card.parts?.find((p) => p.id === it.partId) ?? null : null;
          return (
            <div key={it.key} className="slot">
              {hot && drop?.beforeKey === it.key && dragKey !== it.key && <div className="drop-line" />}
              <DraggableCard
                dragKey={it.key}
                card={card}
                part={part}
                tags={board.tags}
                dim={!props.matches(card, part)}
                ghost={dragKey === it.key}
                onOpen={() => props.onOpen(card)}
              />
            </div>
          );
        })}
        {hot && drop?.beforeKey === null && <div className="slot end"><div className="drop-line" /></div>}
        {!items.length && !hot && <div className="empty">{props.emptyText}</div>}
      </div>
      <div className="col-foot">
        {adding ? (
          <input
            className="quick-add"
            autoFocus
            value={text}
            placeholder="Card title, Enter to add"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
              if (e.key === "Escape") {
                setText("");
                setAdding(false);
              }
            }}
            onBlur={() => {
              submit();
              setAdding(false);
            }}
          />
        ) : (
          <button className="add-btn" onClick={() => setAdding(true)}>
            {props.addLabel}
          </button>
        )}
      </div>
    </section>
  );
}

/* ---------------- cards ---------------- */

function DraggableCard(p: { dragKey: string; card: Card; part: Part | null; tags: Tags; dim: boolean; ghost: boolean; onOpen: () => void }) {
  const drag = useDraggable({ id: p.dragKey });
  const dropRef = useDroppable({ id: `item:${p.dragKey}` });
  const ref = (el: HTMLElement | null) => {
    drag.setNodeRef(el);
    dropRef.setNodeRef(el);
  };
  return (
    <div ref={ref} {...drag.listeners} {...drag.attributes} className={`drag-wrap ${p.ghost ? "ghost" : ""} ${p.dim ? "dim" : ""}`}>
      <CardFace card={p.card} part={p.part} tags={p.tags} onClick={p.onOpen} />
    </div>
  );
}

export function CardFace({ card, part, tags, lifted, onClick }: { card: Card; part?: Part | null; tags: Tags; lifted?: boolean; onClick?: () => void }) {
  const level = tags.levels.find((l) => l.id === card.levelId);
  const type = tags.types.find((t) => t.id === card.typeId);
  const parts = card.parts ?? [];
  const doneParts = parts.filter((x) => x.column === "done").length;
  return (
    <article
      className={`card ${part ? "frag" : ""} ${type ? "typed" : ""} ${level ? "leveled" : ""} ${lifted ? "lifted" : ""}`}
      style={tagStyle(card, tags)}
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === "Enter" && onClick?.()}
    >
      {part && (
        <div className="frag-parent">
          <span className="chain">⛓</span>
          {card.title}
        </div>
      )}
      <div className="card-title">{part ? part.title : card.title}</div>
      {(level || type || part || card.description) && (
        <div className="card-foot">
          {level ? (
            <span className="lvl">
              <i style={{ background: level.color }} />
              {level.name}
            </span>
          ) : (
            <span />
          )}
          <span className="foot-right">
            {part && (
              <span className="pips" title={`${doneParts}/${parts.length} parts done`}>
                {parts.map((x) => (
                  <i key={x.id} className={x.column === "done" ? "on" : x.id === part.id ? "me" : ""} />
                ))}
              </span>
            )}
            {card.description && !part && <span className="has-desc" title="Has details">≡</span>}
            {type && <span className="type-name">{type.name}</span>}
          </span>
        </div>
      )}
    </article>
  );
}

/* ---------------- done vortex ---------------- */

function DoneVortex({ count, label, sub, dragging, gulp, onOpen }: { count: number; label: string; sub: string; dragging: boolean; gulp: number; onOpen: () => void }) {
  const theme = useTheme();
  const { setNodeRef, isOver } = useDroppable({ id: "col:done" });
  const [anim, setAnim] = useState(false);
  useEffect(() => {
    if (!gulp) return;
    setAnim(true);
    const t = setTimeout(() => setAnim(false), 520);
    return () => clearTimeout(t);
  }, [gulp]);
  return (
    <section ref={setNodeRef} className={`vortex-col ${dragging ? "hungry" : ""} ${isOver ? "over" : ""} ${anim ? "gulp" : ""}`}>
      <button className="vortex" onClick={onOpen} title="Open finished archive">
        {theme === "kawaii" ? (
          <span className="portal">
            <span className="ring r1" />
            <span className="ring r2" />
            <span className="ring r3" />
            <span className="core">{count}</span>
            {anim && (
              <span className="sparkles" aria-hidden>
                {Array.from({ length: 8 }).map((_, i) => (
                  <i key={i} style={{ "--a": `${i * 45}deg` } as React.CSSProperties}>✦</i>
                ))}
              </span>
            )}
          </span>
        ) : (
          <span className="exit-sign">
            <span className="exit-word">EXIT</span>
            <span className="exit-arrow">→</span>
            <span className="exit-count">{count}</span>
          </span>
        )}
        <span className="vortex-label">{label}</span>
        <span className="vortex-sub">{sub}</span>
        <span className="vortex-open">open &amp; search</span>
      </button>
    </section>
  );
}
