import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import pkg from "../../../../../package.json";

const DATA_DIR = process.env.N2C_DATA_DIR || path.join(process.cwd(), "data");
const AUDIO_DIR = path.join(DATA_DIR, "audio");
const IMAGES_DIR = path.join(DATA_DIR, "images");

function scanDir(dir: string, countFilter?: (name: string) => boolean) {
  if (!fs.existsSync(dir)) return { items: 0, files: 0, bytes: 0 };
  let items = 0;
  let files = 0;
  let bytes = 0;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    try {
      const st = fs.statSync(full);
      if (!st.isFile()) continue;
      files++;
      bytes += st.size;
      if (!countFilter || countFilter(name)) items++;
    } catch {
      // skip unreadable file
    }
  }
  return { items, files, bytes };
}

function getDatabaseBytes() {
  let bytes = 0;
  for (const name of ["news2class.db", "news2class.db-wal", "news2class.db-shm"]) {
    const full = path.join(DATA_DIR, name);
    try {
      if (fs.existsSync(full)) bytes += fs.statSync(full).size;
    } catch {
      // ignore
    }
  }
  return bytes;
}

function clearDir(dir: string) {
  if (!fs.existsSync(dir)) return 0;
  let freed = 0;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    try {
      const st = fs.statSync(full);
      if (st.isFile()) {
        fs.unlinkSync(full);
        freed += st.size;
      }
    } catch {
      // ignore
    }
  }
  return freed;
}

function buildPayload() {
  const db = getDb();
  const audio = scanDir(AUDIO_DIR, (n) => n.endsWith(".mp3"));
  const images = scanDir(IMAGES_DIR);
  const databaseBytes = getDatabaseBytes();
  const articlesCount = (db.prepare("SELECT COUNT(*) as c FROM raw_articles").get() as { c: number }).c;
  const adaptedCount = (db.prepare("SELECT COUNT(*) as c FROM adapted_articles").get() as { c: number }).c;
  const paperVersionsCount = (db.prepare("SELECT COUNT(*) as c FROM paper_versions").get() as { c: number }).c;

  return {
    appName: "时文工坊 (News2Class)",
    version: pkg.version || "1.0.0",
    developer: "乐在橙研（lzcy.com）",
    audio,
    images,
    articlesCount,
    adaptedCount,
    paperVersionsCount,
    databaseBytes,
    totalCacheBytes: audio.bytes + images.bytes,
  };
}

export async function GET() {
  return NextResponse.json(buildPayload());
}

export async function DELETE(req: Request) {
  const target = new URL(req.url).searchParams.get("target") || "";
  const db = getDb();
  let freedBytes = 0;
  let deletedCount = 0;

  if (target === "audio") {
    freedBytes = clearDir(AUDIO_DIR);
  } else if (target === "images") {
    freedBytes = clearDir(IMAGES_DIR);
  } else if (target === "articles") {
    // Deletes raw_articles (cascades article_keywords & reading_notes).
    // adapted_articles.raw_article_id becomes NULL via ON DELETE SET NULL — papers stay 100% intact!
    const before = getDatabaseBytes();
    const res = db.prepare("DELETE FROM raw_articles").run();
    deletedCount = Number(res.changes || 0);
    db.exec("VACUUM;");
    freedBytes = Math.max(0, before - getDatabaseBytes());
  } else if (target === "papers") {
    // Deletes adapted_articles (cascades paper_versions).
    const before = getDatabaseBytes();
    const res = db.prepare("DELETE FROM adapted_articles").run();
    deletedCount = Number(res.changes || 0);
    db.exec("VACUUM;");
    freedBytes = Math.max(0, before - getDatabaseBytes());
  } else {
    return NextResponse.json({ error: "未知清理目标" }, { status: 400 });
  }

  return NextResponse.json({
    ok: true,
    target,
    freedBytes,
    deletedCount,
    ...buildPayload(),
  });
}
