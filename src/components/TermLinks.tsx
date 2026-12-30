"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Trash2, Loader2, Volume2, Square, CornerUpLeft } from "lucide-react";
import type { CefrLevel, ReadingTerm } from "@/lib/db/types";
import type { useSpeech } from "./Speech";

type Voice = ReturnType<typeof useSpeech>;

const A1_WORDS = new Set([
  "water", "school", "family", "friend", "house", "green", "small", "happy",
  "world", "people", "child", "children", "plant", "animal", "food", "story",
  "music", "paper", "light", "earth", "river", "mountain", "farmer", "village",
]);
const A2_WORDS = new Set([
  "culture", "history", "nature", "science", "modern", "travel", "bridge",
  "museum", "healthy", "protect", "plastic", "project", "popular", "energy",
  "journey", "student", "teacher", "century", "ancient", "forest", "market",
]);

export function resolveCefr(item: ReadingTerm): CefrLevel {
  if (item.cefr && ["A1", "A2", "B1", "B2", "C1"].includes(item.cefr)) {
    return item.cefr;
  }
  const clean = item.term.toLowerCase().trim();
  if (clean.includes(" ")) {
    // Phrases: estimate by word count & complexity
    const words = clean.split(/\s+/);
    const maxLen = Math.max(...words.map((w) => w.length));
    if (maxLen <= 5 && words.length <= 2) return "A2";
    if (maxLen <= 8) return "B1";
    return "B2";
  }
  if (A1_WORDS.has(clean)) return "A1";
  if (A2_WORDS.has(clean)) return "A2";
  if (clean.length <= 5) return "A2";
  if (clean.length <= 8) return "B1";
  if (clean.length <= 11) return "B2";
  return "C1";
}

export function matches(term: string, paragraphs: string[]) {
  if (
    /^(a|an|the|of|at|it|in|to|is|are|and|or|but|on|was|were|for|as|be|by|with|that|this|from|i|you|he|she|we|they)$/i.test(
      term.trim()
    )
  ) {
    return [];
  }
  const parts = term
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!parts[0]) return [];
  const root = parts[0].replace(/e$/i, "");
  const past = parts[0].replace(/y$/i, "ied");
  parts[0] =
    "(?:" +
    parts[0] +
    "(?:s|es|d|ed|ing)?|" +
    root +
    "ing|" +
    past +
    "|" +
    parts[0].replace(/y$/i, "ies") +
    ")";
  const re = new RegExp("\\b" + parts.join("\\s+") + "\\b", "gi");
  return paragraphs.flatMap((p, index) =>
    Array.from(p.matchAll(re), (m) => ({
      index,
      start: m.index,
      end: m.index + m[0].length,
    }))
  );
}

export function termHits(item:ReadingTerm,paragraphs:string[]){
  const hits=matches(item.term,paragraphs);
  for(const form of item.forms??[]){
    const escaped=form.replace(/[.*+?^$()|[\]\\]/g,"\\$&").replace(/\s+/g,"\\s+");
    const re=new RegExp("\\b"+escaped+"\\b","gi");
    paragraphs.forEach((text,index)=>{
      for(const match of text.matchAll(re)){
        const start=match.index;
        if(!hits.some(h=>h.index===index&&h.start===start))
          hits.push({index,start,end:start+match[0].length});
      }
    });
  }
  return hits.sort((a,b)=>a.index-b.index||a.start-b.start);
}

export type Hit = ReturnType<typeof matches>[number];
type Entry = { item: ReadingTerm; hits: Hit[] };

const POS_MAP: Record<string, string> = {
  名词: "n.",
  动词: "v.",
  及物动词: "vt.",
  不及物动词: "vi.",
  形容词: "adj.",
  副词: "adv.",
  介词: "prep.",
  连词: "conj.",
  代词: "pron.",
  数词: "num.",
  冠词: "art.",
  感叹词: "int.",
  动词短语: "v. phr.",
  名词短语: "n. phr.",
  介词短语: "prep. phr.",
  形容词短语: "adj. phr.",
  副词短语: "adv. phr.",
  连接短语: "conj.",
  连词短语: "conj.",
  固定搭配: "phr.",
  习惯用语: "idom",
  习语: "phr.",
  短语: "phr.",
  词汇: "n.",
};

