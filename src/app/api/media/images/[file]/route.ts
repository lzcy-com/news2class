import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { IMAGES_DIR } from "@/lib/media/images";

const SAFE_NAME = /^[a-f0-9]{16,64}\.(jpg|jpeg|png|webp|gif|avif)$/i;
const EXT_TO_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
};

export async function GET(
  _req: Request,
  context: { params: Promise<{ file: string }> }
) {
  const { file } = await context.params;
  if (!SAFE_NAME.test(file)) {
    return NextResponse.json({ error: "Invalid image name" }, { status: 400 });
  }
  const fullPath = path.join(IMAGES_DIR, file);
  if (!fs.existsSync(fullPath)) {
    return NextResponse.json({ error: "Image not found" }, { status: 404 });
  }

  const ext = file.split(".").pop()?.toLowerCase() || "jpg";
  const buf = fs.readFileSync(fullPath);
  return new Response(buf, {
    headers: {
      "Content-Type": EXT_TO_MIME[ext] || "application/octet-stream",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
