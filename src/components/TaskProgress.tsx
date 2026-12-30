"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, AlertCircle, Clock } from "lucide-react";
import type { TaskLogItem, TaskStep } from "@/lib/tasks/manager";

export interface TaskProgressProps {
  status: "running" | "done" | "error" | "stopped";
  percent: number;
  headline: string;
  detail?: string;
  note?: string;
  steps?: TaskStep[];
  items?: TaskLogItem[];
  startedAt?: number;
  finishedAt?: number;
  action?: React.ReactNode;
  compact?: boolean;
}

function formatClock(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/**
 * Clean, single-focus task progress card:
 * - Single clear headline + elapsed clock + percentage
 * - Smooth full-width progress bar
 * - Live activity log with highlighted additions & send/complete pair feedback
 */
export function TaskProgress({
  status,
  percent,
  headline,
  detail,
  note,steps,
  items,
  startedAt,
  finishedAt,
  action,
  compact = false,
}: TaskProgressProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (status !== "running") return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [status]);

  const elapsedSec = startedAt
    ? Math.max(0, Math.floor(((status === "running" ? now : finishedAt || now) - startedAt) / 1000))
    : null;

  const safePct = Math.max(status === "done" ? 100 : 4, Math.min(100, Math.round(percent)));

  return (
    <div
      className={`journal-paper n2c-task-card ${compact ? "p-3.5" : "p-4 sm:p-5"} rounded-2xl border`}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: compact ? "10px" : "12px",
        background:
          status === "error"
            ? "#fff5f2"
            : status === "done"
              ? "#eef9f2"
              : "var(--n2c-surface)",
        borderColor:
          status === "error"
            ? "#f0c4b8"
            : status === "done"
              ? "#a7dabf"
              : "var(--n2c-filter-border)",
        boxShadow: "0 4px 14px rgba(56, 46, 36, 0.05)",
      }}
    >
      {steps&&<ol className="task-steps" aria-label="拉取流程">{steps.map((s,i)=><li key={s.id} data-state={s.state} aria-current={s.state==="active"?"step":undefined}>{s.state==="done"?"✓":i+1} {s.label}</li>)}</ol>}
      {/* Row 1: Single clear headline + clock + % */}
      <div className="flex items-center justify-between gap-3">
        <div
          className={`${compact ? "text-xs" : "text-sm"} font-bold flex items-center gap-2 min-w-0`}
          style={{ color: status === "error" ? "#a63617" : "var(--n2c-text)" }}
        >
          {status === "running" && (
            <Loader2 size={compact ? 14 : 16} className="animate-spin shrink-0 text-teal-700" />
          )}
          {status === "done" && (
            <CheckCircle2 size={compact ? 14 : 16} className="shrink-0 text-emerald-700" />
          )}
          {status === "error" && <AlertCircle size={compact ? 14 : 16} className="shrink-0" />}
          <span className="truncate">{headline}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0 font-mono text-xs">
          {elapsedSec !== null && (
            <span
              className="inline-flex items-center gap-1"
              style={{ color: "var(--n2c-text-muted)" }}
            >
              <Clock size={12} />
              {formatClock(elapsedSec)}
            </span>
          )}
          {status !== "error" && status !== "stopped" && (
            <span
              className="font-bold px-2 py-0.5 rounded-full"
              style={{
                background: "var(--n2c-primary-soft)",
                color: "var(--n2c-primary)",
              }}
            >
              {safePct}%
            </span>
          )}
        </div>
      </div>

      {/* Row 2: Full-width smooth progress bar */}
      {status !== "error" && status !== "stopped" && (
        <div
          className="w-full h-2 rounded-full overflow-hidden"
          style={{ background: "#e5f0ea" }}
        >
          <div
            className="h-full rounded-full transition-all duration-300 ease-out"
            style={{
              width: `${safePct}%`,
              background:
                status === "done"
                  ? "var(--n2c-primary)"
                  : "linear-gradient(90deg, var(--n2c-primary), #39b098)",
            }}
          />
        </div>
      )}

      {/* Show detail only on error/done or when no item logs exist */}
      {detail && (status !== "running" || !items?.length) && (
        <p className="text-xs leading-relaxed" style={{ color: "var(--n2c-text-muted)" }}>
          {detail}
        </p>
      )}

      {/* Row 3: Live activity log with semantic highlighting */}
      {items && items.length > 0 && (
        <div
          className="rounded-xl border px-3.5 py-2.5 max-h-40 overflow-y-auto space-y-1.5 text-xs"
          style={{
            background: "var(--n2c-surface-soft)",
            borderColor: "var(--n2c-border)",
          }}
        >
          {items.map((it, i) => {
            const isHighlight = it.status === "highlight";
            const isRunning = it.status === "running";
            const isError = it.status === "error";
            const isMuted = it.status === "muted";
            return (
              <div
                key={i}
                className="flex items-start gap-2 leading-snug"
                style={{
                  color: isError
                    ? "#b53c20"
                    : isHighlight
                      ? "#0f7a62"
                      : isRunning
                        ? "#9a6318"
                        : isMuted
                          ? "#9aa59f"
                          : "var(--n2c-text-secondary)",
                  fontWeight: isHighlight || isRunning ? 600 : 400,
                }}
              >
                <span className="shrink-0 mt-0.5">
                  {isError ? "✕" : isRunning ? "→" : isHighlight ? "✓" : isMuted ? "·" : "✓"}
                </span>
                <span className="break-words">{it.text}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Optional note + action CTA */}
      {(note || action) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          {note ? (
            <span className="text-xs font-medium text-amber-800">{note}</span>
          ) : (
            <span />
          )}
          {action}
        </div>
      )}
    </div>
  );
}
