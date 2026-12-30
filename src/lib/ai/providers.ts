import type { AIProviderId, RemoteProviderConfig } from "@/lib/db/types";

export interface RemoteProviderPreset {
  id: Exclude<AIProviderId, "gemini_cli" | "codex_cli" | "claude_cli" | "kimi_cli">;
  name: string;
  region: "国内" | "国际" | "通用";
  defaultBaseUrl: string;
  defaultModel: string;
  models: string[];
  keyHint: string;
}

export const REMOTE_PROVIDER_PRESETS: RemoteProviderPreset[] = [
  {
    id: "deepseek",
    name: "DeepSeek（深度求索）",
    region: "国内",
    defaultBaseUrl: "https://api.deepseek.com",
    defaultModel: "deepseek-flash",
    models: ["deepseek-flash", "deepseek-v4-pro"],
    keyHint: "在 platform.deepseek.com 创建 API Key",
  },
  {
    id: "qwen",
    name: "通义千问（阿里云百炼）",
    region: "国内",
    defaultBaseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    defaultModel: "qwen3.8-flash",
    models: ["qwen3.8-flash", "qwen3.7-plus", "qwen4-max", "qwen3.8-max", "qwen-plus"],
    keyHint: "在阿里云百炼控制台获取 DashScope API Key",
  },
  {
    id: "doubao",
    name: "豆包（字节火山方舟）",
    region: "国内",
    defaultBaseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    defaultModel: "doubao-seed-2-2-turbo-261215",
    models: ["doubao-seed-2-2-turbo-261215", "doubao-seed-2-1-lite-260915", "doubao-seed-2-1-pro-260915"],
    keyHint: "在火山方舟控制台创建 API Key（模型可填推理接入点 ID）",
  },
  {
    id: "kimi",
    name: "Kimi（月之暗面）",
    region: "国内",
    defaultBaseUrl: "https://api.moonshot.cn/v1",
    defaultModel: "kimi-k3.1-pro",
    models: ["kimi-k3.1-pro", "kimi-k3.1-pro-highspeed", "kimi-k3"],
    keyHint: "在 platform.moonshot.cn 创建 API Key",
  },
  {
    id: "zhipu",
    name: "智谱 GLM（BigModel）",
    region: "国内",
    defaultBaseUrl: "https://open.bigmodel.cn/api/paas/v4",
    defaultModel: "glm-5.3-flash",
    models: ["glm-5.3-flash", "glm-5.3-flashx", "glm-5.4"],
    keyHint: "在 open.bigmodel.cn 个人中心获取 API Key",
  },
  {
    id: "openai",
    name: "OpenAI（ChatGPT）",
    region: "国际",
    defaultBaseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-5.4-mini",
    models: ["gpt-5.4-mini", "gpt-4.1-mini", "gpt-4.1", "gpt-4o-mini", "gpt-4o"],
    keyHint: "在 platform.openai.com 创建 API Key",
  },
  {
    id: "custom_api",
    name: "自定义兼容接口（WorkBuddy / OpenRouter / Ollama）",
    region: "通用",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "openai/gpt-5.4-mini",
    models: ["openai/gpt-5.4-mini", "anthropic/claude-sonnet-5.5", "google/gemini-4-neon", "openai/gpt-4o-mini"],
    keyHint: "支持 WorkBuddy、OpenRouter、硅基流动、OneAPI、本地 Ollama 等任意 OpenAI 协议接口",
  },
];

export const LOCAL_CLI_PROVIDERS: Array<{
  id: "gemini_cli" | "codex_cli" | "claude_cli" | "kimi_cli";
  name: string;
  bin: string;
  installHint: string;
}> = [
  {
    id: "gemini_cli",
    name: "Gemini / Antigravity CLI",
    bin: "gemini",
    installHint: "npm i -g @google/gemini-cli",
  },
  {
    id: "codex_cli",
    name: "Codex CLI",
    bin: "codex",
    installHint: "npm i -g @openai/codex",
  },
  {
    id: "claude_cli",
    name: "Claude Code CLI",
    bin: "claude",
    installHint: "npm i -g @anthropic-ai/claude-code",
  },
  {
    id: "kimi_cli",
    name: "Kimi CLI",
    bin: "kimi",
    installHint: "安装本机 kimi 命令行工具并加入 PATH",
  },
];

export function isLocalCliProvider(id: AIProviderId): boolean {
  return id === "gemini_cli" || id === "codex_cli" || id === "claude_cli" || id === "kimi_cli";
}

export function getRemotePreset(id: AIProviderId): RemoteProviderPreset | undefined {
  return REMOTE_PROVIDER_PRESETS.find((p) => p.id === id);
}

export function defaultRemoteConfig(id: AIProviderId): RemoteProviderConfig {
  const preset = getRemotePreset(id);
  return {
    apiKey: "",
    baseUrl: preset?.defaultBaseUrl || "",
    model: preset?.defaultModel || "",
  };
}

// Only replace retired catalog IDs on their original service. Private gateways
// may route the same names to completely different deployments.
const retiredModels: Partial<Record<RemoteProviderPreset["id"], Record<string, string>>> = {
  deepseek: { "deepseek-chat": "deepseek-flash", "deepseek-reasoner": "deepseek-v4-pro" },
  doubao: {
    "doubao-seed-1-6-250615": "doubao-seed-2-1-lite-260915",
    "doubao-1-5-pro-32k-250115": "doubao-seed-2-1-pro-260915",
    "doubao-1-5-lite-32k-250115": "doubao-seed-2-1-lite-260915",
  },
  kimi: {
    "kimi-k2-0711-preview": "kimi-k3.1-pro",
    "moonshot-v1-8k": "kimi-k3",
    "moonshot-v1-32k": "kimi-k3",
  },
  custom_api: {
    "anthropic/claude-3.5-sonnet": "anthropic/claude-sonnet-5.5",
    "google/gemini-2.5-flash": "google/gemini-4-neon",
  },
};

export function currentProviderConfigs(configs: Record<string, RemoteProviderConfig>) {
  const result = { ...configs };
  for (const { id, defaultBaseUrl } of REMOTE_PROVIDER_PRESETS) {
    const saved = configs?.[id];
    const replacements = retiredModels[id];
    if (!saved?.model || !replacements || !Object.hasOwn(replacements, saved.model)) continue;
    const base = (saved.baseUrl || defaultBaseUrl).replace(/\/+$/, "");
    if (base === defaultBaseUrl || (id === "deepseek" && base === defaultBaseUrl + "/v1")) {
      result[id] = { ...saved, model: replacements[saved.model] };
    }
  }
  return result;
}
