import {checkpoint,withStop} from "../tasks/control";
import Parser from "rss-parser";
import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import {modelName,policyFor} from "../ai/policy";
import {groups} from "../prompts/common";
import { getRemotePreset } from "@/lib/ai/providers";
import { cacheRemoteImage } from "@/lib/media/images";
import {
  getAllSources,
  getSettings,
  getUnenrichedArticles,
  saveArticleEnrichment,
  touchSourceFetched,
  upsertRawArticle,
} from "@/lib/db";
import type { InlinePhoto, KeywordPair, NewsSourceRecord } from "@/lib/db/types";
import {news,opening} from "../prompts/news";
import { extractSmartFallbackKeywords } from "./keywords";

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

const rssParser = new Parser({
  timeout: 15_000,
  headers: {
    "User-Agent": USER_AGENT,
    Accept: "application/rss+xml, application/xml, text/xml, */*",
  },
  customFields: {
    item: [
      ["media:content", "mediaContent", { keepArray: true }],
      ["media:thumbnail", "mediaThumbnail", { keepArray: true }],
    ],
  },
});

export function extractFallbackKeywords(title: string, summary = ""): KeywordPair[] {
  return extractSmartFallbackKeywords(title, summary);
}

const RSS_USER_AGENT = "News2Class/1.0 (+https://github.com/news2class; RSS Reader)";

async function fetchRssFeed(url: string) {
  let res = await fetch(url, {
    headers: {
      "User-Agent": RSS_USER_AGENT,
      Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
    },
    redirect: "follow",
    signal: withStop(AbortSignal.timeout(15_000)),
  });
  if (res.status === 403 || res.status === 406) {
    res = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
      redirect: "follow",
      signal: withStop(AbortSignal.timeout(15_000)),
    });
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = await res.text();
  return rssParser.parseString(xml);
}

function stripHtml(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizeImageUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let decoded = raw
    .trim()
    .replace(/&amp;/g, "&")
    .replace(/^\/\//, "https://");
  if (!/^https?:\/\//i.test(decoded)) return null;
  // Filter out 1x1 analytics/tracking pixels, site icons, logos, avatars, and tiny thumbnails
  if (
    /(\/count\.gif|\/pixel\.|doubleclick|feedburner|\/beacon|1x1|spacer\.gif|favicon|\/logo[._-]|\/avatar|\/icon[._-])/i.test(
      decoded
    )
  ) {
    return null;
  }
  // Upgrade tiny RSS thumbnails to high-resolution editorial images
  decoded = decoded
    .replace(/\/csz\/news\/tmb\//i, "/csz/news/800a/")
    .replace(/ichef\.bbci\.co\.uk\/(?:ace\/standard|news)\/240\//i, "ichef.bbci.co.uk/news/800/");
  return decoded;
}

function extractImageFromItem(item: Record<string, unknown>): string | null {
  const enclosure = item.enclosure as { url?: string; type?: string } | undefined;
  const encUrl = sanitizeImageUrl(enclosure?.url);
  if (encUrl) return encUrl;

  const pickMedia = (val: unknown, minWidth = 0): string | null => {
    const arr = Array.isArray(val) ? val : val ? [val] : [];
    // Sort largest width first if width metadata is provided
    const sorted = [...arr].sort((a, b) => {
      const wa = Number((a as { $?: { width?: string } })?.$?.width || 0);
      const wb = Number((b as { $?: { width?: string } })?.$?.width || 0);
      return wb - wa;
    });
    for (const entry of sorted) {
      const meta = (entry as { $?: { url?: string; width?: string } })?.$;
      const w = Number(meta?.width || 0);
      if (minWidth > 0 && w > 0 && w < minWidth) continue;
      const url = sanitizeImageUrl(meta?.url);
      if (url) return url;
    }
    return null;
  };
  const mc = pickMedia(item.mediaContent ?? item["media:content"], 360);
  if (mc) return mc;
  const mt = pickMedia(item.mediaThumbnail ?? item["media:thumbnail"], 360);
  if (mt) return mt;

  const html = String(item.content || item["content:encoded"] || item.summary || "");
  const matches = html.matchAll(/<img[^>]+src=["']([^"']+)["'][^>]*>/gi);
  for (const m of matches) {
    const tag = m[0];
    const wMatch = tag.match(/\bwidth=["']?(\d+)/i);
    if (wMatch && Number(wMatch[1]) > 0 && Number(wMatch[1]) < 360) continue;
    const clean = sanitizeImageUrl(m[1]);
    if (clean) return clean;
  }
  return null;
}

async function fetchOgImageOnly(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "text/html,*/*;q=0.8" },
      redirect: "follow",
      signal: withStop(AbortSignal.timeout(5_000)),
    });
    if (!res.ok) return null;
    const html = (await res.text()).slice(0, 32_000);
    const og =
      html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i)?.[1] ||
      html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i)?.[1];
    return sanitizeImageUrl(og ? imageAddress(og, res.url || url) : null);
  } catch {
    return null;
  }
}