export function formatPos(raw?: string, term = ""): string {
  const clean = (raw || "").trim();
  if (!clean) return term.includes(" ") ? "phr." : "n.";
  if (POS_MAP[clean]) return POS_MAP[clean] === "idom" ? "phr." : POS_MAP[clean];
  // Handle compound Chinese POS like "名词/动词" or "动词短语（...）"
  for (const [zh, en] of Object.entries(POS_MAP).sort(([a],[b])=>b.length-a.length)) {
    if (clean.includes(zh)) return en === "idom" ? "phr." : en;
  }
  const enMatch = clean.match(/^(?:(?:vt|vi|adj|adv|prep|conj|pron|num|art|int|phr|n|v)\.?(?:\s+phr\.?)?)/i);
  if (enMatch) {
    const token = enMatch[0].toLowerCase().trim();
    return token.endsWith(".") ? token : token + ".";
  }
  return /^[a-z. ]+$/i.test(clean)?clean:term.includes(" ")?"phr.":"";
}

export function formatIpa(raw?: string): string {
  if (!raw) return "";
  return raw.trim().replace(/:/g, "ː").replace(/'/g, "ˈ");
}

function Meaning({ item, level }: { item: ReadingTerm; level: CefrLevel }) {
  const prefix = item.meaning_zh.match(/^(n|v|vt|vi|adj|adv|prep|conj|pron)\.\s*/i)?.[0];
  const posLabel = formatPos(item.pos || prefix, item.term);
  return (
    <span className="term-meaning">
      <span className="term-badges">
        <span className="cefr-badge" data-level={level} title={`欧标难度 ${level}`}>
          {level}
        </span>
        <span className="pos-badge" title={item.pos || posLabel}>
          {posLabel}
        </span>
      </span>
      <span className="meaning-text">{item.meaning_zh.slice(prefix?.length ?? 0)}</span>
    </span>
  );
}

export function TermLinks({
  remove,
  entry,
  locate,
  current,
  play,
  playing,
  loading,
}: {
  remove?:()=>void;
  loading: boolean;
  play: () => void;
  playing: boolean;
  entry: Entry;
  current?: Hit;
  locate: (hit: Hit) => void;
}) {
  const {hits}=entry;
  const item=entry.item.senses?.find(s=>s.index===current?.index&&s.start===current?.start)??entry.item;
  const selected = hits.findIndex((h) => h === current);
  const expanded = selected >= 0 && hits.length > 1;
  const level = resolveCefr(item);

  return (
    <div className="term" data-active={selected >= 0 || playing}>
      <div className="term-row-top">
        <b className="term-word">{item.term}</b>
        <div className="term-btns">
          <button
            type="button"
            className="say-term journal-icon"
            onClick={play}
            title="点击听发音"
            aria-label={(playing ? "停止朗读 " : "朗读 ") + item.term}
          >
            {playing && loading ? (
              <Loader2 className="animate-spin" size={14} />
            ) : playing ? (
              <Square size={12} />
            ) : (
              <Volume2 size={14} />
            )}
          </button>
          {hits.length > 0 && (
            <button
              type="button"
              className="jump journal-icon" aria-expanded={hits.length>1?expanded:undefined}
              title={
                hits.length > 1
                  ? `定位到原文下一处（共 ${hits.length} 处）`
                  : "定位到原文出处"
              }
              aria-label={
                item.term +
                " 在原文中出现 " +
                hits.length +
                " 次，跳到" +
                (selected < 0 ? "第一处" : "下一处")
              }
              onClick={() => locate(hits[(selected + 1) % hits.length])}
            >
              <CornerUpLeft size={13} />
              {hits.length > 1 && <span className="jump-count">{hits.length}</span>}
            </button>
          )}
        </div>
      </div>

      <div className={hits.length > 1 ? "term-middle multiple" : "term-middle"}>
      {item.phonetic && (
        <div className="term-row-ipa">
          <span className="term-ipa">{formatIpa(item.phonetic)}</span>
        </div>
      )}

      {expanded && (
        <div
          className="term-locators"
          role="group"
          aria-label={`${item.term} 原文定位，共 ${hits.length} 处`}
        >
          {hits.map((h, i) => (
            <button
              type="button"
              key={i}
              title={`跳到原文第 ${i + 1} / ${hits.length} 处`}
              aria-label={`${item.term} 第 ${i + 1} 处`}
              aria-pressed={i === selected}
              onClick={() => locate(h)}
            >
              {i + 1}
            </button>
          ))}
        </div>
      )}
      </div>
      <div className="term-bottom">
      <Meaning item={item} level={level} />

          {remove&&<button type="button" className="remove-term journal-icon" onClick={remove} title="删除" aria-label={"删除词条 "+item.term}><Trash2 size={14}/></button>}
      </div>
    </div>
  );
}

function Gloss({
  item,
  children,
  voice,
}: {
  item: ReadingTerm;
  children: ReactNode;
  voice: Voice;
}) {
  const [box, setBox] = useState<DOMRect>();
  const anchor = useRef<HTMLElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const playing = voice.active === item.term;
  const level = resolveCefr(item);

  function show() {
    clearTimeout(timer.current);
    setBox(anchor.current?.getBoundingClientRect());
  }

  useEffect(() => {
    if (!box) return;
    const close = () => setBox(undefined);
    const outside = (e: PointerEvent) => {
      if (!anchor.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [box]);

  return (
    <strong
      ref={anchor}
      className="gloss"
      tabIndex={0}
      aria-label={`${item.term} ${level} ${item.phonetic} ${item.pos || ""} ${item.meaning_zh}`}
      onMouseEnter={show}
      onMouseLeave={() => {
        timer.current = setTimeout(() => setBox(undefined), 180);
      }}
      onFocus={show}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setBox(undefined);
      }}
      onClick={show}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          anchor.current?.focus();
          setBox(undefined);
        }
      }}
    >
      {children}
      {box && (
        <span
          role="group"
          aria-label="词汇释义"
          className="gloss-note"
          style={{
            left: Math.max(12, Math.min(window.innerWidth - 348, box.left + box.width / 2 - 168)),
            ...(box.top < 180 ? { top: box.bottom + 8 } : { bottom: window.innerHeight - box.top + 8 }),
          }}
        >
          <span className="gloss-top">
            <b className="gloss-word">{item.term}</b>
            <button
              type="button"
              className="gloss-play journal-icon"
              aria-label={(playing ? "停止朗读 " : "朗读 ") + item.term}
              onClick={(e) => {
                e.stopPropagation();
                voice.play(item.term, [item.term]);
              }}
            >
              {playing ? (
                voice.loading ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <Square size={12} />
                )
              ) : (
                <Volume2 size={15} />
              )}
            </button>
          </span>
          {item.phonetic && <span className="gloss-ipa">{formatIpa(item.phonetic)}</span>}
          <Meaning item={item} level={level} />
        </span>
      )}
    </strong>
  );
}

