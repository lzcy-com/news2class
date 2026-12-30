import { NextResponse } from "next/server";
import { testAIConnection } from "@/lib/ai";
import type { AIProviderId, AppSettings } from "@/lib/db/types";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      provider: AIProviderId;
      overrideSettings?: Partial<AppSettings>;
    };

    const result = await testAIConnection(body.provider, body.overrideSettings);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        latencyMs: 0,
        message: err instanceof Error ? err.message : "Connection test failed",
      },
      { status: 500 }
    );
  }
}
