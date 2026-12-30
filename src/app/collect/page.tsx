"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import {
  Download,
  Loader2,
  ArrowRight,
  ImageDown,
  Sparkles,
  Zap,
  BookOpenCheck,
  Star,
  Compass,
  Check,
} from "lucide-react";
import Link from "next/link";
import type { FetchMode, NewsSourceRecord } from "@/lib/db/types";
import { RECOMMENDED_SOURCE_IDS } from "@/lib/news/sources";
import type { BackgroundTask } from "@/lib/tasks/manager";
import {operations,type Operation} from "@/lib/news/backfill";
import { StopTask } from "@/components/FloatingTasks";
import { TaskProgress } from "@/components/TaskProgress";
import { notifyTaskStarted } from "@/components/FloatingTasks";

type Source = NewsSourceRecord & { total: number };

const FETCH_MODES: Array<{
  id: FetchMode;
  label: string;
  timeHint: string;
  warn?: boolean;
  recommended?: boolean;
}> = [
  {
    id: "raw_only",
    label: "仅抓取原文",
    timeHint: "速度最快",
  },
  {
    id: "title_summary",
    label: "抓取原文 + 分析适配年级 + 翻译标题与摘要",
    timeHint: "推荐 · 耗时较久，可能超过 5 分钟",
    recommended: true,
  },
  {
    id: "full_study",
    label: "抓取原文 + 分析适配年级 + 全文翻译与核心词汇提炼",
    timeHint: "耗时最久，可能超过 10 分钟",
    warn: true,
  },
];

