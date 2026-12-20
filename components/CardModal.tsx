"use client";
import { useEffect, useRef, useState } from "react";
import type { Action } from "@/lib/board";
import { COLUMN_LABELS, type BoardState, type Card, type ColumnId, type Tags } from "@/lib/types";
import { fmtDay, tagStyle } from "./client";

type Act = (a: Action, optimistic?: (b: BoardState) => BoardState) => Promise<{ card?: Card } | null>;

const MOVE_COLS: ColumnId[] = ["ideas", "todo", "wyatt", "both", "sam", "done"];
const PART_COLS: ColumnId[] = ["todo", "wyatt", "both", "sam", "done"];

export function Modal({ children, onClose, className = "" }: { children: React.ReactNode; onClose: () => void; className?: string }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal pop-in ${className}`}>{children}</div>
    </div>
  );
}

export default function CardModal({ card, tags, act, onClose }: { card: Card; tags: Tags; act: Act; onClose: () => void }) {
  const [title, setTitle] = useState(card.title);
  const [desc, setDesc] = useState(card.description);
  const [splitDraft, setSplitDraft] = useState<{ title: string; column: ColumnId }[] | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const [newPart, setNewPart] = useState("");
  const descRef = useRef<HTMLTextAreaElement>(null);

  const isSplit = card.column === "split";
  const isDone = card.column === "done";

  useEffect(() => {
    const el = descRef.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${Math.max(90, el.scrollHeight)}px`;
    }
  }, [desc]);

  const saveText = () => {
    const patch: Partial<{ title: string; description: string }> = {};
    if (title.trim() && title !== card.title) patch.title = title;
    if (desc !== card.description) patch.description = desc;
    if (Object.keys(patch).length) act({ type: "update", id: card.id, ...patch });
  };

  const close = () => {
    saveText();
    onClose();
  };

  const setTag = (key: "typeId" | "levelId", id: string | null) =>
    act({ type: "update", id: card.id, [key]: id }, (b) => ({ ...b, cards: b.cards.map((c) => (c.id === card.id ? { ...c, [key]: id } : c)) }));

  return (
    <Modal onClose={close} className="card-modal">
      <div className="modal-preview" style={tagStyle(card, tags)} />
      <input className="title-input" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveText} placeholder="Title" />

      <div className="meta-row">
        <span>Created {fmtDay(card.createdAt)}</span>
        {card.startedAt && <span>Started {fmtDay(card.startedAt)}</span>}
        {card.completedAt && (
          <span>
            Finished {fmtDay(card.completedAt)}
            {card.completedBy ? ` by ${COLUMN_LABELS[card.completedBy]}` : ""}
          </span>
        )}
      </div>

      <label className="field-label">Details</label>
      <textarea ref={descRef} className="desc" value={desc} onChange={(e) => setDesc(e.target.value)} onBlur={saveText} placeholder="Notes, links, acceptance criteria…" />

      <label className="field-label">Type <small>card colour</small></label>
      <div className="chips">
        <button className={`chip ${!card.typeId ? "sel" : ""}`} onClick={() => setTag("typeId", null)}>None</button>
        {tags.types.map((t) => (
          <button key={t.id} className={`chip fill ${card.typeId === t.id ? "sel" : ""}`} style={{ "--c": t.color } as React.CSSProperties} onClick={() => setTag("typeId", t.id)}>
            {t.name}
          </button>
        ))}
      </div>

      <label className="field-label">Level <small>border colour</small></label>
      <div className="chips">
        <button className={`chip ${!card.levelId ? "sel" : ""}`} onClick={() => setTag("levelId", null)}>None</button>
        {tags.levels.map((t) => (
          <button key={t.id} className={`chip rim ${card.levelId === t.id ? "sel" : ""}`} style={{ "--c": t.color } as React.CSSProperties} onClick={() => setTag("levelId", t.id)}>
            {t.name}
          </button>
        ))}
      </div>

      {!isSplit && !isDone && (
        <>
          <label className="field-label">Column</label>
          <div className="seg">
            {MOVE_COLS.map((c) => (
              <button
                key={c}
                className={card.column === c ? "sel" : ""}
                onClick={() => {
                  act({ type: "move", id: card.id, column: c });
                  if (c === "done") onClose();
                }}
              >
                {COLUMN_LABELS[c]}
              </button>
            ))}
          </div>
        </>
      )}

      {/* ---------- parts ---------- */}
      {!isDone && (
        <div className="parts">
          <label className="field-label">
            Parts <small>{isSplit ? "each part moves on its own, the card finishes when all parts do" : "split this card between people"}</small>
          </label>

          {isSplit &&
            card.parts!.map((p) => (
              <div key={p.id} className={`part-row ${p.column === "done" ? "is-done" : ""}`}>
                <span className="part-check">{p.column === "done" ? "✓" : "○"}</span>
                <input
                  defaultValue={p.title}
                  onBlur={(e) => e.target.value.trim() !== p.title && act({ type: "updatePart", id: card.id, partId: p.id, title: e.target.value })}
                />
                <select value={p.column} onChange={(e) => act({ type: "movePart", id: card.id, partId: p.id, column: e.target.value })}>
                  {PART_COLS.map((c) => (
                    <option key={c} value={c}>{COLUMN_LABELS[c]}</option>
                  ))}
                </select>
                <button className="icon-btn" title="Remove part" onClick={() => act({ type: "removePart", id: card.id, partId: p.id })}>×</button>
              </div>
            ))}

          {isSplit && (
            <div className="part-row add">
              <span className="part-check">+</span>
              <input
                value={newPart}
                placeholder="Add another part…"
                onChange={(e) => setNewPart(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && newPart.trim()) {
                    act({ type: "addPart", id: card.id, title: newPart, column: "todo" });
                    setNewPart("");
                  }
                }}
              />
            </div>
          )}

          {!isSplit && !splitDraft && (
            <button
              className="btn outline"
              onClick={() =>
                setSplitDraft([
                  { title: `${card.title} (Wyatt)`, column: "wyatt" },
                  { title: `${card.title} (Sam)`, column: "sam" },
                ])
              }
            >
              ✂ Split into parts
            </button>
          )}

          {splitDraft && (
            <div className="split-draft">
              {splitDraft.map((d, i) => (
                <div key={i} className="part-row">
                  <span className="part-check">{i + 1}</span>
                  <input
                    autoFocus={i === 0}
                    value={d.title}
                    onChange={(e) => setSplitDraft(splitDraft.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))}
                  />
                  <select value={d.column} onChange={(e) => setSplitDraft(splitDraft.map((x, j) => (j === i ? { ...x, column: e.target.value as ColumnId } : x)))}>
                    {PART_COLS.filter((c) => c !== "done").map((c) => (
                      <option key={c} value={c}>{COLUMN_LABELS[c]}</option>
                    ))}
                  </select>
                  <button className="icon-btn" onClick={() => setSplitDraft(splitDraft.filter((_, j) => j !== i))}>×</button>
                </div>
              ))}
              <div className="row gap">
                <button className="btn ghost small" onClick={() => setSplitDraft([...splitDraft, { title: "", column: "todo" }])}>+ part</button>
                <span className="spacer" />
                <button className="btn ghost small" onClick={() => setSplitDraft(null)}>Cancel</button>
                <button
                  className="btn primary small"
                  disabled={!splitDraft.some((d) => d.title.trim())}
                  onClick={() => {
                    act({ type: "split", id: card.id, parts: splitDraft.filter((d) => d.title.trim()) });
                    setSplitDraft(null);
                  }}
                >
                  Split
                </button>
              </div>
            </div>
          )}

          {isSplit && (
            <button className="btn ghost small" onClick={() => act({ type: "merge", id: card.id })}>
              ⇥ Merge back into one card
            </button>
          )}
        </div>
      )}

      <div className="modal-foot">
        {confirmDel ? (
          <>
            <span className="warn">Delete for good?</span>
            <button className="btn danger small" onClick={() => { act({ type: "delete", id: card.id }); onClose(); }}>Delete</button>
            <button className="btn ghost small" onClick={() => setConfirmDel(false)}>Keep</button>
          </>
        ) : (
          <button className="btn ghost small danger-text" onClick={() => setConfirmDel(true)}>Delete</button>
        )}
        <span className="spacer" />
        {isDone ? (
          <button className="btn outline small" onClick={() => act({ type: "reopen", id: card.id, column: "todo" })}>Reopen to To do</button>
        ) : (
          !isSplit && (
            <button className="btn outline small" onClick={() => { act({ type: "move", id: card.id, column: "done" }); onClose(); }}>
              Finish ✓
            </button>
          )
        )}
        <button className="btn primary small" onClick={close}>Done</button>
      </div>
    </Modal>
  );
}
