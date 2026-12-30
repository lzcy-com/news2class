"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FolderOpen,
  History,
  Loader2,
  RotateCcw,
  Save,
  Trash2,
} from "lucide-react";

type BackupItem = { time: number; name: string; size?: number };
type Info = { version: number; folder: string; history: BackupItem[] };
type PendingRestore = {
  source: File | string;
  label: string;
  articles: number;
  adapted: number;
  papers: number;
};

const endpoint = "/api/system/backup";

function formatSize(bytes?: number): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function backupKindLabel(name: string): string {
  if (name.startsWith("manual")) return "手动备份";
  if (name.startsWith("weekly")) return "定期备份";
  if (name.startsWith("upgrade")) return "升级前";
  return "恢复前";
}

async function parseError(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    return data.error || fallback;
  } catch {
    return fallback;
  }
}

export function Backups() {
  const [info, setInfo] = useState<Info>();
  const [status, setStatus] = useState<{ kind: "idle" | "busy" | "ok" | "err"; text: string }>({
    kind: "idle",
    text: "",
  });
  const [pendingRestore, setPendingRestore] = useState<PendingRestore | null>(null);
  const [deletingName, setDeletingName] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const busy = status.kind === "busy";

  async function loadInfo() {
    try {
      const r = await fetch(endpoint, { cache: "no-store" });
      if (!r.ok) throw new Error();
      setInfo(await r.json());
    } catch {
      setStatus({ kind: "err", text: "暂时无法读取本机备份列表" });
    }
  }

  useEffect(() => {
    void loadInfo();
  }, []);

  async function send(action: string, source?: File | string) {
    const res = await fetch(`${endpoint}?action=${action}`, {
      method: "POST",
      body: source,
      headers: {
        "x-news2class": "backup",
        ...(source !== undefined
          ? { "x-source": typeof source === "string" ? "local" : "file" }
          : {}),
      },
    });
    if (!res.ok) throw new Error(await parseError(res, "操作失败，请重试"));
    return res;
  }

  async function handleExport() {
    setPendingRestore(null);
    setStatus({ kind: "busy", text: "正在打包备课资料…" });
    try {
      const blob = await (await send("export")).blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `时文工坊-${new Date().toISOString().replace(/[:.]/g, "-")}.n2cbackup`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      setStatus({ kind: "ok", text: "备份文件已导出，请妥善保存用于跨电脑迁移。" });
    } catch (e) {
      setStatus({ kind: "err", text: e instanceof Error ? e.message : "导出失败，请重试" });
    }
  }

  async function handleManualSnapshot() {
    setPendingRestore(null);
    setStatus({ kind: "busy", text: "正在创建本机快照备份…" });
    try {
      const data = (await (await send("snapshot")).json()) as Info;
      setInfo(data);
      setStatus({ kind: "ok", text: "已创建本机快照备份，随时可在下方列表中一键恢复。" });
    } catch (e) {
      setStatus({ kind: "err", text: e instanceof Error ? e.message : "创建本机备份失败" });
    }
  }

  async function handlePreviewRestore(source: File | string, label: string) {
    setDeletingName(null);
    setStatus({ kind: "busy", text: "正在校验备份内容…" });
    try {
      const data = (await (await send("preview", source)).json()) as {
        articles: number;
        adapted: number;
        papers: number;
      };
      setPendingRestore({
        source,
        label,
        articles: data.articles,
        adapted: data.adapted,
        papers: data.papers,
      });
      setStatus({ kind: "idle", text: "" });
    } catch (e) {
      setPendingRestore(null);
      setStatus({ kind: "err", text: e instanceof Error ? e.message : "备份校验失败" });
    }
  }

  async function handleConfirmRestore() {
    if (!pendingRestore) return;
    setStatus({ kind: "busy", text: "正在自动备份当前资料并执行恢复…" });
    try {
      await send("restore", pendingRestore.source);
      setPendingRestore(null);
      setStatus({ kind: "ok", text: "恢复成功，正在刷新页面…" });
      setTimeout(() => window.location.reload(), 400);
    } catch (e) {
      setStatus({ kind: "err", text: e instanceof Error ? e.message : "恢复失败，原资料已保留" });
    }
  }

  async function handleDelete(name: string) {
    setStatus({ kind: "busy", text: "正在删除所选本机备份…" });
    try {
      const data = (await (await send("delete", name)).json()) as Info;
      setInfo(data);
      setDeletingName(null);
      setStatus({ kind: "ok", text: "已删除该本机备份。" });
    } catch (e) {
      setStatus({ kind: "err", text: e instanceof Error ? e.message : "删除失败" });
    }
  }

  return (
    <div className="n2c-soft rounded-xl p-4 space-y-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="journal-heading">
          <History size={18} />
          数据备份与恢复
        </h3>
        {info && (
          <span className="text-xs" style={{ color: "var(--n2c-text-muted)" }}>
            资料结构 v{info.version} · 本机备份 {info.history.length} 份
          </span>
        )}
      </div>

      <p className="text-xs" style={{ color: "var(--n2c-text-muted)" }}>
        导出文章、词汇、改写稿、试卷历史和常用设置（不含 AI 密钥与媒体缓存），可用于换电脑迁移或本机回滚。
      </p>

      <div className="flex flex-wrap gap-2.5">
        <button
          type="button"
          className="journal-btn journal-primary px-3.5 py-2 text-xs"
          disabled={busy}
          onClick={handleExport}
        >
          <Download size={14} />
          <span>导出备份文件</span>
        </button>
        <button
          type="button"
          className="journal-btn px-3.5 py-2 text-xs"
          disabled={busy}
          onClick={handleManualSnapshot}
        >
          <Save size={14} />
          <span>立即本机备份</span>
        </button>
        <button
          type="button"
          className="journal-btn px-3.5 py-2 text-xs"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          <FolderOpen size={14} />
          <span>从文件恢复</span>
        </button>
        <input
          hidden
          ref={input}
          type="file"
          accept=".n2cbackup"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handlePreviewRestore(file, file.name);
            e.target.value = "";
          }}
        />
      </div>

      {/* Status notice */}
      {status.text && (
        <div
          role="status"
          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs ${
            status.kind === "err"
              ? "bg-rose-500/10 text-rose-700"
              : status.kind === "ok"
                ? "bg-emerald-500/10 text-emerald-700"
                : "bg-black/5"
          }`}
        >
          {status.kind === "busy" && <Loader2 size={14} className="animate-spin shrink-0" />}
          {status.kind === "ok" && <CheckCircle2 size={14} className="shrink-0" />}
          {status.kind === "err" && <AlertCircle size={14} className="shrink-0" />}
          <span>{status.text}</span>
        </div>
      )}

      {/* Inline restore confirmation card (replaces native browser confirm) */}
      {pendingRestore && (
        <div
          className="rounded-xl border p-3.5 space-y-2.5 text-xs"
          style={{ background: "var(--n2c-surface)", borderColor: "#e8bfb3" }}
        >
          <div className="font-bold text-sm" style={{ color: "var(--n2c-text)" }}>
            确认恢复备份：{pendingRestore.label}
          </div>
          <p style={{ color: "var(--n2c-text-muted)" }}>
            该备份包含 <strong>{pendingRestore.articles}</strong> 篇原文、
            <strong>{pendingRestore.adapted}</strong> 个改写版本和{" "}
            <strong>{pendingRestore.papers}</strong> 份试卷记录。
            恢复会替换当前资料（保留本机 AI 配置），系统会先自动备份现有数据。
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmRestore}
              className="journal-btn journal-primary px-3.5 py-1.5 text-xs"
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
              <span>确认恢复</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setPendingRestore(null);
                setStatus({ kind: "idle", text: "" });
              }}
              className="journal-btn px-3.5 py-1.5 text-xs"
            >
              取消
            </button>
          </div>
        </div>
      )}

      <details className="text-xs">
        <summary className="cursor-pointer font-medium select-none">
          本机备份历史（{info?.history.length ?? 0}）
        </summary>
        <div className="mt-2 space-y-1.5">
          {info?.folder && (
            <p className="text-[11px] break-all" style={{ color: "var(--n2c-text-muted)" }}>
              目录：{info.folder}
            </p>
          )}
          {!info?.history.length ? (
            <p className="py-2" style={{ color: "var(--n2c-text-muted)" }}>
              暂无本机备份，可点击上方「立即本机备份」创建快照。
            </p>
          ) : (
            info.history.map((row) => (
              <div
                key={row.name}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border"
                style={{ background: "var(--n2c-surface)", borderColor: "var(--n2c-border)" }}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="px-1.5 py-0.5 rounded text-[11px] font-semibold"
                    style={{ background: "var(--n2c-primary-soft)", color: "var(--n2c-primary)" }}
                  >
                    {backupKindLabel(row.name)}
                  </span>
                  <span>{new Date(row.time).toLocaleString("zh-CN")}</span>
                  {row.size ? (
                    <span style={{ color: "var(--n2c-text-muted)" }}>{formatSize(row.size)}</span>
                  ) : null}
                </div>
                <div className="flex items-center gap-1.5">
                  {deletingName === row.name ? (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDelete(row.name)}
                        className="journal-btn px-2.5 py-1 text-xs text-rose-700"
                      >
                        确认删除
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setDeletingName(null)}
                        className="journal-btn px-2.5 py-1 text-xs"
                      >
                        取消
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        className="journal-btn px-3 py-1 text-xs"
                        onClick={() =>
                          handlePreviewRestore(
                            row.name,
                            `${backupKindLabel(row.name)}（${new Date(row.time).toLocaleString("zh-CN")}）`
                          )
                        }
                      >
                        <RotateCcw size={12} />
                        <span>恢复</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        aria-label="删除此备份"
                        title="删除此备份"
                        className="journal-btn px-2 py-1 text-xs text-rose-600"
                        onClick={() => setDeletingName(row.name)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </details>
    </div>
  );
}
