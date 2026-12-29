import type { GradeRow, Pos } from "@/lib/war-room/model";
export type Prospect = { id: string; pos: Pos; rank: number; name: string; college: string; grade: number | null };
export type Pick = { overall: number; pos: Pos; name: string; team: string; college?: string };
export type Feed = { state: "loading" | "ok" | "error"; checkedAt: Date | null };
export type GradeImport = {
  id?: number;
  season: number;
  rowCount: number;
  sourceFiles?: string[];
  importedAt?: string | null;
};
export type GradeData = {
  state: "loading" | "ok" | "error";
  dataset: (GradeImport & { importId?: number }) | null;
  rows: GradeRow[];
  history: GradeImport[];
};
