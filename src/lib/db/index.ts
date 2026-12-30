import {currentProviderConfigs} from "../ai/providers";
import {initialize} from "./storage";
import {analyzeFit} from "../curriculum/fit";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PRESET_NEWS_SOURCES } from "@/lib/news/sources";
import { isNoisyKeyword } from "@/lib/news/keywords";
import type {
  AIProviderId,
  AdaptedArticleRecord,
  AppSettings,
  FetchMode,
  GradeLevelId,
  KeywordPair,
  NewsCategory,
  NewsSourceRecord,
  ParagraphPair,
  RawArticleRecord,
  ReadabilityMetrics,
  RegionMode,
} from "./types";

const DATA_DIR = process.env.N2C_DATA_DIR || path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "news2class.db");

declare global {
  // eslint-disable-next-line no-var
  var __news2classDb: DatabaseSync | undefined;
}

export function getDb(): DatabaseSync {
  if (global.__news2classDb) {
    return global.__news2classDb;
  }

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  const db = new DatabaseSync(DB_PATH);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");

  try {
    initialize(db,DATA_DIR);
  } catch(e) { db.close(); throw e; }

  const writeFit=db.prepare("INSERT OR IGNORE INTO local_grade_v1(article_id,grade,reason) VALUES(?,?,?)");
  for(const row of db.prepare("SELECT id,original_content FROM raw_articles WHERE original_content IS NOT NULL AND id NOT IN (SELECT article_id FROM local_grade_v1)").all()){
    const text=String(row.original_content);
    if(!/[a-z]/i.test(text))continue;
    const fit=analyzeFit(text);
    writeFit.run(row.id,fit.grade,fit.reason);
  }

  // Seed preset news sources if not present
  const insertSource = db.prepare(`
    INSERT OR IGNORE INTO news_sources
    (id, name, name_zh, category, fetch_type, url, description_zh, enabled)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const s of PRESET_NEWS_SOURCES) {
    insertSource.run(
      s.id,
      s.name,
      s.name_zh,
      s.category,
      s.fetch_type,
      s.url,
      s.description_zh,
      s.default_enabled ? 1 : 0
    );
  }

  global.__news2classDb = db;
  return db;
}

const DEFAULT_SETTINGS: AppSettings = {
  active_provider: "deepseek",
  provider_configs: {},
  gemini_cli_command: "gemini",
  codex_cli_command: "codex",
  default_grade: "junior_1",
  default_region_mode: "standard",
};

export function getSettings(): AppSettings {
  const db = getDb();
  const rows = db.prepare("SELECT key, value FROM settings").all() as Array<{
    key: string;
    value: string;
  }>;
  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.key] = r.value;
  }

  return {
    active_provider: (map.active_provider as AIProviderId) || DEFAULT_SETTINGS.active_provider,
    provider_configs: currentProviderConfigs(safeJsonParse(map.provider_configs, {})),
    gemini_cli_command: map.gemini_cli_command || DEFAULT_SETTINGS.gemini_cli_command,
    gemini_cli_model: map.gemini_cli_model || "",
    codex_cli_command: map.codex_cli_command || DEFAULT_SETTINGS.codex_cli_command,
    codex_cli_model: map.codex_cli_model || "",
    claude_cli_command: map.claude_cli_command || "claude",
    claude_cli_model: map.claude_cli_model || "",
    kimi_cli_command: map.kimi_cli_command || "kimi",
    kimi_cli_model: map.kimi_cli_model || "",
    speech_lang: map.speech_lang || "en-GB",
    speech_voice: map.speech_voice || "",
    speech_rate: map.speech_rate || "1",
    speech_pitch: map.speech_pitch || "+0Hz",
    paper_org_name: map.paper_org_name || "",
    paper_subtitle: map.paper_subtitle || "英语外刊分级精读训练卷",
    paper_logo: map.paper_logo || "",
    cache_images: map.cache_images === "true",
    fetch_mode: (["raw_only", "title_summary", "full_study"].includes(map.fetch_mode)
      ? map.fetch_mode
      : "title_summary") as FetchMode,
    update_mirror: map.update_mirror || "",
    update_branch: map.update_branch || "main",
    default_grade: (map.default_grade as GradeLevelId) || DEFAULT_SETTINGS.default_grade,
    default_region_mode:
      (map.default_region_mode as RegionMode) || DEFAULT_SETTINGS.default_region_mode,
  };
}

export function updateSettings(partial: Partial<AppSettings>): AppSettings {
  const db = getDb();
  const upsert = db.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  );
  for (const [k, v] of Object.entries(partial)) {
    if (v === undefined) continue;
    upsert.run(k, typeof v === "object" && v !== null ? JSON.stringify(v) : String(v));
  }
  return getSettings();
}

export function getAllSources(): NewsSourceRecord[] {
  const db = getDb();
  return db
    .prepare("SELECT * FROM news_sources ORDER BY id ASC")
    .all() as unknown as NewsSourceRecord[];
}

export function setSourcesEnabled(enabledIds: string[]): void {
  const db = getDb();
  const idSet = new Set(enabledIds);
  const all = getAllSources();
  const stmt = db.prepare("UPDATE news_sources SET enabled = ? WHERE id = ?");
  for (const s of all) {
    stmt.run(idSet.has(s.id) ? 1 : 0, s.id);
  }
}

export function toggleSourceEnabled(id: string, enabled: boolean): void {
  const db = getDb();
  db.prepare("UPDATE news_sources SET enabled = ? WHERE id = ?").run(enabled ? 1 : 0, id);
}

export function touchSourceFetched(id: string): void {
  const db = getDb();
  db.prepare("UPDATE news_sources SET last_fetched_at = ? WHERE id = ?").run(
    new Date().toISOString(),
    id
  );
}

export function upsertRawArticle(input: {
  source_id: string;
  title: string;
  url: string;
  category: NewsCategory;
  published_at: string;
  summary: string | null;
  image_url: string | null;
}): { id: number; inserted: boolean } {
  const db = getDb();
  const existing = db
    .prepare("SELECT id FROM raw_articles WHERE url = ?")
    .get(input.url) as { id: number } | undefined;

  if (existing) {
    return { id: existing.id, inserted: false };
  }

  const res = db
    .prepare(
      `INSERT INTO raw_articles
       (source_id, title, url, category, published_at, summary, image_url, fetched_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.source_id,
      input.title,
      input.url,
      input.category,
      input.published_at,
      input.summary,
      input.image_url,
      new Date().toISOString()
    );

  return { id: Number(res.lastInsertRowid), inserted: true };
}

export function saveArticleEnrichment(
  articleId: number,
  data: {
    title_zh: string;
    summary_zh: string;
    keywords: KeywordPair[];
  }
): void {
  const db = getDb();
  const row = db
    .prepare("SELECT published_at FROM raw_articles WHERE id = ?")
    .get(articleId) as { published_at: string } | undefined;
  if (!row) return;

  db.prepare(
    `UPDATE raw_articles
     SET title_zh = ?, summary_zh = ?, keywords = ?, enriched = 1
     WHERE id = ?`
  ).run(data.title_zh, data.summary_zh, JSON.stringify(data.keywords), articleId);

  db.prepare("DELETE FROM article_keywords WHERE article_id = ?").run(articleId);
  const insertKw = db.prepare(
    `INSERT INTO article_keywords (article_id, keyword_en, keyword_zh, weight, published_at)
     VALUES (?, ?, ?, ?, ?)`
  );

  data.keywords.forEach((kw, idx) => {
    const en = kw.en.trim();
    const zh = kw.zh.trim();
    if (!en && !zh) return;
    insertKw.run(articleId, en || zh, zh || en, Math.max(0.5, 1.5 - idx * 0.2), row.published_at);
  });
}

export function updateRawArticleContent(
  articleId: number,
  data: { original_content?: string; translated_content?: string }
): void {
  const db = getDb();
  if (data.original_content !== undefined) {
    db.prepare("UPDATE raw_articles SET original_content = ? WHERE id = ?").run(
      data.original_content,
      articleId
    );
    if(/[a-z]/i.test(data.original_content)){
      const fit=analyzeFit(data.original_content);
      db.prepare("INSERT OR REPLACE INTO local_grade_v1(article_id,grade,reason) VALUES(?,?,?)").run(articleId,fit.grade,fit.reason);
    }else db.prepare("DELETE FROM local_grade_v1 WHERE article_id=?").run(articleId);
  }
  if (data.translated_content !== undefined) {
    db.prepare("UPDATE raw_articles SET translated_content = ? WHERE id = ?").run(
      data.translated_content,
      articleId
    );
  }
}

export function getUnenrichedArticles(limit = 30, ids?: string[]): RawArticleRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT r.*, s.name as source_name, s.name_zh as source_name_zh
       FROM raw_articles r
       LEFT JOIN news_sources s ON r.source_id = s.id
       WHERE r.enriched = 0 ${ids?.length ? `AND r.source_id IN (${ids.map(()=>"?").join(",")})` : ""}
       ORDER BY r.published_at DESC
       LIMIT ?`
    )
    .all(...(ids || []),limit) as Array<Record<string, unknown>>;

  return rows.map(parseRawArticleRow);
}

interface NewsFilters {
  articleIds?: number[];
  from?: string;
  until?: string;
  days?: number;
  category?: string[];
  sourceId?: string[];
  keyword?: string[];
  search?: string;
  limit?: number;
}

function articleConditions(filters: NewsFilters) {
  const where: string[] = [];
  const params: (string | number)[] = [];

  if (filters.articleIds) {
    where.push("r.id IN (SELECT value FROM json_each(?))");
    params.push(JSON.stringify(filters.articleIds));
  }
  if (filters.from) {
    where.push("r.published_at >= ?");
    params.push(filters.from);
  }
  if (filters.until) {
    where.push("r.published_at < ?");
    params.push(filters.until);
  }
  if (filters.days && filters.days > 0) {
    const cutoff = new Date(Date.now() - filters.days * 86400_000).toISOString();
    where.push("r.published_at >= ?");
    params.push(cutoff);
  }
  for (const [field, values] of [["category", filters.category], ["source_id", filters.sourceId]] as const) {
    if (!values?.length || values.includes("all")) continue;
    where.push(`r.${field} IN (${values.map(()=>"?").join(",")})`);
    params.push(...values);
  }
  const keywords = filters.keyword?.map(k=>k.trim()).filter(Boolean);
  if (keywords?.length) {
    const slots = keywords.map(()=>"?").join(",");
    where.push(`EXISTS (SELECT 1 FROM article_keywords ak WHERE ak.article_id=r.id
      AND (LOWER(ak.keyword_en) IN (${slots}) OR ak.keyword_zh IN (${slots})))`);
    params.push(...keywords.map(k=>k.toLowerCase()), ...keywords);
  }
  if (filters.search && filters.search.trim()) {
    const q = filters.search.trim().toLowerCase();
    where.push(`(instr(lower(r.title), ?) OR instr(lower(r.title_zh), ?)
      OR instr(lower(r.summary), ?) OR instr(lower(r.summary_zh), ?)
      OR EXISTS (SELECT 1 FROM article_keywords k WHERE k.article_id = r.id
        AND (instr(lower(k.keyword_en), ?) OR instr(lower(k.keyword_zh), ?))))`);
    params.push(q, q, q, q, q, q);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  return { whereSql, params };
}

export function queryRawArticles(filters: NewsFilters): RawArticleRecord[] {
  const db = getDb();
  const { whereSql, params } = articleConditions(filters);
  const limit = filters.limit ?? 60;
  params.push(limit);

  const rows = db
    .prepare(
      `SELECT r.*,
              s.name as source_name,
              s.name_zh as source_name_zh,
              (SELECT COUNT(*) FROM adapted_articles a WHERE a.raw_article_id = r.id) as adapted_count
       FROM raw_articles r
       LEFT JOIN news_sources s ON r.source_id = s.id
       ${whereSql}
       ORDER BY r.published_at DESC
       LIMIT ?`
    )
    .all(...params) as Array<Record<string, unknown>>;

  return rows.map(parseRawArticleRow);
}

export function getRawArticleById(id: number): RawArticleRecord | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT r.*, s.name as source_name, s.name_zh as source_name_zh
       FROM raw_articles r
       LEFT JOIN news_sources s ON r.source_id = s.id
       WHERE r.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;

  return row ? parseRawArticleRow(row) : null;
}

export interface WordCloudItem {
  example:string;
  example_en:string;
  keyword_en: string;
  keyword_zh: string;
  count: number;
  score: number;
}

export function getWordCloud(filters: NewsFilters, limit = 30): WordCloudItem[] {
  const { whereSql, params } = articleConditions(filters);
  const rows = getDb().prepare(`
    SELECT MIN(k.keyword_en) AS keyword_en,
           COALESCE(
             NULLIF(MAX(CASE WHEN k.keyword_zh GLOB '*[^ -~]*' THEN k.keyword_zh ELSE '' END), ''),
             MIN(k.keyword_zh)
           ) AS keyword_zh,
           COUNT(DISTINCT k.article_id) AS count, SUM(k.weight) AS score,
           MIN(COALESCE(NULLIF(r.title_zh,''),r.title)) AS example, MIN(r.title) AS example_en
    FROM article_keywords k JOIN raw_articles r ON k.article_id = r.id
    ${whereSql}
    GROUP BY lower(k.keyword_en)
    ORDER BY count DESC, score DESC, keyword_en
    LIMIT ?`).all(...params, limit * 3) as unknown as WordCloudItem[];

  return rows.filter((w) => !isNoisyKeyword(w.keyword_en)).slice(0, limit);
}

export function getDashboardStats(): {
  totalRaw: number;
  recent7d: number;
  totalAdapted: number;
  enabledSources: number;
} {
  const db = getDb();
  const cutoff7d = new Date(Date.now() - 7 * 86400_000).toISOString();
  const totalRaw = (db.prepare("SELECT COUNT(*) as c FROM raw_articles").get() as { c: number }).c;
  const recent7d = (
    db
      .prepare("SELECT COUNT(*) as c FROM raw_articles WHERE published_at >= ?")
      .get(cutoff7d) as { c: number }
  ).c;
  const totalAdapted = (
    db.prepare("SELECT COUNT(*) as c FROM adapted_articles").get() as { c: number }
  ).c;
  const enabledSources = (
    db.prepare("SELECT COUNT(*) as c FROM news_sources WHERE enabled = 1").get() as { c: number }
  ).c;

  return { totalRaw, recent7d, totalAdapted, enabledSources };
}

export function createAdaptedArticle(input: {
  raw_article_id: number | null;
  source_name: string | null;
  source_url: string | null;
  grade_level: GradeLevelId;
  region_mode: RegionMode;
  title: string;
  title_zh: string;
  paragraphs: ParagraphPair[];
  readability_metrics: ReadabilityMetrics;
}): AdaptedArticleRecord {
  const db = getDb();
  const now = new Date().toISOString();
  const res = db
    .prepare(
      `INSERT INTO adapted_articles
       (raw_article_id, source_name, source_url, grade_level, region_mode, title, title_zh, paragraphs, readability_metrics, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.raw_article_id,
      input.source_name,
      input.source_url,
      input.grade_level,
      input.region_mode,
      input.title,
      input.title_zh,
      JSON.stringify(input.paragraphs),
      JSON.stringify(input.readability_metrics),
      now
    );

  return getAdaptedArticleById(Number(res.lastInsertRowid))!;
}

