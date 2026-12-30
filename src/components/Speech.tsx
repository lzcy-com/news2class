"use client";

import { useEffect, useRef, useState } from "react";
import { Volume2, Square, Loader2, CheckCircle2, AlertTriangle } from "lucide-react";
import type { AppSettings } from "@/lib/db/types";
import { PITCH_OPTIONS, voices } from "@/lib/voices";
import { CustomSelect } from "./CustomSelect";
import { DoodleSticker } from "./DoodleStickers";

type Prefs = Partial<AppSettings>;

export interface WordTiming {
  text: string;
  offsetMs: number;
  durationMs: number;
}

export interface SpokenWordRange {
  paragraphIndex: number;
  start: number;
  end: number;
  text: string;
}

interface TimelineEntry {
  start: number;
  end: number;
  offsetMs: number;
  endMs: number;
  text: string;
}

function buildWordTimeline(paragraph: string, timings: WordTiming[]): TimelineEntry[] {
  const timeline: TimelineEntry[] = [];
  let cursor = 0;
  const normalize = (v: string) => v.toLowerCase().replace(/[‘’]/g, "'").replace(/[‐‑–—]/g, "-");
  const lower = normalize(paragraph);

  for (const t of timings) {
    const token = t.text.trim();
    if (!token) continue;
    const tokenLower = normalize(token);
    let length = token.length;
    // Search forward near cursor first
    let found = lower.indexOf(tokenLower, cursor);
    if (found === -1 || found - cursor > 60) {
      // Try stripping punctuation
      const stripped = tokenLower.replace(/^[^\w']+|[^\w']+$/g, "");
      if (stripped) {
        found = lower.indexOf(stripped, cursor);
        length = stripped.length;
      }
    }
    if (found !== -1 && found - cursor <= 80) {
      const end = found + length;
      timeline.push({
        start: found,
        end: Math.min(paragraph.length, end),
        offsetMs: t.offsetMs,
        endMs: t.offsetMs + Math.max(80, t.durationMs),
        text: paragraph.slice(found, Math.min(paragraph.length, end)),
      });
      cursor = end;
    }
  }
  return timeline;
}

const SILENT_WAV =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

