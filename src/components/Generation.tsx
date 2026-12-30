import { useRef, useEffect, useState } from "react";
import { notifyTaskStarted } from "./FloatingTasks";
import { TaskProgress } from "./TaskProgress";
import type { TaskLogItem } from "@/lib/tasks/manager";

type Log = {
  label: string;
  description: string;
  isAdapt: boolean;
  submitted: boolean;
  command: string;
  status: string;
  count: number;
  chars: number;
  done: boolean;
  failed: boolean;

};

export function useGeneration() {
  const [logs, set] = useState<Log[]>([]);
  async function run(url: string, body: object, label: string, description?: string,group?:string) {
    const isAdapt = url === "/api/adapt";
    const desc = description || label;
    const patch = (value: Partial<Log>) =>
      set((prev) => prev.map((log) => (log.label === label ? { ...log, ...value } : log)));
    set((prev) => [
      ...prev,
      {
        label,
        description: desc,
        isAdapt,
        submitted: false,
        command: "",
        status: "正在连接 AI 引擎…",
        chars: 0,
        count: 0,
        done: false,
        failed: false,
      },
    ]);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson",...(group?{"x-generation-group":group}:{}) },
        body: JSON.stringify(body),
      });
      if (!res.body || !res.headers.get("content-type")?.includes("ndjson")) {
        const data = await res.json();
        if (!res.ok) throw Error(data.error);
        patch({ submitted: true, done: true });
        return data;
      }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let pending = "";
      let output = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) throw Error("生成中断，请重试");
        const lines = (pending + value).split("\n");
        pending = lines.pop()!;
        for (const line of lines) {
          const event = JSON.parse(line);
          if(event.type==="started")notifyTaskStarted();
          if (event.type === "result") {
            patch({ submitted: true, done: true });
            return event.value;
          }
          if (event.type === "error") throw Error(event.value);
          if (event.type === "command")
            patch({ submitted: true, command: event.value, status: "已提交任务请求，AI 正在处理…" });
          if (event.type === "status") {
            if(event.value.includes("重新生成")){
              output="";
              patch({count:0,chars:0});
            }
            patch({submitted:true,status:event.value});
          }
          if (event.type === "output") {
            output += event.value;
            const count =
              output.match(isAdapt ? /"en"\s*:/g : /"explanation_zh"\s*:\s*"(?:[^"\\]|\\.)*"/g)?.length ?? 0;
            patch({ submitted: true, chars: output.length, count });
          }
        }
      }
    } catch (error) {
      patch({ failed: true });
      throw error;
    }
  }
  return {run,logs,reset:()=>set([])};
}

export function Generation({
  logs,
  active,
  total = 1,
}: {
  logs: Log[];
  active: boolean;
  total?: number;
}) {
  const startedAt = useRef<number>(Date.now());
  useEffect(() => {
    if (active) startedAt.current = Date.now();
  }, [active]);

  if (!logs.length || !active) return null;

  const first=logs[0];
  const items: TaskLogItem[] = [];
  if (!first.isAdapt) {
    const {done,chars,count,submitted,description}=first;
    const received=Math.min(total,count);
    const headline=done?"正在保存试卷":first.label==="补题"?"正在补题":"正在生成整份试卷";
    const detail=done?"正在保存收到的题目":chars?description:submitted?"AI 正在处理"+description:"正在提交出题要求…";
    return <div className="mt-3"><TaskProgress compact status="running" startedAt={startedAt.current}
      percent={done?100:Math.floor(received*100/total)}
      headline={headline+"（"+(done?total:received)+" / "+total+" 题）"}
      detail={detail+(chars&&!done?" · 已收到 "+chars+" 字符":"")}/></div>;
  }
  const percent=first.done?96:first.chars?Math.min(90,Math.round(first.chars/18)):8;
  const headline=first.done?"正在核对并保存分级文章":first.chars?"正在生成分级正文":"正在改写分级文章";
  {
    const reqText = `「${first.description}」分级改写请求`;
    if (first.failed) {
      items.push({ status: "error", text: `${reqText}生成未完成，请重试` });
    } else if (!first.submitted) {
      items.push({ status: "running", text: `正在连接 AI 引擎，准备提交${reqText}…` });
    } else if (first.done) {
      items.push({ status: "done", text: `已提交${reqText}` });
      items.push({
        status: "highlight",
        text: `已完成分级正文创作${first.count ? `（共 ${first.count} 段）` : ""}`,
      });
      items.push({ status: "running", text: "正在核对词数与可读性指标并保存…" });
    } else if (/梳理长文|重新生成/.test(first.status)) {
      items.push({status:"running",text:first.status});
    } else if (first.chars > 0) {
      items.push({ status: "done", text: `已提交${reqText}` });
      items.push({
        status: "running",
        text: `AI 正在输出改写内容（${first.count ? `已收到 ${first.count} 段正文 · ` : ""}已接收 ${first.chars} 字符）…`,
      });
    } else {
      items.push({ status: "done", text: `已提交${reqText}` });
      items.push({ status: "running", text: "AI 正在按目标年级词汇与语法考纲改写正文…" });
    }
  }

  return (
    <div className="mt-3">
      <TaskProgress
        compact
        status="running"
        percent={percent}
        headline={headline}
        items={items}
        startedAt={startedAt.current}
      />
    </div>
  );
}
