#!/usr/bin/env bash
cd "$(dirname "$0")" || exit 1
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
# Clear macOS Gatekeeper quarantine flag from downloaded folders to avoid repeated Security popups
xattr -dr com.apple.quarantine . 2>/dev/null || true
if [[ -t 1 ]]; then clear; fi
if ! command -v node >/dev/null 2>&1 || ! node -e "require('node:sqlite')" 2>/dev/null; then
  echo ""
  echo "  时文工坊 News2Class · 乐在橙研（lzcy.com）"
  echo "  ──────────────────────────────────────────────────────────"
  echo "  请到 https://nodejs.org/zh-cn 下载并安装 Node.js 长期支持版"
  echo "  （LTS，推荐 24.x，保留 npm），然后重新打开本脚本。"
  echo ""
elif [[ ! -f scripts/start.cjs ]]; then
  echo ""
  echo "  缺少启动文件。请完整下载或克隆时文工坊，保留 scripts 文件夹。"
  echo ""
else
  node scripts/start.cjs && exit 0
fi
if [[ -t 0 ]]; then read -r -p "  按回车键关闭窗口…" _; fi
exit 1
