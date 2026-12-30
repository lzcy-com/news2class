import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";

export const OFFICIAL_GITHUB_OWNER = "lzcy-com";
export const OFFICIAL_GITHUB_REPO = "news2class";
export const OFFICIAL_GITHUB_URL = `https://github.com/${OFFICIAL_GITHUB_OWNER}/${OFFICIAL_GITHUB_REPO}`;
export const OFFICIAL_UPSTREAM_REPO = `${OFFICIAL_GITHUB_URL}.git`;

export const PRESET_MIRRORS = [
  "https://ghproxy.net/",
  "https://gh-proxy.com/",
  "https://mirror.ghproxy.com/",
] as const;

export interface IncomingChange {
  hash: string;
  title: string;
  body: string;
}

export interface UpdateStatusResult {
  version: string;
  officialRepo: string;
  officialUrl: string;
  upstreamMirror: string;
  effectiveRepo: string;
  upstreamBranch: string;
  hasGitDir: boolean;
  localCommit: string | null;
  localShortCommit: string | null;
  localCommitMessage: string | null;
  localCommitDate: string | null;
  currentBranch: string | null;
  remoteOriginUrl: string | null;
  remoteCommit: string | null;
  remoteShortCommit: string | null;
  remoteCommitMessage: string | null;
  remoteVersion: string | null;
  remoteCommitDate: string | null;
  commitsBehind: number;
  incomingCommits: string[];
  incomingChanges: IncomingChange[];
  hasUpdate: boolean;
  dependenciesPending: boolean;
  buildPending: boolean;
  updateInProgress: boolean;
}

/**
 * Validates an optional GitHub mirror accelerator prefix.
 * Cryptographic provenance is still enforced in fetchVerifiedUpdate() via GitHub's official HTTPS API.
 */
