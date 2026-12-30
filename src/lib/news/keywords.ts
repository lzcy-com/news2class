import type { KeywordPair } from "@/lib/db/types";

const NOISE_EXACT = new Set([
  // Photo / wire agencies & media names
  "getty images", "getty", "reuters", "associated press", "ap photo", "ap", "afp",
  "shutterstock", "xinhua", "bbc", "bbc news", "cnn", "npr", "the guardian",
  "guardian", "new york times", "the new york times", "washington post",
  "china daily", "sixth tone", "sciencedaily", "smithsonian", "phys.org",
  "live updates", "breaking news", "opinion", "analysis", "editorial", "podcast",
  "video", "watch", "photos", "gallery", "interview", "explainer", "briefing",
  // Weak / generic / filler words
  "the", "and", "for", "that", "with", "from", "this", "have", "will", "your",
  "about", "after", "over", "into", "more", "than", "their", "been", "what",
  "when", "where", "which", "while", "could", "would", "should", "says", "said",
  "saying", "told", "telling", "stories", "story", "build", "building", "using",
  "used", "uses", "maybe", "perhaps", "almost", "nearly", "really", "actually",
  "increased", "increasing", "decrease", "decreased", "making", "made", "make",
  "getting", "gets", "going", "goes", "come", "comes", "coming", "take", "takes",
  "taking", "give", "gives", "giving", "find", "finds", "finding", "found",
  "show", "shows", "showing", "shown", "help", "helps", "helping", "keep",
  "keeps", "look", "looks", "looking", "need", "needs", "want", "wants", "know",
  "knows", "think", "thinks", "work", "works", "working", "call", "called",
  "become", "becomes", "start", "starts", "turn", "turns", "move", "moves",
  "news", "world", "report", "reports", "reported", "study", "studies", "years",
  "year", "month", "months", "week", "weeks", "day", "days", "time", "times",
  "people", "person", "first", "second", "third", "last", "next", "new", "old",
  "big", "small", "great", "good", "best", "better", "high", "higher", "long",
  "many", "much", "most", "some", "other", "another", "every", "such", "very",
  "just", "only", "also", "even", "still", "back", "down", "here", "there",
  "how", "why", "who", "are", "was", "were", "has", "had", "not", "but", "can",
  "may", "might", "must", "out", "all", "its", "his", "her", "they", "them",
  "our", "you", "one", "two", "three", "four", "five", "million", "billion",
  "hundred", "thousand", "percent", "according", "officials", "spokesperson",
  "burnup", "amid", "despite", "during", "through", "between", "under", "within",
  // Days & months
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  "january", "february", "march", "april", "june", "july", "august", "september",
  "october", "november", "december", "today", "yesterday", "tomorrow",
  "last friday", "last week", "last year", "last month", "this week", "this year",
  "next week", "next year",
  // Generic countries excluded from topic cloud
  "usa", "uk", "china", "us", "india", "japan", "south africa", "spain",
  "cambodia", "ghana", "venezuela", "ukraine", "russia", "united states",
  "united kingdom", "australia", "canada", "france", "germany", "italy", "europe",
]);

const NOISE_PATTERNS = [
  /^(last|this|next)\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday|week|month|year)$/i,
  /^(photo|image|credit|courtesy|via|source|file)\b/i,
  /\b(getty|reuters|afp|shutterstock|alamy|unsplash)\b/i,
  /^(mr|mrs|ms|dr|prof|sen|rep|treasurer|minister|president|governor|mayor)\s+/i,
  /^\d+$/,
];

export function isNoisyKeyword(term: string): boolean {
  const clean = term.trim().replace(/^#+/, "").trim();
  if (!clean || clean.length < 2 || clean.length > 36) return true;
  const low = clean.toLowerCase();
  if (NOISE_EXACT.has(low)) return true;
  if (NOISE_PATTERNS.some((re) => re.test(clean))) return true;
  // Reject multi-word phrases where every word is a stopword
  const parts = low.split(/\s+/);
  if (parts.length > 1 && parts.every((p) => NOISE_EXACT.has(p) || p.length <= 2)) {
    return true;
  }
  return false;
}

export function cleanKeywords(list: KeywordPair[]): KeywordPair[] {
  const seen = new Set<string>();
  const out: KeywordPair[] = [];
  for (const kw of list) {
    const en = (kw.en || "").trim();
    const zh = (kw.zh || "").trim();
    if (!en && !zh) continue;
    if (en && isNoisyKeyword(en)) continue;
    const key = (en || zh).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ en: en || zh, zh: zh || en });
  }
  return out;
}

