"use client";
import { useEffect, useState } from "react";
import type { Action } from "@/lib/board";
import { COLUMN_LABELS, type BoardState, type Card, type Report, type Tag, type Tags } from "@/lib/types";
import { api, fmtDay, tagStyle, useTheme } from "./client";
import { Modal } from "./CardModal";

type Act = (a: Action, optimistic?: (b: BoardState) => BoardState) => Promise<unknown>;

/* ---------------- archive (the black hole) ---------------- */

export function ArchivePanel({ tags, onClose, onOpen }: { tags: Tags; onClose: () => void; onOpen: (c: Card) => void }) {
  const theme = useTheme();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Card[] | null>(null);
  useEffect(() => {
    const t = setTimeout(() => api.done(q).then(setRows).catch(() => setRows([])), 140);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  return (
    <div className="overlay drawer-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer slide-in">
        <div className="drawer-head">
          <h2>{theme === "kawaii" ? "The done jar ✧" : "Beyond the exit"}</h2>
          <button className="icon-btn" onClick={onClose}>×</button>
        </div>
        <input className="drawer-search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search finished cards (title, type, level, wyatt, sam…)" />
        <div className="drawer-list">
          {rows === null && <div className="empty">searching…</div>}
          {rows?.length === 0 && <div className="empty">{q ? "nothing matches" : "nothing finished yet"}</div>}
          {rows?.map((c) => {
            const t = tags.types.find((x) => x.id === c.typeId);
            const l = tags.levels.find((x) => x.id === c.levelId);
            return (
              <button key={c.id} className="archive-row" style={tagStyle(c, tags)} onClick={() => onOpen(c)}>
                <span className="ar-swatch" />
                <span className="ar-main">
                  <span className="ar-title">{c.title}</span>
                  <span className="ar-meta">
                    {[t?.name, l?.name, c.parts?.length ? `${c.parts.length} parts` : null].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="ar-side">
                  <span>{fmtDay(c.completedAt)}</span>
                  {c.completedBy && <span className={`by by-${c.completedBy}`}>{COLUMN_LABELS[c.completedBy]}</span>}
                </span>
              </button>
            );
          })}
        </div>
      </aside>
    </div>
  );
}

/* ---------------- tags ---------------- */

export function TagsPanel({ tags, act, onClose }: { tags: Tags; act: Act; onClose: () => void }) {
  const [draft, setDraft] = useState<Tags>(() => structuredClone(tags));
  const [saving, setSaving] = useState(false);
  const [previewType, previewLevel] = [draft.types[0], draft.levels[0]];

  const edit = (k: keyof Tags, i: number, patch: Partial<Tag>) =>
    setDraft({ ...draft, [k]: draft[k].map((t, j) => (j === i ? { ...t, ...patch } : t)) });
  const add = (k: keyof Tags) =>
    setDraft({ ...draft, [k]: [...draft[k], { id: "", name: k === "types" ? "New type" : "New level", color: k === "types" ? "#c9b6ff" : "#7fb8ff" }] });
  const remove = (k: keyof Tags, i: number) => setDraft({ ...draft, [k]: draft[k].filter((_, j) => j !== i) });

  const save = async () => {
    setSaving(true);
    await act({ type: "saveTags", tags: draft });
    setSaving(false);
    onClose();
  };

  const section = (k: keyof Tags, title: string, hint: string) => (
    <div className="tag-section">
      <div className="tag-section-head">
        <h3>{title}</h3>
        <small>{hint}</small>
      </div>
      {draft[k].map((t, i) => (
        <div key={t.id || `new-${i}`} className="tag-row">
          <label className="swatch" style={{ background: t.color }}>
            <input type="color" value={t.color} onChange={(e) => edit(k, i, { color: e.target.value })} />
          </label>
          <input value={t.name} onChange={(e) => edit(k, i, { name: e.target.value })} />
          <button className="icon-btn" onClick={() => remove(k, i)} title="Remove">×</button>
        </div>
      ))}
      <button className="btn ghost small" onClick={() => add(k)}>+ add {k === "types" ? "type" : "level"}</button>
    </div>
  );

  return (
    <Modal onClose={onClose} className="tags-modal">
      <h2 className="modal-title">Tags</h2>
      <div className="tag-preview">
        <article className="card typed leveled" style={{ "--type": previewType?.color, "--level": previewLevel?.color } as React.CSSProperties}>
          <div className="card-title">Preview card</div>
          <div className="card-foot">
            <span className="lvl"><i style={{ background: previewLevel?.color }} />{previewLevel?.name ?? "no level"}</span>
            <span className="type-name">{previewType?.name}</span>
          </div>
        </article>
        <article className="card">
          <div className="card-title">No tags (default)</div>
        </article>
      </div>
      <div className="tag-grid">
        {section("types", "Types", "fill colour")}
        {section("levels", "Levels", "border colour")}
      </div>
      <p className="hint">Removing a tag leaves its cards untagged.</p>
      <div className="modal-foot">
        <span className="spacer" />
        <button className="btn ghost small" onClick={onClose}>Cancel</button>
        <button className="btn primary small" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save tags"}</button>
      </div>
    </Modal>
  );
}

/* ---------------- report ---------------- */

function lastMonth() {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function Bars({ rows }: { rows: { name: string; count: number; color?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  if (!rows.length) return <div className="empty small">—</div>;
  return (
    <div className="bars">
      {rows.map((r) => (
        <div key={r.name} className="bar-row">
          <span className="bar-name">{r.name}</span>
          <span className="bar-track">
            <span className="bar-fill" style={{ width: `${(r.count / max) * 100}%`, ...(r.color ? { background: r.color } : {}) }} />
          </span>
          <span className="bar-val">{r.count}</span>
        </div>
      ))}
    </div>
  );
}

export function ReportPanel({ onClose }: { onClose: () => void }) {
  const [month, setMonth] = useState(lastMonth);
  const [r, setR] = useState<Report | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setR(null);
    api.report(month).then(setR).catch(() => setR(null));
  }, [month]);

  return (
    <Modal onClose={onClose} className="report-modal">
      <div className="row">
        <h2 className="modal-title">Report</h2>
        <span className="spacer" />
        <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
      </div>
      {!r ? (
        <div className="empty">crunching…</div>
      ) : (
        <>
          <div className="kpis">
            <div className="kpi"><b>{r.completed}</b><span>finished</span></div>
            <div className="kpi"><b>{r.created}</b><span>cards added</span></div>
            <div className="kpi"><b>{r.started}</b><span>picked up</span></div>
            <div className="kpi"><b>{r.avgCycleDays ?? "–"}</b><span>avg days to finish</span></div>
          </div>
          <div className="report-grid">
            <div>
              <h3>By person</h3>
              <Bars rows={Object.entries(r.byPerson).map(([name, count]) => ({ name, count }))} />
            </div>
            <div>
              <h3>By type</h3>
              <Bars rows={r.byType} />
            </div>
            <div>
              <h3>By level</h3>
              <Bars rows={r.byLevel} />
            </div>
            <div>
              <h3>Open right now</h3>
              <Bars rows={Object.entries(r.openNow).map(([name, count]) => ({ name, count }))} />
            </div>
          </div>
          <h3>Finished this period</h3>
          <ul className="report-list">
            {r.items.length === 0 && <li className="empty small">nothing finished in this period</li>}
            {r.items.map((i) => (
              <li key={i.id}>
                <span className="rl-date">{fmtDay(i.completedAt)}</span>
                <span className="rl-title">{i.title}</span>
                <span className="rl-meta">{[i.type, i.level, i.by].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
          <div className="modal-foot">
            <span className="spacer" />
            <button
              className="btn outline small"
              onClick={() => {
                navigator.clipboard.writeText(r.markdown);
                setCopied(true);
                setTimeout(() => setCopied(false), 1400);
              }}
            >
              {copied ? "Copied ✓" : "Copy as markdown"}
            </button>
            <button className="btn primary small" onClick={onClose}>Close</button>
          </div>
        </>
      )}
    </Modal>
  );
}