export function getAdaptedArticles(filters?: {
  grade?: string;
  starredOnly?: boolean;
  search?: string;
}): AdaptedArticleRecord[] {
  const db = getDb();
  const where: string[] = [];
  const params: (string | number)[] = [];

  if (filters?.grade && filters.grade !== "all") {
    where.push("grade_level = ?");
    params.push(filters.grade);
  }
  if (filters?.starredOnly) {
    where.push("is_starred = 1");
  }
  if (filters?.search && filters.search.trim()) {
    const q = `%${filters.search.trim()}%`;
    where.push("(title LIKE ? OR title_zh LIKE ?)");
    params.push(q, q);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const rows = db
    .prepare(`SELECT * FROM adapted_articles ${whereSql} ORDER BY created_at DESC, id DESC`)
    .all(...params) as Array<Record<string, unknown>>;

  return rows.map(parseAdaptedArticleRow);
}

export function getAdaptedArticleById(id: number): AdaptedArticleRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM adapted_articles WHERE id = ?")
    .get(id) as Record<string, unknown> | undefined;
  return row ? parseAdaptedArticleRow(row) : null;
}

export function toggleAdaptedStar(id: number): boolean {
  const db = getDb();
  const current = db
    .prepare("SELECT is_starred FROM adapted_articles WHERE id = ?")
    .get(id) as { is_starred: number } | undefined;
  if (!current) return false;
  const next = current.is_starred ? 0 : 1;
  db.prepare("UPDATE adapted_articles SET is_starred = ? WHERE id = ?").run(next, id);
  return next === 1;
}

