import type { FetchMode } from "@/lib/db/types";

export interface TaskStep {
  id: string;
  label: string;
  state: "pending" | "active" | "done";
}

export interface TaskLogItem {
  text: string;
  status: "running" | "done" | "highlight" | "muted" | "error";
}

export interface BackgroundTask {
  id: string;
  kind: "collect"|"backfill"|"generation";
  title: string;
  href: string;
  mode: FetchMode;
  status: "running" | "done" | "error" | "stopped";
  group?:string;
  percent: number;
  headline: string;
  detail: string;
  steps: TaskStep[];
  items: TaskLogItem[];
  startedAt: number;
  finishedAt?: number;
  result?: {
    totalInserted: number;
    sourceResults: Array<{ sourceId: string; inserted: number; error?: string }>;
    graded?:number; gradeFailed?:number;
    enrichedCount: number;
    prepared: number;
    failedCount: number;
    enrichNote?: string;
  };
  error?: string;
}

declare global {
  // eslint-disable-next-line no-var
  var __n2cTasks: Map<string, BackgroundTask> | undefined;
}

function store(): Map<string, BackgroundTask> {
  if (!global.__n2cTasks) {
    global.__n2cTasks = new Map();
  }
  return global.__n2cTasks;
}

export function getActiveTask(kind: BackgroundTask["kind"]): BackgroundTask | null {
  for (const t of store().values()) {
    if (t.kind === kind && t.status === "running") return t;
  }
  return null;
}

export function getLatestTask(kind: BackgroundTask["kind"]): BackgroundTask | null {
  let latest: BackgroundTask | null = null;
  for (const t of store().values()) {
    if (t.kind !== kind) continue;
    if (!latest || t.startedAt > latest.startedAt) latest = t;
  }
  return latest;
}

export function listAllTasks(): BackgroundTask[] {
  const now = Date.now();
  return Array.from(store().values())
    .filter((t) => t.status === "running" || (t.finishedAt && now - t.finishedAt < 30 * 60_000))
    .sort((a, b) => b.startedAt - a.startedAt);
}

export function createTask(task: BackgroundTask): BackgroundTask {
  store().set(task.id, task);
  // Keep map tiny
  if (store().size > 10) {
    const oldest = Array.from(store().values())
      .filter((t) => t.status !== "running")
      .sort((a, b) => a.startedAt - b.startedAt)[0];
    if (oldest) store().delete(oldest.id);
  }
  return task;
}

export function pushTaskItem(task: BackgroundTask, item: TaskLogItem) {
  task.items = [item, ...task.items].slice(0, 20);
}