export default function Collect() {
  const [sources, setSources] = useState<Source[]>([]);
  const [ids, setIds] = useState<string[]>([]);
  const [cacheImages, setCacheImages] = useState(false);
  const pickedMode=useRef(false);
  const [mode, setMode] = useState<FetchMode>("title_summary");
  const [task, setTask] = useState<BackgroundTask | null>(null);
  const [starting, setStarting] = useState(false);
  const [savedHint, setSavedHint] = useState(false);
  const [errMsg, setErrMsg] = useState("");
  const prefJob=useRef(Promise.resolve());

  const persistPrefs = useCallback(
    (next: { enabledSourceIds?: string[]; fetch_mode?: FetchMode; cache_images?: boolean }) => {
      prefJob.current=prefJob.current.then(async()=>{
        try {
          const res=await fetch("/api/setup", {
            keepalive:true,
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...(next.enabledSourceIds ? { enabledSourceIds: next.enabledSourceIds } : {}),
              settings: {
                ...(next.fetch_mode !== undefined ? { fetch_mode: next.fetch_mode } : {}),
                ...(next.cache_images !== undefined ? { cache_images: next.cache_images } : {}),
              },
            }),
          });
          if(!res.ok)throw Error();
          setSavedHint(true);
          setTimeout(() => setSavedHint(false), 1800);
        } catch {
          setErrMsg("设置未保存，请重试")
        }
      });
    },
    []
  );

  const loadSources = useCallback(async (initial = false) => {
    const res = await fetch("/api/news?days=1", { cache: "no-store" });
    if (!res.ok) throw Error("无法加载来源列表");
    const list: Source[] = (await res.json()).sources;
    setSources(list);
    if (initial) {
      setIds(list.filter((s) => s.enabled).map((s) => s.id));
    }
  }, []);

  const pollTask = useCallback(async () => {
    try {
      const res = await fetch("/api/news/fetch", { cache: "no-store" });
      if (!res.ok) return null;
      const data = (await res.json()) as { task: BackgroundTask | null };
      if (data.task) setTask(data.task);
      return data.task;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    const first=new URLSearchParams(window.location.search).get("first")==="1";
    if(first)setMode("raw_only");
    loadSources(true).catch((e) => setErrMsg(e.message));
    fetch("/api/setup", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (typeof d?.settings?.cache_images === "boolean") {
          setCacheImages(d.settings.cache_images);
        }
        if (!pickedMode.current && !first && d?.settings?.fetch_mode) {
          setMode(d.settings.fetch_mode);
        }
      })
      .catch(() => {});
    pollTask();

  }, [loadSources, pollTask]);

  useEffect(() => {
    if (task?.status !== "running") return;
    const id = setInterval(async () => {
      const latest = await pollTask();
      if (latest && latest.status !== "running") {
        loadSources(false).catch(() => {});
      }
    }, 1500);
    return () => clearInterval(id);
  }, [task?.status, pollTask, loadSources]);

  const [jobs,choose]=useState<Operation[]>([]);
  const [counts,count]=useState<Partial<Record<Operation,number>>>({});
  const [batch,setBatch]=useState<BackgroundTask>(),[submitting,submit]=useState(false),[batchError,batchFail]=useState("");
  const running=batch?.status==="running";
  const pulling=starting||task?.status==="running";
  const busy=pulling||running||submitting;
  useEffect(()=>{
    let live=true;
    async function refresh(){
      try{
        const res=await fetch("/api/news/backfill",{cache:"no-store"});
        if(!res.ok)throw Error();
        const data=await res.json();
        if(live){setBatch(data.task);if(data.counts)count(data.counts)}
      }catch{if(live)batchFail("暂时无法刷新处理进度")}
    }
    if(!submitting)refresh();
    const timer=running?setInterval(refresh,1500):undefined;
    return ()=>{live=false;clearInterval(timer)};
  },[running,pulling,submitting]);
  async function processExisting(){
    submit(true);batchFail("");
    try{
      const res=await fetch("/api/news/backfill",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({jobs})});
      const data=await res.json();
      if(!res.ok)throw Error(data.error);
      setBatch(data.task);notifyTaskStarted();
    }catch(e){batchFail(e instanceof Error?e.message:"启动失败")}finally{submit(false)}
  }

  const updateIds = (nextIds: string[]) => {
    setIds(nextIds);
    persistPrefs({ enabledSourceIds: nextIds });
  };

  const updateMode = (nextMode: FetchMode) => {
    pickedMode.current=true;
    setMode(nextMode);
    persistPrefs({ fetch_mode: nextMode });
  };

  const updateCacheImages = (checked: boolean) => {
    setCacheImages(checked);
    persistPrefs({ cache_images: checked });
  };

  async function pull() {
    setStarting(true);
    setErrMsg("");
    try {
      const res = await fetch("/api/news/fetch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceIds: ids, cacheImages, mode }),
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error || "启动抓取失败");
      setTask(data.task);
      notifyTaskStarted();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : "启动抓取失败");
    } finally {
      setStarting(false);
    }
  }

  const recommended = sources.filter((s) => RECOMMENDED_SOURCE_IDS.has(s.id));
  const optional = sources.filter((s) => !RECOMMENDED_SOURCE_IDS.has(s.id));

  return (
    <main className="edition intake space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="journal-title">拉取外刊文章</h1>
        <div className="flex items-center gap-2.5">
          {savedHint && (
            <span className="text-xs font-medium text-emerald-700 inline-flex items-center gap-1">
              <Check size={13} /> 已自动记住选择
            </span>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => updateIds(ids.length === sources.length ? [] : sources.map((s) => s.id))}
            className="journal-btn px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer"
          >
            {ids.length === sources.length ? "取消全选" : "全选"}
          </button>
          <Link
            href="/"
            className="journal-btn px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1"
          >
            返回文章库
            <ArrowRight size={13} />
          </Link>
        </div>
      </div>

      {/* Single Unified Source Card with Two Clear Sub-headings */}
      <section
        className="journal-paper rounded-2xl border p-5 space-y-5"
        style={{ background: "var(--n2c-surface)", borderColor: "var(--n2c-border)" }}
      >
        {/* Sub-group 1: Recommended */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span
              className="journal-tape inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-bold"
              style={{ background: "var(--candy-mint)", color: "var(--candy-mint-ink)" }}
            >
              <Star size={12} fill="currentColor" />
              推荐外刊源
            </span>
            <span className="text-xs" style={{ color: "var(--n2c-text-muted)" }}>
              已选 {recommended.filter((s) => ids.includes(s.id)).length} / {recommended.length}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {recommended.map((s) => {
              const checked = ids.includes(s.id);
              return (
                <label
                  key={s.id}
                  className="journal-option flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition"
                  style={{
                    background: checked ? "var(--n2c-surface-tint)" : "var(--n2c-surface)",
                    borderColor: checked ? "var(--n2c-primary)" : "var(--n2c-border)",
                  }}
                >
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={checked}
                    onChange={(e) =>
                      updateIds(e.target.checked ? [...new Set([...ids, s.id])] : ids.filter((x) => x !== s.id))
                    }
                    className="mt-0.5 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold leading-snug" style={{ color: "var(--n2c-text)" }}>
                      {s.name_zh}
                    </div>
                    <div className="text-[11px] mt-1 leading-relaxed" style={{ color: "var(--n2c-text-muted)" }}>
                      {s.description_zh}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        {/* Sub-group 2: Optional */}
        {optional.length > 0 && (
          <div className="space-y-3 pt-4 border-t border-dashed" style={{ borderColor: "var(--n2c-border)" }}>
            <div className="flex items-center justify-between gap-2">
              <span
                className="journal-tape inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-bold"
                style={{ background: "var(--candy-peach)", color: "var(--candy-peach-ink)" }}
              >
                <Compass size={12} />
                可选拓展源
              </span>
              <span className="text-xs" style={{ color: "var(--n2c-text-muted)" }}>
                已选 {optional.filter((s) => ids.includes(s.id)).length} / {optional.length}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {optional.map((s) => {
                const checked = ids.includes(s.id);
                return (
                  <label
                    key={s.id}
                    className="journal-option flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition"
                    style={{
                      background: checked ? "#fff5f0" : "var(--n2c-surface)",
                      borderColor: checked ? "#df8c74" : "var(--n2c-border)",
                    }}
                  >
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={checked}
                      onChange={(e) =>
                        updateIds(e.target.checked ? [...new Set([...ids, s.id])] : ids.filter((x) => x !== s.id))
                      }
                      className="mt-0.5 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold leading-snug" style={{ color: "var(--n2c-text)" }}>
                        {s.name_zh}
                      </div>
                      <div className="text-[11px] mt-1 leading-relaxed" style={{ color: "var(--n2c-text-muted)" }}>
                        {s.description_zh}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Clean Minimal 3-Tier Fetch Mode + Action Bar */}
      <section
        className="journal-paper rounded-2xl border p-5 space-y-4"
        style={{ background: "var(--n2c-surface)", borderColor: "var(--n2c-border)" }}
      >
        <h2 className="journal-heading">选择抓取处理方式</h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {FETCH_MODES.map((m) => {
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                disabled={busy}
                onClick={() => updateMode(m.id)}
                aria-pressed={active} className="journal-option p-3.5 rounded-xl border cursor-pointer transition"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "flex-start",
                  gap: "6px",
                  textAlign: "left",
                  background: active
                    ? m.warn
                      ? "#fff7e8"
                      : "var(--n2c-primary-soft)"
                    : "var(--n2c-surface-soft)",
                  borderColor: active
                    ? m.warn
                      ? "#e0a543"
                      : "var(--n2c-primary)"
                    : "var(--n2c-border)",
                }}
              >
                <span
                  className="text-sm font-bold inline-flex items-center gap-1.5"
                  style={{ color: active && m.warn ? "#8f5414" : "var(--n2c-text)" }}
                >
                  {m.id === "raw_only" && <Zap size={14} className="text-teal-700 shrink-0" />}
                  {m.id === "title_summary" && <Sparkles size={14} className="text-teal-700 shrink-0" />}
                  {m.id === "full_study" && <BookOpenCheck size={14} className="text-amber-700 shrink-0" />}
                  {m.label}
                </span>
                <span
                  className="text-xs font-semibold px-2.5 py-0.5 rounded-full"
                  style={{
                    background: m.warn
                      ? "var(--candy-butter)"
                      : m.recommended
                        ? "var(--candy-mint)"
                        : "#edf2ef",
                    color: m.warn
                      ? "var(--candy-butter-ink)"
                      : m.recommended
                        ? "var(--candy-mint-ink)"
                        : "var(--n2c-text-secondary)",
                  }}
                >
                  {m.timeHint}
                </span>
              </button>
            );
          })}
        </div>

        <div
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-dashed"
          style={{ borderColor: "var(--n2c-border)" }}
        >
          <label
            className="flex items-center gap-2 text-xs font-medium cursor-pointer select-none"
            style={{ color: "var(--n2c-text)" }}
          >
            <input
              type="checkbox"
              disabled={busy}
              checked={cacheImages}
              onChange={(e) => updateCacheImages(e.target.checked)}
              className="w-4 h-4 accent-teal-700"
            />
            <ImageDown size={15} className="text-teal-700 shrink-0" />
            <span>抓取时将网络配图缓存在本地（离线可用，默认关闭）</span>
          </label>

          <button className="journal-btn journal-primary generate shrink-0" disabled={!ids.length || busy} onClick={pull}>
            {pulling ? <Loader2 size={16} className="animate-spin" /> : <Download size={17} />}
            {pulling ? "后台抓取中…" : `开始拉取（已选 ${ids.length} 路）`}
          </button>
        </div>
      </section>

      {errMsg && (
        <TaskProgress status="error" percent={0} headline="无法启动拉取任务" detail={errMsg} />
      )}

      {/* Unified TaskProgress Card */}
      {task && (
        <TaskProgress
          steps={task.steps}
          status={task.status}
          percent={task.percent}
          headline={task.headline}
          detail={task.detail}
          note={task.result?.enrichNote}
          items={task.items}
          startedAt={task.startedAt}
          finishedAt={task.finishedAt}
          action={
            task.status==="running"?<StopTask key={task.id} id={task.id}/>:task.status === "done" ? (
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-white"
                style={{ background: "var(--n2c-primary)" }}
              >
                前往文章库浏览
                <ArrowRight size={14} />
              </Link>
            ) : undefined
          }
        />
      )}

      <section className="journal-paper backfill">
        <div className="backfill-head"><h2 className="journal-heading"><Sparkles size={18}/>处理已有文章</h2>
        <p>只补齐缺失内容。年级在本地计算，缺少正文时需联网补抓。</p></div>
        <div className="backfill-grid">{(Object.keys(operations) as Operation[]).map(key=>
          <label className="journal-option" key={key}><input type="checkbox" checked={jobs.includes(key)} disabled={busy}
            onChange={()=>choose(prev=>prev.includes(key)?prev.filter(v=>v!==key):[...prev.filter(v=>!(key==="text"&&v==="summary"||key==="summary"&&v==="text")),key])}/>
            {operations[key]}<small>{counts[key]??"…"} 篇</small></label>)}
        <button className="journal-btn journal-primary generate" disabled={busy||!jobs.some(k=>counts[k])} onClick={processExisting}>{running?"后台处理中…":"开始批处理"}</button></div>
        {batchError&&<p role="alert">{batchError}</p>}
        {batch&&<TaskProgress {...batch} action={running?<StopTask key={batch.id} id={batch.id}/>:undefined}/>}
      </section>
      {/* Refined Source Library Overview */}
      {sources.length > 0 && (() => {
        const totalArticles = sources.reduce((n, s) => n + s.total, 0);
        const sortedSources = [...sources].sort((a, b) => b.total - a.total);
        return (
          <section className="journal-paper source-overview">
            <div className="overview-head">
              <div>
                <h2 className="journal-heading">文章库收录概览</h2>
                <span
                  className="text-xs font-semibold px-2.5 py-0.5 rounded-full"
                  style={{ background: "var(--candy-mint)", color: "var(--candy-mint-ink)" }}
                >
                  {sources.length} 个新闻源
                </span>
                <span
                  className="text-xs font-semibold px-2.5 py-0.5 rounded-full"
                  style={{ background: "var(--candy-butter)", color: "var(--candy-butter-ink)" }}
                >
                  共 {totalArticles} 篇文章
                </span>
              </div>
              <Link
                href="/"
                className="text-xs font-semibold inline-flex items-center gap-1"
                style={{ color: "var(--n2c-primary)" }}
              >
                去文章库挑选
                <ArrowRight size={13} />
              </Link>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
              {sortedSources.map(s=><div className="source-count" key={s.id}>
                <span>{s.name_zh}</span><b>{s.total} 篇</b>
              </div>)}
            </div>
          </section>
        );
      })()}
    </main>
  );
}
