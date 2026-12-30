import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { z } from "zod";
import { voices } from "@/lib/voices";

export interface WordTiming {
  text: string;
  offsetMs: number;
  durationMs: number;
}

const inputSchema = z.object({
  text: z.string().trim().min(1).max(6000).refine((t) => !t.includes("\0")),
  voice: z.string().refine((id) => voices.some((v) => v.id === id)),
  rate: z.number().min(0.6).max(1.5),
  pitch: z.string().regex(/^[+-]?\d{1,2}(Hz|%)$/).optional().default("+0Hz"),
  format: z.enum(["json", "mp3"]).optional().default("json"),
});

const AUDIO_DIR = path.join(process.env.N2C_DATA_DIR || path.join(process.cwd(), "data"), "audio");
const pending = new Map<string, Promise<{ audio: Buffer; timings: WordTiming[] }>>();

// Cache Edge TTS health check for 30s so settings page loads instantaneously
let healthCache: {
  at: number;
  ok: boolean;
  latencyMs: number;
  reason?: string;
} | null = null;

function ensureAudioDir() {
  if (!fs.existsSync(AUDIO_DIR)) {
    fs.mkdirSync(AUDIO_DIR, { recursive: true });
  }
}

/**
 * Clean article text before passing to Edge TTS SSML:
 * - Strip DOI / raw URLs so multilingual voices don't switch language mid-sentence
 * - Replace XML-breaking characters (&, <, >) so Edge TTS SSML never fails and falls back to browser voice
 */
function sanitizeForEnglishTTS(raw: string): string {
  return (
    raw
      .replace(/\bDOI:\s*[0-9A-Za-z./_-]+/gi, "")
      .replace(/\bhttps?:\/\/\S+/gi, "")
      .replace(/\barXiv\b/gi, "archive")
      .replace(/&/g, " and ")
      .replace(/[<>]/g, " ")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
      .replace(/\s{2,}/g, " ")
      .trim() || raw.replace(/[&<>]/g, " ")
  );
}

async function synthesizeWithNodeEdgeTTS(
  params: { text: string; voice: string; rate: number; pitch?: string },
  timeoutMs = 15_000
): Promise<{ audio: Buffer; timings: WordTiming[] }> {
  const tts = new MsEdgeTTS({
    connectionTimeoutMs: Math.min(8_000, timeoutMs),
    synthesisTimeoutMs: timeoutMs,
  });

  try {
    await tts.setMetadata(
      params.voice,
      OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3,
      { wordBoundaryEnabled: true }
    );

    const percent = Math.round((params.rate - 1) * 100);
    const rateStr = `${percent >= 0 ? "+" : ""}${percent}%`;
    const pitchStr = params.pitch && params.pitch !== "+0Hz" && params.pitch !== "0Hz" ? params.pitch : undefined;

    const cleanText = sanitizeForEnglishTTS(params.text);
    const { audioStream, metadataStream } = tts.toStream(cleanText, {
      rate: rateStr,
      ...(pitchStr ? { pitch: pitchStr } : {}),
    });

    const audioChunks: Buffer[] = [];
    const timings: WordTiming[] = [];

    if (metadataStream) {
      metadataStream.on("data", (raw: Buffer | string) => {
        try {
          const parsed = JSON.parse(raw.toString()) as {
            Metadata?: Array<{
              Type?: string;
              Data?: {
                Offset?: number;
                Duration?: number;
                text?: { Text?: string };
              };
            }>;
          };
          for (const item of parsed.Metadata || []) {
            if (item.Type === "WordBoundary" && item.Data?.text?.Text) {
              timings.push({
                text: item.Data.text.Text,
                offsetMs: Math.round((item.Data.Offset || 0) / 10_000),
                durationMs: Math.round((item.Data.Duration || 0) / 10_000),
              });
            }
          }
        } catch {
          // ignore malformed chunks
        }
      });
      metadataStream.on("error", () => {});
    }

    // Only await audioStream end (with explicit timeout) — never deadlock waiting for metadataStream 'end'
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error("微软语音合成超时"));
      }, timeoutMs);
      audioStream.on("data", (chunk: Buffer) => audioChunks.push(Buffer.from(chunk)));
      audioStream.on("end", () => {
        clearTimeout(timer);
        resolve();
      });
      audioStream.on("error", (err: Error) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    const audio = Buffer.concat(audioChunks);
    if (audio.length < 128) {
      throw new Error("语音服务返回了空音频");
    }
    return { audio, timings };
  } finally {
    try {
      tts.close();
    } catch {
      // ignore
    }
  }
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const force = searchParams.get("force") === "1";

  if (!force && healthCache && Date.now() - healthCache.at < 30_000) {
    return Response.json({
      edgeAvailable: healthCache.ok,
      latencyMs: healthCache.latencyMs,
      reason: healthCache.reason,
    });
  }

  const started = Date.now();
  try {
    await synthesizeWithNodeEdgeTTS(
      { text: "Hi.", voice: "en-GB-SoniaNeural", rate: 1 },
      7_000
    );
    healthCache = {
      at: Date.now(),
      ok: true,
      latencyMs: Date.now() - started,
    };
  } catch (e) {
    healthCache = {
      at: Date.now(),
      ok: false,
      latencyMs: Date.now() - started,
      reason: e instanceof Error ? e.message : "无法连接到微软语音服务",
    };
  }

  return Response.json({
    edgeAvailable: healthCache.ok,
    latencyMs: healthCache.latencyMs,
    reason: healthCache.reason,
  });
}

export async function POST(req: Request) {
  const parsed = inputSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "请检查朗读内容、音色和语速设置" }, { status: 400 });
  }

  const { text, voice, rate, pitch, format } = parsed.data;
  const key = createHash("sha256")
    .update(JSON.stringify({ text, voice, rate, pitch }))
    .digest("hex");

  ensureAudioDir();
  const mp3Path = path.join(AUDIO_DIR, `${key}.mp3`);
  const metaPath = path.join(AUDIO_DIR, `${key}.json`);

  try {
    let result: { audio: Buffer; timings: WordTiming[] };

    if (fs.existsSync(mp3Path) && fs.existsSync(metaPath)) {
      result = {
        audio: fs.readFileSync(mp3Path),
        timings: JSON.parse(fs.readFileSync(metaPath, "utf8")) as WordTiming[],
      };
    } else {
      let job = pending.get(key);
      if (!job) {
        job = synthesizeWithNodeEdgeTTS({ text, voice, rate, pitch }, 20_000)
          .then((res) => {
            try {
              fs.writeFileSync(mp3Path, res.audio);
              fs.writeFileSync(metaPath, JSON.stringify(res.timings));
            } catch {
              // ignore disk cache write failure
            }
            return res;
          })
          .finally(() => pending.delete(key));
        pending.set(key, job);
      }
      result = await job;
    }

    if (format === "mp3") {
      return new Response(new Uint8Array(result.audio), {
        headers: {
          "Content-Type": "audio/mpeg",
          "Cache-Control": "private, max-age=86400",
        },
      });
    }

    return Response.json({
      audioBase64: result.audio.toString("base64"),
      timings: result.timings,
    });
  } catch (e) {
    return Response.json(
      {
        error:
          e instanceof Error
            ? `微软在线语音暂时不可用（${e.message}），已自动切换浏览器本地朗读。`
            : "微软在线语音暂时不可用，已自动切换浏览器本地朗读。",
      },
      { status: 502 }
    );
  }
}
