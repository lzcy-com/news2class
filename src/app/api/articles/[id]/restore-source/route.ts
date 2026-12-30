import { NextResponse } from "next/server";
import { getAdaptedArticleById, getAllSources, getDb, upsertRawArticle } from "@/lib/db";
import { fetchArticleFullContent } from "@/lib/news/fetcher";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const article = getAdaptedArticleById(Number(id));
    if (!article) {
      return NextResponse.json({ error: "备课记录不存在" }, { status: 404 });
    }
    if (article.raw_article_id) {
      return NextResponse.json({ ok: true, rawArticleId: article.raw_article_id });
    }
    if (!article.source_url) {
      return NextResponse.json({ error: "该试卷没有记录原文网址，无法重新拉取" }, { status: 400 });
    }

    const sources = getAllSources();
    const matched =
      sources.find((s) => article.source_name && (s.name === article.source_name || s.name_zh === article.source_name)) ||
      sources[0];

    const upserted = upsertRawArticle({
      source_id: matched.id,
      title: article.title,
      url: article.source_url,
      category: matched.category,
      published_at: article.created_at,
      summary: article.paragraphs?.[0]?.en?.slice(0, 300) || null,
      image_url: null,
    });

    try {
      const content = await fetchArticleFullContent(article.source_url, upserted.id);
      if (content) {
        getDb()
          .prepare("UPDATE raw_articles SET original_content = ? WHERE id = ?")
          .run(content, upserted.id);
      }
    } catch {
      // Even if remote page is temporarily unreachable, link the restored raw record
    }

    getDb()
      .prepare("UPDATE adapted_articles SET raw_article_id = ? WHERE id = ?")
      .run(upserted.id, article.id);

    return NextResponse.json({ ok: true, rawArticleId: upserted.id });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "重新拉取原文失败" },
      { status: 500 }
    );
  }
}
