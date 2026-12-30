import type { GradeLevelId, ReadabilityMetrics, RegionMode } from "@/lib/db/types";

export interface GradeProfile {
  id: GradeLevelId;
  stage: "primary" | "junior" | "senior";
  label_zh: string;
  label_en: string;
  short_zh: string;
  cefr: string;
  lexile_range: string;
  vocab_ceiling: string;
  min_words: number;
  max_words: number;
  avg_sentence_len: string;
  allowed_grammar: string;
  forbidden_grammar: string;
  distillation_strategy: string;
}

export const GRADE_PROFILES: GradeProfile[] = [
  {
    id: "primary_3",
    stage: "primary",
    label_zh: "小学三年级",
    label_en: "Grade 3 (Primary)",
    short_zh: "三上/三下",
    cefr: "Pre-A1",
    lexile_range: "100L–250L",
    vocab_ceiling: "150–250 词（日常高频基础词）",
    min_words: 60,
    max_words: 95,
    avg_sentence_len: "5–8 词/句",
    allowed_grammar: "be 动词一般现在时、can、名词单复数、人称代词、基础方位介词 (in/on/under)、简单主谓宾",
    forbidden_grammar: "任何从句、过去时、完成时、被动语态、多音节抽象学术词",
    distillation_strategy: "只保留原新闻最生动的一个核心画面（谁+做了什么+结果），像英语绘本小故事一样娓娓道来",
  },
  {
    id: "primary_4",
    stage: "primary",
    label_zh: "小学四年级",
    label_en: "Grade 4 (Primary)",
    short_zh: "四上/四下",
    cefr: "A1-",
    lexile_range: "200L–350L",
    vocab_ceiling: "350–500 词",
    min_words: 90,
    max_words: 125,
    avg_sentence_len: "7–10 词/句",
    allowed_grammar: "一般现在时（含三单）、现在进行时、there be、祈使句、简单 and/but 并列句",
    forbidden_grammar: "被动语态、定语从句、宾语从句、完成时、复杂修饰语",
    distillation_strategy: "保留核心事件及 1–2 个具体有趣的细节，段落短小清晰（每段 2–3 句）",
  },
  {
    id: "primary_5",
    stage: "primary",
    label_zh: "小学五年级",
    label_en: "Grade 5 (Primary)",
    short_zh: "五上/五下",
    cefr: "A1",
    lexile_range: "300L–450L",
    vocab_ceiling: "600–900 词",
    min_words: 120,
    max_words: 155,
    avg_sentence_len: "8–11 词/句",
    allowed_grammar: "一般过去时（常用规则/不规则动词）、一般将来时 (will / be going to)、基本副词、because/so 因果句",
    forbidden_grammar: "复杂定语从句、被动语态、现在完成时、分词作状语",
    distillation_strategy: "按时间顺序讲清起因、经过与结果，可保留 3–5 个带语境线索的主题新词",
  },
  {
    id: "primary_6",
    stage: "primary",
    label_zh: "小学六年级",
    label_en: "Grade 6 (Primary)",
    short_zh: "六上/六下",
    cefr: "A1–A2",
    lexile_range: "400L–550L",
    vocab_ceiling: "1000–1300 词（对标沪苏小升初）",
    min_words: 150,
    max_words: 195,
    avg_sentence_len: "9–13 词/句",
    allowed_grammar: "一般过去时（不规则动词）、形容词比较级与最高级、简单时间状语从句 (when/before/after)",
    forbidden_grammar: "非限制性定语从句、虚拟语气、倒装句、冗长学术从句",
    distillation_strategy: "完整的新闻短篇结构，可加入简单数字或一句简短的直接引语",
  },
  {
    id: "junior_1",
    stage: "junior",
    label_zh: "初中一年级（七年级）",
    label_en: "Grade 7 (Junior 1)",
    short_zh: "初一",
    cefr: "A2",
    lexile_range: "500L–680L",
    vocab_ceiling: "1600–1900 词",
    min_words: 200,
    max_words: 255,
    avg_sentence_len: "11–15 词/句",
    allowed_grammar: "四大常用时态、频度副词、动词不定式 to do 作宾语/目的、if 条件状语从句",
    forbidden_grammar: "过去完成时、多重嵌套定语从句、高阶非谓语独立主格",
    distillation_strategy: "保留新闻背景、核心事实与 1 条专家或当事人的观点",
  },
  {
    id: "junior_2",
    stage: "junior",
    label_zh: "初中二年级（八年级）",
    label_en: "Grade 8 (Junior 2)",
    short_zh: "初二",
    cefr: "A2+",
    lexile_range: "650L–800L",
    vocab_ceiling: "2200–2600 词",
    min_words: 250,
    max_words: 310,
    avg_sentence_len: "13–17 词/句",
    allowed_grammar: "现在完成时、一般被动语态、简单宾语从句 (that/what/if)、形容词副词比较等级",
    forbidden_grammar: "虚拟语气、倒装句、过度抽象的名词化学术句",
    distillation_strategy: "贴合沪苏八年级阅读篇幅，呈现清晰的因果逻辑、实验过程或对比视角",
  },
  {
    id: "junior_3",
    stage: "junior",
    label_zh: "初中三年级（中考冲刺）",
    label_en: "Grade 9 (Zhongkao)",
    short_zh: "初三/中考",
    cefr: "B1-",
    lexile_range: "750L–900L",
    vocab_ceiling: "3000–3500 词（对标沪苏中考高分）",
    min_words: 300,
    max_words: 380,
    avg_sentence_len: "14–19 词/句",
    allowed_grammar: "限制性定语从句、完整宾语从句、各时态被动语态、直接与间接引语",
    forbidden_grammar: "过于晦涩的冷僻专业术语、超过 35 词的多层嵌套长难句",
    distillation_strategy: "对标上海/江苏中考阅读 C/D 篇，保留推理判断空间与作者态度线索",
  },
  {
    id: "senior_1",
    stage: "senior",
    label_zh: "高中一年级",
    label_en: "Grade 10 (Senior 1)",
    short_zh: "高一",
    cefr: "B1",
    lexile_range: "850L–1020L",
    vocab_ceiling: "3500–4000 词",
    min_words: 350,
    max_words: 425,
    avg_sentence_len: "16–21 词/句",
    allowed_grammar: "非限制性定语从句、名词性从句、非谓语动词（现在/过去分词作定语和状语）",
    forbidden_grammar: "过度口语化降维（须保留规范外刊书面语体）",
    distillation_strategy: "保留原外刊核心论点、调研/实验步骤以及社会影响分析",
  },
  {
    id: "senior_2",
    stage: "senior",
    label_zh: "高中二年级",
    label_en: "Grade 11 (Senior 2)",
    short_zh: "高二",
    cefr: "B1–B2",
    lexile_range: "980L–1120L",
    vocab_ceiling: "4200–4800 词",
    min_words: 400,
    max_words: 485,
    avg_sentence_len: "18–23 词/句",
    allowed_grammar: "全面运用非谓语、强调句、部分倒装、虚拟语气、丰富语篇衔接手段",
    forbidden_grammar: "仅清理极冷僻专有名词，保持学术严谨性",
    distillation_strategy: "贴合全国卷与江苏卷高考科技/社科说明文深度与结构",
  },
  {
    id: "senior_3",
    stage: "senior",
    label_zh: "高中三年级（高考冲刺）",
    label_en: "Grade 12 (Gaokao)",
    short_zh: "高三/高考",
    cefr: "B2",
    lexile_range: "1080L–1250L",
    vocab_ceiling: "4700–6000 词（对标上海/江苏高考压轴）",
    min_words: 450,
    max_words: 560,
    avg_sentence_len: "19–25 词/句",
    allowed_grammar: "保留原外刊地道长难句、隐含态度、反讽、修辞与高级学术表达",
    forbidden_grammar: "不刻意简化核心逻辑，仅裁剪冗余背景篇幅",
    distillation_strategy: "对标上海/江苏高考阅读压轴题，保留多方视角、批判性思维与深层推断线索",
  },
];

