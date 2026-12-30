"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, RefreshCw, Loader2, ExternalLink } from "lucide-react";
import QuizEditor from "@/components/QuizEditor";
import { GRADE_PROFILES } from "@/lib/curriculum/grades";
import type { AdaptedArticleRecord } from "@/lib/db/types";
import "@/app/news/[id]/reader.css";

export default function StandalonePaper({ article }: { article: AdaptedArticleRecord }) {
  const router = useRouter();
  const [restoring, setRestoring] = useState(false);
  const [err, setErr] = useState("");
  const gradeLabel =
    GRADE_PROFILES.find((g) => g.id === article.grade_level)?.label_zh || article.grade_level;

  async function handleRestoreSource() {
    setRestoring(true);
    setErr("");
    try {
      const res = await fetch(`/api/articles/${article.id}/restore-source`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error || "重新拉取原文失败");
      router.push(`/news/${data.rawArticleId}?version=${article.id}#create`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "重新拉取原文失败");
    } finally {
      setRestoring(false);
    }
  }

  return (
    <main className="edition reader print-surface space-y-5">
      {/* Standalone Notice & One-Click Restore Original */}
      <div
        className="no-print p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        style={{
          background: "var(--n2c-surface)",
          borderColor: "var(--n2c-filter-border)",
        }}
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Link
              href="/library"
              className="inline-flex items-center gap-1 hover:underline"
              style={{ color: "var(--n2c-primary)" }}
            >
              <ArrowLeft size={14} />
              返回我的备课
            </Link>
            <span style={{ color: "var(--n2c-border-strong)" }}>·</span>
            <span style={{ color: "var(--n2c-text-muted)" }}>独立试卷视图（{gradeLabel}）</span>
          </div>
          <p className="text-xs leading-relaxed" style={{ color: "var(--n2c-text-muted)" }}>
            原始外刊已从文章库清理，当前完整保留了你的分级改编文章与全部试卷，可照常编辑、打印 PDF 或导出 Word。
          </p>
          {err && <p className="text-xs font-medium text-rose-700">{err}</p>}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {article.source_url && (
            <>
              <button
                type="button"
                disabled={restoring}
                onClick={handleRestoreSource}
                className="primary inline-flex items-center gap-1.5"
              >
                {restoring ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <RefreshCw size={14} />
                )}
                {restoring ? "正在重新拉取…" : "重新拉取原文"}
              </button>
              <a
                href={article.source_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs px-3 py-2 rounded-lg border"
                style={{
                  background: "var(--n2c-surface-soft)",
                  borderColor: "var(--n2c-border)",
                  color: "var(--n2c-text-secondary)",
                }}
              >
                <ExternalLink size={13} />
                原网页
              </a>
            </>
          )}
        </div>
      </div>

      {/* Saved Adapted Article Preview */}
      <article className="journal-paper paper no-print">
        <div className="story-head">
          <div className="story-titles">
            <h1 lang="en">{article.title}</h1>
            {article.title_zh && <h3>{article.title_zh}</h3>}
          </div>
          <div className="story-info">
            {article.source_name && <span className="meta-pill">{article.source_name}</span>}
            <span>{gradeLabel}</span>
            <span>·</span>
            <span>保存于 {article.created_at.slice(0, 10)}</span>
          </div>
        </div>
        {article.paragraphs.map((p, i) => (
          <div key={i} className="paragraph">
            <p lang="en">{p.en}</p>
            {p.zh && <p>{p.zh}</p>}
          </div>
        ))}
      </article>

      {/* Full Quiz Editor & Word/PDF Export */}
      <QuizEditor article={article} wanted={0} busy={false} scroll={false} />
    </main>
  );
}