export function deleteAdaptedArticle(id: number): void {
  const db = getDb();
  db.prepare("DELETE FROM adapted_articles WHERE id = ?").run(id);
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string") return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function parseRawArticleRow(row: Record<string, unknown>): RawArticleRecord {
  return {
    id: Number(row.id),
    source_id: String(row.source_id),
    source_name: row.source_name ? String(row.source_name) : undefined,
    source_name_zh: row.source_name_zh ? String(row.source_name_zh) : undefined,
    title: String(row.title),
    title_zh: row.title_zh ? String(row.title_zh) : null,
    url: String(row.url),
    category: (row.category as NewsCategory) || "general",
    published_at: String(row.published_at),
    summary: row.summary ? String(row.summary) : null,
    summary_zh: row.summary_zh ? String(row.summary_zh) : null,
    original_content: row.original_content ? String(row.original_content) : null,
    translated_content: row.translated_content ? String(row.translated_content) : null,
    image_url: row.image_url ? String(row.image_url) : null,
    keywords: safeJsonParse<KeywordPair[]>(row.keywords, []),
    enriched: Number(row.enriched || 0),
    fetched_at: String(row.fetched_at),
    adapted_count: row.adapted_count !== undefined ? Number(row.adapted_count) : undefined,
  };
}

function parseAdaptedArticleRow(row: Record<string, unknown>): AdaptedArticleRecord {
  return {
    id: Number(row.id),
    raw_article_id: row.raw_article_id !== null ? Number(row.raw_article_id) : null,
    source_name: row.source_name ? String(row.source_name) : null,
    source_url: row.source_url ? String(row.source_url) : null,
    grade_level: row.grade_level as GradeLevelId,
    region_mode: (row.region_mode as RegionMode) || "standard",
    title: String(row.title),
    title_zh: String(row.title_zh),
    paragraphs: safeJsonParse<ParagraphPair[]>(row.paragraphs, []),
    readability_metrics: safeJsonParse<ReadabilityMetrics>(row.readability_metrics, {
      wordCount: 0,
      targetMinWords: 150,
      targetMaxWords: 250,
      sentenceCount: 0,
      avgSentenceLength: 0,
      fleschKincaidGrade: 0,
      estimatedLexile: "N/A",
      withinTarget: true,
    }),
    is_starred: Number(row.is_starred || 0),
    created_at: String(row.created_at),
  };
}
