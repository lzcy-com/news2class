import {controlled,checkpoint} from "@/lib/tasks/control";
import { NextResponse } from "next/server";

import { getDb, getRawArticleById, getSettings } from "@/lib/db";
import type { FetchMode } from "@/lib/db/types";
import { enrichUnenrichedArticles, fetchAllEnabledSources } from "@/lib/news/fetcher";
import { ensureGrade, notesFor, prepareReading, ready } from "@/lib/news/reading";
import {
  createTask,
  getActiveTask,
  getLatestTask,
  pushTaskItem,
  type BackgroundTask,
  type TaskStep,
} from "@/lib/tasks/manager";

export async function GET() {
  return NextResponse.json({ task: getLatestTask("collect") });
}

export async function POST(req: Request) {
  try {
    if(getActiveTask("backfill"))return NextResponse.json({error:"已有文章正在批处理"},{status:409});
    const existing = getActiveTask("collect");
    if (existing) {
      return NextResponse.json({ ok: true, task: existing, reused: true });
    }

    const body = (await req.json().catch(() => ({}))) as {
      sourceIds?: string[];
      cacheImages?: boolean;
      mode?: FetchMode;
    };

    const ids = body.sourceIds;
    if (ids !== undefined && (!Array.isArray(ids) || !ids.length || ids.some((id) => typeof id !== "string"))) {
      return NextResponse.json({ error: "请选择文章来源" }, { status: 400 });
    }

    const settings = getSettings();
    const cacheImages =
      typeof body.cacheImages === "boolean" ? body.cacheImages : Boolean(settings.cache_images);
    const mode: FetchMode =
      body.mode && ["raw_only", "title_summary", "full_study"].includes(body.mode)
        ? body.mode
        : settings.fetch_mode || "title_summary";

    const steps: TaskStep[] = [{ id: "fetch", label: "拉取外刊原文", state: "active" }];
    if (mode === "title_summary" || mode === "full_study") {
      steps.push({ id: "enrich", label: "翻译标题摘要与话题词", state: "pending" });
    }
    if (mode === "full_study") {
      steps.push({ id: "study", label: "翻译全文与提炼词汇", state: "pending" });
    }

    if(mode!=="raw_only")
      steps.push({id:"grade",label:"分析原文适配年级",state:"pending"});
    const task = createTask({
      id: "collect-" + Date.now(),
      kind: "collect",
      title: "拉取外刊文章",
      href: "/collect",
      mode,
      status: "running",
      percent: 5,
      headline: `正在连接 ${ids?.length || "已启用"} 路外刊媒体…`,
      detail: cacheImages
        ? "同步拉取最新文章并缓存配图到本地"
        : "并发拉取最新英文新闻与配图，请稍候",
      steps,
      items: [],
      startedAt: Date.now(),
    });

    // Fire-and-forget on the Node server so switching pages or closing tabs never interrupts it
    void controlled(task,()=>runCollectJob(task, { ids, cacheImages, mode }));

    return NextResponse.json({ ok: true, task });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "启动抓取失败" },
      { status: 500 }
    );
  }
}