function base64ToBlob(b64: string, mime = "audio/mpeg"): Blob {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export function useSpeech(settings: Prefs | null) {
  const [active, setActive] = useState("");
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState("");
  const [index, setIndex] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [wordRange, setWordRange] = useState<SpokenWordRange | null>(null);
  const [engine, setEngine] = useState<"edge" | "browser">("edge");

  const player = useRef<HTMLAudioElement | null>(null);
  const blobUrl = useRef<string>("");
  const job = useRef<AbortController | null>(null);
  const rafId = useRef<number>(0);

  const lang = settings?.speech_lang === "en-US" ? "en-US" : "en-GB";
  const choices = voices.filter((v) => v.accent === lang);
  const voice = choices.find((v) => v.id === settings?.speech_voice)?.id ?? choices[0].id;
  const rate = Number(settings?.speech_rate) || 1;
  const pitch = settings?.speech_pitch || "+0Hz";

  function ensurePlayer(): HTMLAudioElement {
    if (!player.current) {
      const el = new Audio();
      el.preload = "auto";
      player.current = el;
    }
    return player.current;
  }

  function stopTracking() {
    if (rafId.current) {
      cancelAnimationFrame(rafId.current);
      rafId.current = 0;
    }
  }

  function release() {
    stopTracking();
    job.current?.abort();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    const audio = player.current;
    if (audio) {
      audio.onplaying = audio.onended = audio.onerror = null;
      audio.pause();
    }
    if (blobUrl.current) {
      URL.revokeObjectURL(blobUrl.current);
      blobUrl.current = "";
    }
  }

  useEffect(() => release, []);

  function stop() {
    release();
    setPaused(false);
    setActive("");
    setIndex(-1);
    setLoading(false);
    setWordRange(null);
  }

  function playWithBrowserFallback(
    paragraphs: string[],
    signal: AbortSignal,
    startIndex = 0
  ) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      stop();
      setError("当前浏览器不支持本地语音朗读，请检查网络后重试。");
      return;
    }

    setEngine("browser");
    setLoading(false);
    const synth = window.speechSynthesis;
    synth.cancel();

    const speakIdx = (i: number) => {
      if (signal.aborted || i >= paragraphs.length) {
        if (!signal.aborted) stop();
        return;
      }
      const text = paragraphs[i];
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = lang;
      utter.rate = rate;
      setIndex(i);
      setWordRange(null);

      utter.onboundary = (ev) => {
        if (signal.aborted || ev.name !== "word") return;
        const start = ev.charIndex;
        const rest = text.slice(start);
        const match = rest.match(/^[A-Za-z0-9''-]+/);
        const len = ev.charLength || match?.[0]?.length || 1;
        setWordRange({
          paragraphIndex: i,
          start,
          end: Math.min(text.length, start + len),
          text: text.slice(start, Math.min(text.length, start + len)),
        });
      };

      utter.onend = () => speakIdx(i + 1);
      utter.onerror = () => {
        if (!signal.aborted) stop();
      };
      synth.speak(utter);
    };

    speakIdx(startIndex);
  }

  async function play(key: string, paragraphs: string[]) {
    const wasSame = active === key;
    stop();
    setError("");
    if (wasSame) return;

    const controller = new AbortController();
    job.current = controller;
    const { signal } = controller;

    // Unlock reusable HTMLAudioElement synchronously inside the user click gesture (critical for Safari!)
    const audio = ensurePlayer();
    audio.src = SILENT_WAV;
    audio.play().catch(() => {});

    setActive(key);
    setEngine("edge");

    const fetchClip = async (i: number) => {
      const response = await fetch("/api/speech", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: paragraphs[i], voice, rate, pitch, format: "json" }),
        signal,
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({ error: "Edge TTS 不可用" }));
        throw new Error(err.error || "Edge TTS 不可用");
      }
      const data = (await response.json()) as {
        audioBase64: string;
        timings: WordTiming[];
      };
      return {
        blob: base64ToBlob(data.audioBase64),
        timings: data.timings || [],
      };
    };

    const next = async (
      i: number,
      prefetched?: Promise<{ blob: Blob; timings: WordTiming[] } | null>
    ) => {
      if (signal.aborted) return;
      if (i >= paragraphs.length) {
        stop();
        return;
      }
      setLoading(true);
      setIndex(i);
      setWordRange(null);

      try {
        const clip = (await prefetched) ?? (await fetchClip(i));
        if (signal.aborted) return;

        if (blobUrl.current) URL.revokeObjectURL(blobUrl.current);
        const nextUrl = URL.createObjectURL(clip.blob);
        blobUrl.current = nextUrl;
        audio.src = nextUrl;
        audio.load();

        const timeline = buildWordTimeline(paragraphs[i], clip.timings);
        const preload =
          i + 1 < paragraphs.length ? fetchClip(i + 1).catch(() => null) : undefined;

        const trackWord = () => {
          if (signal.aborted || !player.current) return;
          const nowMs = player.current.currentTime * 1000;
          let found: TimelineEntry | null = null;
          for (let k = timeline.length - 1; k >= 0; k--) {
            if (nowMs >= timeline[k].offsetMs - 25) {
              found = timeline[k];
              break;
            }
          }
          if (found) {
            setWordRange((prev) =>
              prev && prev.paragraphIndex === i && prev.start === found!.start
                ? prev
                : {
                    paragraphIndex: i,
                    start: found!.start,
                    end: found!.end,
                    text: found!.text,
                  }
            );
          }
          if (!player.current.paused && !player.current.ended) {
            rafId.current = requestAnimationFrame(trackWord);
          }
        };

        // A paused player stops the animation loop. Restart it on every resume.
        audio.onplaying = () => {
          stopTracking();
          if (timeline.length && !signal.aborted) trackWord();
        };
        audio.onended = () => {
          stopTracking();
          void next(i + 1, preload);
        };
        audio.onerror = () => {
          stopTracking();
          if (!signal.aborted) {
            playWithBrowserFallback(paragraphs, signal, i);
          }
        };

        try {
          await audio.play();
        } catch (playErr) {
          if (signal.aborted) return;
          stop();
          const name = playErr instanceof Error ? playErr.name : "";
          setError(
            name === "NotAllowedError"
              ? "Safari 拦截了自动播放，请在 Safari「网站设置 → 自动播放」中允许本页播放声音后重试。"
              : "音频播放失败，请重新点击朗读。"
          );
          return;
        }
        if (!signal.aborted) {
          setIndex(i);
          setLoading(false);

        }
      } catch {
        if (signal.aborted) return;
        // Network / Edge TTS synthesis failed -> fallback to browser native speech
        playWithBrowserFallback(paragraphs, signal, i);
      }
    };

    await next(0);
  }

  function toggle() {
    if (engine === "browser" && typeof window !== "undefined" && "speechSynthesis" in window) {
      if (paused) window.speechSynthesis.resume();
      else window.speechSynthesis.pause();
      setPaused(!paused);
      return;
    }
    const audio = player.current;
    if (!audio || loading) return;
    if (paused) {
      audio.play().catch(() => {
        stop();
        setError("无法继续播放，请重新点击朗读。");
      });
    } else {
      audio.pause();
    }
    setPaused(!paused);
  }

  async function downloadMp3(filename: string, text: string) {
    setError("");
    try {
      const res = await fetch("/api/speech", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: text.slice(0, 5800), voice, rate, pitch, format: "mp3" }),
      });
      if (!res.ok) throw new Error("当前无法下载 MP3，请检查网络连接");
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${filename.replace(/[\\/:*?"<>|]+/g, "_")}.mp3`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "音频下载失败");
    }
  }

  return {
    active,
    paused,
    toggle,
    stop,
    play,
    downloadMp3,
    error,
    index,
    wordRange,
    engine,
    choices,
    lang,
    voice,
    loading,
  };
}