export function renderWithSpoken(
  text: string,
  sliceStart: number,
  sliceEnd: number,
  spoken?: { start: number; end: number } | null
): ReactNode {
  if (!spoken || spoken.end <= sliceStart || spoken.start >= sliceEnd) {
    return text.slice(sliceStart, sliceEnd);
  }
  const hiStart = Math.max(sliceStart, spoken.start);
  const hiEnd = Math.min(sliceEnd, spoken.end);
  return (
    <>
      {sliceStart < hiStart && text.slice(sliceStart, hiStart)}
      <span className="spoken-word">{text.slice(hiStart, hiEnd)}</span>
      {hiEnd < sliceEnd && text.slice(hiEnd, sliceEnd)}
    </>
  );
}

export function Paragraph({
  text,
  index,
  entries,
  current,
  voice,
  spokenRange,
}: {
  voice: Voice;
  text: string;
  index: number;
  entries: Entry[];
  current?: Hit;
  spokenRange?: { start: number; end: number } | null;
}) {
  const ranges = entries
    .flatMap(({ item, hits }) => hits.filter((h) => h.index === index).map((h) => ({ h, item })))
    .sort((a, b) => a.h.start - b.h.start || b.h.end - a.h.end);

  const content: ReactNode[] = [];
  let pos = 0;
  for (const { h, item } of ranges) {
    if (h.start < pos) continue;
    const active = current?.index === index && current.start < h.end && current.end > h.start;
    const inner = renderWithSpoken(text, h.start, h.end, spokenRange);
    content.push(
      <span key={`t-${pos}`}>{renderWithSpoken(text, pos, h.start, spokenRange)}</span>,
      <Gloss voice={voice} key={`g-${h.start}`} item={item.senses?.find(s=>s.index===h.index&&s.start===h.start)??item}>
        {active ? <mark>{inner}</mark> : inner}
      </Gloss>
    );
    pos = h.end;
  }

  return (
    <p lang="en" data-index={index}>
      {content}
      {renderWithSpoken(text, pos, text.length, spokenRange)}
    </p>
  );
}