async function runCollectJob(
  task: BackgroundTask,
  opts: { ids?: string[]; cacheImages: boolean; mode: FetchMode }
) {
  const { ids, cacheImages, mode } = opts;
  const grade=task.steps.some(s=>s.id==="grade");
  const scale=(value:number)=>grade?Math.round(value*.72):value;
  const setStep = (id: string, state: TaskStep["state"]) => {
    const s = task.steps.find((x) => x.id === id);
    if (s) s.state = state;
  };

  try {
    // ── Phase 1: Pull latest articles from RSS/HTML sources ──
    const phase1Weight = mode === "raw_only" ? 90 : mode === "title_summary" ? 45 : 25;
    const fetchResult = await fetchAllEnabledSources(ids, cacheImages, (info) => {
      task.percent = scale(Math.min(95, Math.round(5 + (info.done / Math.max(1, info.total)) * phase1Weight)));
      task.headline = `正在拉取外刊（${info.done} / ${info.total} 路）· 新增 ${info.totalInserted} 篇`;
      task.detail = info.error
        ? `${info.source.name_zh} 连接超时，已跳过继续`
        : `刚完成：${info.source.name_zh}（新增 ${info.inserted} 篇）`;
      pushTaskItem(task, {
        text: info.error
          ? `${info.source.name_zh}：拉取失败（${info.error.slice(0, 40)}）`
          : info.inserted > 0
            ? `${info.source.name_zh}：新增 ${info.inserted} 篇`
            : `${info.source.name_zh}：无新增内容`,
        status: info.error ? "error" : info.inserted > 0 ? "highlight" : "muted",
      });
    });
    checkpoint();
    setStep("fetch", "done");

    let enrichedCount = 0;
    let enrichNote: string | undefined;
    let prepared = 0;
    let failedCount = 0;
    const aiReady = ready();

    // ── Phase 2: Batch translate titles + summaries + bilingual topic keywords ──
    if (mode === "title_summary" || mode === "full_study") {
      setStep("enrich", "active");
      if (!aiReady) {
        enrichNote = "未配置可用 AI 引擎，已跳过翻译（可在「系统设置」配置后使用）。";
        setStep("enrich", "done");
      } else {
        const basePct = mode === "title_summary" ? 50 : 30;
        const spanPct = mode === "title_summary" ? 46 : 25;
        task.percent = scale(basePct);
        task.headline = "正在批量翻译中文标题、摘要与话题关键词…";
        task.detail = "每 10 篇打包一批快速处理，词云将自动同步更新";
        try {
          const maxCount = ids ? Math.max(20, ids.length * 12) : 30;
          const res = await enrichUnenrichedArticles(maxCount, ids, (info) => {
            const ratio = info.total ? info.done / info.total : 1;
            task.percent = scale(Math.min(96, Math.round(basePct + ratio * spanPct)));
            task.headline = `正在翻译标题与摘要（第 ${info.batch} / ${info.totalBatches} 批 · ${info.done}/${info.total} 篇）`;
            if (info.phase === "sending") {
              pushTaskItem(task, {
                text: `已发送第 ${info.batch} / ${info.totalBatches} 批标题摘要翻译任务（本批 ${info.batchSize} 篇），等待返回…`,
                status: "running",
              });
            } else {
              pushTaskItem(task, {
                text: `已完成第 ${info.batch} / ${info.totalBatches} 批翻译（累计 ${info.enrichedCount} 篇）`,
                status: "highlight",
              });
            }
          });
          enrichedCount = res.enrichedCount;
          if (res.skippedReason) enrichNote = res.skippedReason;
        } catch (e) {
          checkpoint();
          enrichNote = e instanceof Error ? e.message : "标题摘要翻译失败";
          pushTaskItem(task, { text: `标题摘要翻译异常：${enrichNote}`, status: "error" });
        }
        setStep("enrich", "done");
      }
    }

    // ── Phase 3 (Optional, Slow): Full-text translation + vocab/phrases extraction ──
    if (mode === "full_study") {
      setStep("study", "active");
      if (aiReady) {
        const queue = fetchResult.articleIds.filter((id) => {
          const a = getRawArticleById(id);
          return a && (!a.translated_content?.trim() || !a.title_zh?.trim() || !notesFor(id));
        });
        const total = queue.length;
        let finished = 0;

        if (total > 0) {
          task.percent = scale(56);
          task.headline = `正在逐篇精读翻译与提炼词汇（0 / ${total} 篇）`;
          task.detail = "全文翻译耗时较长，可自由切换其他页面，后台会自动完成";

          async function worker() {
            while (queue.length) {
              const id = queue.shift()!;
              const art = getRawArticleById(id);
              const titleText = art?.title_zh || art?.title || `文章 #${id}`;
              const shortTitle = titleText.length > 34 ? titleText.slice(0, 34) + "…" : titleText;
              try {
                await prepareReading(id, (p) => {
                  task.detail = `正在处理《${shortTitle}》· ${p.headline}`;
                });
                prepared++;
                pushTaskItem(task, { text: `精读就绪：《${shortTitle}》`, status: "done" });
              } catch {
                checkpoint();
                failedCount++;
                pushTaskItem(task, { text: `暂未完成：《${shortTitle}》（可在文章页重试）`, status: "error" });
              } finally {
                finished++;
                task.percent = scale(Math.min(98, Math.round(56 + (finished / total) * 42)));
                task.headline = `正在逐篇精读翻译与提炼词汇（${finished} / ${total} 篇）`;
              }
            }
          }
          await Promise.all([worker(), worker()]);
        }
      }
      setStep("study", "done");
    }

    let graded=0,gradeFailed=0,reused=0;
    if(grade){
      setStep("grade","active");
      const cached=getDb().prepare("SELECT 1 FROM local_grade_v1 WHERE article_id=?");
      const queue=fetchResult.articleIds.filter(id=>!cached.get(id));
      reused=fetchResult.articleIds.length-queue.length;
      if(reused)pushTaskItem(task,{text:"沿用已有年级 "+reused+" 篇",status:"done"});
      const total=queue.length;
      task.percent=72;
      task.headline="正在分析原文适配年级";
      task.detail="正在统计英文词汇和句子结构";
      pushTaskItem(task,{text:"开始分析适配年级 · "+total+" 篇",status:"highlight"});
      async function worker(){
        while(queue.length){
          checkpoint();
          const id=queue.shift()!;
          try{
            task.detail=getRawArticleById(id)?.original_content?"正在本地计算年级":"正在联网补抓正文，随后在本地计算年级";
            await ensureGrade(id);
            graded++;
          }catch{checkpoint();gradeFailed++;pushTaskItem(task,{text:"未能分析 · "+(getRawArticleById(id)?.title||id),status:"error"})}
          task.percent=72+Math.round(26*(graded+gradeFailed)/total);
          task.headline="分析适配年级 · "+(graded+gradeFailed)+" / "+total+" 篇";
        }
      }
      await Promise.all([worker(),worker()]);
      setStep("grade","done");
      pushTaskItem(task,{text:"已分析 "+graded+" 篇，失败 "+gradeFailed+" 篇",status:gradeFailed?"error":"done"});
    }
    task.status = "done";
    task.percent = 100;
    task.finishedAt = Date.now();
    task.headline =
      mode === "raw_only"
        ? `拉取完成！本次新增 ${fetchResult.totalInserted} 篇外刊原文`
        : mode === "title_summary"
          ? `拉取完成！新增 ${fetchResult.totalInserted} 篇，生成中文标题摘要 ${enrichedCount} 篇`
          : `拉取与精读完成！新增 ${fetchResult.totalInserted} 篇，全文精读就绪 ${prepared} 篇`;
    task.detail =
      mode === "full_study"
        ? failedCount
          ? `其中 ${failedCount} 篇全文未完成，点开文章后可一键重试`
          : "文章正文译文、重点词汇与实用短语已全部就绪"
        : "点开任意文章即可按需一键翻译全文并提炼重点词汇短语";
    if(!aiReady&&mode==="full_study")task.detail="已保存原文，配置 AI 服务后可补充译文和词汇";
    if(grade)task.headline+=" · 年级分析 "+graded+" 篇"+(reused?"，沿用 "+reused+" 篇":"")+(gradeFailed?"，未完成 "+gradeFailed+" 篇":"");
    task.result = {
      ...(grade?{graded,gradeFailed}:{}),
      totalInserted: fetchResult.totalInserted,
      sourceResults: fetchResult.results,
      enrichedCount,
      prepared,
      failedCount,
      enrichNote,
    };
  } catch (err) {
    task.status = "error";
    task.finishedAt = Date.now();
    task.error = err instanceof Error ? err.message : "抓取任务异常中断";
    task.headline = "拉取任务遇到异常";
    task.detail = task.error;
  }
}
