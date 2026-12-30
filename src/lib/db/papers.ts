import { getDb } from "@/lib/db";
import type { Revision } from "@/lib/paper";

export function paperDb() {
  return getDb();
}

export function revisions(articleId: number): Revision[] {
  const rows = getDb()
    .prepare("SELECT * FROM paper_versions WHERE article_id = ? ORDER BY id DESC")
    .all(articleId);
  return rows.map((r) => ({
    id: Number(r.id),
    saved: String(r.saved),
    label: String(r.label),
    value: JSON.parse(String(r.content)),
  }));
}
