import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { getDb, getSettings } from "@/lib/db";
import { createUpgradeSnapshot } from "@/lib/db/storage";
import { listAllTasks } from "@/lib/tasks/manager";
import {
  OFFICIAL_GITHUB_URL,
  OFFICIAL_UPSTREAM_REPO,
  executeCommand,
  fetchVerifiedUpdate,
  getEffectiveUpstreamRepo,
  getFileSha256,
  readPackageVersion,
  validateGitBranch,
  validateGitMirror,
  validateGitRemote,
  type IncomingChange,
  type UpdateStatusResult,
} from "./git";

const ROOT_DIR = process.cwd();
const DATA_DIR = process.env.N2C_DATA_DIR || path.join(ROOT_DIR, "data");
const PENDING_FILE = path.join(DATA_DIR, "update_pending.json");
const LAUNCH_BUILD_DIR = ".next-launch";

interface PendingUpdateState {
  dependenciesPending: boolean;
  buildPending: boolean;
}

declare global {
  // eslint-disable-next-line no-var
  var __news2classStartedAt: number | undefined;
  // eslint-disable-next-line no-var
  var __news2classRestart: (() => void) | undefined;
  // eslint-disable-next-line no-var
  var __news2classUpdateInProgress: boolean | undefined;
}

if (!globalThis.__news2classStartedAt) {
  globalThis.__news2classStartedAt = Date.now();
}

export function getServiceStartedAt(): number {
  return globalThis.__news2classStartedAt || Date.now();
}

export function canAutoRestart(): boolean {
  return typeof globalThis.__news2classRestart === "function";
}

function readPendingUpdate(): PendingUpdateState | null {
  if (!fs.existsSync(PENDING_FILE)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(PENDING_FILE, "utf8")) as Partial<PendingUpdateState>;
    return {
      dependenciesPending: Boolean(parsed.dependenciesPending),
      buildPending: Boolean(parsed.buildPending),
    };
  } catch {
    return { dependenciesPending: true, buildPending: true };
  }
}

