"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  CalendarDays,
  Loader2,
  Search,
  Star,
  Trash2,
} from "lucide-react";
import { GRADE_PROFILES } from "@/lib/curriculum/grades";
import type { AdaptedArticleRecord } from "@/lib/db/types";

export default function LibraryPage() {
  const [articles, setArticles] = useState<
    (AdaptedArticleRecord & { image_url?: string | null;updated:string })[]
  >([]);
  const [failedImg, setFailedImg] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [grade, setGrade] = useState("all");
  const [starredOnly, setStarredOnly] = useState(false);
  const [page,go]=useState(1),[total,setTotal]=useState(0);
  const [search, setSearch] = useState("");

  const loadLibrary = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        grade,page:String(page),
        starred: String(starredOnly),
        search,
      });
      const res = await fetch(`/api/articles?${qs.toString()}`, { cache: "no-store" });
      const data = await res.json();
      setTotal(data.total||0);if(page>1&&!data.articles?.length)go(page-1);
      if (data.articles) setArticles(data.articles);
    } finally {
      setLoading(false);
    }
  }, [grade, starredOnly, search,page]);
  useEffect(()=>go(1),[grade,starredOnly,search]);

  useEffect(() => {
    loadLibrary();
  }, [loadLibrary]);

  const handleToggleStar = async (id: number) => {
    const res = await fetch(`/api/articles/${id}`, { method: "PATCH" });
    if(res.ok)await loadLibrary();
  };
  const handleDelete=async(id:number)=>{
    const target=articles.find(v=>v.id===id);
    if(!target||!confirm("仅删除《"+target.title+"》"+formatSavedDate(target.updated)+" 的这个版本及其试卷历史？其他版本将保留。"))return;
    if((await fetch("/api/articles/"+id,{method:"DELETE"})).ok)await loadLibrary();
  };
  const getGradeLabel = (id: string) =>
    GRADE_PROFILES.find((g) => g.id === id)?.label_zh || id;

  const formatSavedDate = (raw: string) => {
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return raw.slice(0, 16);
    return d
      .toLocaleString("zh-CN", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
      .replace(/\//g, "-");
  };

  return (
    <main className="prep py-6 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="journal-title">我的备课</h1>
        </div>
      </div>

      {/* Filters */}
      <section className="journal-paper n2c-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={grade}
            onChange={(e) => setGrade(e.target.value)}
            className="journal-field px-3 py-1.5 rounded-xl n2c-soft font-medium outline-none cursor-pointer"
          >
            <option value="all">全部年级</option>
            {GRADE_PROFILES.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label_zh}
              </option>
            ))}
          </select>

          <button
            onClick={() => setStarredOnly((v) => !v)}
            aria-pressed={starredOnly} className="journal-btn px-3 py-1.5 rounded-xl font-semibold flex items-center gap-1.5 cursor-pointer transition"
            style={
              starredOnly
                ? { background: "#d97706", color: "#fff" }
                : { background: "var(--n2c-surface-soft)", border: "1px solid var(--n2c-border)" }
            }
          >
            <Star className={`w-3.5 h-3.5 ${starredOnly ? "fill-white" : "text-amber-500"}`} />
            <span>仅看收藏</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl n2c-soft w-full sm:w-64">
          <Search className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--n2c-text-muted)" }} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索已保存的时文标题..."
            className="bg-transparent outline-none w-full text-xs"
          />
        </div>
      </section>

      <div className="prep-pages">共 {total} 个备课项目 · 第 {page} / {Math.max(1,Math.ceil(total/12))} 页
        <button className="journal-btn" disabled={page===1} onClick={()=>go(page-1)}>上一页</button><button className="journal-btn" disabled={page*12>=total} onClick={()=>go(page+1)}>下一页</button>
      </div>
      {loading ? (
        <div className="py-16 flex justify-center">
          <Loader2 className="w-7 h-7 animate-spin" style={{ color: "var(--n2c-primary)" }} />
        </div>
      ) : articles.length === 0 ? (
        <section className="journal-paper n2c-card rounded-2xl p-12 text-center space-y-3">
          <div
            className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center"
            style={{ background: "var(--n2c-primary-soft)", color: "var(--n2c-primary)" }}
          >
            <BookOpen className="w-7 h-7" />
          </div>
          <h3 className="text-base font-bold">还没有保存的分级时文</h3>
          <p className="text-xs sm:text-sm" style={{ color: "var(--n2c-text-muted)" }}>
            前往「文章库」挑选一篇外刊，生成分级文章并保存后即可在这里管理。
          </p>
        </section>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {articles.map((art) => {
            const href = art.raw_article_id
              ? `/news/${art.raw_article_id}?version=${art.id}#create`
              : `/articles/${art.id}`;
  return (
              <article
                key={art.id}
                className="journal-paper n2c-card relative group rounded-2xl p-5 flex flex-col justify-between gap-3.5 transition-all hover:-translate-y-0.5 cursor-pointer"
                style={{ borderColor: "var(--n2c-border)" }}
              >
                <div className="space-y-3">
                  {/* Top Row: Left = Grade, Right = Prep Status */}
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span
                      className="journal-tape font-semibold truncate"
                      style={{ color: "var(--candy-butter-ink)" }}
                    >
                      {getGradeLabel(art.grade_level)}
                      {art.region_mode === "shanghai_jiangsu" ? " · 沪苏" : ""}
                    </span>

                  </div>

                  {/* Body: Title + Summary on Left, Compact Thumbnail on Right */}
                  <div className="flex items-start justify-between gap-3.5">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <Link
                        href={href}
                        className="block space-y-1 after:content-[''] after:absolute after:inset-0"
                      >
                        <h2
                          className="font-bold text-[15.5px] leading-snug line-clamp-2 group-hover:text-teal-800 transition-colors"
                          style={{ color: "var(--n2c-text)" }}
                        >
                          {art.title}
                        </h2>
                        {art.title_zh && (
                          <p
                            className="text-xs font-medium line-clamp-1"
                            style={{ color: "var(--n2c-text-secondary)" }}
                          >
                            {art.title_zh}
                          </p>
                        )}
                      </Link>

                      <p
                        className="text-xs leading-relaxed line-clamp-2"
                        style={{ color: "var(--n2c-text-muted)" }}
                      >
                        {art.paragraphs?.[0]?.en}
                      </p>
                    </div>

                    {art.image_url && !failedImg.includes(art.id) && (
                      <img
                        src={art.image_url}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() => setFailedImg((prev) => [...prev, art.id])}
                        className="w-24 h-20 rounded-xl object-cover border shrink-0"
                        style={{ borderColor: "var(--n2c-border)" }}
                      />
                    )}
                  </div>
                </div>

                {/* Bottom Row: Left = Last Saved Date, Right = Star & Delete */}
                <div
                  className="pt-2.5 border-t border-dashed flex items-center justify-between gap-2 text-[13px]"
                  style={{ borderColor: "var(--n2c-border)", color: "var(--n2c-text-muted)" }}
                >
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <CalendarDays className="w-3.5 h-3.5 opacity-75" />
                    {formatSavedDate(art.updated)}
                  </span>

                  <div className="relative z-10 flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleStar(art.id);
                      }}
                      className="journal-icon p-1.5 rounded-lg hover:bg-black/5 cursor-pointer transition-colors"
                      title={art.is_starred ? "取消收藏" : "收藏"}
                      aria-label={art.is_starred ? "取消收藏" : "收藏"}
                    >
                      <Star
                        className={`w-4 h-4 ${
                          art.is_starred ? "fill-amber-400 text-amber-400" : "text-stone-400"
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(art.id);
                      }}
                      className="journal-icon p-1.5 rounded-lg hover:bg-rose-50 hover:text-rose-500 cursor-pointer text-stone-400 transition-colors"
                      title="删除"
                      aria-label="删除"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </main>
  );
}
