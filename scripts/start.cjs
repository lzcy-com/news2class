// Shared by the Windows, macOS and Linux launchers. Only Node built-ins before setup.
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const os = require("node:os");
const { spawn, spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");

process.chdir(path.join(__dirname, ".."));
const windows = process.platform === "win32";
const host = "127.0.0.1";
const base = windows
  ? process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local")
  : process.platform === "darwin"
    ? path.join(os.homedir(), "Library", "Application Support")
    : process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share");
const data = path.resolve(process.env.N2C_DATA_DIR || path.join(base, "News2Class"));
process.env.N2C_DATA_DIR = data;
const log = path.join(data, "server.log");
const lock = path.join(data, "launcher.json");
const build = ".next-launch";
const next = "node_modules/next/dist/bin/next";
const installHelp = "请到 https://nodejs.org/zh-cn 重新安装 Node.js 长期支持版（推荐 24.x），保留 npm 组件。";
let fd, server;

// ── Terminal UI Helpers ─────────────────────────────────────────────────────
const isTTY = Boolean(process.stdout.isTTY);
const useColor = isTTY && !process.env.NO_COLOR;
const ansi = (code, text) => (useColor ? `\x1b[${code}m${text}\x1b[0m` : text);
const c = {
  bold: (t) => ansi("1", t),
  dim: (t) => ansi("2", t),
  orange: (t) => ansi("38;5;208", t),
  amber: (t) => ansi("33", t),
  green: (t) => ansi("32", t),
  cyan: (t) => ansi("36", t),
  red: (t) => ansi("31", t),
  underline: (t) => ansi("4", t),
};

function displayWidth(str) {
  const plain = str.replace(/\x1b\[[0-9;]*m/g, "");
  let w = 0;
  for (const ch of plain) {
    const cp = ch.codePointAt(0);
    w += cp > 0x2e7f ? 2 : 1;
  }
  return w;
}

function padRight(str, target) {
  return str + " ".repeat(Math.max(0, target - displayWidth(str)));
}

function shortHome(p) {
  const home = os.homedir();
  return p.startsWith(home) ? "~" + p.slice(home.length) : p;
}

const DIVIDER = "  " + c.dim("──────────────────────────────────────────────────────────");

function printBanner(version) {
  const inner = 56;
  const top = "  " + c.orange("╭" + "─".repeat(inner) + "╮");
  const bottom = "  " + c.orange("╰" + "─".repeat(inner) + "╯");
  const boxLine = (left, right = "") => {
    const space = Math.max(1, inner - 4 - displayWidth(left) - displayWidth(right));
    return (
      "  " +
      c.orange("│") +
      "  " +
      left +
      " ".repeat(space) +
      right +
      "  " +
      c.orange("│")
    );
  };
  console.log("");
  console.log(top);
  console.log(boxLine(c.bold(c.orange("时文工坊 · News2Class")), c.dim("v" + version)));
  console.log(boxLine(c.dim("外刊英语分级精读与智能出题工作台")));
  console.log(boxLine(c.dim("开发与维护  乐在橙研（lzcy.com）")));
  console.log(bottom);
  console.log("");
}

function stepOk(label, detail) {
  console.log(`  ${c.green("✓")}  ${c.bold(padRight(label, 10))} ${c.dim(detail)}`);
}

function stepInfo(label, detail) {
  console.log(`  ${c.amber("•")}  ${c.bold(padRight(label, 10))} ${detail}`);
}

function startSpinner(label, detail) {
  if (!isTTY) {
    stepInfo(label, detail);
    return {
      succeed(msg) { stepOk(label, msg); },
      fail(msg) { console.log(`  ${c.red("✗")}  ${c.bold(padRight(label, 10))} ${c.red(msg)}`); },
      update() {},
    };
  }
  const frames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
  let idx = 0;
  let text = detail;
  const render = () => {
    const frame = c.orange(frames[idx++ % frames.length]);
    process.stdout.write(`\r\x1b[2K  ${frame}  ${c.bold(padRight(label, 10))} ${c.dim(text)}`);
  };
  render();
  const timer = setInterval(render, 90);
  timer.unref();
  return {
    update(nextText) { text = nextText; render(); },
    succeed(msg) {
      clearInterval(timer);
      process.stdout.write(`\r\x1b[2K  ${c.green("✓")}  ${c.bold(padRight(label, 10))} ${c.dim(msg)}\n`);
    },
    fail(msg) {
      clearInterval(timer);
      process.stdout.write(`\r\x1b[2K  ${c.red("✗")}  ${c.bold(padRight(label, 10))} ${c.red(msg)}\n`);
    },
  };
}

function printReadySummary({ url, version, totalRaw, totalAdapted }) {
  const row = (label, value) => `  ${padRight(c.dim(label), 12)} ${value}`;
  console.log("");
  console.log(DIVIDER);
  console.log(`  ${c.green("●")} ${c.bold("服务已就绪")}  ${c.dim(`News2Class v${version}`)}`);
  console.log("");
  console.log(row("访问地址", c.bold(c.cyan(c.underline(url)))));
  console.log(
    row(
      "本机资料",
      `文章库 ${c.bold(String(totalRaw))} 篇` +
        (Number.isInteger(totalAdapted) && totalAdapted > 0 ? ` · 备课 ${c.bold(String(totalAdapted))} 篇` : "")
    )
  );
  console.log(row("资料目录", c.dim(shortHome(data))));
  console.log(row("开源仓库", c.dim("https://github.com/lzcy-com/news2class")));
  console.log("");
  if (!totalRaw) {
    console.log(`  ${c.amber("★")} ${c.dim("首次使用请点击「拉取文章」。仅抓取原文无需 AI，翻译与出题请先在「系统设置」配置 AI。")}`);
  }
  console.log(`  ${c.dim("提示：请保留此窗口运行（可最小化），结束使用时按 Ctrl+C 停止服务。")}`);
  console.log(DIVIDER);
  console.log("");
}

// ── Core Utilities ──────────────────────────────────────────────────────────
function read(file) {
  try { return fs.readFileSync(file, "utf8").trim(); } catch { return ""; }
}

function openBrowser(port) {
  const url = "http://" + host + ":" + port;
  if (process.env.N2C_NO_OPEN === "1") return;
  const command = windows ? "rundll32.exe" : process.platform === "darwin" ? "open" : "xdg-open";
  const child = spawn(command, windows ? ["url.dll,FileProtocolHandler", url] : [url], {
    stdio: "ignore",
    detached: true,
    windowsHide: true,
  });
  child.on("error", () => console.log("  请手动在浏览器中打开：" + url));
  child.unref();
}

function acquire() {
  let prev;
  try { prev = JSON.parse(read(lock)); } catch {}
  if (fs.existsSync(lock) && !Number.isSafeInteger(prev?.pid)) {
    throw Error("启动记录异常，请确认已关闭启动窗口后移除 launcher.json 再试。");
  }
  if (Number.isSafeInteger(prev?.pid) && prev.pid > 0) {
    try {
      process.kill(prev.pid, 0);
      if (Number.isInteger(prev.port)) {
        const url = "http://" + host + ":" + prev.port;
        stepOk("运行状态", "本文件夹的时文工坊已在运行，正在为您打开页面");
        console.log("");
        console.log(DIVIDER);
        console.log(`  访问地址   ${c.bold(c.cyan(c.underline(url)))}`);
        console.log(`  ${c.dim("请保留原来的启动窗口运行。")}`);
        console.log(DIVIDER);
        console.log("");
        openBrowser(prev.port);
      } else {
        stepInfo("运行状态", "正在准备程序，请查看原来的启动窗口。");
      }
      return false;
    } catch (e) {
      if (e.code !== "ESRCH") throw e;
      fs.unlinkSync(lock);
    }
  }
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid }), { flag: "wx" });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.once(signal, () => {
      console.log("\n  " + c.dim("时文工坊已停止运行，感谢使用。") + "\n");
      process.exit(0);
    });
  }
  process.on("exit", () => {
    try { if (JSON.parse(read(lock)).pid === process.pid) fs.unlinkSync(lock); } catch {}
  });
  return true;
}