const UNSAFE_PATTERNS = [
  /\b(murder|homicide|massacre|mass shooting|school shooting|serial killer|behead|rape|sexual assault|child abuse|suicide bomb|pornograph|cartel execution)\b/i,
  /\bcharges?\b.*\b(murder|manslaughter)\b/i,
];

export function isUnsafeForStudents(title: string, summary?: string | null): boolean {
  const text = `${title} ${summary || ""}`;
  return UNSAFE_PATTERNS.some((re) => re.test(text));
}

// Curated high-value educational topic terms for instant fallback matching
const TOPIC_LEXICON: Array<[RegExp, string, string]> = [
  [/\b(artificial intelligence|ai model|chatgpt|llm|generative ai|machine learning)\b/i, "Artificial Intelligence", "人工智能"],
  [/\b(climate change|global warming|carbon emission|net zero|greenhouse)\b/i, "Climate Change", "气候变化"],
  [/\b(microplastic|plastic waste|plastic pollution)\b/i, "Microplastics", "微塑料"],
  [/\b(renewable energy|solar power|wind power|clean energy|battery)\b/i, "Clean Energy", "清洁能源"],
  [/\b(space|mars|moon|nasa|astronaut|telescope|exoplanet|asteroid)\b/i, "Space Exploration", "太空探索"],
  [/\b(robot|robotics|humanoid|autonomous)\b/i, "Robotics", "机器人技术"],
  [/\b(archaeolog|ancient|fossil|dinosaur|artifact|tomb|mural|heritage)\b/i, "Archaeology & Heritage", "考古与遗产"],
  [/\b(wildlife|endangered|species|biodiversity|ocean|coral reef|whale|penguin)\b/i, "Wildlife & Ecology", "野生动植物"],
  [/\b(education|school|student|university|classroom|literacy|reading)\b/i, "Education", "校园与教育"],
  [/\b(mental health|sleep|brain|neuroscience|memory|psychology)\b/i, "Brain & Health", "脑科学与健康"],
  [/\b(electric vehicle|ev|high-speed rail|aviation|transport)\b/i, "Smart Mobility", "智慧交通"],
  [/\b(museum|art|music|cinema|literature|festival|culture)\b/i, "Arts & Culture", "艺术与文化"],
  [/\b(chip|semiconductor|quantum|cybersecurity|smartphone|app)\b/i, "Tech Innovation", "科技创新"],
  [/\b(agriculture|farming|food security|terrace|harvest|nutrition)\b/i, "Food & Agriculture", "农业与饮食"],
  [/\b(olympic|marathon|football|basketball|tennis|athlete|sports)\b/i, "Sports", "体育运动"],
];

export function extractSmartFallbackKeywords(title: string, summary = ""): KeywordPair[] {
  // Strip common trailing media suffixes like " - The New York Times" or " | BBC"
  const cleanTitle = title.replace(/\s+[-|–—]\s+[A-Z][\w\s.]{2,35}$/, "").trim();
  const combined = `${cleanTitle} ${summary}`;
  const matched: KeywordPair[] = [];
  const seen = new Set<string>();

  // 1. Match curated curriculum-friendly topic lexicon first
  for (const [re, en, zh] of TOPIC_LEXICON) {
    if (re.test(combined) && !seen.has(en.toLowerCase())) {
      seen.add(en.toLowerCase());
      matched.push({ en, zh });
      if (matched.length >= 3) return matched;
    }
  }

  // 2. Extract clean noun-like capitalized multi-word terms (skipping sentence-initial single words)
  const counts = new Map<string, number>();
  const phraseRe = /(?<=[\s,;:(])[A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})?\b/g;
  for (const m of combined.match(phraseRe) || []) {
    const candidate = m.trim();
    if (isNoisyKeyword(candidate) || seen.has(candidate.toLowerCase())) continue;
    counts.set(candidate, (counts.get(candidate) || 0) + 2);
  }

  // 3. Fallback to meaningful longer words (>= 5 chars)
  if (matched.length + counts.size < 3) {
    for (const w of cleanTitle.match(/\b[a-zA-Z]{5,}\b/g) || []) {
      const cap = w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
      if (isNoisyKeyword(cap) || seen.has(cap.toLowerCase())) continue;
      counts.set(cap, (counts.get(cap) || 0) + 1);
    }
  }

  const extras = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3 - matched.length)
    .map(([en]) => ({ en, zh: en }));

  return cleanKeywords([...matched, ...extras]).slice(0, 3);
}
