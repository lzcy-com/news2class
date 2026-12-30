import {respond,type Emit} from "@/lib/ai/stream";
import {z} from "zod";
import {GRADE_PROFILES} from "@/lib/curriculum/grades";
import { NextResponse } from "next/server";
import {modelName,policyFor} from "@/lib/ai/policy";
import { calculateReadabilityMetrics, getGradeProfile } from "@/lib/curriculum/grades";
import {
  createAdaptedArticle,getDb,getSettings,getAdaptedArticleById,
  getRawArticleById,
  updateRawArticleContent,
} from "@/lib/db";
import type {
  GradeLevelId,

  RegionMode,
} from "@/lib/db/types";
import { fetchArticleFullContent } from "@/lib/news/fetcher";
import {adapt} from "@/lib/prompts/adapt";

export function POST(req:Request){return respond(req,generate)}
async function generate(req: Request,emit?:Emit) {
  try {
    const body = (await req.json()) as {
      sourceVersion?:number;carry?:boolean;target?:number;instructions?:string;sourceDraft?:string;
      preview?:boolean;
      rawArticleId?: number;
      customTitle?: string;
      customContent?: string;
      gradeLevel: GradeLevelId;
      regionMode?: RegionMode;
      calibration?: "easier" | "harder";
    };

    const gradeLevel = body.gradeLevel || "junior_1";
    const regionMode = body.regionMode || "standard";
    const profile = getGradeProfile(gradeLevel, regionMode);

    let title = body.customTitle || "";
    let content = body.customContent || "";
    let sourceName: string | null = null;
    let sourceUrl: string | null = null;
    let rawArticleId: number | null = null;

    if (body.rawArticleId) {
      const raw = getRawArticleById(Number(body.rawArticleId));
      if (!raw) {
        return NextResponse.json({ error: "原始新闻不存在" }, { status: 404 });
      }
      rawArticleId = raw.id;
      title = raw.title;
      sourceName = raw.source_name_zh || raw.source_name || null;
      sourceUrl = raw.url;
      content = raw.original_content || "";

      if (!("draft" in body)&&(!content || content.length < 160)) {
        try {
          content = await fetchArticleFullContent(raw.url,raw.id);
          updateRawArticleContent(raw.id, { original_content: content });
        } catch {
          throw Error("未获取到全文，请先重试抓取");
        }
      }
    }

    if (!("draft" in body)&&!content.trim()) {
      return NextResponse.json({ error: "缺少可供改编的英文正文" }, { status: 400 });
    }

    if("draft" in body){
      const draft=z.object({title:z.string().trim().min(1),text:z.string().trim().min(1)}).safeParse(body.draft);
      if(!draft.success||!GRADE_PROFILES.some(g=>g.id===gradeLevel)||!["standard","shanghai_jiangsu"].includes(regionMode))
        return NextResponse.json({error:"请检查标题、正文和年级"},{status:400});
      const {text,title:heading}=draft.data;
      const extra=z.object({
        title_zh:z.string(),paragraphs:z.array(z.object({en:z.string(),zh:z.string()})),
      }).safeParse(body.draft);
      const original=extra.success&&extra.data.paragraphs.map(p=>p.en).join("\n\n").trim()===text?extra.data:null;
      const prior=body.sourceVersion?getAdaptedArticleById(body.sourceVersion):null;
      const db=getDb();
      db.exec("BEGIN");
      try{
      const article=createAdaptedArticle({
        raw_article_id:rawArticleId,source_name:sourceName,source_url:sourceUrl,
        grade_level:gradeLevel,region_mode:regionMode,title:heading,title_zh:prior?.title===heading?prior.title_zh:original?.title_zh||"",
        paragraphs:original?.paragraphs??text.split(/\n+/).filter(p=>p.trim()).map(en=>({en,zh:prior?.paragraphs.find(p=>p.en===en)?.zh||""})),
        readability_metrics:calculateReadabilityMetrics(text,gradeLevel,regionMode)
      });
      if(body.carry&&prior&&prior.raw_article_id===rawArticleId){
        db.prepare("INSERT INTO paper_versions(article_id,content,saved,label) SELECT ?,content,?,? FROM paper_versions WHERE article_id=? ORDER BY id DESC LIMIT 1").run(article.id,new Date().toISOString(),"沿用旧卷 · 请校对",prior.id);
      }
      db.exec("COMMIT");
      return NextResponse.json({article});
      }catch(e){db.exec("ROLLBACK");throw e}
    }
    if(!GRADE_PROFILES.some(g=>g.id===gradeLevel)||!["standard","shanghai_jiangsu"].includes(regionMode)||
      body.target!=null&&(!Number.isInteger(body.target)||body.target<40||body.target>1500))
      return NextResponse.json({error:"请检查年级、标准和目标词数"},{status:400});
    const aiRes=await adapt({
      title,content:body.sourceDraft?.trim()||content,profile,region:regionMode,emit,
      target:body.target,instructions:body.instructions,calibration:body.calibration,
      limit:policyFor(modelName(getSettings())).inputChars
    });
    const {paragraphs}=aiRes;
    const fullEnglish = paragraphs.map((p) => p.en).join("\n\n");
    const metrics = calculateReadabilityMetrics(fullEnglish, gradeLevel, regionMode);

    const result = {
      raw_article_id: rawArticleId,
      source_name: sourceName,
      source_url: sourceUrl,
      grade_level: gradeLevel,
      region_mode: regionMode,
      title: aiRes.title || title,
      title_zh: aiRes.title_zh || title,
      paragraphs,
      readability_metrics: metrics,
    };
    return NextResponse.json({ok:true,article:body.preview?result:createAdaptedArticle(result)});
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "生成分级时文失败" },
      { status: 500 }
    );
  }
}
