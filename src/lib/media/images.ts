import {withStop} from "../tasks/control";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const IMAGES_DIR = path.join(process.env.N2C_DATA_DIR || path.join(process.cwd(), "data"), "images");

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB safety limit
const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

function ensureImagesDir() {
  if (!fs.existsSync(IMAGES_DIR)) {
    fs.mkdirSync(IMAGES_DIR, { recursive: true });
  }
}

function findExisting(hash: string): string | null {
  if (!fs.existsSync(IMAGES_DIR)) return null;
  for (const ext of ["jpg", "png", "webp", "gif", "avif"]) {
    const file = `${hash}.${ext}`;
    if (fs.existsSync(path.join(IMAGES_DIR, file))) return file;
  }
  return null;
}

export async function cacheRemoteImage(url: string | null): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith("/api/media/images/")) return url;
  if (!/^https?:\/\//i.test(url)) return url;

  try {
    ensureImagesDir();
    const hash = createHash("sha256").update(url).digest("hex").slice(0, 24);
    const existing = findExisting(hash);
    if (existing) return `/api/media/images/${existing}`;

    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; News2Class/1.0)",
        Accept: "image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8",
      },
      redirect: "follow",
      signal: withStop(AbortSignal.timeout(8_000)),
    });
    if (!res.ok) return url;

    const ct = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const ext = MIME_TO_EXT[ct];
    if (!ext) return url;

    const declaredLen = Number(res.headers.get("content-length") || 0);
    if (declaredLen > MAX_IMAGE_BYTES) return url;

    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > MAX_IMAGE_BYTES) return url;

    const filename = `${hash}.${ext}`;
    fs.writeFileSync(path.join(IMAGES_DIR, filename), buf);
    return `/api/media/images/${filename}`;
  } catch {
    return url;
  }
}