function runAsync(command, args, logFd) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      stdio: ["ignore", logFd ?? "ignore", logFd ?? "ignore"],
      windowsHide: true,
    });
    child.on("close", (code) => resolve(code === 0));
    child.on("error", () => resolve(false));
  });
}

function npmSync(args, quiet = false) {
  const command = windows ? process.env.ComSpec || "cmd.exe" : "npm";
  const result = spawnSync(command, windows ? ["/d", "/c", "npm.cmd", ...args] : args, {
    stdio: ["ignore", quiet ? "ignore" : fd, fd],
    windowsHide: true,
  });
  return result.status === 0;
}

function npmAsync(args) {
  const command = windows ? process.env.ComSpec || "cmd.exe" : "npm";
  return runAsync(command, windows ? ["/d", "/c", "npm.cmd", ...args] : args, fd);
}

function validTree() {
  if (!fs.existsSync(next)) return false;
  const pkg = require("../package.json");
  const packages = require("../package-lock.json").packages;
  for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) {
    const dir = "node_modules/" + name;
    const raw = read(dir + "/package.json");
    try {
      const installed = JSON.parse(raw);
      if (installed.version !== packages[dir]?.version) return false;
      if (installed.main && !fs.existsSync(path.join(dir, installed.main))) require.resolve(name);
    } catch { return false; }
  }
  return (
    npmSync(["ls", "--all", "--include=dev", "--include=optional"], true) &&
    spawnSync(process.execPath, ["-e", "require('@tailwindcss/oxide');require('lightningcss');require('msedge-tts')"], {
      stdio: ["ignore", "ignore", fd],
    }).status === 0
  );
}

