import { getDb } from "@/lib/db";
import {
  history,
  restore,
  exportData,
  version,
  createManualSnapshot,
  deleteBackup,
} from "@/lib/db/storage";
import { listAllTasks } from "@/lib/tasks/manager";
import path from "node:path";

const folder = process.env.N2C_DATA_DIR || path.join(process.cwd(), "data");
const MAX_BACKUP_BYTES = 64 * 1024 * 1024;

export function GET() {
  getDb();
  return Response.json({ folder, version, history: history(folder) });
}

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (
    req.headers.get("x-news2class") !== "backup" ||
    !origin ||
    new URL(origin).host !== req.headers.get("host")
  ) {
    return Response.json({ error: "请从本机系统设置操作" }, { status: 403 });
  }

  const action = new URL(req.url).searchParams.get("action") || "";
  try {
    const db = getDb();

    if (action === "export") {
      return new Response(new Uint8Array(exportData(db)), {
        headers: {
          "Content-Type": "application/octet-stream",
          "Cache-Control": "no-store",
        },
      });
    }

    if (action === "snapshot") {
      createManualSnapshot(db, folder);
      return Response.json({ ok: true, folder, version, history: history(folder) });
    }

    if (action === "delete") {
      const name = (await req.text()).trim();
      deleteBackup(folder, name);
      return Response.json({ ok: true, folder, version, history: history(folder) });
    }

    if (!["preview", "restore"].includes(action)) {
      return Response.json({ error: "不支持的备份操作" }, { status: 400 });
    }

    const declaredLength = Number(req.headers.get("content-length") || 0);
    if (declaredLength > MAX_BACKUP_BYTES) {
      return Response.json({ error: "请选择 64 MB 以内的备份文件" }, { status: 413 });
    }

    const isLocal = req.headers.get("x-source") === "local";
    const input = isLocal ? (await req.text()).trim() : Buffer.from(await req.arrayBuffer());
    const actualSize = typeof input === "string" ? Buffer.byteLength(input) : input.length;
    if (!actualSize || actualSize > MAX_BACKUP_BYTES) {
      return Response.json({ error: "备份文件为空或超过 64 MB 上限" }, { status: 413 });
    }

    if (action === "restore" && listAllTasks().some((t) => t.status === "running")) {
      return Response.json({ error: "请等待后台任务完成后再恢复" }, { status: 409 });
    }

    const summary = restore(db, folder, input, action === "restore");
    return Response.json({
      ...summary,
      ...(action === "restore" ? { history: history(folder) } : {}),
    });
  } catch (e) {
    console.error("备份操作失败", e instanceof Error ? e.message : "");
    return Response.json(
      {
        error:
          action === "export"
            ? "无法导出，请检查数据库及文件大小"
            : action === "snapshot"
              ? "创建本机备份失败，请检查磁盘空间与写入权限"
              : action === "delete"
                ? "删除备份失败，文件可能已不存在"
                : "恢复未完成，原资料已保留。请检查文件版本、完整性和磁盘空间。",
      },
      { status: 400 }
    );
  }
}
