import { redirect } from "next/navigation";
import { getAdaptedArticleById } from "@/lib/db";
import StandalonePaper from "@/components/StandalonePaper";

export default async function ArticlePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const article = getAdaptedArticleById(Number(id));
  if (!article) {
    redirect("/library");
  }
  if (article.raw_article_id) {
    redirect(`/news/${article.raw_article_id}?version=${article.id}#create`);
  }
  return <StandalonePaper article={article} />;
}