function fingerprint(files) {
  const hash = createHash("sha256").update([process.platform, process.arch, process.versions.modules].join("/"));
  for (const file of files) hash.update(file).update(fs.readFileSync(file));
  return hash.digest("hex");
}

function inheritSystemProxy() {
  if (
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    process.env.ALL_PROXY ||
    process.env.all_proxy
  ) {
    process.env.NODE_USE_ENV_PROXY = process.env.NODE_USE_ENV_PROXY || "1";
    return;
  }
  try {
    if (process.platform === "darwin") {
      const res = spawnSync("scutil", ["--proxy"], { encoding: "utf8", timeout: 2000 });
      if (res.status !== 0 || !res.stdout) return;
      const map = {};
      for (const line of res.stdout.split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Za-z0-9]+)\s*:\s*(.+?)\s*$/);
        if (m) map[m[1]] = m[2];
      }
      const httpUrl = map.HTTPEnable === "1" && map.HTTPProxy && map.HTTPPort ? `http://${map.HTTPProxy}:${map.HTTPPort}` : "";
      const httpsUrl = map.HTTPSEnable === "1" && map.HTTPSProxy && map.HTTPSPort ? `http://${map.HTTPSProxy}:${map.HTTPSPort}` : httpUrl;
      const socksUrl = map.SOCKSEnable === "1" && map.SOCKSProxy && map.SOCKSPort ? `socks5://${map.SOCKSProxy}:${map.SOCKSPort}` : "";
      if (httpUrl) { process.env.HTTP_PROXY = httpUrl; process.env.http_proxy = httpUrl; }
      if (httpsUrl) { process.env.HTTPS_PROXY = httpsUrl; process.env.https_proxy = httpsUrl; }
      if (socksUrl) { process.env.ALL_PROXY = socksUrl; process.env.all_proxy = socksUrl; }
      if (httpUrl || httpsUrl || socksUrl) {
        process.env.NO_PROXY = "127.0.0.1,localhost,::1";
        process.env.no_proxy = "127.0.0.1,localhost,::1";
        process.env.NODE_USE_ENV_PROXY = "1";
      }
    } else if (windows) {
      const key = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings";
      const en = spawnSync("reg", ["query", key, "/v", "ProxyEnable"], { encoding: "utf8", timeout: 2000, windowsHide: true });
      if (!/ProxyEnable\s+REG_DWORD\s+0x1\b/i.test(en.stdout || "")) return;
      const sv = spawnSync("reg", ["query", key, "/v", "ProxyServer"], { encoding: "utf8", timeout: 2000, windowsHide: true });
      const m = (sv.stdout || "").match(/ProxyServer\s+REG_SZ\s+(.+)/i);
      if (!m) return;
      const raw = m[1].trim();
      if (!raw) return;
      if (raw.includes("=")) {
        for (const part of raw.split(";")) {
          const [scheme, hostPort] = part.split("=").map((s) => s.trim());
          if (!hostPort) continue;
          const url = hostPort.includes("://") ? hostPort : `${scheme === "socks" ? "socks5" : "http"}://${hostPort}`;
          if (scheme === "http") { process.env.HTTP_PROXY = url; process.env.http_proxy = url; }
          if (scheme === "https") { process.env.HTTPS_PROXY = url; process.env.https_proxy = url; }
          if (scheme === "socks") { process.env.ALL_PROXY = url; process.env.all_proxy = url; }
        }
      } else {
        const url = raw.includes("://") ? raw : `http://${raw}`;
        process.env.HTTP_PROXY = url; process.env.http_proxy = url;
        process.env.HTTPS_PROXY = url; process.env.https_proxy = url;
      }
      process.env.NO_PROXY = "127.0.0.1,localhost,::1";
      process.env.no_proxy = "127.0.0.1,localhost,::1";
      process.env.NODE_USE_ENV_PROXY = "1";
    }
  } catch {}
}