export function SpeechSettings({
  form,
  change,
}: {
  form: Prefs;
  change: (v: Prefs) => void;
}) {
  const voice = useSpeech(form);
  const [checking, setChecking] = useState(true);
  const [edgeStatus, setEdgeStatus] = useState<{
    edgeAvailable: boolean;
    latencyMs: number;
    reason?: string;
  } | null>(null);

  function update(patch: Prefs) {
    voice.stop();
    change({ ...form, ...patch });
  }

  async function checkEdgeHealth(force = false) {
    setChecking(true);
    try {
      const res = await fetch(`/api/speech${force ? "?force=1" : ""}`, {
        cache: "no-store",
      });
      const data = await res.json();
      setEdgeStatus(data);
    } catch {
      setEdgeStatus({
        edgeAvailable: false,
        latencyMs: 0,
        reason: "本地服务未响应",
      });
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    void checkEdgeHealth(false);
  }, []);

  const activeEngineLabel = voice.active
    ? voice.engine === "edge"
      ? "微软 Edge 神经网络语音（在线）"
      : "浏览器本地语音（兜底）"
    : edgeStatus?.edgeAvailable
      ? "微软 Edge 神经网络语音（在线）"
      : "浏览器本地语音（自动兜底）";

  const currentVoiceName =
    voice.choices.find((v) => v.id === voice.voice)?.name || voice.voice;

  return (
    <section className="journal-paper n2c-card rounded-2xl p-5 sm:p-6 space-y-4">
      <DoodleSticker kind="speech" />
      <div
        className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b"
        style={{ borderColor: "var(--n2c-border)" }}
      >
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="journal-heading"><i className="journal-tape">2</i>英语朗读设置</h2>
        <button
          type="button"
          className="journal-btn voice-sample px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition"
          style={{
            background: "var(--n2c-primary-soft)",
            color: "var(--n2c-primary)",
          }}
          onClick={() =>
            voice.play("sample", [
              "Good morning, class. Today we will read a fascinating story from world news.",
            ])
          }
        >
          {voice.active ? (
            voice.loading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>合成中…</span>
              </>
            ) : (
              <>
                <Square className="w-3.5 h-3.5" />
                <span>停止试听</span>
              </>
            )
          ) : (
            <>
              <Volume2 className="w-3.5 h-3.5" />
              <span>试听当前声音</span>
            </>
          )}
        </button>
        </div>
      </div>
      <div className="settings-split voice-settings">
      <div className="voice-picks">
        <div>
          <label className="block text-xs font-semibold mb-1.5">口音偏好</label>
          <CustomSelect
            ariaLabel="口音偏好"
            value={voice.lang}
            onChange={(val) => update({ speech_lang: val, speech_voice: "" })}
            options={[
              { value: "en-GB", label: "英式英语（中考 / 高考主力推荐）" },
              { value: "en-US", label: "美式英语（含自然多语种音色）" },
            ]}
          />
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1.5">朗读主播</label>
          <CustomSelect
            ariaLabel="朗读主播"
            value={voice.voice}
            onChange={(val) => update({ speech_voice: val })}
            options={voice.choices.map((v) => ({ value: v.id, label: v.name }))}
          />
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1.5">语调微调</label>
          <CustomSelect
            ariaLabel="语调微调"
            value={form.speech_pitch || "+0Hz"}
            onChange={(val) => update({ speech_pitch: val })}
            options={PITCH_OPTIONS}
          />
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1.5">默认语速</label>
          <CustomSelect
            ariaLabel="默认语速"
            value={String(form.speech_rate || "1")}
            onChange={(val) => update({ speech_rate: val })}
            options={[
              { value: "0.75", label: "0.75 倍速（小学/慢速精听）" },
              { value: "0.9", label: "0.9 倍速（初中适中）" },
              { value: "1", label: "1.0 倍速（标准语速）" },
              { value: "1.1", label: "1.1 倍速（高中流利）" },
              { value: "1.25", label: "1.25 倍速（高考冲刺）" },
            ]}
          />
        </div>
      </div>

        <div className="voice-status" role="status">
          <div><b>朗读引擎</b><span>{activeEngineLabel}</span></div>
          <div><b>当前声音</b><span>{currentVoiceName}</span></div>
          <div><b>微软语音服务</b><span data-state={checking?"checking":edgeStatus?.edgeAvailable?"online":"offline"}>
            {checking?<><Loader2 size={15} className="animate-spin"/>检测中…</>:edgeStatus?.edgeAvailable?
              <><CheckCircle2 size={15}/>已连接{edgeStatus.latencyMs>0?" · "+edgeStatus.latencyMs+" ms":""}</>:<><AlertTriangle size={15}/>暂时无法连接</>}
          </span></div>

        </div>
      </div>
      <p className="voice-tip">{voice.lang==="en-GB"?"英式朗读推荐 Hollie / Oliver，听力模拟可选 Sonia / Ryan。":"美式朗读推荐 Emma / Andrew。"}语调可试试 +4Hz。</p>
      {voice.error && (
        <p role="alert" className="text-xs font-medium text-rose-600">
          {voice.error}
        </p>
      )}
    </section>
  );
}
