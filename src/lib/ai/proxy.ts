import { execFile } from "node:child_process";

interface CachedProxy {
  expiresAt: number;
  env: Record<string, string>;
}

let cachedSystemProxy: CachedProxy | null = null;
const PROXY_CACHE_TTL_MS = 30_000;

function hasExplicitProxyEnv(env: NodeJS.ProcessEnv): boolean {
  return Boolean(
    env.HTTPS_PROXY ||
      env.https_proxy ||
      env.HTTP_PROXY ||
      env.http_proxy ||
      env.ALL_PROXY ||
      env.all_proxy
  );
}

function runQuickCommand(cmd: string, args: string[], timeoutMs = 2000): Promise<string> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, windowsHide: true }, (err, stdout) => {
      if (err) return resolve("");
      resolve(String(stdout || ""));
    });
  });
}

function parseMacScutilProxy(output: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const line of output.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z0-9]+)\s*:\s*(.+?)\s*$/);
    if (match) map[match[1]] = match[2];
  }

  const result: Record<string, string> = {};
  const httpEnabled = map.HTTPEnable === "1" && map.HTTPProxy && map.HTTPPort;
  const httpsEnabled = map.HTTPSEnable === "1" && map.HTTPSProxy && map.HTTPSPort;
  const socksEnabled = map.SOCKSEnable === "1" && map.SOCKSProxy && map.SOCKSPort;

  if (httpEnabled) {
    const url = `http://${map.HTTPProxy}:${map.HTTPPort}`;
    result.HTTP_PROXY = url;
    result.http_proxy = url;
  }
  if (httpsEnabled) {
    const url = `http://${map.HTTPSProxy}:${map.HTTPSPort}`;
    result.HTTPS_PROXY = url;
    result.https_proxy = url;
  } else if (httpEnabled) {
    result.HTTPS_PROXY = result.HTTP_PROXY;
    result.https_proxy = result.HTTP_PROXY;
  }
  if (socksEnabled) {
    const url = `socks5://${map.SOCKSProxy}:${map.SOCKSPort}`;
    result.ALL_PROXY = url;
    result.all_proxy = url;
  }
  if (Object.keys(result).length > 0) {
    result.NO_PROXY = "127.0.0.1,localhost,::1";
    result.no_proxy = "127.0.0.1,localhost,::1";
  }
  return result;
}

function parseWindowsProxy(enableOut: string, serverOut: string): Record<string, string> {
  if (!/ProxyEnable\s+REG_DWORD\s+0x1\b/i.test(enableOut)) return {};
  const match = serverOut.match(/ProxyServer\s+REG_SZ\s+(.+)/i);
  if (!match) return {};
  const raw = match[1].trim();
  if (!raw) return {};

  const result: Record<string, string> = {};
  if (raw.includes("=")) {
    for (const part of raw.split(";")) {
      const [scheme, hostPort] = part.split("=").map((s) => s.trim());
      if (!hostPort) continue;
      if (scheme === "http") {
        const url = hostPort.includes("://") ? hostPort : `http://${hostPort}`;
        result.HTTP_PROXY = url;
        result.http_proxy = url;
      } else if (scheme === "https") {
        const url = hostPort.includes("://") ? hostPort : `http://${hostPort}`;
        result.HTTPS_PROXY = url;
        result.https_proxy = url;
      } else if (scheme === "socks") {
        const url = hostPort.includes("://") ? hostPort : `socks5://${hostPort}`;
        result.ALL_PROXY = url;
        result.all_proxy = url;
      }
    }
  } else {
    const url = raw.includes("://") ? raw : `http://${raw}`;
    result.HTTP_PROXY = url;
    result.http_proxy = url;
    result.HTTPS_PROXY = url;
    result.https_proxy = url;
  }

  if (Object.keys(result).length > 0) {
    result.NO_PROXY = "127.0.0.1,localhost,::1";
    result.no_proxy = "127.0.0.1,localhost,::1";
  }
  return result;
}

/**
 * Detects OS-level proxy configuration (e.g. Clash on macOS/Windows) so that
 * GUI-launched Node / CLI subprocesses inherit proxy settings automatically.
 */
export async function getSystemProxyEnv(): Promise<Record<string, string>> {
  if (hasExplicitProxyEnv(process.env)) return {};

  const now = Date.now();
  if (cachedSystemProxy && cachedSystemProxy.expiresAt > now) {
    return cachedSystemProxy.env;
  }

  let env: Record<string, string> = {};
  try {
    if (process.platform === "darwin") {
      const out = await runQuickCommand("scutil", ["--proxy"], 2000);
      env = parseMacScutilProxy(out);
    } else if (process.platform === "win32") {
      const key = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings";
      const [enableOut, serverOut] = await Promise.all([
        runQuickCommand("reg", ["query", key, "/v", "ProxyEnable"], 2000),
        runQuickCommand("reg", ["query", key, "/v", "ProxyServer"], 2000),
      ]);
      env = parseWindowsProxy(enableOut, serverOut);
    }
  } catch {
    env = {};
  }

  cachedSystemProxy = { expiresAt: now + PROXY_CACHE_TTL_MS, env };
  return env;
}

export async function buildProcessEnvWithProxy(
  extraEnv?: Record<string, string | undefined>
): Promise<NodeJS.ProcessEnv> {
  const sysProxy = await getSystemProxyEnv();
  return {
    ...sysProxy,
    ...process.env,
    ...extraEnv,
  };
}
