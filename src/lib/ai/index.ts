import { temperatures, policyFor, type Task } from "./policy";
import { checkpoint, taskSignal, withStop } from "../tasks/control";
import type { Emit } from "./stream";
import { buildProcessEnvWithProxy } from "./proxy";
import { access, readdir, stat, mkdtemp, rm, readFile } from "node:fs/promises";
import { constants } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, delimiter, dirname, isAbsolute } from "node:path";
import { spawn } from "node:child_process";
import { getSettings } from "@/lib/db";
import type { AIProviderId, AppSettings } from "@/lib/db/types";
import { getRemotePreset, isLocalCliProvider } from "./providers";

export interface AICallOptions {
  emit?: Emit;
  system?: string;
  prompt: string;
  jsonMode?: boolean;
  task?: Task;
  usage?: (tokens: number) => void;
  provider?: AIProviderId;
  overrideSettings?: Partial<AppSettings>;
  timeoutMs?: number;
}

export interface CLIDetectionResult {
  gemini: { installed: boolean; path: string | null };
  codex: { installed: boolean; path: string | null };
  claude: { installed: boolean; path: string | null };
  kimi: { installed: boolean; path: string | null };
}

const cliCache = new Map<string, { expiresAt: number; result: CLIDetectionResult }>();
const CLI_CACHE_TTL_MS = 15_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientNetworkError(message: string): boolean {
  return /ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|UND_ERR_|fetch failed|network|socket hang up|connection failed|stream disconnected|reconnecting|TLS|SSL|502|503|504|429|timed out|超时/i.test(
    message
  );
}

function isLocalhostUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(parsed.hostname);
  } catch {
    return false;
  }
}

function shellLookup(name: string): Promise<string | null> {
  return new Promise((resolve) => {
    const isWin = process.platform === "win32";
    const shell = isWin ? "where" : process.env.SHELL || "/bin/zsh";
    const args = isWin ? [name] : ["-lc", `command -v ${name} 2>/dev/null || true`];
    const child = spawn(shell, args, { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    let out = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      resolve(null);
    }, 2500);
    child.stdout.on("data", (d) => {
      out += d.toString();
    });
    child.on("close", () => {
      clearTimeout(timer);
      const line = out
        .trim()
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => isAbsolute(l));
      resolve(line || null);
    });
    child.on("error", () => {
      clearTimeout(timer);
      resolve(null);
    });
  });
}

async function resolveCLI(
  name: "codex" | "gemini" | "agy" | "claude" | "kimi",
  command: string
) {
  const home = homedir();
  const windows = process.platform === "win32";
  const dirs = [
    dirname(process.execPath),
    ...(process.env.PATH ?? "").split(delimiter).filter(isAbsolute),
  ];
  if (windows) {
    dirs.push(
      join(process.env.APPDATA || join(home, "AppData", "Roaming"), "npm"),
      join(home, "scoop", "shims"),
      join(home, "AppData", "Local", "Volta", "bin"),
      join(home, ".local", "bin"),
      join(process.env.ProgramFiles || "C:\\Program Files", "nodejs")
    );
  } else {
    dirs.push(
      "/opt/homebrew/bin",
      "/opt/homebrew/sbin",
      "/usr/local/bin",
      "/usr/bin",
      ...[
        ".local/bin",
        ".npm-global/bin",
        ".npm-packages/bin",
        ".volta/bin",
        ".bun/bin",
        ".local/share/pnpm",
        "Library/pnpm",
        ".asdf/shims",
        ".nodenv/shims",
        ".local/share/mise/shims",
        ".fnm/aliases/default/bin",
        ".yarn/bin",
        ".gemini/antigravity/bin",
        "Library/Application Support/Antigravity/bin",
      ].map((s) => join(home, s))
    );
    const nvm = join(process.env.NVM_DIR || join(home, ".nvm"), "versions", "node");
    const versions = await readdir(nvm).catch(() => [] as string[]);
    for (const v of versions.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))) {
      dirs.push(join(nvm, v, "bin"));
    }
    if (process.platform === "darwin" && name === "codex") {
      dirs.push(
        "/Applications/Codex.app/Contents/Resources",
        "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS"
      );
    }
  }
  const paths = Array.from(new Set(dirs)).flatMap((dir) =>
    (windows ? [".exe", ".cmd", ".bat"] : [""]).map((ext) => join(dir, name + ext))
  );
  if (
    isAbsolute(command) &&
    [name, name + ".exe", name + ".cmd", name + ".bat"].includes(
      command.split(/[\\/]/).pop()!
    )
  ) {
    paths.unshift(command);
  }
  for (const file of paths) {
    try {
      await access(file, windows ? constants.F_OK : constants.X_OK);
      if ((await stat(file)).isFile()) return file;
    } catch {}
  }
  // Fallback: query user's login shell PATH (catches custom ~/.zshrc / ~/.bash_profile installs)
  const fromShell = await shellLookup(name);
  if (fromShell) {
    try {
      await access(fromShell, windows ? constants.F_OK : constants.X_OK);
      if ((await stat(fromShell)).isFile()) return fromShell;
    } catch {}
  }
  return null;
}

