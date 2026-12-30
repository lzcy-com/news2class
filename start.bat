@echo off
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
cls
where node >nul 2>&1
if errorlevel 1 goto :need_node
node -e "require('node:sqlite')" >nul 2>&1
if errorlevel 1 goto :need_node
if not exist "scripts\start.cjs" (
  echo.
  echo   缺少启动文件。请完整下载或克隆时文工坊，保留 scripts 文件夹。
  echo.
  pause
  exit /b 1
)
node scripts\start.cjs
if errorlevel 1 (
  pause
  exit /b 1
)
exit /b 0

:need_node
echo.
echo   时文工坊 News2Class · 乐在橙研（lzcy.com）
echo   ──────────────────────────────────────────────────────────
echo   请到 https://nodejs.org/zh-cn 下载并安装 Node.js 长期支持版
echo   （LTS，推荐 24.x，保留 npm），然后重新打开本脚本。
echo.
pause
exit /b 1
