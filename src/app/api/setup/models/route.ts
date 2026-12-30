import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { googleCLI } from "@/lib/ai";
import { buildProcessEnvWithProxy } from "@/lib/ai/proxy";
import { getRemotePreset } from "@/lib/ai/providers";
import { getSettings } from "@/lib/db";
import type { AIProviderId } from "@/lib/db/types";

export function GET() {
  return localModels(getSettings().gemini_cli_command);
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    provider?: AIProviderId;
    command?: string;
    key?: string;
    base?: string;
  };

  if (body.provider === "gemini_cli") {
    return localModels(body.command || "gemini");
  }

  const preset = body.provider ? getRemotePreset(body.provider) : undefined;
  const base = String(body.base || preset?.defaultBaseUrl || "").trim();
  const key = String(body.key || "").trim();
  if (!preset || !base) return Response.json([]);

  try {
    const url = new URL(base.replace(/\/+$/, "") + "/models");
    const isLocal = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !isLocal) return Response.json([]);
    if (!key && !isLocal) return Response.json([]);

    const headers: Record<string, string> = {};
    if (key) headers.Authorization = "Bearer " + key;

    const res = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(12000),
      redirect: "error",
      cache: "no-store",
    });
    if (!res.ok) return Response.json([]);
    const payload = (await res.json()) as { data?: Array<{ id?: string }> };
    const list = Array.isArray(payload.data) ? payload.data : [];
    return Response.json(
      list
        .filter((m): m is { id: string } => typeof m?.id === "string" && m.id.length > 0)
        .slice(0, 100)
        .map((m) => ({ id: m.id, name: m.id }))
    );
  } catch {
    return Response.json([]);
  }
}

async function localModels(command: string) {
  const cmdPath = await googleCLI(command);
  if (!cmdPath || !/(^|[\\/])agy(?:\.exe)?$/i.test(cmdPath)) return Response.json([]);
  try {
    const env = await buildProcessEnvWithProxy();
    const { stdout } = await promisify(execFile)(cmdPath, ["models"], {
      timeout: 20000,
      windowsHide: true,
      env,
    });
    return Response.json(
      stdout.split(/\r?\n/).flatMap((line) => {
        const [id, name] = line.split("\t");
        return name && /^[\w.:-]+$/.test(id) ? [{ id, name }] : [];
      })
    );
  } catch {
    return Response.json([]);
  }
}