export async function googleCLI(command: string) {
  const explicitAgy = /(^|[\\/])agy(?:\.exe|\.cmd|\.bat)?$/i.test(command);
  if (isAbsolute(command) || explicitAgy) {
    return resolveCLI(explicitAgy ? "agy" : "gemini", command);
  }
  return (await resolveCLI("gemini", command)) ?? (await resolveCLI("agy", "agy"));
}

export async function detectLocalCLIs(
  geminiCmd = "gemini",
  codexCmd = "codex",
  claudeCmd = "claude",
  kimiCmd = "kimi",
  force = false
): Promise<CLIDetectionResult> {
  const cacheKey = `${geminiCmd}\0${codexCmd}\0${claudeCmd}\0${kimiCmd}`;
  const now = Date.now();
  if (!force) {
    const cached = cliCache.get(cacheKey);
    if (cached && cached.expiresAt > now) return cached.result;
  }

  const [geminiPath, codexPath, claudePath, kimiPath] = await Promise.all([
    googleCLI(geminiCmd),
    resolveCLI("codex", codexCmd),
    resolveCLI("claude", claudeCmd),
    resolveCLI("kimi", kimiCmd),
  ]);
  const result: CLIDetectionResult = {
    gemini: { installed: Boolean(geminiPath), path: geminiPath },
    codex: { installed: Boolean(codexPath), path: codexPath },
    claude: { installed: Boolean(claudePath), path: claudePath },
    kimi: { installed: Boolean(kimiPath), path: kimiPath },
  };
  cliCache.set(cacheKey, { expiresAt: now + CLI_CACHE_TTL_MS, result });
  return result;
}