function writePendingUpdate(state: PendingUpdateState): void {
  fs.mkdirSync(path.dirname(PENDING_FILE), { recursive: true });
  const tmp = `${PENDING_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state), "utf8");
  fs.renameSync(tmp, PENDING_FILE);
}

function clearPendingUpdate(): void {
  if (fs.existsSync(PENDING_FILE)) {
    fs.unlinkSync(PENDING_FILE);
  }
}

function fingerprint(files: string[]): string {
  const hash = crypto
    .createHash("sha256")
    .update([process.platform, process.arch, process.versions.modules].join("/"));
  for (const file of files) {
    hash.update(file).update(fs.readFileSync(path.join(ROOT_DIR, file)));
  }
  return hash.digest("hex");
}

function collectBuildInputs(): string[] {
  const srcRoot = path.join(ROOT_DIR, "src");
  const sources: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        sources.push(path.relative(ROOT_DIR, full));
      }
    }
  };
  if (fs.existsSync(srcRoot)) walk(srcRoot);
  sources.sort();
  return [
    "package.json",
    "package-lock.json",
    "next.config.ts",
    "postcss.config.mjs",
    "tsconfig.json",
    "tsconfig.launch.json",
    ...sources,
  ].filter((f) => fs.existsSync(path.join(ROOT_DIR, f)));
}

export async function getUpdateStatus(options?: {
  fetchRemote?: boolean;
  mirror?: string;
  branch?: string;
}): Promise<UpdateStatusResult> {
  const settings = getSettings();
  const upstreamMirror = (options?.mirror ?? settings.update_mirror ?? "").trim();
  const upstreamBranch = (options?.branch ?? settings.update_branch ?? "main").trim() || "main";
  const effectiveRepo = getEffectiveUpstreamRepo(upstreamMirror);
  const version = readPackageVersion(ROOT_DIR);
  const hasGitDir = fs.existsSync(path.join(ROOT_DIR, ".git"));
  const pending = readPendingUpdate();

  const result: UpdateStatusResult = {
    version,
    officialRepo: OFFICIAL_UPSTREAM_REPO,
    officialUrl: OFFICIAL_GITHUB_URL,
    upstreamMirror,
    effectiveRepo,
    upstreamBranch,
    hasGitDir,
    localCommit: null,
    localShortCommit: null,
    localCommitMessage: null,
    localCommitDate: null,
    currentBranch: null,
    remoteOriginUrl: null,
    remoteCommit: null,
    remoteShortCommit: null,
    remoteCommitMessage: null,
    remoteVersion: null,
    remoteCommitDate: null,
    commitsBehind: 0,
    incomingCommits: [],
    incomingChanges: [],
    hasUpdate: false,
    dependenciesPending: Boolean(pending?.dependenciesPending),
    buildPending: Boolean(pending?.buildPending),
    updateInProgress: Boolean(globalThis.__news2classUpdateInProgress),
  };

  if (hasGitDir) {
    try {
      const { stdout } = await executeCommand(
        ROOT_DIR,
        "git",
        ["log", "-1", "--format=%H|%h|%s|%ci"],
        5000
      );
      const [fullHash, shortHash, subject, dateStr] = stdout.split("|");
      result.localCommit = fullHash || null;
      result.localShortCommit = shortHash || null;
      result.localCommitMessage = subject || null;
      result.localCommitDate = dateStr || null;
    } catch {
      // ignore if repo has no commits
    }

    try {
      const { stdout } = await executeCommand(
        ROOT_DIR,
        "git",
        ["rev-parse", "--abbrev-ref", "HEAD"],
        5000
      );
      result.currentBranch = stdout || null;
    } catch {
      // ignore
    }

    try {
      const { stdout } = await executeCommand(
        ROOT_DIR,
        "git",
        ["remote", "get-url", "origin"],
        5000
      );
      result.remoteOriginUrl = stdout || null;
    } catch {
      // ignore
    }
  }

  if (options?.fetchRemote) {
    if (!validateGitMirror(upstreamMirror)) {
      throw new Error(`无效的加速镜像地址：${upstreamMirror}`);
    }
    if (!validateGitRemote(effectiveRepo)) {
      throw new Error(`无效的更新源地址：${effectiveRepo}`);
    }
    if (!validateGitBranch(upstreamBranch)) {
      throw new Error(`无效的分支名称：${upstreamBranch}`);
    }

    await fetchVerifiedUpdate(ROOT_DIR, effectiveRepo, upstreamBranch, 30000);
    result.hasGitDir = true;

    const { stdout: remoteLog } = await executeCommand(
      ROOT_DIR,
      "git",
      ["log", "-1", "--format=%H|%h|%s|%ci", "FETCH_HEAD"],
      5000
    );
    const [rFull, rShort, rSubj, rDate] = remoteLog.split("|");
    result.remoteCommit = rFull || null;
    result.remoteShortCommit = rShort || null;
    result.remoteCommitMessage = rSubj || null;
    result.remoteCommitDate = rDate || null;

    try {
      const { stdout: pkgSource } = await executeCommand(
        ROOT_DIR,
        "git",
        ["show", "FETCH_HEAD:package.json"],
        5000
      );
      const parsed = JSON.parse(pkgSource) as { version?: string };
      result.remoteVersion = typeof parsed.version === "string" ? parsed.version : null;
    } catch {
      // ignore
    }

    if (result.remoteCommit) {
      if (!result.localCommit) {
        // Freshly initialized .git from a ZIP archive: treat remote as available update
        result.hasUpdate = true;
        result.commitsBehind = 1;
        if (result.remoteCommitMessage) {
          result.incomingChanges.push({
            hash: result.remoteCommit,
            title: result.remoteCommitMessage,
            body: "",
          });
          result.incomingCommits.push(
            `${result.remoteShortCommit || result.remoteCommit.slice(0, 7)} ${result.remoteCommitMessage}`
          );
        }
      } else {
        result.hasUpdate = result.localCommit !== result.remoteCommit;
        if (result.hasUpdate) {
          try {
            const { stdout: countOut } = await executeCommand(
              ROOT_DIR,
              "git",
              ["rev-list", "--count", "HEAD..FETCH_HEAD"],
              5000
            );
            result.commitsBehind = Number(countOut) || 0;

            const { stdout: incomingOut } = await executeCommand(
              ROOT_DIR,
              "git",
              ["log", "HEAD..FETCH_HEAD", "--format=%H%x00%s%x00%b%x00", "-n", "15"],
              5000
            );
            const fields = incomingOut.split("\0");
            const changes: IncomingChange[] = [];
            for (let i = 0; i + 2 < fields.length; i += 3) {
              const hash = fields[i].trim();
              if (!/^[a-f0-9]{40,64}$/i.test(hash)) continue;
              changes.push({
                hash,
                title: fields[i + 1],
                body: fields[i + 2].trim(),
              });
            }
            result.incomingChanges = changes;
            result.incomingCommits = changes.map((c) => `${c.hash.slice(0, 7)} ${c.title}`);
          } catch {
            result.commitsBehind = 1;
          }
        }
      }
    }
  }

  return result;
}

function preferDomesticNpmMirror(): boolean {
  if (process.env.N2C_NPM_MIRROR === "0") return false;
  if (process.env.N2C_NPM_MIRROR === "1") return true;
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    if (/^(Asia\/(Shanghai|Chongqing|Harbin|Urumqi)|PRC)$/i.test(tz)) return true;
  } catch {}
  return /^zh[_-]CN/i.test(process.env.LANG || process.env.LC_ALL || "");
}

async function installDependencies(logStep: (msg: string) => void): Promise<void> {
  const isWin = process.platform === "win32";
  const cmd = isWin ? process.env.ComSpec || "cmd.exe" : "npm";
  const baseFlags = [
    "ci",
    "--ignore-scripts",
    "--include=dev",
    "--include=optional",
    "--no-audit",
    "--no-fund",
    "--prefer-offline",
    "--fetch-retries=1",
    "--fetch-timeout=20000",
  ];
  const mirrorUrl = process.env.N2C_NPM_REGISTRY || "https://registry.npmmirror.com";
  const useMirrorFirst = preferDomesticNpmMirror();
  const firstFlags = useMirrorFirst ? [...baseFlags, `--registry=${mirrorUrl}`] : baseFlags;
  const secondFlags = useMirrorFirst
    ? [...baseFlags, "--registry=https://registry.npmjs.org"]
    : [...baseFlags, `--registry=${mirrorUrl}`];

  const firstArgs = isWin ? ["/d", "/c", "npm.cmd", ...firstFlags] : firstFlags;
  const secondArgs = isWin ? ["/d", "/c", "npm.cmd", ...secondFlags] : secondFlags;

  try {
    await executeCommand(ROOT_DIR, cmd, firstArgs, 180000);
  } catch {
    logStep(
      useMirrorFirst
        ? "国内镜像安装未完成，正在切换官方 npm 源重试…"
        : "官方源下载未完成，正在通过国内镜像 (npmmirror) 重试安装依赖…"
    );
    await executeCommand(ROOT_DIR, cmd, secondArgs, 180000);
  }

  const installedStamp = path.join(ROOT_DIR, "node_modules", ".n2c-installed");
  try {
    fs.writeFileSync(installedStamp, fingerprint(["package.json", "package-lock.json"]));
  } catch {
    // ignore stamp failure
  }
}

async function rebuildLaunchBundle(logStep: (msg: string) => void): Promise<void> {
  const nextBin = path.join(ROOT_DIR, "node_modules", "next", "dist", "bin", "next");
  if (!fs.existsSync(nextBin)) {
    throw new Error("未找到 Next.js 构建工具，请重试更新。");
  }
  const stampPath = path.join(ROOT_DIR, LAUNCH_BUILD_DIR, ".n2c-version");
  fs.rmSync(stampPath, { force: true });

  const envTypesPath = path.join(ROOT_DIR, "next-env.d.ts");
  const originalEnvTypes = fs.existsSync(envTypesPath)
    ? fs.readFileSync(envTypesPath, "utf8")
    : null;

  logStep("正在重新构建页面资源（首次或大版本更新可能需要几十秒）…");
  await executeCommand(ROOT_DIR, process.execPath, [nextBin, "build"], 240000, {
    N2C_LAUNCH: "1",
    NEXT_TELEMETRY_DISABLED: "1",
    NODE_ENV: "production",
  });

  if (originalEnvTypes && fs.existsSync(envTypesPath)) {
    const after = fs.readFileSync(envTypesPath, "utf8");
    if (after.includes(`${LAUNCH_BUILD_DIR}/types/`)) {
      fs.writeFileSync(envTypesPath, originalEnvTypes, "utf8");
    }
  }

  try {
    fs.writeFileSync(stampPath, fingerprint(collectBuildInputs()));
  } catch {
    // ignore
  }
}

export async function performHotUpdate(options?: {
  mirror?: string;
  branch?: string;
}) {
  if (globalThis.__news2classUpdateInProgress) {
    throw new Error("已有更新正在进行中，请稍候。");
  }
  if (listAllTasks().some((t) => t.status === "running")) {
    throw new Error("当前有文章拉取或 AI 生成任务正在运行，请等待完成后再更新。");
  }

  const settings = getSettings();
  const upstreamMirror = (options?.mirror ?? settings.update_mirror ?? "").trim();
  const upstreamBranch = (options?.branch ?? settings.update_branch ?? "main").trim() || "main";

  if (!validateGitMirror(upstreamMirror)) {
    throw new Error(`无效的加速镜像地址：${upstreamMirror}`);
  }
  const effectiveRepo = getEffectiveUpstreamRepo(upstreamMirror);
  if (!validateGitRemote(effectiveRepo)) {
    throw new Error(`无效的更新源地址：${effectiveRepo}`);
  }
  if (!validateGitBranch(upstreamBranch)) {
    throw new Error(`无效的分支名称：${upstreamBranch}`);
  }

  globalThis.__news2classUpdateInProgress = true;
  const logs: string[] = [];
  const logStep = (msg: string) => {
    const time = new Date().toLocaleTimeString("zh-CN", { hour12: false });
    const entry = `[${time}] ${msg}`;
    logs.push(entry);
    console.log(`[News2Class Updater] ${msg}`);
  };

  try {
    const prevPending = readPendingUpdate();
    const state: PendingUpdateState = {
      dependenciesPending: Boolean(prevPending?.dependenciesPending),
      buildPending: Boolean(prevPending?.buildPending),
    };

    // 1. Snapshot user SQLite database before touching repository files
    logStep("正在为备课数据库创建升级前自动备份…");
    createUpgradeSnapshot(getDb(), DATA_DIR);

    const pkgPath = path.join(ROOT_DIR, "package.json");
    const lockPath = path.join(ROOT_DIR, "package-lock.json");
    const oldPkgHash = `${getFileSha256(pkgPath)}:${getFileSha256(lockPath)}`;

    const beforeStatus = await getUpdateStatus({ fetchRemote: false });
    const fromCommit = beforeStatus.localShortCommit || "unknown";

    // 2. Fetch and verify against GitHub official API
    logStep(`正在从 ${effectiveRepo}（分支 ${upstreamBranch}）拉取并校验官方更新…`);
    const verifiedCommit = await fetchVerifiedUpdate(ROOT_DIR, effectiveRepo, upstreamBranch, 45000);
    const toCommit = verifiedCommit.slice(0, 7);

    // 3. Apply commit
    logStep(`正在应用更新（${fromCommit} -> ${toCommit}）…`);
    state.dependenciesPending = true;
    state.buildPending = true;
    writePendingUpdate(state);

    await executeCommand(ROOT_DIR, "git", ["reset", "--hard", verifiedCommit], 15000);

    // Clean up legacy offline manifest if present
    const legacyOffline = path.join(ROOT_DIR, "offline.json");
    if (fs.existsSync(legacyOffline)) {
      fs.rmSync(legacyOffline, { force: true });
    }

    const newPkgHash = `${getFileSha256(pkgPath)}:${getFileSha256(lockPath)}`;
    state.dependenciesPending = Boolean(prevPending?.dependenciesPending) || oldPkgHash !== newPkgHash;
    writePendingUpdate(state);

    // 4. Install dependencies if package manifests changed
    let depsUpdated = false;
    if (state.dependenciesPending) {
      logStep("检测到依赖清单变更，正在安装最新组件…");
      await installDependencies(logStep);
      depsUpdated = true;
      state.dependenciesPending = false;
      writePendingUpdate(state);
      logStep("组件依赖安装完成");
    } else {
      logStep("依赖清单未变化，跳过组件安装");
    }

    // 5. Rebuild Next.js launch bundle if running in production/launcher mode
    let rebuilt = false;
    const isLaunchMode =
      process.env.N2C_LAUNCH === "1" || fs.existsSync(path.join(ROOT_DIR, LAUNCH_BUILD_DIR));
    if (isLaunchMode && (state.buildPending || fromCommit !== toCommit || depsUpdated)) {
      await rebuildLaunchBundle(logStep);
      rebuilt = true;
      state.buildPending = false;
      writePendingUpdate(state);
      logStep("页面资源构建完成");
    }

    clearPendingUpdate();
    const newVersion = readPackageVersion(ROOT_DIR);
    logStep(`更新完成（v${newVersion} · ${toCommit}）${canAutoRestart() ? "，即将自动重启服务…" : "。"}`);

    return {
      success: true,
      fromCommit,
      toCommit,
      alreadyUpToDate: fromCommit === toCommit && !depsUpdated && !rebuilt,
      depsUpdated,
      rebuilt,
      version: newVersion,
      canRestart: canAutoRestart(),
      logs,
    };
  } finally {
    globalThis.__news2classUpdateInProgress = false;
  }
}

export function scheduleServerRestart(): boolean {
  if (typeof globalThis.__news2classRestart === "function") {
    setTimeout(() => {
      globalThis.__news2classRestart?.();
    }, 350);
    return true;
  }
  // If running standalone `node scripts/start.cjs` wasn't used (e.g., `next start`),
  // avoid killing a dev server unexpectedly; only restart if explicitly in launch mode.
  if (process.env.N2C_LAUNCH === "1") {
    setTimeout(() => {
      const child = spawn(process.execPath, [path.join(ROOT_DIR, "scripts", "start.cjs")], {
        cwd: ROOT_DIR,
        env: { ...process.env, N2C_NO_OPEN: "1" },
        detached: true,
        stdio: "inherit",
        windowsHide: true,
      });
      child.unref();
      process.exit(0);
    }, 350);
    return true;
  }
  return false;
}
