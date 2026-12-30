export type AIProviderId =
  | "deepseek"
  | "qwen"
  | "doubao"
  | "kimi"
  | "zhipu"
  | "openai"
  | "custom_api"
  | "gemini_cli"
  | "codex_cli"
  | "claude_cli"
  | "kimi_cli";

export interface RemoteProviderConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
}

export type RegionMode = "standard" | "shanghai_jiangsu";

export type GradeLevelId =
  | "primary_3"
  | "primary_4"
  | "primary_5"
  | "primary_6"
  | "junior_1"
  | "junior_2"
  | "junior_3"
  | "senior_1"
  | "senior_2"
  | "senior_3";

export type NewsCategory =
  | "science"
  | "technology"
  | "world"
  | "culture"
  | "china"
  | "general";

export type QuizType =
  | "reading_choice"
  | "vocab_fill"
  | "cloze"
  | "grammar_fill";

export interface NewsSourceRecord {
  id: string;
  name: string;
  name_zh: string;
  category: NewsCategory;
  fetch_type: "rss" | "chinadaily_html";
  url: string;
  description_zh: string;
  enabled: number; // 0 | 1
  last_fetched_at: string | null;
}

export interface KeywordPair {
  en: string;
  zh: string;
}

export type InlinePhoto={url:string;before:number};
export interface RawArticleRecord {
  photos?:InlinePhoto[];
  id: number;
  source_id: string;
  source_name?: string;
  source_name_zh?: string;
  title: string;
  title_zh: string | null;
  url: string;
  category: NewsCategory;
  published_at: string;
  summary: string | null;
  summary_zh: string | null;
  original_content: string | null;
  translated_content: string | null;
  image_url: string | null;
  keywords: KeywordPair[];
  enriched: number;
  fetched_at: string;
  adapted_count?: number;
}

export interface ParagraphPair {
  en: string;
  zh: string;
}

export interface ReadabilityMetrics {
  wordCount: number;
  targetMinWords: number;
  targetMaxWords: number;
  sentenceCount: number;
  avgSentenceLength: number;
  fleschKincaidGrade: number;
  estimatedLexile: string;
  withinTarget: boolean;
}

export interface AdaptedArticleRecord {
  id: number;
  raw_article_id: number | null;
  source_name: string | null;
  source_url: string | null;
  grade_level: GradeLevelId;
  region_mode: RegionMode;
  title: string;
  title_zh: string;
  paragraphs: ParagraphPair[];
  readability_metrics: ReadabilityMetrics;
  is_starred: number;
  created_at: string;
}

export interface QuizQuestion {
  skill?:string; difficulty?:string;
  id: string;
  question: string;
  options?: string[];
  answer: string;
  explanation_zh: string;
  blank_index?: number;
}

export interface QuizRecord {
  id: number;
  adapted_article_id: number;
  quiz_type: QuizType;
  title: string;
  instruction_zh?: string;
  passage_with_blanks?: string; // used for cloze / grammar_fill
  word_bank?: string[]; // used for vocab_fill
  questions: QuizQuestion[];
  created_at: string;
}

export type FetchMode = "raw_only" | "title_summary" | "full_study";

export interface AppSettings {
  active_provider: AIProviderId;
  provider_configs: Record<string, RemoteProviderConfig>;
  gemini_cli_command: string;
  gemini_cli_model?: string;
  codex_cli_command: string;
  codex_cli_model?: string;
  claude_cli_command?: string;
  claude_cli_model?: string;
  kimi_cli_command?: string;
  kimi_cli_model?: string;
  speech_lang?: string;
  speech_voice?: string;
  speech_rate?: string;
  speech_pitch?: string;
  paper_org_name?: string;
  paper_subtitle?: string;
  paper_logo?: string;
  cache_images?: boolean;
  fetch_mode?: FetchMode;
  update_mirror?: string;
  update_branch?: string;
  default_grade: GradeLevelId;
  default_region_mode: RegionMode;
}

export type CefrLevel = "A1" | "A2" | "B1" | "B2" | "C1";
export type SelectionRef={term:string;index:number;start:number};
export type ReadingTerm = {senses?:(ReadingTerm & {index:number;start:number})[];forms?:string[];pos?:string;term:string; phonetic:string; meaning_zh:string; cefr?:CefrLevel};
export type ReadingNotes = {words: ReadingTerm[]; phrases: ReadingTerm[]};
