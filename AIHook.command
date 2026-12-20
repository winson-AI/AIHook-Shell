#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! command -v node >/dev/null 2>&1; then
  print "请先安装 Node.js 22.14 或更高版本。"
  exit 1
fi
if [[ ! -f dist/index.html ]]; then
  print "请在项目目录执行 npm ci 和 npm run build。"
  exit 1
fi
print "正在打开 AIHook Shell。使用期间请保留服务窗口，按 Control + C 可停止。"
exec node server/start.mjs --open
