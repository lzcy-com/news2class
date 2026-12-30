"use client";

import { useEffect, useState, useRef } from "react";
import {
  Check,
  CheckCircle2,
  Database,
  HardDrive,
  ImageDown,
  ImagePlus,
  Loader2,
  Newspaper,
  Save,
  Terminal,
  Trash2,
  Volume2,
  Wifi,
  XCircle,
} from "lucide-react";
import {Backups} from "@/components/Backups";
import { SystemUpdate } from "@/components/SystemUpdate";
import { SpeechSettings } from "@/components/Speech";
import { CustomSelect } from "@/components/CustomSelect";
import { DoodleSticker } from "@/components/DoodleStickers";
import { useApp } from "@/components/AppProvider";
import {
  LOCAL_CLI_PROVIDERS,
  REMOTE_PROVIDER_PRESETS,
  defaultRemoteConfig,
  getRemotePreset,
} from "@/lib/ai/providers";
import { GRADE_PROFILES } from "@/lib/curriculum/grades";
import type {
  AIProviderId,
  AppSettings,
  GradeLevelId,
  RegionMode,
  RemoteProviderConfig,
} from "@/lib/db/types";

export default function SettingsPage() {
  const { refreshSettings } = useApp();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  const [clis, setClis] = useState({
    gemini: { installed: false, path: null as string | null },
    codex: { installed: false, path: null as string | null },
    claude: { installed: false, path: null as string | null },
    kimi: { installed: false, path: null as string | null },
  });

  const googleName = /(^|[\\/])agy(?:\.exe|\.cmd|\.bat)?$/i.test(clis.gemini.path || "")
    ? "Antigravity CLI"
    : "Gemini CLI";

  const [form, setForm] = useState<Partial<AppSettings>>({});
  const [rescanning, setRescanning] = useState(false);

  type CacheInfo = {
    appName: string;
    version: string;
    developer: string;
    audio: { items: number; files: number; bytes: number };
    images: { items: number; files: number; bytes: number };
    articlesCount: number;
    adaptedCount: number;
    paperVersionsCount: number;
    databaseBytes: number;
    totalCacheBytes: number;
  };
  type ClearTarget = "audio" | "images" | "articles" | "papers";
  const [cacheInfo, setCacheInfo] = useState<CacheInfo | null>(null);
  const [clearingCache, setClearingCache] = useState<"" | ClearTarget>("");
  const [cacheNotice, setCacheNotice] = useState("");
  const [confirmModal, setConfirmModal] = useState<{
    target: ClearTarget;
    title: string;
    desc: string;
    requireText?: string;
  } | null>(null);
  const [confirmInput, setConfirmInput] = useState("");

  function formatBytes(bytes: number): string {
    if (!bytes) return "0 KB";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  async function loadCacheInfo() {
    try {
      const res = await fetch("/api/system/cache", { cache: "no-store" });
      if (res.ok) setCacheInfo(await res.json());
    } catch {
      // ignore
    }
  }

  function openClearDialog(target: ClearTarget) {
    setConfirmInput("");
    if (target === "audio") {
      setConfirmModal({
        target,
        title: "确认清理语音朗读缓存？",
        desc: `将删除本地已缓存的 ${cacheInfo?.audio.items ?? 0} 条朗读音频（${formatBytes(cacheInfo?.audio.bytes || 0)}）。后续朗读文章时会自动重新生成。`,
      });
    } else if (target === "images") {
      setConfirmModal({
        target,
        title: "确认清理本地图片缓存？",
        desc: `将删除本地已缓存的 ${cacheInfo?.images.items ?? 0} 张外刊配图（${formatBytes(cacheInfo?.images.bytes || 0)}）。不会删除文章本身。`,
      });
    } else if (target === "articles") {
      setConfirmModal({
        target,
        title: "危险操作：清空本地文章缓存",
        desc: `将删除文章库中的全部 ${cacheInfo?.articlesCount ?? 0} 篇原始外刊与精读词汇笔记。你已保存的分级改编文章和试卷库不受影响，仍可正常打开、导出和重新拉取原文。`,
        requireText: "删除文章",
      });
    } else {
      setConfirmModal({
        target,
        title: "危险操作：清空本地备课与试卷库",
        desc: `将永久删除「我的备课」中的全部 ${cacheInfo?.adaptedCount ?? 0} 篇分级文章与 ${cacheInfo?.paperVersionsCount ?? 0} 份历史试卷，删除后不可恢复。`,
        requireText: "删除试卷",
      });
    }
  }

  async function executeClearCache() {
    if (!confirmModal) return;
    const { target } = confirmModal;
    setClearingCache(target);
    setCacheNotice("");
    try {
      const res = await fetch(`/api/system/cache?target=${target}`, { method: "DELETE" });
      const data = await res.json();
      if (res.ok) {
        setCacheInfo(data);
        const label =
          target === "audio"
            ? "语音朗读缓存"
            : target === "images"
              ? "本地图片缓存"
              : target === "articles"
                ? "本地文章缓存"
                : "本地备课与试卷库";
        setCacheNotice(
          target === "articles" || target === "papers"
            ? `已清空${label}（删除 ${data.deletedCount || 0} 条记录）`
            : `已清理${label}，释放空间 ${formatBytes(data.freedBytes || 0)}`
        );
        setConfirmModal(null);
      }
    } finally {
      setClearingCache("");
    }
  }
  const [testingProvider, setTestingProvider] = useState<AIProviderId | null>(null);
  const [testResult, setTestResult] = useState<
    Record<string, { ok: boolean; latencyMs: number; message: string }>
  >({});

  type Model = { id: string; name: string };
  const [lists, setLists] = useState<Record<string, Model[]>>({});
  const [notices, notify] = useState<Record<string, string>>({});
  const requestId = useRef<Record<string, number>>({});

  const isAgy = /(^|[\\/])agy(?:\.exe)?$/i.test(
    form.gemini_cli_command === "gemini"
      ? clis.gemini.path || ""
      : form.gemini_cli_command || ""
  );

  const loadSetup = async () => {
    const data = await fetch("/api/setup", { cache: "no-store" }).then((r) => r.json());
    if (data.settings) setForm(data.settings);
    if (data.clis) setClis((prev) => ({ ...prev, ...data.clis }));
  };

  useEffect(() => {
    loadSetup().finally(() => setLoading(false));
    loadCacheInfo();
  }, []);

  const handleRescanCLIs = async () => {
    setRescanning(true);
    try {
      const data = await fetch("/api/setup?rescan=1", { cache: "no-store" }).then((r) => r.json());
      if (data.clis) setClis((prev) => ({ ...prev, ...data.clis }));
    } finally {
      setRescanning(false);
    }
  };

  async function refreshModels(provider: AIProviderId) {
    const isRemote = Boolean(getRemotePreset(provider));
    if (!isRemote && (provider !== "gemini_cli" || !isAgy)) return;
    const seq = (requestId.current[provider] = (requestId.current[provider] || 0) + 1);
    notify((prev) => ({ ...prev, [provider]: "正在拉取模型列表…" }));
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    try {
      const remoteCfg = isRemote ? getRemoteCfg(provider) : null;
      const response = await fetch("/api/setup/models", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isRemote
            ? { provider, key: remoteCfg?.apiKey || "", base: remoteCfg?.baseUrl || "" }
            : { provider, command: form.gemini_cli_command }
        ),
        signal: controller.signal,
      });
      const list = await response.json();
      if (!response.ok || !Array.isArray(list) || !list.length) throw Error();
      if (seq !== requestId.current[provider]) return;
      setLists((prev) => ({ ...prev, [provider]: list }));
      notify((prev) => ({ ...prev, [provider]: `已读取 ${list.length} 个可用模型` }));
    } catch {
      if (seq === requestId.current[provider]) {
        notify((prev) => ({
          ...prev,
          [provider]: isRemote ? "未能自动拉取模型列表，可手动填写或选用下方预设" : "可留空跟随本机默认模型",
        }));
      }
    } finally {
      clearTimeout(timeout);
    }
  }

  useEffect(() => {
    if (form.active_provider === "gemini_cli" && isAgy) {
      void refreshModels("gemini_cli");
    }
  }, [form.active_provider, isAgy]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await fetch("/api/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          settings: form,
        }),
      });
      await refreshSettings();
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (provider: AIProviderId) => {
    setTestingProvider(provider);
    setTestResult({});
    try {
      const res = await fetch("/api/setup/test-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, overrideSettings: form }),
      });
      const data = await res.json();
      setTestResult((prev) => ({ ...prev, [provider]: data }));
    } catch {
      setTestResult({
        [provider]: {
          ok: false,
          latencyMs: 0,
          message: "测试请求失败，请检查网络或本地服务。",
        },
      });
    } finally {
      setTestingProvider(null);
    }
  };

  const handleLogoUpload = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      alert("Logo 图片不能超过 10MB，请重新选择。");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") return;
      const rawDataUrl = reader.result;
      // SVG keeps vector sharpness directly
      if (file.type === "image/svg+xml") {
        setForm((prev) => ({ ...prev, paper_logo: rawDataUrl }));
        return;
      }
      // Gently downscale huge raster logos (max 600px wide) so SQLite & Word export stay fast and crisp
      const img = new Image();
      img.onload = () => {
        const maxW = 600;
        const maxH = 240;
        const scale = Math.min(1, maxW / img.width, maxH / img.height);
        if (scale >= 1 && file.size <= 512 * 1024) {
          setForm((prev) => ({ ...prev, paper_logo: rawDataUrl }));
          return;
        }
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          setForm((prev) => ({ ...prev, paper_logo: rawDataUrl }));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        setForm((prev) => ({ ...prev, paper_logo: canvas.toDataURL("image/png") }));
      };
      img.onerror = () => setForm((prev) => ({ ...prev, paper_logo: rawDataUrl }));
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  function getRemoteCfg(id: AIProviderId): RemoteProviderConfig {
    const def = defaultRemoteConfig(id);
    const saved = form.provider_configs?.[id];
    return {
      apiKey: saved?.apiKey ?? def.apiKey,
      baseUrl: saved?.baseUrl || def.baseUrl,
      model: saved?.model || def.model,
    };
  }

  function updateRemoteCfg(id: AIProviderId, patch: Partial<RemoteProviderConfig>) {
    const cur = getRemoteCfg(id);
    setForm((prev) => ({
      ...prev,
      provider_configs: {
        ...(prev.provider_configs || {}),
        [id]: { ...cur, ...patch },
      },
    }));
  }

  function connection(provider: AIProviderId) {
    const result = testResult[provider];
    const busy = testingProvider === provider;
    return (
      <div className="connection">
        <div role="status" className={result && !result.ok ? "text-rose-700" : "text-teal-800"}>
          {result ? (
            <>
              {result.ok ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
              <span>
                {result.ok ? "连接正常" : "暂时无法连接"}
                {result.latencyMs > 0 && " · " + (result.latencyMs / 1000).toFixed(2) + " 秒"}
              </span>
              {!result.ok && (
                <details>
                  <summary>查看原因</summary>
                  <p>{result.message}</p>
                </details>
              )}
            </>
          ) : busy ? (
            "正在测试…"
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => handleTest(provider)}
          disabled={!!testingProvider}
          className="journal-btn test-engine text-xs rounded-lg font-semibold flex items-center gap-1"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Wifi size={14} />}
          测试连通性
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-20 flex justify-center">
        <Loader2 className="w-7 h-7 animate-spin" style={{ color: "var(--n2c-primary)" }} />
      </div>
    );
  }

  const activeProvider = (form.active_provider || "deepseek") as AIProviderId;
  const activeRemotePreset = getRemotePreset(activeProvider);
  const activeCliInfo = LOCAL_CLI_PROVIDERS.find((c) => c.id === activeProvider);

  return (
    <main className="preferences py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="journal-title">系统设置</h1>
        </div>
        <div className="flex items-center gap-3">
          {savedToast && (
            <span className="text-xs font-semibold text-emerald-600 flex items-center gap-1">
              <CheckCircle2 className="w-4 h-4" /> 配置已保存
            </span>
          )}
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="journal-btn journal-primary px-5 py-2.5 rounded-xl text-sm font-semibold text-white flex items-center gap-2 shadow-sm cursor-pointer disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{saving ? "保存中…" : "保存配置"}</span>
          </button>
        </div>
      </div>

      {/* 1. Default Grade & Region */}
      <section className="journal-paper n2c-card rounded-2xl p-5 sm:p-6 space-y-4">
        <DoodleSticker kind="grade" />
        <div
          className="flex items-center gap-2 pb-3 border-b"
          style={{ borderColor: "var(--n2c-border)" }}
        >
          <h2 className="journal-heading"><i className="journal-tape">1</i>默认教学学段与考纲标准</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold mb-1.5">常用目标年级</label>
            <CustomSelect
              ariaLabel="常用目标年级"
              value={form.default_grade || "junior_1"}
              onChange={(val) => setForm({ ...form, default_grade: val as GradeLevelId })}
              options={GRADE_PROFILES.map((g) => ({
                value: g.id,
                label: `${g.label_zh}（${g.min_words}-${g.max_words} 词 · ${g.cefr}）`,
              }))}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5">地区考纲难度模式</label>
            <CustomSelect
              ariaLabel="地区考纲难度模式"
              value={form.default_region_mode || "standard"}
              onChange={(val) => setForm({ ...form, default_region_mode: val as RegionMode })}
              options={[
                { value: "standard", label: "全国新课标标准（2022版）" },
                { value: "shanghai_jiangsu", label: "沪苏拔高标准（上海 / 江苏中高考参考）" },
              ]}
            />
          </div>
        </div>
      </section>

      {/* 2. Speech Settings */}
      <SpeechSettings form={form} change={setForm} />

      {/* 3. Print branding */}
      <section className="journal-paper n2c-card rounded-2xl p-5 sm:p-6 space-y-4">
        <DoodleSticker kind="paper" />
        <div
          className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b"
          style={{ borderColor: "var(--n2c-border)" }}
        >
          <div className="flex items-center gap-2">
            <h2 className="journal-heading"><i className="journal-tape">3</i>试卷抬头</h2>
          </div>
          <span className="text-xs" style={{ color: "var(--n2c-text-muted)" }}>
            用于文章与试卷导出
          </span>
        </div>

        <div className="branding-fields">
          <div>
            <label className="block text-xs font-semibold mb-1.5">学校 / 机构名称（选填）</label>
            <input
              type="text"
              value={form.paper_org_name || ""}
              onChange={(e) => setForm({ ...form, paper_org_name: e.target.value })}
              placeholder="例如：阳光中学初一英语组 / 星火英语工作室"
              className="w-full px-3.5 py-2.5 rounded-xl border text-sm outline-none"
              style={{ background: "var(--n2c-surface-soft)", borderColor: "var(--n2c-border)" }}
            />
          </div>

          <div><div className="text-xs font-semibold mb-1.5">校徽 / 机构 Logo</div>
          <div className="flex items-center gap-3 flex-wrap">
            <label
              className="journal-btn px-3.5 py-2 text-xs"
              style={{ background: "var(--n2c-surface-soft)", borderColor: "var(--n2c-border)" }}
            >
              <ImagePlus className="w-4 h-4" style={{ color: "var(--n2c-primary)" }} />
              <span>{form.paper_logo ? "更换图片" : "上传图片"}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                className="hidden"
                onChange={(e) => handleLogoUpload(e.target.files?.[0])}
              />
            </label>
            {form.paper_logo && (
              <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg border" style={{ borderColor: "var(--n2c-border)", background: "#fff" }}>
                <img src={form.paper_logo} alt="Logo 预览" className="h-7 max-w-[120px] object-contain" />
                <button
                  type="button"
                  onClick={() => setForm({ ...form, paper_logo: "" })}
                  className="text-xs text-rose-600 hover:underline flex items-center gap-0.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />清除
                </button>
              </div>
            )}
          </div>

          </div>
        </div>
      </section>

      {/* 4. Expanded AI Assistant Config (Domestic & International APIs + Local CLIs) */}
      <section id="ai-config" style={{scrollMarginTop:100}} className="journal-paper n2c-card rounded-2xl p-5 sm:p-6 space-y-5">
        <DoodleSticker kind="ai" />
        <div
          className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b"
          style={{ borderColor: "var(--n2c-border)" }}
        >
          <div className="flex items-center gap-2">
            <h2 className="journal-heading"><i className="journal-tape">4</i>AI 备课助手配置</h2>
          </div>
          <span className="text-xs" style={{ color: "var(--n2c-text-muted)" }}>
            各平台密钥独立保存，可随时切换
          </span>
        </div>

        <div className="settings-split ai-settings">
        <div className="provider-picker space-y-4">
        <div className="space-y-2">
          <div className="text-xs font-semibold" style={{ color: "var(--n2c-text-muted)" }}>
            在线 API
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {REMOTE_PROVIDER_PRESETS.map((p) => {
              const active = activeProvider === p.id;
              return (
                <button
                  type="button"
                  key={p.id}
                  aria-pressed={active}
                  onClick={() => setForm({ ...form, active_provider: p.id })}
                  className="journal-option p-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition flex items-center justify-between gap-1.5 text-left"
                >
                  <span className="truncate">{p.name.split("（")[0]}</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/5 shrink-0">{p.region}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Local CLI Group */}
        <div className="space-y-2">
          <div className="text-xs font-semibold" style={{ color: "var(--n2c-text-muted)" }}>
            本地 CLI
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {LOCAL_CLI_PROVIDERS.map((cli) => {
              const active = activeProvider === cli.id;
              const det =
                cli.id === "gemini_cli"
                  ? clis.gemini
                  : cli.id === "codex_cli"
                    ? clis.codex
                    : cli.id === "claude_cli"
                      ? clis.claude
                      : clis.kimi;
              return (
                <button
                  type="button"
                  key={cli.id}
                  aria-pressed={active}
                  onClick={() => setForm({ ...form, active_provider: cli.id })}
                  className="journal-option p-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition flex items-center justify-between gap-1.5 text-left"
                >
                  <span className="truncate">
                    {cli.id === "gemini_cli" ? googleName : cli.name}
                  </span>
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      det.installed ? "bg-emerald-500" : "bg-slate-300"
                    }`}
                    title={det.installed ? "本机已检测到" : "未检测到"}
                  />
                </button>
              );
            })}
          </div>
        </div>

        </div>
        <div className="provider-details">
        {activeRemotePreset && (() => {
          const cfg = getRemoteCfg(activeRemotePreset.id);
          return (
            <div className="p-4 rounded-xl n2c-soft space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="font-bold text-sm">{activeRemotePreset.name}</span>
                {connection(activeRemotePreset.id)}
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">
                  访问密钥（{activeRemotePreset.keyHint}）
                </label>
                <input
                  type="password"
                  value={cfg.apiKey}
                  onChange={(e) => updateRemoteCfg(activeRemotePreset.id, { apiKey: e.target.value })}
                  placeholder="粘贴以 sk- 开头的密钥"
                  className="w-full px-3.5 py-2.5 rounded-xl border text-sm outline-none"
                  style={{ background: "var(--n2c-surface)", borderColor: "var(--n2c-border)" }}
                />
              </div>
              <div className="provider-fields text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label>模型名称 / 接入点 ID</label>
                      <button
                        type="button"
                        onClick={() => refreshModels(activeRemotePreset.id)}
                        className="underline font-semibold cursor-pointer text-[11px]"
                        style={{ color: "var(--n2c-primary)" }}
                      >
                        拉取模型列表
                      </button>
                    </div>
                    <input
                      type="text"
                      value={cfg.model}
                      onChange={(e) => updateRemoteCfg(activeRemotePreset.id, { model: e.target.value })}
                      placeholder={activeRemotePreset.defaultModel}
                      className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                      style={{ background: "var(--n2c-surface)", borderColor: "var(--n2c-border)" }}
                    />
                    {notices[activeRemotePreset.id] && (
                      <p className="mt-1 text-[11px]" style={{ color: "var(--n2c-text-muted)" }}>
                        {notices[activeRemotePreset.id]}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-1.5 mt-1.5 max-h-24 overflow-y-auto">
                      {Array.from(
                        new Set([
                          ...activeRemotePreset.models,
                          ...(lists[activeRemotePreset.id] || []).map((m) => m.id),
                        ])
                      ).map((m) => (
                        <button
                          type="button"
                          key={m}
                          onClick={() => updateRemoteCfg(activeRemotePreset.id, { model: m })}
                          className="px-2 py-0.5 rounded-md border text-[11px] cursor-pointer"
                          style={{
                            background: cfg.model === m ? "var(--n2c-primary-soft)" : "var(--n2c-surface)",
                            borderColor: cfg.model === m ? "var(--n2c-primary)" : "var(--n2c-border)",
                            color: cfg.model === m ? "var(--n2c-primary)" : "var(--n2c-text-muted)",
                          }}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block mb-1">接口地址 (Base URL)</label>
                    <input
                      type="text"
                      value={cfg.baseUrl}
                      onChange={(e) => updateRemoteCfg(activeRemotePreset.id, { baseUrl: e.target.value })}
                      placeholder={activeRemotePreset.defaultBaseUrl}
                      className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                      style={{ background: "var(--n2c-surface)", borderColor: "var(--n2c-border)" }}
                    />
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Active Local CLI Panel */}
        {activeCliInfo && (() => {
          const det =
            activeCliInfo.id === "gemini_cli"
              ? clis.gemini
              : activeCliInfo.id === "codex_cli"
                ? clis.codex
                : activeCliInfo.id === "claude_cli"
                  ? clis.claude
                  : clis.kimi;
          const cmdKey = `${activeCliInfo.id.replace("_cli", "")}_cli_command` as keyof AppSettings;
          const modelKey = `${activeCliInfo.id.replace("_cli", "")}_cli_model` as keyof AppSettings;
          const rawCmd = String(form[cmdKey] || activeCliInfo.bin);
          const displayPath = rawCmd === activeCliInfo.bin ? det.path || "" : rawCmd;
          const models = activeCliInfo.id === "gemini_cli" ? lists.gemini_cli || [] : [];

          return (
            <div className="p-4 rounded-xl n2c-soft space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-teal-700" />
                  <span className="font-bold text-sm">
                    {activeCliInfo.id === "gemini_cli" ? googleName : activeCliInfo.name}（本地）
                  </span>
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded-full ${
                      det.installed
                        ? "bg-emerald-500/15 text-emerald-600"
                        : "bg-slate-500/15 text-slate-500"
                    }`}
                  >
                    {det.installed ? "本机已就绪" : "未检测到"}
                  </span>
                </div>
                {connection(activeCliInfo.id)}
              </div>

              <p className="text-xs [overflow-wrap:anywhere]" style={{ color: "var(--n2c-text-muted)" }}>
                {det.installed
                  ? `已自动检测到路径：${det.path}`
                  : `未检测到本机程序（参考安装：${activeCliInfo.installHint}）`}
                {notices[activeCliInfo.id] ? ` · ${notices[activeCliInfo.id]}` : ""}
                <button
                  type="button"
                  onClick={handleRescanCLIs}
                  disabled={rescanning}
                  className="ml-2 underline font-semibold cursor-pointer"
                  style={{ color: "var(--n2c-primary)" }}
                >
                  {rescanning ? "扫描中…" : "重新扫描本机"}
                </button>
              </p>

              <div className="provider-fields text-xs">
                <div className="space-y-3 mt-3">
                  <div>
                    <label className="block mb-1">程序路径</label>
                    <input
                      type="text"
                      value={displayPath}
                      placeholder="自动检测，未找到时可输入完整路径"
                      onChange={(e) => setForm({ ...form, [cmdKey]: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none"
                      style={{ background: "var(--n2c-surface)", borderColor: "var(--n2c-border)" }}
                    />
                  </div>
                  <div>
                    <label className="block mb-1">指定模型（可留空跟随默认）</label>
                    {activeCliInfo.id === "gemini_cli" && isAgy && models.length > 0 ? (
                      <CustomSelect
                        ariaLabel="本地模型选择"
                        value={String(form[modelKey] || "")}
                        onChange={(val) => setForm({ ...form, [modelKey]: val })}
                        options={[
                          { value: "", label: "跟随本地默认模型" },
                          ...models.map((m) => ({ value: m.id, label: m.name })),
                        ]}
                      />
                    ) : (
                      <input
                        className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                        style={{ background: "var(--n2c-surface)", borderColor: "var(--n2c-border)" }}
                        value={String(form[modelKey] || "")}
                        placeholder="留空使用本机默认模型"
                        onChange={(e) => setForm({ ...form, [modelKey]: e.target.value })}
                      />
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
        </div></div>
      </section>

      {/* 5. System Info & Local Cache Management */}
      <section className="journal-paper n2c-card rounded-2xl p-5 sm:p-6 space-y-4">
        <DoodleSticker kind="system" />
        <div
          className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b"
          style={{ borderColor: "var(--n2c-border)" }}
        >
          <div className="flex items-center gap-2">
            <h2 className="journal-heading"><i className="journal-tape">5</i>系统信息与缓存管理</h2>
          </div>
          <span className="text-xs" style={{ color: "var(--n2c-text-muted)" }}>
            各项缓存与数据均可独立安全清理
          </span>
        </div>

        <SystemUpdate />
        <Backups/>
        {/* Version & Developer Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl n2c-soft text-xs">
          <div>
            <div style={{ color: "var(--n2c-text-muted)" }}>当前版本</div>
            <div className="font-bold text-sm mt-0.5" style={{ color: "var(--n2c-text)" }}>
              {cacheInfo?.appName || "时文工坊 (News2Class)"} v{cacheInfo?.version || "1.0.0"}
            </div>
          </div>
          <div>
            <div style={{ color: "var(--n2c-text-muted)" }}>开发与维护</div>
            <div className="font-bold text-sm mt-0.5" style={{ color: "var(--n2c-text)" }}>
              <a
                href="https://lzcy.com"
                target="_blank"
                rel="noopener noreferrer"
                className="hover:underline"
                style={{ color: "var(--n2c-primary)" }}
              >
                {cacheInfo?.developer || "乐在橙研（lzcy.com）"}
              </a>
            </div>
          </div>
          <div>
            <div style={{ color: "var(--n2c-text-muted)" }}>媒体缓存 + 数据库总占用</div>
            <div className="font-bold text-sm mt-0.5 flex items-center gap-1.5" style={{ color: "var(--n2c-primary)" }}>
              <HardDrive className="w-4 h-4" />
              {cacheInfo ? formatBytes(cacheInfo.totalCacheBytes + cacheInfo.databaseBytes) : "统计中…"}
            </div>
          </div>
        </div>

        {/* Cache and data */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Card 1: Audio Cache */}
          <div
            className="p-4 rounded-xl border flex flex-col justify-between gap-3"
            style={{ background: "var(--n2c-surface)", borderColor: "var(--n2c-border)" }}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs sm:text-sm font-bold flex items-center gap-1.5">
                  <Volume2 className="w-4 h-4 text-teal-700" />
                  语音朗读缓存
                </span>
                <span className="text-xs font-semibold" style={{ color: "var(--n2c-primary)" }}>
                  {cacheInfo ? `${cacheInfo.audio.items} 条 · ${formatBytes(cacheInfo.audio.bytes)}` : "—"}
                </span>
              </div>
              <p className="text-xs mt-1.5 leading-relaxed" style={{ color: "var(--n2c-text-muted)" }}>
                朗读生成的音频默认永久缓存在本地，二次播放秒开且断网可用；清理后重新朗读会自动生成。
              </p>
            </div>
            <button
              type="button"
              disabled={!!clearingCache || !cacheInfo?.audio.bytes}
              onClick={() => openClearDialog("audio")}
              className="journal-btn w-full py-2 rounded-lg border text-xs font-semibold cursor-pointer disabled:opacity-45 hover:bg-black/5 transition"
              style={{ borderColor: "var(--n2c-border)", color: "var(--n2c-text)" }}
            >
              清理语音缓存
            </button>
          </div>

          {/* Card 2: Image Cache */}
          <div
            className="p-4 rounded-xl border flex flex-col justify-between gap-3"
            style={{ background: "var(--n2c-surface)", borderColor: "var(--n2c-border)" }}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs sm:text-sm font-bold flex items-center gap-1.5">
                  <ImageDown className="w-4 h-4 text-amber-700" />
                  本地图片缓存
                </span>
                <span className="text-xs font-semibold" style={{ color: "var(--n2c-primary)" }}>
                  {cacheInfo ? `${cacheInfo.images.items} 张 · ${formatBytes(cacheInfo.images.bytes)}` : "—"}
                </span>
              </div>
              <p className="text-xs mt-1.5 leading-relaxed" style={{ color: "var(--n2c-text-muted)" }}>
                开启离线配图缓存后下载的本地图片文件；清理后不会影响文章文字与试卷内容。
              </p>
            </div>
            <button
              type="button"
              disabled={!!clearingCache || !cacheInfo?.images.bytes}
              onClick={() => openClearDialog("images")}
              className="journal-btn w-full py-2 rounded-lg border text-xs font-semibold cursor-pointer disabled:opacity-45 hover:bg-black/5 transition"
              style={{ borderColor: "var(--n2c-border)", color: "var(--n2c-text)" }}
            >
              清理图片缓存
            </button>
          </div>

          {/* Card 3: Local Articles Cache */}
          <div
            className="p-4 rounded-xl border flex flex-col justify-between gap-3"
            style={{ background: "var(--n2c-surface)", borderColor: "#edd9cf" }}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs sm:text-sm font-bold flex items-center gap-1.5">
                  <Newspaper className="w-4 h-4 text-rose-600" />
                  本地文章缓存
                </span>
                <span className="text-xs font-semibold" style={{ color: "var(--candy-peach-ink)" }}>
                  {cacheInfo ? `${cacheInfo.articlesCount} 篇原始外刊` : "—"}
                </span>
              </div>
              <p className="text-xs mt-1.5 leading-relaxed" style={{ color: "var(--n2c-text-muted)" }}>
                清空文章库中已抓取的新闻原文、词云与精读笔记。已保存的改编文章和试卷库会完整保留，且支持重新拉取原文。
              </p>
            </div>
            <button
              type="button"
              disabled={!!clearingCache || !cacheInfo?.articlesCount}
              onClick={() => openClearDialog("articles")}
              className="journal-btn w-full py-2 rounded-lg border text-xs font-semibold cursor-pointer disabled:opacity-45 transition"
              style={{ borderColor: "#e8bfb3", background: "#fff6f3", color: "#a63617" }}
            >
              清空本地文章缓存
            </button>
          </div>

          {/* Card 4: Local Papers Library */}
          <div
            className="p-4 rounded-xl border flex flex-col justify-between gap-3"
            style={{ background: "var(--n2c-surface)", borderColor: "#edd9cf" }}
          >
            <div>
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                <span className="text-xs sm:text-sm font-bold flex items-center gap-1.5 whitespace-nowrap">
                  <Database className="w-4 h-4 text-rose-600 shrink-0" />
                  备课与试卷库
                </span>
                <span className="text-xs font-semibold whitespace-nowrap" style={{ color: "var(--candy-peach-ink)" }}>
                  {cacheInfo ? `${cacheInfo.adaptedCount} 篇 · ${cacheInfo.paperVersionsCount} 卷` : "—"}
                </span>
              </div>
              <p className="text-xs mt-1.5 leading-relaxed" style={{ color: "var(--n2c-text-muted)" }}>
                清空「我的备课」中的全部改编分级文章与所有历史试卷记录。此操作不可撤销，需输入确认口令。
              </p>
            </div>
            <button
              type="button"
              disabled={!!clearingCache || (!cacheInfo?.adaptedCount && !cacheInfo?.paperVersionsCount)}
              onClick={() => openClearDialog("papers")}
              className="journal-btn w-full py-2 rounded-lg border text-xs font-semibold cursor-pointer disabled:opacity-45 transition"
              style={{ borderColor: "#e8bfb3", background: "#fff6f3", color: "#a63617" }}
            >
              清空备课与试卷库
            </button>
          </div>
        </div>

        {cacheNotice && (
          <div className="text-xs font-medium text-emerald-700 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            {cacheNotice}
          </div>
        )}
      </section>

      {/* Polished Tiered Confirmation Modal */}
      {confirmModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(35, 44, 41, 0.36)", backdropFilter: "blur(4px)" }}
          onClick={() => !clearingCache && setConfirmModal(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border p-6 space-y-4"
            style={{
              background: "var(--n2c-surface)",
              borderColor: "var(--n2c-border)",
              boxShadow: "0 20px 52px rgba(32, 42, 39, 0.18)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                style={{
                  background: confirmModal.requireText ? "var(--candy-peach)" : "var(--candy-mint)",
                  color: confirmModal.requireText ? "var(--candy-peach-ink)" : "var(--candy-mint-ink)",
                }}
              >
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold leading-snug" style={{ color: "var(--n2c-text)" }}>
                  {confirmModal.title}
                </h3>
                <p className="text-xs mt-1.5 leading-relaxed" style={{ color: "var(--n2c-text-muted)" }}>
                  {confirmModal.desc}
                </p>
              </div>
            </div>

            {confirmModal.requireText && (
              <input
                type="text"
                autoFocus
                value={confirmInput}
                onChange={(e) => setConfirmInput(e.target.value)}
                placeholder={`请输入「${confirmModal.requireText}」以确认清空`}
                className="confirm-input w-full px-3.5 py-2.5 rounded-xl border text-sm transition"
                style={{
                  background: "var(--n2c-surface-soft)",
                  borderColor: "var(--n2c-border-strong)",
                  color: "var(--n2c-text)",
                }}
              />
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={!!clearingCache}
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer hover:bg-black/5 transition"
                style={{ borderColor: "var(--n2c-border)", color: "var(--n2c-text-secondary)" }}
              >
                取消
              </button>
              <button
                type="button"
                disabled={
                  !!clearingCache ||
                  (!!confirmModal.requireText && confirmInput.trim() !== confirmModal.requireText)
                }
                onClick={executeClearCache}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer disabled:opacity-40 flex items-center gap-1.5 transition"
                style={{ background: confirmModal.requireText ? "#c94c31" : "var(--n2c-primary)" }}
              >
                {clearingCache && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {confirmModal.requireText ? "确认永久清空" : "确认清理"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
