import { NextResponse } from "next/server";
import { updateSettings } from "@/lib/db";
import {
  canAutoRestart,
  getServiceStartedAt,
  getUpdateStatus,
  performHotUpdate,
  scheduleServerRestart,
} from "@/lib/updater";
import { validateGitBranch, validateGitMirror } from "@/lib/updater/git";

function verifyLocalRequest(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (req.headers.get("x-news2class") !== "update" || !origin) return false;
  try {
    return new URL(origin).host === req.headers.get("host");
  } catch {
    return false;
  }
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const fetchRemote = url.searchParams.get("fetch") === "1";
  const mirror = url.searchParams.get("mirror") ?? undefined;
  const branch = url.searchParams.get("branch") ?? undefined;

  try {
    const status = await getUpdateStatus({ fetchRemote, mirror, branch });
    return NextResponse.json({
      ...status,
      startedAt: getServiceStartedAt(),
      canRestart: canAutoRestart(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "检查更新失败" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  if (!verifyLocalRequest(req)) {
    return NextResponse.json({ error: "请从本机系统设置页面操作" }, { status: 403 });
  }

  let body: { action?: string; mirror?: string; branch?: string } = {};
  try {
    body = (await req.json()) as { action?: string; mirror?: string; branch?: string };
  } catch {
    return NextResponse.json({ error: "请求参数格式错误" }, { status: 400 });
  }

  const action = body.action || "";

  if (action === "save_source") {
    const mirror = String(body.mirror || "").trim();
    const branch = String(body.branch || "main").trim() || "main";
    if (!validateGitMirror(mirror)) {
      return NextResponse.json(
        { error: "加速镜像地址格式无效，请输入 http(s):// 开头的镜像前缀" },
        { status: 400 }
      );
    }
    if (!validateGitBranch(branch)) {
      return NextResponse.json({ error: "分支名称格式无效" }, { status: 400 });
    }
    updateSettings({ update_mirror: mirror, update_branch: branch });
    const status = await getUpdateStatus({ fetchRemote: false });
    return NextResponse.json({
      ok: true,
      ...status,
      startedAt: getServiceStartedAt(),
      canRestart: canAutoRestart(),
    });
  }

  if (action === "install") {
    try {
      const mirror = body.mirror !== undefined ? String(body.mirror).trim() : undefined;
      const branch = body.branch !== undefined ? String(body.branch).trim() || "main" : undefined;
      if (mirror !== undefined && !validateGitMirror(mirror)) {
        return NextResponse.json({ error: "加速镜像地址格式无效" }, { status: 400 });
      }
      if (branch !== undefined && !validateGitBranch(branch)) {
        return NextResponse.json({ error: "分支名称格式无效" }, { status: 400 });
      }
      if (mirror !== undefined || branch !== undefined) {
        updateSettings({
          ...(mirror !== undefined ? { update_mirror: mirror } : {}),
          ...(branch !== undefined ? { update_branch: branch } : {}),
        });
      }

      const result = await performHotUpdate({ mirror, branch });
      const restarting = scheduleServerRestart();
      return NextResponse.json({
        ...result,
        restarting,
        startedAt: getServiceStartedAt(),
      });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "在线更新失败" },
        { status: 500 }
      );
    }
  }

  if (action === "restart") {
    const restarting = scheduleServerRestart();
    return NextResponse.json({
      ok: true,
      restarting,
      startedAt: getServiceStartedAt(),
    });
  }

  return NextResponse.json({ error: "不支持的更新操作" }, { status: 400 });
}
