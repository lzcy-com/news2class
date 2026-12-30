import { NextResponse } from "next/server";
import { detectLocalCLIs } from "@/lib/ai";
import {
  getAllSources,
  getDashboardStats,
  getSettings,
  setSourcesEnabled,
  updateSettings,
} from "@/lib/db";
import type { AppSettings } from "@/lib/db/types";

export async function GET(req: Request) {
  try {
    const forceRescan = new URL(req.url).searchParams.get("rescan") === "1";
    const settings = getSettings();
    const sources = getAllSources();
    const stats = getDashboardStats();
    const clis = await detectLocalCLIs(
      settings.gemini_cli_command,
      settings.codex_cli_command,
      settings.claude_cli_command,
      settings.kimi_cli_command,
      forceRescan
    );

    return NextResponse.json({
      settings,
      sources,
      stats,
      clis,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load setup" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      settings?: Partial<AppSettings>;
      enabledSourceIds?: string[];
    };

    let updated = getSettings();
    if (body.settings) {
      updated = updateSettings(body.settings);
    }
    if (Array.isArray(body.enabledSourceIds)) {
      setSourcesEnabled(body.enabledSourceIds);
    }

    return NextResponse.json({
      ok: true,
      settings: updated,
      sources: getAllSources(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save setup" },
      { status: 500 }
    );
  }
}
