"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Newspaper,
  NotebookPen,
  Download,
  Settings,
} from "lucide-react";

export function Navbar() {
  const path = usePathname();
  return (
    <header className="press no-print">
      <div>
        <Link href="/" className="mast">
          <img src="/news2class.png" width={42} height={42} alt="" />
          时文工坊
        </Link>
        <nav aria-label="主要功能" className="journal-tabs">
          <Link
            href="/"
            aria-current={path === "/" || path.startsWith("/news/") ? "page" : undefined}
          >
            <Newspaper size={18} />文章库
          </Link>
          <Link
            href="/library"
            aria-current={/^\/(articles|library)/.test(path) ? "page" : undefined}
          >
            <NotebookPen size={18} />
            我的备课
          </Link>
          <Link href="/collect" aria-current={path.startsWith("/collect")?"page":undefined}>
            <Download size={18}/>拉取文章
          </Link>
          <Link href="/settings" aria-current={path.startsWith("/settings")?"page":undefined}>
            <Settings size={18}/>系统设置
          </Link>
        </nav>
      </div>
    </header>
  );
}