// Do not expose provider response bodies, prompts or local paths to readers.
export function serviceFailure(detail: string, status?: number) {
  const summary = serviceSummary(detail, status);
  let message = "";
  try {
    const body = JSON.parse(detail);
    const error = body?.error ?? body;
    message = typeof error === "string" ? error : error?.message;
  } catch {
    if (!detail.includes("<") && (status || /error|failed|quota|limit/i.test(detail))) {
      message = detail.trim().split("\n")[0];
    }
  }
  if (typeof message !== "string" || !message) return summary;
  const safe = message
    .replace(/authorization\s*:\s*bearer\s+\S+/gi, "[已隐藏]")
    .replace(
      /(?:bearer\s+|sk-|AIza|(?:api[_-]?key|token|password|authorization)["' ]*[:=]["' ]*)[^\s,"]+/gi,
      "[已隐藏]"
    )
    .replace(/https?:\/\/[^\s]+/g, "[服务地址]")
    .replace(/\/Users\/[^\s]+/g, "[本地路径]")
    .slice(0, 240);
  return summary + " 服务返回" + (status ? "（" + status + "）" : "") + "：" + safe;
}

function serviceSummary(detail: string, status?: number) {
  if (/insufficient_quota|balance|余额不足/i.test(detail) || status === 402) {
    return "模型账户可用额度不足，请检查余额。";
  }
  if (
    status === 429 ||
    /rate.limit|too many requests|resource.exhausted|quota exceeded/i.test(detail)
  ) {
    return "AI 服务暂时限流，请稍后重试。";
  }
  if (
    status === 401 ||
    /unauthenticated|invalid.api.key|login required|not logged in/i.test(detail)
  ) {
    return "密钥无效或登录已失效，请重新登录或检查密钥。";
  }
  if (status === 403) return "当前账户没有访问此模型的权限（403）。";
  if (status === 404 || /model.not.found|unknown model/i.test(detail)) {
    return "未找到所选模型，请检查模型名称和接口地址。";
  }
  if (status && status >= 500) return "AI 服务暂时不可用（" + status + "），请稍后重试。";
  if (/context.length|token limit|too many tokens/i.test(detail)) {
    return "内容超过模型容量，请缩短文章或减少题量。";
  }
  if (/timeout|timed out/i.test(detail)) {
    return "AI 请求超时，若使用了代理（如 Clash）请检查节点延迟或开启 TUN 模式后重试。";
  }
  if (/network|ECONN|ENOTFOUND|connection failed|fetch failed|stream disconnected/i.test(detail)) {
    return "无法连接 AI 服务，请检查网络或代理设置后重试。";
  }
  return status
    ? "AI 服务未接受请求（" + status + "），请检查模型是否支持当前参数。"
    : "本机 AI 程序提前退出，未返回完整内容。";
}

const unsupported = new Map<string, Set<string>>();

async function callOpenAICompatible(params: {
  emit?: Emit;
  baseUrl: string;
  apiKey: string;
  model: string;
  system?: string;
  prompt: string;
  jsonMode?: boolean;
  task?: Task;
  usage?: (tokens: number) => void;
  timeoutMs: number;
}): Promise<string> {
  const apiKey = params.apiKey.trim();
  const allowNoKey = isLocalhostUrl(params.baseUrl);
  if (!apiKey && !allowNoKey) {
    throw new Error("未配置 API Key，请先在配置向导或系统设置中填写 API Key。");
  }

  const endpoint = `${params.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const messages: Array<{ role: string; content: string }> = [];
  if (params.system) {
    messages.push({ role: "system", content: params.system });
  }
  messages.push({ role: "user", content: params.prompt });

  const body: Record<string, unknown> = { model: params.model, messages };
  const base = params.baseUrl.replace(/\/+$/, "");
  const model = params.model;
  // Use native thinking controls only on the matching first-party endpoint.
  if (base === getRemotePreset("kimi")?.defaultBaseUrl && /^kimi-k3(?:[.-]|$)/.test(model)) {
    body.reasoning_effort = "low"; // K3 fixes temperature and otherwise defaults to max.
  } else if (
    base === getRemotePreset("qwen")?.defaultBaseUrl &&
    /^qwen(?:3\.[78]-(flash|plus|max)|4-max)$/.test(model)
  ) {
    body.enable_thinking = false;
  } else if (/^https:\/\/api\.deepseek\.com(?:\/v1)?$/.test(base) && model === "deepseek-flash") {
    body.thinking = { type: "disabled" };
  } else if (
    params.task &&
    !policyFor(model).reasoning &&
    !/^(glm-5\.|doubao-seed-2-|deepseek-v4-pro$)/.test(model)
  ) {
    body.temperature = temperatures[params.task];
  }
  if (params.jsonMode) {
    body.response_format = { type: "json_object" };
  }

  if (params.emit) {
    body.stream = true;
    params.emit("command", "POST /chat/completions · " + params.model);
  }
  const endpointModel = endpoint + "\n" + params.model;
  for (const key of unsupported.get(endpointModel) ?? []) delete body[key];

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const maxAttempts = 3;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    checkpoint();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), params.timeoutMs);
    let emittedAnyOutput = false;

    try {
      const send = () =>
        fetch(endpoint, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
          signal: withStop(controller.signal),
        });

      let res = await send();
      // Only renegotiate explicit unsupported parameters, never replay a completed generation.
      for (let i = 0; i < 3 && [400, 422].includes(res.status); i++) {
        const detail = await res.clone().text();
        if (
          !/unsupported|not support|not allowed|unknown|unrecognized|不支持|only .*default/i.test(
            detail
          )
        ) {
          break;
        }
        const key = ["temperature", "response_format", "stream"].find(
          (k) => k in body && detail.includes(k)
        );
        if (!key) break;
        delete body[key];
        const skipped = unsupported.get(endpointModel) ?? new Set<string>();
        skipped.add(key);
        unsupported.set(endpointModel, skipped);
        res = await send();
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        const sanitized = apiKey ? errText.split(apiKey).join("[已隐藏]") : errText;
        const retryableStatus = [429, 502, 503, 504].includes(res.status);
        if (retryableStatus && attempt < maxAttempts) {
          params.emit?.("status", `服务暂时繁忙 (${res.status})，正在第 ${attempt + 1} 次重试…`);
          await sleep(attempt * 1500);
          continue;
        }
        if (params.emit) throw Error(serviceFailure(sanitized, res.status));
        throw new Error(`API 请求失败 (${res.status}): ${sanitized}`);
      }

      params.emit?.("status", "已连接，正在接收内容");

      if (
        params.emit &&
        res.body &&
        res.headers.get("content-type")?.includes("text/event-stream")
      ) {
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let pending = "",
          result = "";
        while (true) {
          const { value, done } = await reader.read();
          const lines = (pending + (value ?? "")).split("\n");
          pending = done ? "" : lines.pop()!;
          for (const line of lines) {
            if (!line.startsWith("data:")) continue;
            const raw = line.slice(5).trim();
            if (!raw || raw === "[DONE]") continue;
            let chunk: {
              usage?: { total_tokens?: number };
              error?: unknown;
              choices?: Array<{ finish_reason?: string; delta?: { content?: string } }>;
            };
            try {
              chunk = JSON.parse(raw);
            } catch {
              // Ignore non-JSON SSE keepalive/comment frames from third-party gateways
              continue;
            }
            if (typeof chunk.usage?.total_tokens === "number") {
              params.usage?.(chunk.usage.total_tokens);
            }
            if (chunk.error) {
              const errStr = JSON.stringify(chunk.error);
              throw Error(serviceFailure(apiKey ? errStr.split(apiKey).join("[已隐藏]") : errStr));
            }
            const finish = chunk.choices?.[0]?.finish_reason;
            if (finish === "length") params.emit("notice", "已达到模型本次输出长度上限");
            if (finish === "content_filter") params.emit("notice", "服务方的内容过滤中止了回复");
            const text = chunk.choices?.[0]?.delta?.content;
            if (typeof text === "string") {
              emittedAnyOutput = true;
              result += text;
              params.emit("output", text);
            }
          }
          if (done) break;
        }
        if (!result) throw Error("API 返回内容为空");
        return result;
      }

      const data = (await res.json()) as {
        error?: unknown;
        choices?: Array<{ finish_reason?: string; message?: { content?: string } }>;
        usage?: { total_tokens?: number };
      };
      if (typeof data.usage?.total_tokens === "number") params.usage?.(data.usage.total_tokens);
      if (data.error) {
        const errStr = JSON.stringify(data.error);
        throw Error(serviceFailure(apiKey ? errStr.split(apiKey).join("[已隐藏]") : errStr));
      }
      if (data.choices?.[0]?.finish_reason === "length") {
        params.emit?.("notice", "已达到模型本次输出长度上限");
      }
      if (data.choices?.[0]?.finish_reason === "content_filter") {
        params.emit?.("notice", "服务方的内容过滤中止了回复");
      }
      const content = data.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error("API 返回内容为空");
      }
      params.emit?.("output", content);
      return content;
    } catch (error) {
      if (taskSignal()?.aborted) throw error;
      const err = controller.signal.aborted
        ? new Error("AI 请求超时，请稍后重试。")
        : error instanceof Error
          ? error
          : new Error(String(error));
      lastError = err;
      if (!emittedAnyOutput && attempt < maxAttempts && isTransientNetworkError(err.message)) {
        params.emit?.("status", `网络连接波动，正在第 ${attempt + 1} 次重试…`);
        await sleep(attempt * 1500);
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError || new Error("API 请求失败");
}

async function runCLIProcess(
  command: string,
  buildArgs: (cwd: string) => { args: string[]; outputFile?: string },
  input: string | null,
  timeoutMs: number,
  emit?: Emit
): Promise<string> {
  // Keep the repository, database and project instructions out of CLI working context.
  const cwd = await mkdtemp(join(tmpdir(), "news2class-cli-"));
  try {
    const { args, outputFile } = buildArgs(cwd);
    const out = await runInDirectory(cwd, command, args, input, timeoutMs, emit, outputFile);
    return out;
  } finally {
    await rm(cwd, { recursive: true, force: true }).catch(() => {});
  }
}

async function runInDirectory(
  cwd: string,
  command: string,
  args: string[],
  stdinText: string | null,
  timeoutMs: number,
  emit?: Emit,
  outputFile?: string
): Promise<string> {
  const isWin = process.platform === "win32";
  const shim = isWin && /\.(cmd|bat)$/i.test(command);
  if (shim && args.includes("--print")) throw Error("请使用 agy.exe 运行 Antigravity CLI");
  if (shim && /[&|<>^%"!\r\n]/.test(command)) throw Error("CLI 路径包含不支持的字符");
  checkpoint();

  const env = await buildProcessEnvWithProxy({
    PATH: [dirname(command), dirname(process.execPath), process.env.PATH].join(delimiter),
  });

  return new Promise((resolve, reject) => {
    const child = spawn(shim ? '"' + command + '"' : command, args, {
      cwd,
      shell: shim,
      signal: taskSignal(),
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      env,
    });

    const structured = args.includes("stream-json");
    emit?.(
      "command",
      command.split(/[\\/]/).pop() +
        (args.includes("--model") ? " · " + args[args.indexOf("--model") + 1] : "")
    );

    let pending = "",
      final = "",
      providerError = "";
    function event(line: string) {
      if (!line.trim()) return;
      try {
        const { step_update: step, result, event: evt, error } = JSON.parse(line);
        if (error || result?.error || result?.is_error) {
          providerError = serviceFailure(
            JSON.stringify(error || result?.error || result?.response)
          );
        }
        if (result?.finish_reason === "length") emit?.("notice", "已达到模型本次输出长度上限");
        if (evt === "init") emit?.("status", "本地服务已启动");
        if (step?.step_type === "user_input") emit?.("status", "已提交任务请求，AI 正在处理");
        if (step?.step_type === "agent_response" && typeof step.text_delta === "string") {
          stdout += step.text_delta;
          emit?.("output", step.text_delta);
        }
        if (typeof result?.response === "string") final = result.response;
      } catch {
        /* Ignore unrelated diagnostics. */
      }
    }
    let stdout = "";
    let stderr = "";
    let finished = false;
    let killTimer: ReturnType<typeof setTimeout> | null = null;

    const timer = setTimeout(() => {
      if (!finished) {
        finished = true;
        child.kill("SIGTERM");
        killTimer = setTimeout(() => {
          try {
            child.kill("SIGKILL");
          } catch {}
        }, 2000);
        killTimer.unref?.();
        reject(new Error(`本地 CLI (${command}) 执行超时 (${Math.round(timeoutMs / 1000)}s)`));
      }
    }, timeoutMs);

    child.stdout.setEncoding("utf8").on("data", (d: string) => {
      if (structured) {
        const lines = (pending + d).split("\n");
        pending = lines.pop()!;
        lines.forEach(event);
      } else {
        stdout += d;
        // When using outputFile (e.g. codex --output-last-message), stdout may contain
        // progress/reconnect noise; avoid streaming noisy stdout as final text.
        if (!outputFile) emit?.("output", d);
      }
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString();
    });

    child.on("error", (err) => {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        if (killTimer) clearTimeout(killTimer);
        reject(
          new Error(`无法启动本地命令 "${command}"，请确认已安装并加入 PATH：${err.message}`)
        );
      }
    });

    child.on("close", async (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      if (structured) event(pending);
      if (providerError) {
        reject(Error(providerError));
        return;
      }
      if (code !== 0) {
        reject(
          new Error(
            emit
              ? serviceFailure(stderr || stdout)
              : `本地 CLI (${command}) 退出码 ${code}: ${stderr || stdout || "未知错误"}`
          )
        );
        return;
      }

      let cleanOutput = (final || stdout).trim();
      if (outputFile) {
        try {
          const fromFile = (await readFile(outputFile, "utf8")).trim();
          if (fromFile) {
            cleanOutput = fromFile;
            emit?.("output", cleanOutput);
          }
        } catch {
          // Fallback to stdout if outputFile wasn't written
        }
      } else if (final && !stdout) {
        emit?.("output", final);
      }
      resolve(cleanOutput);
    });

    if (stdinText !== null) {
      child.stdin.write(stdinText);
    }
    child.stdin.end();
  });
}

async function callLocalCLI(
  provider: "gemini_cli" | "codex_cli" | "claude_cli" | "kimi_cli",
  settings: AppSettings,
  fullPrompt: string,
  timeoutMs: number,
  emit?: Emit
): Promise<string> {
  const modelKey =
    provider === "gemini_cli"
      ? "gemini_cli_model"
      : provider === "codex_cli"
        ? "codex_cli_model"
        : provider === "claude_cli"
          ? "claude_cli_model"
          : "kimi_cli_model";
  const model = settings[modelKey]?.trim();
  if (model && !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,100}$/.test(model)) {
    throw Error("请检查模型名称");
  }
  const flags = model ? ["--model", model] : [];

  const runOnce = async (): Promise<string> => {
    if (provider === "gemini_cli") {
      const cmd = await googleCLI(settings.gemini_cli_command);
      if (!cmd) throw Error("未找到 Antigravity CLI (agy) 或 Gemini CLI");
      if (/(^|[\\/])agy(?:\.exe|\.cmd|\.bat)?$/i.test(cmd)) {
        return runCLIProcess(
          cmd,
          () => ({
            args: [
              ...flags,
              "--sandbox",
              "--disable-slash-commands",
              "--output-format",
              emit ? "stream-json" : "text",
              "--print",
              fullPrompt,
            ],
          }),
          null,
          timeoutMs,
          emit
        );
      }
      return runCLIProcess(cmd, () => ({ args: [...flags, "-p", ""] }), fullPrompt, timeoutMs, emit);
    } else if (provider === "codex_cli") {
      const cmd = await resolveCLI("codex", settings.codex_cli_command);
      if (!cmd) throw Error("未找到 Codex CLI，请先安装");
      return runCLIProcess(
        cmd,
        (cwd) => {
          const outputFile = join(cwd, "codex-last-message.txt");
          return {
            outputFile,
            args: [
              "exec",
              ...flags,
              "--skip-git-repo-check",
              "--sandbox",
              "read-only",
              "--ephemeral",
              "--output-last-message",
              outputFile,
              "-",
            ],
          };
        },
        fullPrompt,
        timeoutMs,
        emit
      );
    } else if (provider === "claude_cli") {
      const cmd = await resolveCLI("claude", settings.claude_cli_command || "claude");
      if (!cmd) throw Error("未找到 Claude Code CLI，请先安装");
      return runCLIProcess(cmd, () => ({ args: [...flags, "-p", "-"] }), fullPrompt, timeoutMs, emit);
    } else {
      const cmd = await resolveCLI("kimi", settings.kimi_cli_command || "kimi");
      if (!cmd) throw Error("未找到 Kimi CLI，请先安装");
      return runCLIProcess(
        cmd,
        () => ({ args: [...flags, "--print", "-p", fullPrompt] }),
        null,
        timeoutMs,
        emit
      );
    }
  };

  // Retry transient network/proxy failures automatically (common on macOS/Windows behind Clash)
  const maxAttempts = provider === "codex_cli" ? 3 : 2;
  let lastErr: Error | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    checkpoint();
    try {
      return await runOnce();
    } catch (e) {
      if (taskSignal()?.aborted) throw e;
      const err = e instanceof Error ? e : new Error(String(e));
      lastErr = err;
      if (attempt < maxAttempts && isTransientNetworkError(err.message)) {
        emit?.("status", `本地 CLI 网络连接波动，正在第 ${attempt + 1} 次重试…`);
        await sleep(attempt * 1500);
        continue;
      }
      throw err;
    }
  }
  throw lastErr || new Error("本地 CLI 调用失败");
}

export async function callAI(options: AICallOptions): Promise<string> {
  const saved = getSettings();
  const settings: AppSettings = { ...saved, ...(options.overrideSettings || {}) };
  const provider = options.provider || settings.active_provider;
  const timeoutMs = options.timeoutMs ?? (isLocalCliProvider(provider) ? 120_000 : 90_000);

  const preset = getRemotePreset(provider);
  if (preset) {
    const cfg = settings.provider_configs?.[provider];
    return callOpenAICompatible({
      emit: options.emit,
      baseUrl: cfg?.baseUrl || preset.defaultBaseUrl,
      apiKey: cfg?.apiKey || "",
      model: cfg?.model || preset.defaultModel,
      system: options.system,
      prompt: options.prompt,
      jsonMode: options.jsonMode,
      task: options.task,
      usage: options.usage,
      timeoutMs,
    });
  }

  const combinedPrompt = options.system
    ? `${options.system}\n\n---\n\n${options.prompt}`
    : options.prompt;

  return callLocalCLI(
    provider as "gemini_cli" | "codex_cli" | "claude_cli" | "kimi_cli",
    settings,
    combinedPrompt,
    timeoutMs,
    options.emit
  );
}

export function extractJsonFromText<T>(raw: string): T {
  const trimmed = raw.trim();
  // Try direct parse first
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    // Strip markdown code fences
    const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenceMatch && fenceMatch[1]) {
      try {
        return JSON.parse(fenceMatch[1].trim()) as T;
      } catch {
        // continue
      }
    }
    // Try extracting outermost {...} or [...]
    const firstBrace = trimmed.indexOf("{");
    const lastBrace = trimmed.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as T;
    }
    const firstBracket = trimmed.indexOf("[");
    const lastBracket = trimmed.lastIndexOf("]");
    if (firstBracket !== -1 && lastBracket > firstBracket) {
      return JSON.parse(trimmed.slice(firstBracket, lastBracket + 1)) as T;
    }
    throw new Error("AI 返回内容无法解析为有效 JSON");
  }
}

function isOkTestReply(raw: string): boolean {
  const stripped = raw
    .replace(/```[\s\S]*?```/g, (m) => m.replace(/```[a-z]*\s*/gi, "").replace(/```/g, ""))
    .replace(/[`*_"]/g, "")
    .trim();
  if (!stripped) return false;
  if (/^ok[.!。！]*$/i.test(stripped)) return true;
  const lines = stripped
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const lastLine = lines[lines.length - 1] || "";
  if (/^ok[.!。！]*$/i.test(lastLine)) return true;
  return stripped.length <= 40 && /\bok\b/i.test(stripped);
}

export async function testAIConnection(
  provider: AIProviderId,
  overrideSettings?: Partial<AppSettings>
): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const start = Date.now();
  const isLocal = isLocalCliProvider(provider);
  try {
    const reply = await callAI({
      provider,
      overrideSettings,
      prompt: 'Reply with ONLY the word "OK".',
      timeoutMs: isLocal ? 75_000 : 30_000,
    });
    const ok = isOkTestReply(reply);
    return {
      ok,
      latencyMs: Date.now() - start,
      message: ok
        ? `连接成功 · ${reply.trim().slice(0, 40)}`
        : `测试未通过，预期回复 OK。实际回复：\n${reply.trim().slice(0, 200) || "未收到内容"}`,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const hint =
      isLocal && isTransientNetworkError(rawMsg)
        ? "\n提示：若使用 Clash 等代理工具，请确认系统代理已开启、节点稳定或尝试开启 TUN 模式。"
        : "";
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: rawMsg + hint,
    };
  }
}
