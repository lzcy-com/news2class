"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  GitBranch,
  Loader2,
  RefreshCw,
  Rocket,
  AlertCircle,
} from "lucide-react";

const PRESET_MIRRORS = [
  { value: "https://ghproxy.net/", label: "ghproxy.net" },
  { value: "https://gh-proxy.com/", label: "gh-proxy.com" },
  { value: "https://mirror.ghproxy.com/", label: "mirror.ghproxy.com" },
];

type IncomingChange = {
  hash: string;
  title: string;
  body: string;
};

type UpdateStatus = {
  version: string;
  officialUrl: string;
  upstreamMirror: string;
  upstreamBranch: string;
  hasGitDir: boolean;
  localShortCommit: string | null;
  remoteShortCommit: string | null;
  remoteVersion: string | null;
  commitsBehind: number;
  incomingChanges: IncomingChange[];
  hasUpdate: boolean;
  dependenciesPending: boolean;
  buildPending: boolean;
  updateInProgress: boolean;
  startedAt: number;
  canRestart: boolean;
};

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function SystemUpdate() {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [checked, setChecked] = useState(false);
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [confirmingInstall, setConfirmingInstall] = useState(false);
  const [error, setError] = useState("");
  const [logs, setLogs] = useState<string[]>([]);

  const [useProxy, setUseProxy] = useState(false);
  const [mirrorPreset, setMirrorPreset] = useState<string>(PRESET_MIRRORS[0].value);
  const [customMirror, setCustomMirror] = useState("");

  useEffect(() => {
    fetch("/api/system/update", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: UpdateStatus | null) => {
        if (!data) return;
        setStatus(data);
        const saved = (data.upstreamMirror || "").trim();
        if (saved) {
          setUseProxy(true);
          const matched = PRESET_MIRRORS.find((m) => m.value === saved);
          if (matched) {
            setMirrorPreset(matched.value);
          } else {
            setMirrorPreset("custom");
            setCustomMirror(saved);
          }
        }
      })
      .catch(() => {});
  }, []);

  function currentMirrorValue(): string {
    if (!useProxy) return "";
    return mirrorPreset === "custom" ? customMirror.trim() : mirrorPreset;
  }

  async function saveMirrorConfig(mirror: string) {
    const res = await fetch("/api/system/update", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-news2class": "update",
      },
      body: JSON.stringify({
        action: "save_source",
        mirror,
        branch: status?.upstreamBranch || "main",
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "保存更新源配置失败");
    setStatus(data);
  }

  async function handleCheckUpdate() {
    setError("");
    setChecking(true);
    try {
      const mirror = currentMirrorValue();
      if (useProxy && mirrorPreset === "custom" && !mirror) {
        throw new Error("请输入自定义加速代理地址（如 https://ghproxy.net/）");
      }
      await saveMirrorConfig(mirror);
      const res = await fetch("/api/system/update?fetch=1", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "检查更新失败");
      setStatus(data);
      setChecked(true);
    } catch (e) {
      setChecked(false);
      setError(e instanceof Error ? e.message : "检查更新失败，请检查网络连接");
    } finally {
      setChecking(false);
    }
  }

  async function handleInstall() {
    if (!status) return;
    setConfirmingInstall(false);
    setError("");
    setInstalling(true);
    setLogs(["正在校验 GitHub 官方更新源并拉取代码，请勿关闭启动窗口…"]);
    const previousStartedAt = status.startedAt;

    try {
      const res = await fetch("/api/system/update", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-news2class": "update",
        },
        body: JSON.stringify({
          action: "install",
          mirror: currentMirrorValue(),
          branch: status.upstreamBranch || "main",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "在线更新失败");

      const nextLogs: string[] = Array.isArray(data.logs) ? [...data.logs] : [];
      if (data.restarting) {
        nextLogs.push("服务正在重启，等待重新连接…");
        setLogs(nextLogs);

        for (let attempt = 0; attempt < 40; attempt++) {
          await sleep(1500);
          try {
            const probe = await fetch("/api/system/update", { cache: "no-store" });
            if (probe.ok) {
              const current = (await probe.json()) as UpdateStatus;
              if (current.startedAt && current.startedAt !== previousStartedAt) {
                setLogs([...nextLogs, "服务已重启成功，即将刷新页面…"]);
                setTimeout(() => window.location.reload(), 400);
                return;
              }
            }
          } catch {
            // Expected while server is restarting
          }
        }
        throw new Error("服务重启等待超时，请稍后手动刷新页面或查看启动窗口日志。");
      } else {
        nextLogs.push("更新已应用。当前为开发模式，请重启服务后刷新页面。");
        setLogs(nextLogs);
        setChecked(false);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "更新失败，请重试";
      setError(msg);
      setLogs((prev) => [...prev, `错误：${msg}`]);
    } finally {
      setInstalling(false);
    }
  }

  const available = Boolean(
    status && (status.hasUpdate || status.dependenciesPending || status.buildPending)
  );
  const busy = checking || installing;

  return (
    <div className="n2c-soft rounded-xl p-4 space-y-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <h3 className="journal-heading">
            <Rocket size={18} />
            在线更新（GitHub）
          </h3>
          <a
            href={status?.officialUrl || "https://github.com/lzcy-com/news2class"}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs inline-flex items-center gap-1 hover:underline"
            style={{ color: "var(--n2c-primary)" }}
          >
            lzcy-com/news2class
            <ExternalLink size={12} />
          </a>
        </div>
        <div className="flex items-center gap-2 text-xs" style={{ color: "var(--n2c-text-muted)" }}>
          <span className="inline-flex items-center gap-1">
            <GitBranch size={12} />
            {status?.upstreamBranch || "main"}
          </span>
          <span>·</span>
          <span>
            当前 v{status?.version || "1.0.0"}
            {status?.localShortCommit ? ` (${status.localShortCommit})` : ""}
          </span>
        </div>
      </div>

      <p className="text-xs" style={{ color: "var(--n2c-text-muted)" }}>
        直接从 GitHub 官方仓库校验并拉取最新代码，自动保留本机数据库与配置。国内网络如连接较慢，可勾选下方加速代理。
      </p>

      {/* Proxy & check toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer select-none">
          <input
            type="checkbox"
            checked={useProxy}
            disabled={busy}
            onChange={(e) => {
              setUseProxy(e.target.checked);
              setChecked(false);
              setError("");
            }}
          />
          <span>使用 GitHub 加速代理</span>
        </label>

        {useProxy && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="选择加速镜像"
              value={mirrorPreset}
              disabled={busy}
              onChange={(e) => {
                setMirrorPreset(e.target.value);
                setChecked(false);
                setError("");
              }}
              className="px-2.5 py-1.5 rounded-lg border text-xs outline-none"
              style={{ background: "var(--n2c-surface)", borderColor: "var(--n2c-border)" }}
            >
              {PRESET_MIRRORS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
              <option value="custom">自定义代理</option>
            </select>

            {mirrorPreset === "custom" && (
              <input
                type="url"
                value={customMirror}
                disabled={busy}
                onChange={(e) => {
                  setCustomMirror(e.target.value);
                  setChecked(false);
                  setError("");
                }}
                placeholder="https://ghproxy.net/"
                className="px-2.5 py-1.5 rounded-lg border text-xs outline-none w-52"
                style={{ background: "var(--n2c-surface)", borderColor: "var(--n2c-border)" }}
              />
            )}
          </div>
        )}

        <button
          type="button"
          className="journal-btn journal-primary px-3.5 py-2 text-xs"
          disabled={busy}
          onClick={handleCheckUpdate}
        >
          {checking ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          <span>{checking ? "正在检查…" : "检查更新"}</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 p-3 rounded-lg text-xs bg-rose-500/10 text-rose-700"
        >
          <AlertCircle size={15} className="shrink-0 mt-0.5" />
          <span className="break-all">{error}</span>
        </div>
      )}

      {/* Check result */}
      {checked && status && !error && (
        <div
          className="rounded-xl border p-3.5 space-y-3"
          style={{ background: "var(--n2c-surface)", borderColor: "var(--n2c-border)" }}
        >
          {available ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-sm flex items-center gap-2">
                  <span>
                    {status.dependenciesPending || status.buildPending
                      ? "检测到未完成的更新步骤，可继续完成安装"
                      : status.commitsBehind > 0
                        ? `发现 ${status.commitsBehind} 项新更新`
                        : "发现可用更新"}
                  </span>
                  {status.remoteVersion && status.remoteVersion !== status.version && (
                    <span
                      className="text-xs px-2 py-0.5 rounded-full font-semibold"
                      style={{
                        background: "var(--n2c-primary-soft)",
                        color: "var(--n2c-primary)",
                      }}
                    >
                      v{status.remoteVersion}
                    </span>
                  )}
                </div>
                {confirmingInstall ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="journal-btn journal-primary px-3.5 py-2 text-xs"
                      disabled={busy}
                      onClick={handleInstall}
                    >
                      <Rocket size={14} />
                      <span>确认立即更新</span>
                    </button>
                    <button
                      type="button"
                      className="journal-btn px-3 py-2 text-xs"
                      disabled={busy}
                      onClick={() => setConfirmingInstall(false)}
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="journal-btn journal-primary px-3.5 py-2 text-xs"
                    disabled={busy}
                    onClick={() => setConfirmingInstall(true)}
                  >
                    {installing ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Rocket size={14} />
                    )}
                    <span>
                      {installing
                        ? "正在更新…"
                        : status.canRestart
                          ? "一键更新并重启"
                          : "拉取更新"}
                    </span>
                  </button>
                )}
              </div>

              {status.incomingChanges.length > 0 && (
                <ul className="space-y-2 text-xs">
                  {status.incomingChanges.map((item) => (
                    <li
                      key={item.hash}
                      className="p-2.5 rounded-lg border space-y-1"
                      style={{
                        background: "var(--n2c-surface-soft)",
                        borderColor: "var(--n2c-border)",
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{item.title}</span>
                        <code
                          className="text-[11px] px-1.5 py-0.5 rounded bg-black/5 shrink-0"
                          style={{ color: "var(--n2c-text-muted)" }}
                        >
                          {item.hash.slice(0, 7)}
                        </code>
                      </div>
                      {item.body && (
                        <p
                          className="whitespace-pre-line leading-relaxed"
                          style={{ color: "var(--n2c-text-muted)" }}
                        >
                          {item.body}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <div className="flex items-center gap-2 text-xs text-emerald-700 font-semibold">
              <CheckCircle2 size={15} />
              <span>
                当前已是最新版本（v{status.version}
                {status.localShortCommit ? ` · ${status.localShortCommit}` : ""}）
              </span>
            </div>
          )}
        </div>
      )}

      {/* Update logs */}
      {logs.length > 0 && (
        <details open className="text-xs">
          <summary className="cursor-pointer font-semibold mb-1.5">更新日志</summary>
          <pre
            className="p-3 rounded-lg border overflow-x-auto whitespace-pre-wrap leading-relaxed font-mono text-[11px]"
            style={{ background: "var(--n2c-surface)", borderColor: "var(--n2c-border)" }}
          >
            {logs.join("\n")}
          </pre>
        </details>
      )}
    </div>
  );
}
