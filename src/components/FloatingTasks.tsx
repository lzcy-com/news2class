"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Loader2, CheckCircle2, ArrowRight, X } from "lucide-react";
import type { BackgroundTask } from "@/lib/tasks/manager";

export function notifyTaskStarted() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("n2c-task-started"));
  }
}

export function StopTask({id}:{id:string}){
  const [busy,setBusy]=useState(false);
  const [error,fail]=useState(false);
  return <button type="button" className="stop-task" disabled={busy} onClick={async()=>{
    setBusy(true);fail(false);
    try{
      const res=await fetch("/api/tasks?id="+encodeURIComponent(id),{method:"DELETE"});
      if(!res.ok&&res.status!==409)throw Error();
      notifyTaskStarted();
    }catch{fail(true);setBusy(false)}
  }}>{busy?"正在停止…":error?"停止失败，重试":"停止任务"}</button>
}

export function FloatingTasks() {
  const pathname = usePathname();
  const [tasks, setTasks] = useState<BackgroundTask[]>([]);
  const [open, setOpen] = useState(false);
  const [dismissedId, setDismissedId] = useState("");

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      try {
        const res = await fetch("/api/tasks", { cache: "no-store" });
        if (!res.ok || !live) return;
        const data = (await res.json()) as { tasks: BackgroundTask[] };
        const list = data.tasks || [];
        setTasks(list);
        const hasRunning = list.some((t) => t.status === "running");
        clearTimeout(timer);
        if (hasRunning && live) {
          timer = setTimeout(poll, 2000);
        }
      } catch {
        // ignore transient errors
      }
    }

    poll();
    window.addEventListener("focus",poll);
    const onStart = () => {
      setDismissedId("");
      clearTimeout(timer);
      poll();
    };
    window.addEventListener("n2c-task-started", onStart);
    return () => {
      live = false;
      window.removeEventListener("focus",poll);
      clearTimeout(timer);
      window.removeEventListener("n2c-task-started", onStart);
    };
  }, [pathname]);

  const running=tasks.filter(t=>t.status==="running"&&(pathname!==t.href||t.kind==="generation"));
  const active=running[0];
  const recentDone =
    !active &&
    tasks.find(
      (t) =>
        t.kind!=="generation" && t.status === "done" &&
        t.id !== dismissedId &&
        t.finishedAt &&
        Date.now() - t.finishedAt < 45_000
    );

  const current = active || recentDone;
  if (!current || (!active&&pathname===current.href)) return null;

  return (
    <div className="fixed bottom-5 right-5 z-50 no-print flex flex-col items-end gap-2">
      {running.filter((t,i)=>i>0&&(!t.group||running.findIndex(x=>x.group===t.group)===i)).map(t=>
        <div className="other-task" key={t.id}>{t.title} {t.kind==="generation"&&t.href.split("/").pop()} <StopTask id={t.id}/></div>)}
      {open && (
        <div
          className="w-80 max-w-[calc(100vw-2.5rem)] rounded-2xl border p-4 space-y-2.5"
          style={{
            background: "var(--n2c-surface)",
            borderColor: "var(--n2c-filter-border)",
            boxShadow: "0 12px 32px rgba(40, 62, 54, 0.16)",
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold flex items-center gap-1.5" style={{ color: "var(--n2c-text)" }}>
              {current.status === "running" ? (
                <Loader2 size={14} className="animate-spin text-teal-700" />
              ) : (
                <CheckCircle2 size={14} className="text-emerald-700" />
              )}
              {current.title}
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-1 rounded-md hover:bg-black/5 cursor-pointer"
              aria-label="收起任务浮窗"
            >
              <X size={13} />
            </button>
          </div>

          <div hidden={current.kind==="generation"} className="w-full h-1.5 rounded-full overflow-hidden" style={{ background: "#e5f0ea" }}>
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${Math.max(5, current.percent)}%`,
                background: "var(--n2c-primary)",
              }}
            />
          </div>

          <div className="text-xs font-medium" style={{ color: "var(--n2c-text)" }}>
            {current.headline}
          </div>
          <div className="text-[11px] leading-relaxed" style={{ color: "var(--n2c-text-muted)" }}>
            {current.detail}
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px]" style={{ color: "var(--n2c-text-muted)" }}>
              后台持续运行，切换页面不中断
            </span>
            <Link
              href={current.href}
              onClick={() => setOpen(false)}
              className="inline-flex items-center gap-1 text-xs font-semibold"
              style={{ color: "var(--n2c-primary)" }}
            >
              查看详情
              <ArrowRight size={13} />
            </Link>
          </div>
        </div>
      )}

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full border text-xs font-semibold cursor-pointer transition hover:-translate-y-0.5"
          style={{
            background: current.status === "running" ? "var(--n2c-surface)" : "var(--candy-mint)",
            borderColor: "var(--n2c-primary)",
            color: "var(--n2c-primary)",
            boxShadow: "0 6px 20px rgba(28, 139, 120, 0.22)",
          }}
        >
          {current.status === "running" ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <CheckCircle2 size={14} />
          )}
          <span>
            {current.status === "running"
              ? current.kind==="generation"?current.title+" · "+current.href.split("/").pop():`${current.title} · ${current.percent}%`
              : `${current.title}已完成`}
          </span>
        </button>
        {active&&<StopTask key={active.id} id={active.id}/>}
        {current.status==="done" && (
          <button
            type="button"
            onClick={() => {
              setDismissedId(current.id);
              setOpen(false);
            }}
            className="p-1.5 rounded-full border bg-white/90 text-stone-500 hover:text-stone-800 cursor-pointer"
            style={{ borderColor: "var(--n2c-border)" }}
            aria-label="关闭完成提示"
          >
            <X size={12} />
          </button>
        )}
      </div>
    </div>
  );
}
