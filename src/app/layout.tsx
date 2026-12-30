import {UndoProvider} from "@/components/Undo";
import type { Metadata } from "next";
import "./globals.css";
import "./journal.css";
import { AppProvider } from "@/components/AppProvider";
import { Navbar } from "@/components/Navbar";
import { FloatingTasks } from "@/components/FloatingTasks";

export const metadata: Metadata = {
  title: "时文工坊 News2Class — 外刊分级精读与智能出题工作台",
  description:
    "开源本地英语外刊抓取、中英双语热点词云、中小学课标分级改编、智能出题与 A4 试卷打印工具",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="light" suppressHydrationWarning>
      <body className="min-h-screen antialiased">
        <AppProvider><UndoProvider>
          <Navbar />
          <div className="min-h-[calc(100vh-7rem)]">{children}</div>
          <footer
            className="print:hidden py-5 text-center text-xs border-t"
            style={{ color: "var(--n2c-text-muted)", borderColor: "var(--n2c-border)" }}
          >
            <div className="inline-flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1">
              <span>时文工坊 News2Class</span>
              <span className="opacity-40" aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <svg className="w-3.5 h-3.5 shrink-0 opacity-75" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
                </svg>
                <span>维护：</span>
                <a
                  href="https://lzcy.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold hover:underline"
                  style={{ color: "var(--n2c-text)" }}
                >
                  乐在橙研
                </a>
              </span>
              <span className="opacity-40" aria-hidden="true">·</span>
              <a
                href="https://github.com/lzcy-com/news2class"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:underline"
              >
                <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
                </svg>
                <span>GitHub 开源</span>
              </a>
            </div>
          </footer>
          <FloatingTasks />
        </UndoProvider></AppProvider>
      </body>
    </html>
  );
}
