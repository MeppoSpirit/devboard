export const COLUMNS = ["ideas", "todo", "wyatt", "both", "sam", "done"] as const;
export type ColumnId = (typeof COLUMNS)[number];
export type WorkColumn = "wyatt" | "both" | "sam";

export const COLUMN_LABELS: Record<ColumnId, string> = {
  ideas: "Ideas",
  todo: "To do",
  wyatt: "Wyatt",
  both: "Both",
  sam: "Sam",
  done: "Finished",
};

export interface Tag {
  id: string;
  name: string;
  color: string; // hex
}

export interface Tags {
  types: Tag[]; // card fill colour
  levels: Tag[]; // card border colour
}

export interface HistoryEntry {
  at: number;
  to: ColumnId;
  part?: string; // part id when a split piece moved
}

export interface Part {
  id: string;
  title: string;
  column: ColumnId;
  order: number;
  completedAt: number | null;
  completedBy: WorkColumn | null;
}

export interface Card {
  id: string;
  title: string;
  description: string;
  /** "split" while the card lives as parts spread across columns */
  column: ColumnId | "split";
  order: number;
  typeId: string | null;
  levelId: string | null;
  parts: Part[] | null;
  createdAt: number;
  updatedAt: number;
  startedAt: number | null;
  completedAt: number | null;
  completedBy: WorkColumn | null;
  lastWorkColumn: WorkColumn | null;
  history: HistoryEntry[];
}

export interface BoardState {
  cards: Card[]; // everything not finished (finished ones are fetched via search)
  doneCount: number;
  tags: Tags;
}

export interface Report {
  from: number;
  to: number;
  completed: number;
  created: number;
  started: number;
  byPerson: Record<string, number>;
  byType: { name: string; color: string; count: number }[];
  byLevel: { name: string; color: string; count: number }[];
  avgCycleDays: number | null;
  medianCycleDays: number | null;
  splitCardsCompleted: number;
  openNow: Record<string, number>;
  items: { id: string; title: string; type: string | null; level: string | null; by: string | null; completedAt: number }[];
  markdown: string;
}