function preferDomesticNpmMirror() {
  if (process.env.N2C_NPM_MIRROR === "0") return false;
  if (process.env.N2C_NPM_MIRROR === "1") return true;
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    if (/^(Asia\/(Shanghai|Chongqing|Harbin|Urumqi)|PRC)$/i.test(tz)) return true;
  } catch {}
  return /^zh[_-]CN/i.test(process.env.LANG || process.env.LC_ALL || "");
}

async function prepare() {
  const manifests = ["package.json", "package-lock.json"];
  const installed = "node_modules/.n2c-installed";
  const signature = fingerprint(manifests);
  const previous = read(installed);
  const repair = (previous && previous !== signature) || !validTree();

  if (repair) {
    const mirrorUrl = process.env.N2C_NPM_REGISTRY || "https://registry.npmmirror.com";
    const useMirrorFirst = preferDomesticNpmMirror();
    const spin = startSpinner(
      "依赖组件",
      useMirrorFirst ? "正在安装依赖（国内镜像 npmmirror），请保持联网…" : "正在安装依赖，请保持联网…"
    );
    const flags = [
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
    const firstArgs = useMirrorFirst ? [...flags, "--registry=" + mirrorUrl] : flags;
    const secondArgs = useMirrorFirst
      ? [...flags, "--registry=https://registry.npmjs.org"]
      : [...flags, "--registry=" + mirrorUrl];
    if (!(await npmAsync(firstArgs))) {
      spin.update(useMirrorFirst ? "国内镜像未完成，正切换官方源重试…" : "下载未完成，正通过国内镜像重试…");
      if (!(await npmAsync(secondArgs))) {
        spin.fail("组件安装失败");
        throw Error("组件安装失败。请检查网络、磁盘空间和文件夹写入权限，再重新启动。");
      }
    }
    if (!validTree()) {
      spin.fail("组件校验失败");
      throw Error("组件校验失败。请确认使用官方 Node.js 安装包并完整下载项目。");
    }
    spin.succeed("安装并校验通过");
  } else {
    stepOk("依赖组件", "检查通过");
  }
  fs.writeFileSync(installed, signature);

  const sources = fs
    .readdirSync("src", { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => path.join(f.parentPath, f.name))
    .sort();
  const inputs = [...manifests, "next.config.ts", "postcss.config.mjs", "tsconfig.json", "tsconfig.launch.json", ...sources];
  const stamp = build + "/.n2c-version";
  if (repair || read(stamp) !== fingerprint(inputs) || !read(build + "/BUILD_ID") || !fs.existsSync(build + "/server/app/page.js")) {
    const spin = startSpinner("页面资源", "正在构建页面，首次启动或更新后需要稍等…");
    fs.rmSync(stamp, { force: true });
    // Next writes the active distDir into this shared development type reference.
    const envTypes = "next-env.d.ts";
    const original = fs.existsSync(envTypes) && fs.readFileSync(envTypes);
    const ok = await runAsync(process.execPath, [next, "build"], fd);
    if (original && read(envTypes).includes(build + "/types/")) fs.writeFileSync(envTypes, original);
    if (!ok) {
      spin.fail("页面构建失败");
      throw Error("页面准备失败。请检查文件是否完整、磁盘空间是否充足。");
    }
    fs.writeFileSync(stamp, fingerprint(inputs));
    spin.succeed("构建完成");
  } else {
    stepOk("页面资源", "准备完成");
  }
}

async function start() {
  const pkgVersion = (() => {
    try { return require("../package.json").version || "1.0.0"; } catch { return "1.0.0"; }
  })();
  printBanner(pkgVersion);
  inheritSystemProxy();

  try { require("node:sqlite"); } catch { throw Error(installHelp); }
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 13) || (major === 23 && minor < 4)) throw Error(installHelp);
  stepOk(
    "运行环境",
    `Node ${process.version}` + (process.env.HTTPS_PROXY ? " · 已自动识别系统代理" : "")
  );

  for (const name of ["package.json", "package-lock.json", "src/app/page.tsx", "public", "tsconfig.launch.json"]) {
    if (!fs.existsSync(name)) throw Error("缺少 " + name + "，请重新完整下载项目。");
  }
  fs.mkdirSync(data, { recursive: true, mode: 0o700 });
  fs.mkdirSync(path.join(data, "audio"), { recursive: true });
  fs.mkdirSync(path.join(data, "images"), { recursive: true });
  if (!acquire()) return;
  fd = fs.openSync(log, "w");

  Object.assign(process.env, { N2C_LAUNCH: "1", NEXT_TELEMETRY_DISABLED: "1", NODE_ENV: "production" });
  if (!npmSync(["--version"], true)) throw Error(installHelp);
  await prepare();

  const database = path.join(data, "news2class.db");
  const original = path.resolve("data", "news2class.db");
  if (!fs.existsSync(database) && fs.existsSync(original)) {
    const { DatabaseSync } = require("node:sqlite");
    const source = new DatabaseSync(original, { readOnly: true });
    const tmp = database + "." + process.pid + ".partial";
    try {
      source.prepare("VACUUM INTO ?").run(tmp);
      fs.renameSync(tmp, database);
    } finally { source.close(); }
    stepOk("数据迁移", "已导入本文件夹的备课资料，原数据库保留");
  }

  const spin = startSpinner("本地服务", "正在启动并检查本机数据库…");
  const app = require("next")({ dev: false, hostname: host });
  await app.prepare();
  server = http.createServer(app.getRequestHandler());
  for (let port = 3000; ; port++) {
    try {
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => { server.off("error", reject); resolve(); });
      });
      break;
    } catch (e) {
      if (e.code !== "EADDRINUSE" || port >= 3010) {
        spin.fail("端口占用");
        throw e;
      }
    }
  }
  const port = server.address().port;
  globalThis.__news2classStartedAt = Date.now();
  globalThis.__news2classRestart = () => {
    let respawned = false;
    const finish = () => {
      if (respawned) return;
      respawned = true;
      try {
        if (JSON.parse(read(lock)).pid === process.pid) fs.unlinkSync(lock);
      } catch {}
      console.log("\n  " + c.orange("↻") + " " + c.bold("在线更新完成，正在重启时文工坊服务…") + "\n");
      const child = spawn(process.execPath, [__filename], {
        cwd: process.cwd(),
        env: { ...process.env, N2C_NO_OPEN: "1" },
        detached: true,
        stdio: "inherit",
        windowsHide: true,
      });
      child.unref();
      process.exit(0);
    };
    if (server) {
      if (typeof server.closeAllConnections === "function") server.closeAllConnections();
      server.close(() => finish());
      setTimeout(finish, 800).unref();
    } else {
      finish();
    }
  };
  const url = "http://" + host + ":" + port;
  const request = async (route) => {
    const res = await fetch(url + route, { signal: AbortSignal.timeout(30000), redirect: "error" });
    if (!res.ok) {
      const error = await res.json().catch(() => ({}));
      throw Error("无法加载 " + route + "。" + (error.error || "请检查资料文件夹的读写权限。"));
    }
    return res;
  };
  const page = await (await request("/")).text();
  const info = await (await request("/api/news")).json();
  if (!page.includes("时文工坊") || !Number.isInteger(info.stats?.totalRaw)) {
    spin.fail("初始化未完成");
    throw Error("文章库初始化未完成，请重新启动。");
  }
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, port }));
  spin.succeed(`已启动（端口 ${port}）`);

  printReadySummary({
    url,
    version: pkgVersion,
    totalRaw: info.stats.totalRaw,
    totalAdapted: info.stats.totalAdapted,
  });
  openBrowser(port);
}

start().catch((e) => {
  console.error("");
  console.error(
    "  " + c.red("✗ 启动未完成："),
    e.code === "EACCES" || e.code === "EPERM" || e.code === "EROFS"
      ? "请把整个文件夹移到有写入权限的位置，再重新启动。"
      : e.code === "EADDRINUSE"
        ? "本机端口 3000 至 3010 均已占用，请关闭不用的服务再试。"
        : e.message
  );
  if (fd !== undefined) {
    fs.writeSync(fd, "\n" + e.stack + "\n");
    console.error("  " + c.dim("排查详情见 " + log));
  }
  console.error("");
  process.exit(1);
});