async function fetchChinaDailyList(source: NewsSourceRecord) {
  const res = await fetch(source.url, {
    headers: { "User-Agent": USER_AGENT },
    signal: withStop(AbortSignal.timeout(15_000)),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();
  const { document } = parseHTML(html);

  const links = Array.from(document.querySelectorAll("a[href*='/a/20']")) as Array<{
    getAttribute: (n: string) => string | null;
    textContent: string | null;
  }>;

  const seen = new Set<string>();
  const items: Array<{
    title: string;
    url: string;
    summary: string;
    published_at: string;
    image_url: string | null;
  }> = [];

  for (const a of links) {
    let href = a.getAttribute("href") || "";
    const text = (a.textContent || "").replace(/\s+/g, " ").trim();
    if (!href || text.length < 20) continue;
    if (href.startsWith("//")) href = `https:${href}`;
    else if (href.startsWith("/")) href = `https://www.chinadaily.com.cn${href}`;
    if (!href.startsWith("http") || seen.has(href)) continue;
    seen.add(href);

    items.push({
      title: text,
      url: href,
      summary: "",
      published_at: new Date().toISOString(),
      image_url: imageAddress(Array.from(document.querySelectorAll("a[href]")).find(el=>el.getAttribute("href")===a.getAttribute("href")&&el.querySelector("img"))?.querySelector("img")?.getAttribute("src"),href),
    });
    if (items.length >= 10) break;
  }

  return items;
}

async function fetchSingleSource(source: NewsSourceRecord, articleIds:number[], cacheImages = false): Promise<{
  sourceId: string;
  inserted: number;
  error?: string;
}> {
  try {
    let inserted = 0;

    if (source.fetch_type === "chinadaily_html") {
      const list = await fetchChinaDailyList(source);
      for (const item of list) {
        const finalImg = cacheImages ? await cacheRemoteImage(item.image_url) : item.image_url;
        checkpoint();
        const res = upsertRawArticle({
          source_id: source.id,
          title: item.title,
          url: item.url,
          category: source.category,
          published_at: item.published_at,
          summary: item.summary,
          image_url: finalImg,
        });
        articleIds.push(res.id);
        if (res.inserted) {
          inserted++;
          // Store fallback keywords immediately so word cloud works even before AI
          const fb = extractFallbackKeywords(item.title, item.summary);
          saveFallbackKeywordsOnly(res.id, fb, item.published_at);
        }
      }
    } else {
      const feed = await fetchRssFeed(source.url);
      const entries = (feed.items || []).slice(0, 12);
      for (const entry of entries) {
        const title = (entry.title || "").trim();
        const link = (entry.link || "").trim();
        if (!title || !link) continue;

        const pubDate = entry.isoDate || entry.pubDate;
        const parsedDate = pubDate ? new Date(pubDate) : new Date();
        const publishedAt = Number.isNaN(parsedDate.getTime())
          ? new Date().toISOString()
          : parsedDate.toISOString();

        const rawSummary = entry.contentSnippet || entry.summary || entry.content || "";
        const cleanSummary = stripHtml(rawSummary);

        let rawImg = extractImageFromItem(entry as unknown as Record<string, unknown>);
        if (!rawImg && !source.url.includes("news.google.com")) {
          rawImg = await fetchOgImageOnly(link);
        }
        const finalImg = cacheImages ? await cacheRemoteImage(rawImg) : rawImg;
        checkpoint();
        const res = upsertRawArticle({
          source_id: source.id,
          title,
          url: link,
          category: source.category,
          published_at: publishedAt,
          summary: cleanSummary || null,
          image_url: finalImg,
        });
        articleIds.push(res.id);
        if (res.inserted) {
          inserted++;
          const fb = extractFallbackKeywords(title, cleanSummary);
          saveFallbackKeywordsOnly(res.id, fb, publishedAt);
        }
      }
    }

    touchSourceFetched(source.id);
    return { sourceId: source.id, inserted };
  } catch (err) {
    checkpoint();
    return {
      sourceId: source.id,
      inserted: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

import { getDb } from "@/lib/db";

function saveFallbackKeywordsOnly(
  articleId: number,
  keywords: KeywordPair[],
  publishedAt: string
) {
  const db = getDb();
  db.prepare("UPDATE raw_articles SET keywords = ? WHERE id = ?").run(
    JSON.stringify(keywords),
    articleId
  );
  const stmt = db.prepare(
    `INSERT INTO article_keywords (article_id, keyword_en, keyword_zh, weight, published_at)
     VALUES (?, ?, ?, ?, ?)`
  );
  keywords.forEach((kw, idx) => {
    stmt.run(articleId, kw.en, kw.zh, Math.max(0.5, 1.2 - idx * 0.2), publishedAt);
  });
}

export async function fetchAllEnabledSources(
  ids?: string[],
  cacheImages = false,
  onSourceDone?: (info: {
    source: NewsSourceRecord;
    inserted: number;
    error?: string;
    done: number;
    total: number;
    totalInserted: number;
  }) => void
): Promise<{
  articleIds: number[];
  totalInserted: number;
  results: Array<{ sourceId: string; inserted: number; error?: string }>;
}> {
  const enabledSources = getAllSources().filter((s) => (ids ? ids.includes(s.id) : s.enabled === 1));
  const articleIds: number[] = [];
  let done = 0;
  let runningInserted = 0;
  const total = enabledSources.length;

  const results = await Promise.all(
    enabledSources.map(async (s) => {
      const r = await fetchSingleSource(s, articleIds, cacheImages);
      done++;
      runningInserted += r.inserted;
      onSourceDone?.({
        source: s,
        inserted: r.inserted,
        error: r.error,
        done,
        total,
        totalInserted: runningInserted,
      });
      return r;
    })
  );
  const totalInserted = results.reduce((sum, r) => sum + r.inserted, 0);
  return { totalInserted, results, articleIds: [...new Set(articleIds)] };
}

export async function enrichUnenrichedArticles(
  maxCount = 20,
  ids?: string[],
  onProgress?: (info: {
    phase: "sending" | "done";
    batch: number;
    totalBatches: number;
    batchSize: number;
    done: number;
    total: number;
    enrichedCount: number;
  }) => void
): Promise<{
  enrichedCount: number;
  skippedReason?: string;
}> {
  const settings = getSettings();
  const provider = settings.active_provider;
  const preset = getRemotePreset(provider);
  if (preset && !(settings.provider_configs?.[provider]?.apiKey || "").trim()) {
    return { enrichedCount: 0, skippedReason: `未配置 ${preset.name} API Key，跳过中文标题与摘要翻译` };
  }

  const pending = getUnenrichedArticles(maxCount, ids);
  if (pending.length === 0) {
    return { enrichedCount: 0 };
  }

  let enrichedCount = 0;
  const policy=policyFor(modelName(settings));
  const batches=groups(pending.map(a=>({
    id:a.id,title:a.title,summary:a.summary&&a.summary!==a.title?a.summary:opening(a.original_content||"")
  })),a=>a.title.length+a.summary.length+60,policy.inputChars,policy.batch);
  const totalBatches=batches.length;
  for (const [index,batch] of batches.entries()){
    const batchIndex=index+1,i=enrichedCount;
    onProgress?.({
      phase: "sending",
      batch: batchIndex,
      totalBatches,
      batchSize: batch.length,
      done: i,
      total: pending.length,
      enrichedCount,
    });
    const rows=await news(batch);
    for(const row of rows){
      saveArticleEnrichment(row.id,row);
      enrichedCount++;
    }
    onProgress?.({
      phase: "done",
      batch: batchIndex,
      totalBatches,
      batchSize: batch.length,
      done: Math.min(i + batch.length, pending.length),
      total: pending.length,
      enrichedCount,
    });
  }

  return { enrichedCount };
}

function imageAddress(value:string|null|undefined,base:string){
  if(!value?.trim())return null;
  try{
    const url=new URL(value,base);
    if(!/^https?:$/.test(url.protocol)||/\b(logo|spacer|placeholder|pixel)\b/i.test(url.pathname))return null;
    return url.href;
  }catch{return null}
}

export async function fetchArticlePage(url:string){
  const res = await fetch(url, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "text/html,application/xhtml+xml",
    },
    redirect: "follow",
    signal: withStop(AbortSignal.timeout(18_000)),
  });

  if (!res.ok) {
    throw new Error(`无法访问新闻原文页面 (HTTP ${res.status})`);
  }

  const html = await res.text();
  const { document } = parseHTML(html);

  const candidates=[
    document.querySelector("img[data-from=newsroom]")?.getAttribute("src"),
    document.querySelector('meta[property="og:image"]')?.getAttribute("content"),
    document.querySelector('meta[name="twitter:image"]')?.getAttribute("content"),
    document.querySelector("article figure img,article img,main figure img")?.getAttribute("src")
  ];
  const image=candidates.map(value=>imageAddress(value,res.url||url)).find(Boolean)??null;
  const description=['meta[name="description"]','meta[property="og:description"]','meta[name="twitter:description"]','.standfirst','[itemprop="description"]:not(meta)','article .summary']
    .map(selector=>document.querySelector(selector))
    .map(el=>(el?.getAttribute("content")||el?.textContent||"").replace(/\s+/g," ").trim())
    .find(text=>text.length>12&&!document.title?.toLowerCase().startsWith(text.toLowerCase()));
  return {image,document,description};
}

export function savedPhotos(id:number):InlinePhoto[]|undefined{
  const row=getDb().prepare("SELECT photos FROM article_photos WHERE article_id=?").get(id);
  return row?JSON.parse(String(row.photos)):undefined;
}
async function recordPhotos(id:number,photos:InlinePhoto[],cache:boolean){
  if(cache)for(const photo of photos)photo.url=await cacheRemoteImage(photo.url)||photo.url;
  checkpoint();
  getDb().prepare("INSERT OR REPLACE INTO article_photos VALUES(?,?)").run(id,JSON.stringify(photos));
}
export function locatePhotos(document:ReturnType<typeof parseHTML>["document"],url:string,content:string){
  const root=document.querySelector("article")||document.querySelector("main")||document;
  const lines=content.split(/\n+/).map(v=>v.replace(/\s+/g," ").trim());
  const photos:InlinePhoto[]=[],seen=new Set<string>();
  let before=0;
  for(const node of Array.from(root.querySelectorAll("p,h2,h3,li,img"))){
    if(node.tagName!=="IMG"){
      const value=node.textContent?.replace(/\s+/g," ").trim();
      const index=lines.indexOf(value||"",before);
      if(index>=0)before=index+1;
      continue;
    }
    if(node.closest("aside,nav,footer,button,[role=banner],.advertisement,.related")||(!before&&!node.closest("article,figure,main")))continue;
    const src=imageAddress(node.getAttribute("data-src")||node.getAttribute("data-original")||node.getAttribute("src")||node.getAttribute("srcset")?.split(" ")[0],url);
    if(!src||seen.has(src)||Number(node.getAttribute("width")||300)<90)continue;
    seen.add(src);photos.push({before,url:src});
  }
  return before ? photos : [];
}
export async function recoverPhotos(id:number,url:string,content:string){
  const {document}=await fetchArticlePage(url);
  const photos=locatePhotos(document,url,content);
  await recordPhotos(id,photos,!!getSettings().cache_images);
  return photos;
}

export async function fetchArticleFullContent(url:string,id?:number,cacheImages?:boolean){
  try {
    const {image,document,description}=await fetchArticlePage(url);
    if(id&&description)getDb().prepare("UPDATE raw_articles SET summary=? WHERE id=? AND lower(title)<>lower(?)").run(description,id,description);
    if(id&&image){
      const shouldCache = cacheImages ?? Boolean(getSettings().cache_images);
      const finalImg = shouldCache ? await cacheRemoteImage(image) : image;
      getDb().prepare("UPDATE raw_articles SET image_url=? WHERE id=? AND (image_url IS NULL OR (image_url NOT LIKE '/api/media/images/%' AND ? = 1))").run(finalImg,id,shouldCache?1:0);
    }
    const content=extractText(document);
    if(id&&content){
      saveOpening(id,content);
      await recordPhotos(id,locatePhotos(document,url,content),cacheImages??!!getSettings().cache_images);
    }
    return content;
  } catch (directErr) {
    checkpoint();
    // Fallback via open Jina Reader proxy when target site returns 403/WAF block
    const jinaRes = await fetch(`https://r.jina.ai/${url}`, {
      headers: { Accept: "text/plain", "X-Return-Format": "text" },
      signal: withStop(AbortSignal.timeout(18_000)),
    }).catch(() => null);
    if (jinaRes?.ok) {
      const raw = (await jinaRes.text()).replace(/^Title:.*\n|^URL Source:.*\n|^Markdown Content:\n/gm, "").trim();
      const paras = raw.split(/\n{2,}/).map((p) => p.replace(/\s+/g, " ").trim()).filter((p) => p.length > 40 && !/^!\[|^http|^\[.*\]\(http/.test(p));
      if (paras.length >= 2) {
        const content = paras.join("\n\n");
        if(id){
          saveOpening(id,content);
          const photos:InlinePhoto[]=[];
          let before=0;
          for(const block of raw.split(/\n{2,}/)){
            for(const m of block.matchAll(/!\[[^\]]*\]\((https?:\/\/[^\s)]+)/g)){
              const src=imageAddress(m[1],url);
              if(src)photos.push({url:src,before});
            }
            if(paras[before]===block.replace(/\s+/g," ").trim())before++;
          }
          await recordPhotos(id,photos,cacheImages??!!getSettings().cache_images);
        }
        return content;
      }
    }
    throw directErr;
  }
}

export function saveOpening(id:number,content:string){
  const opening=content.split(/\n+/).map(s=>s.trim()).find(s=>s.length>35&&!/\[photo by|^photo:|^copyright/i.test(s))||content.trim();
  if(opening)getDb().prepare("UPDATE raw_articles SET summary=? WHERE id=? AND (summary IS NULL OR trim(summary)='' OR lower(trim(summary))=lower(trim(title)))").run(opening,id);
}

function extractText(document:ReturnType<typeof parseHTML>["document"]){
  const reader = new Readability(document.cloneNode(true) as unknown as Document);
  const parsed = reader.parse();

  if (parsed?.textContent && parsed.textContent.trim().length > 180) {
    if(parsed.content){
      const blocks=Array.from(parseHTML(parsed.content).document.querySelectorAll("p, h2, h3, li"))
        .map(p=>p.textContent?.replace(/\s+/g," ").trim()).filter(Boolean);
      if(blocks.length>1 && blocks.join("").length>=parsed.textContent.trim().length*0.85)return blocks.join("\n\n");
    }
    return parsed.textContent
      .split(/\n+/)
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .join("\n\n");
  }

  // Fallback: collect <p> tags
  const paragraphs = Array.from(document.querySelectorAll("article p, main p, p"))
    .map((p) => (p.textContent || "").replace(/\s+/g, " ").trim())
    .filter((t) => t.length > 40);

  if (paragraphs.length > 0) {
    return paragraphs.join("\n\n");
  }

  throw new Error("未能从该页面提取出有效英文正文");
}