export function getGradeProfile(
  gradeId: GradeLevelId,
  regionMode: RegionMode = "standard"
): GradeProfile {
  const base = GRADE_PROFILES.find((g) => g.id === gradeId) ?? GRADE_PROFILES[4];
  if (regionMode !== "shanghai_jiangsu") {
    return base;
  }
  return {
    ...base,
    min_words: Math.round(base.min_words * 1.15),
    max_words: Math.round(base.max_words * 1.18),
  };
}

function countSyllables(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!clean) return 0;
  if (clean.length <= 3) return 1;
  const trimmed = clean.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "");
  const matches = trimmed.match(/[aeiouy]{1,2}/g);
  return matches ? Math.max(1, matches.length) : 1;
}

export function calculateReadabilityMetrics(
  englishText: string,
  gradeId: GradeLevelId,
  regionMode: RegionMode = "standard"
): ReadabilityMetrics {
  const profile = getGradeProfile(gradeId, regionMode);
  const words = englishText
    .replace(/[^a-zA-Z0-9'\-\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 0 && /[a-zA-Z]/.test(w));

  const sentences = englishText
    .split(/[.!?]+(?:\s|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 2);

  const wordCount = words.length;
  const sentenceCount = Math.max(1, sentences.length);
  const totalSyllables = words.reduce((acc, w) => acc + countSyllables(w), 0);

  const avgSentenceLength = Number((wordCount / sentenceCount).toFixed(1));
  const avgSyllablesPerWord = wordCount > 0 ? totalSyllables / wordCount : 1.3;
  const fkRaw = 0.39 * avgSentenceLength + 11.8 * avgSyllablesPerWord - 15.59;
  const fleschKincaidGrade = Number(Math.max(1, Math.min(16, fkRaw)).toFixed(1));

  // Approximate Lexile from FK grade level
  const approxLexile = Math.round(Math.max(120, Math.min(1350, fleschKincaidGrade * 115 + 80)));
  const roundedLexile = Math.round(approxLexile / 10) * 10;

  const withinTarget =
    wordCount >= Math.round(profile.min_words * 0.85) &&
    wordCount <= Math.round(profile.max_words * 1.15);

  return {
    wordCount,
    targetMinWords: profile.min_words,
    targetMaxWords: profile.max_words,
    sentenceCount,
    avgSentenceLength,
    fleschKincaidGrade,
    estimatedLexile: `${roundedLexile}L`,
    withinTarget,
  };
}
