import type { NewsCategory } from "@/lib/db/types";

export interface PresetNewsSource {
  id: string;
  name: string;
  name_zh: string;
  category: NewsCategory;
  fetch_type: "rss" | "chinadaily_html";
  url: string;
  description_zh: string;
  default_enabled: boolean;
}

export const PRESET_NEWS_SOURCES: PresetNewsSource[] = [
  // ── 推荐外刊源（8 路） ──
  {
    id: "bbc_world",
    name: "BBC News · World",
    name_zh: "BBC · 全球时事",
    category: "world",
    fetch_type: "rss",
    url: "https://feeds.bbci.co.uk/news/world/rss.xml",
    description_zh: "标准英式英语典范，篇幅适中，适合初中至高中阅读与完形。",
    default_enabled: true,
  },
  {
    id: "bbc_tech",
    name: "BBC News · Tech",
    name_zh: "BBC · 科技前沿",
    category: "technology",
    fetch_type: "rss",
    url: "https://feeds.bbci.co.uk/news/technology/rss.xml",
    description_zh: "聚焦 AI 与数字生活热点，紧贴中高考高频科技话题。",
    default_enabled: true,
  },
  {
    id: "guardian_world",
    name: "The Guardian · World",
    name_zh: "卫报 · 国际社会",
    category: "world",
    fetch_type: "rss",
    url: "https://www.theguardian.com/world/rss",
    description_zh: "中高考阅读 C/D 篇头号题源，逻辑严密、无付费墙。",
    default_enabled: true,
  },
  {
    id: "guardian_science",
    name: "The Guardian · Science",
    name_zh: "卫报 · 科技与环境",
    category: "science",
    fetch_type: "rss",
    url: "https://www.theguardian.com/science/rss",
    description_zh: "环保与前沿科学说明文，适合七选五与深度精读。",
    default_enabled: true,
  },
  {
    id: "npr_news",
    name: "NPR · News & Life",
    name_zh: "NPR · 美国公共电台",
    category: "culture",
    fetch_type: "rss",
    url: "https://feeds.npr.org/1001/rss.xml",
    description_zh: "叙事温暖生动、语言地道，极适合记叙文与完形改写。",
    default_enabled: true,
  },
  {
    id: "smithsonian_smart",
    name: "Smithsonian Magazine",
    name_zh: "史密森尼 · 人文科普",
    category: "culture",
    fetch_type: "rss",
    url: "https://www.smithsonianmag.com/rss/smart-news/",
    description_zh: "历史考古、动物趣闻与自然奇观，图文并茂、学生最爱读。",
    default_enabled: true,
  },
  {
    id: "chinadaily_culture",
    name: "China Daily · Culture & Sci",
    name_zh: "中国日报 · 中国文化与科技",
    category: "china",
    fetch_type: "chinadaily_html",
    url: "https://www.chinadaily.com.cn/culture",
    description_zh: "中高考“讲好中国故事”、非遗与科技成就官方英语源。",
    default_enabled: true,
  },
  {
    id: "voa_learning",
    name: "VOA Learning English",
    name_zh: "VOA 慢速英语 · 分级学习",
    category: "general",
    fetch_type: "rss",
    url: "https://learningenglish.voanews.com/api/",
    description_zh: "公共领域开放语料，专为英语学习者编写，极适合小学与初中。",
    default_enabled: true,
  },

  // ── 可选拓展源（6 路） ──
  {
    id: "sciencedaily_top",
    name: "ScienceDaily · Science",
    name_zh: "科学日报 · 自然科学",
    category: "science",
    fetch_type: "rss",
    url: "https://www.sciencedaily.com/rss/top/science.xml",
    description_zh: "高考科技说明文压轴题库级来源，“现象—研究—结论”结构标准。",
    default_enabled: false,
  },
  {
    id: "nasa_news",
    name: "NASA · Space & Science",
    name_zh: "NASA · 航天与宇宙探索",
    category: "science",
    fetch_type: "rss",
    url: "https://www.nasa.gov/news-release/feed/",
    description_zh: "美国宇航局官方航天与天文快讯，公共领域、高清配图。",
    default_enabled: false,
  },
  {
    id: "global_voices",
    name: "Global Voices",
    name_zh: "全球之声 · 跨文化故事",
    category: "world",
    fetch_type: "rss",
    url: "https://globalvoices.org/feed/",
    description_zh: "CC 开放授权国际媒体，聚焦全球多元文化、教育与青年故事。",
    default_enabled: false,
  },
  {
    id: "sixth_tone",
    name: "Sixth Tone",
    name_zh: "第六声 · 当代中国",
    category: "china",
    fetch_type: "rss",
    url: "https://api.sixthtone.com/cont/output/rssApi",
    description_zh: "聚焦当代中国青年与城市文化，英文地道，适合拔高精读。",
    default_enabled: false,
  },
  {
    id: "phys_org",
    name: "Phys.org · Tech & Sci",
    name_zh: "Phys.org · 前沿理工",
    category: "technology",
    fetch_type: "rss",
    url: "https://phys.org/rss-feed/",
    description_zh: "更新极快的全球科研与工程快讯，适合高二高三科技阅读。",
    default_enabled: false,
  },
  {
    id: "the_conversation",
    name: "The Conversation",
    name_zh: "The Conversation · 学者评论",
    category: "culture",
    fetch_type: "rss",
    url: "https://theconversation.com/articles.atom?language=en",
    description_zh: "CC 开放授权，全球高校学者撰写，适合高中议论文与写作积累。",
    default_enabled: false,
  },
];

export const RECOMMENDED_SOURCE_IDS = new Set(
  PRESET_NEWS_SOURCES.filter((s) => s.default_enabled).map((s) => s.id)
);