export function validateGitMirror(mirror?: string | null): boolean {
  if (!mirror) return true;
  const trimmed = String(mirror).trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("-") || /[\r\n\0`$;|&<>\\'"]/.test(trimmed)) return false;
  if (trimmed === OFFICIAL_UPSTREAM_REPO || trimmed === OFFICIAL_GITHUB_URL) return true;
  const checkTarget = trimmed.endsWith("/" + OFFICIAL_UPSTREAM_REPO)
    ? trimmed.slice(0, -(OFFICIAL_UPSTREAM_REPO.length + 1))
    : trimmed;
  if (
    !checkTarget ||
    /\.git(\/|$)/i.test(checkTarget) ||
    checkTarget.includes(OFFICIAL_GITHUB_OWNER)
  ) {
    return false;
  }
  if (!/^https?:\/\/[\w.-]+(:\d+)?(\/[\w.\-\/~]+)?\/?$/i.test(checkTarget)) {
    return false;
  }
  try {
    const parsed = new URL(checkTarget);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return false;
    return true;
  } catch {
    return false;
  }
}

export function getEffectiveUpstreamRepo(mirrorPrefix = ""): string {
  const m = String(mirrorPrefix || "").trim();
  if (!m) return OFFICIAL_UPSTREAM_REPO;
  if (m === OFFICIAL_UPSTREAM_REPO || m === OFFICIAL_GITHUB_URL) {
    return OFFICIAL_UPSTREAM_REPO;
  }
  if (m.endsWith("/" + OFFICIAL_UPSTREAM_REPO)) {
    const prefix = m.slice(0, -(OFFICIAL_UPSTREAM_REPO.length + 1));
    return validateGitMirror(prefix)
      ? prefix.replace(/\/+$/, "") + "/" + OFFICIAL_UPSTREAM_REPO
      : OFFICIAL_UPSTREAM_REPO;
  }
  if (!validateGitMirror(m)) {
    return OFFICIAL_UPSTREAM_REPO;
  }
  return m.replace(/\/+$/, "") + "/" + OFFICIAL_UPSTREAM_REPO;
}

export function validateGitRemote(repo: string): boolean {
  if (typeof repo !== "string") return false;
  const trimmed = repo.trim();
  if (!trimmed || trimmed.startsWith("-")) return false;
  if (/[\r\n\0`$;|&<>\\'"]/.test(trimmed)) return false;
  if (trimmed === OFFICIAL_UPSTREAM_REPO) return true;
  if (trimmed.endsWith("/" + OFFICIAL_UPSTREAM_REPO)) {
    const prefix = trimmed.slice(0, -(OFFICIAL_UPSTREAM_REPO.length + 1));
    return Boolean(prefix) && validateGitMirror(prefix);
  }
  return false;
}

export function validateGitBranch(branch: string): boolean {
  if (typeof branch !== "string") return false;
  const trimmed = branch.trim();
  if (!trimmed || trimmed.startsWith("-")) return false;
  if (/[\r\n\0`$;|&]/.test(trimmed)) return false;
  if (/\.\.|\~|\^|\:|\?|\*|\[|\\|@\{|\.lock$|\/$/.test(trimmed)) return false;
  return /^[a-zA-Z0-9_.\-\/]+$/.test(trimmed);
}

export function executeCommand(
  rootDir: string,
  cmd: string,
  args: string[],
  timeoutMs = 60000,
  extraEnv?: Record<string, string>
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      {
        cwd: rootDir,
        timeout: timeoutMs,
        maxBuffer: 10 * 1024 * 1024,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: "0",
          LC_ALL: "C",
          ...extraEnv,
        },
      },
      (err, stdout, stderr) => {
        if (err) {
          const detail = (stderr || stdout || err.message || "").trim();
          return reject(new Error(`${cmd} ${args.join(" ")} 失败：${detail}`));
        }
        resolve({
          stdout: String(stdout || "").trim(),
          stderr: String(stderr || "").trim(),
        });
      }
    );
  });
}

/**
 * Resolves the latest commit SHA from GitHub's official HTTPS API,
 * independent of mirrors or local Git URL rewrites.
 */
export async function resolveOfficialCommit(branch: string): Promise<string> {
  const url = `https://api.github.com/repos/${OFFICIAL_GITHUB_OWNER}/${OFFICIAL_GITHUB_REPO}/commits/${encodeURIComponent(branch)}`;
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "News2Class-Updater",
    },
  });
  if (!response.ok) {
    if (response.status === 404) {
      throw new Error(`未找到 GitHub 仓库或分支（${OFFICIAL_GITHUB_OWNER}/${OFFICIAL_GITHUB_REPO}@${branch}）`);
    }
    throw new Error(`无法连接 GitHub 官方接口校验更新（HTTP ${response.status}）`);
  }
  const body = (await response.json()) as { sha?: string };
  if (!body.sha || !/^[a-f0-9]{40}$/.test(body.sha)) {
    throw new Error("GitHub 官方接口未返回有效的提交哈希");
  }
  return body.sha;
}

export function getFileSha256(filePath: string): string {
  if (!fs.existsSync(filePath)) return "";
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

export function readPackageVersion(rootDir: string): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8")) as {
      version?: string;
    };
    return pkg.version || "1.0.0";
  } catch {
    return "1.0.0";
  }
}

export async function ensureGitInitialized(rootDir: string, upstreamRepo: string): Promise<void> {
  const hasGitDir = fs.existsSync(path.join(rootDir, ".git"));
  if (!hasGitDir) {
    if (!validateGitRemote(upstreamRepo)) {
      throw new Error(`无效的更新源地址：${upstreamRepo}`);
    }
    await executeCommand(rootDir, "git", ["init"], 10000);
    await executeCommand(rootDir, "git", ["remote", "add", "origin", "--", upstreamRepo], 5000);
  }
}

export async function fetchVerifiedUpdate(
  rootDir: string,
  repo: string,
  branch: string,
  timeoutMs = 45000
): Promise<string> {
  const expected = await resolveOfficialCommit(branch);
  await ensureGitInitialized(rootDir, repo);
  await executeCommand(rootDir, "git", ["fetch", "--prune", "--", repo, branch], timeoutMs);
  const { stdout } = await executeCommand(
    rootDir,
    "git",
    ["rev-parse", "--verify", "FETCH_HEAD^{commit}"],
    5000
  );
  if (stdout.trim() !== expected) {
    throw new Error("更新校验失败：拉取到的提交与 GitHub 官方分支不一致，已取消安装。");
  }
  return expected;
}
