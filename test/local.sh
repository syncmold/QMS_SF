#!/usr/bin/env bash
# 本機開發：啟動這台電腦的資料庫、產生只連本機的網頁、在 http://localhost:8790 打開。Ctrl+C 結束。
#   bash test/local.sh          開始
#   bash test/local.sh build    只重新產生網頁（改了程式後跑這個，再重新整理瀏覽器）
#   bash test/local.sh reset    把本機資料庫清空重建
#   bash test/local.sh stop     停止資料庫，資料留著
set -euo pipefail
cd "$(dirname "$0")/.."
# 測試帳號的密碼：第一次自動產生，只放在這台電腦的 .env.local（不進版控）
grep -qs '^QMS_TEST_PW=' .env.local || echo "QMS_TEST_PW=$(node -p 'require("crypto").randomBytes(12).toString("hex")')" >>.env.local
export QMS_TEST_PW="$(sed -n 's/^QMS_TEST_PW=//p' .env.local | tr -d '\r' | head -1)"
if [ -n "${WINDIR:-}" ]; then   # Windows：資料庫跑在 WSL 裡
  export MSYS_NO_PATHCONV=1 WSLENV="QMS_TEST_PW:${WSLENV:-}"; DISTRO="${QMS_WSL:-Ubuntu-24.04}"; DIR="$(pwd -W)"
  db() { wsl.exe -d "$DISTRO" --cd "$DIR" -- bash test/local-db.sh "$@"; }
else db() { bash test/local-db.sh "$@"; }; fi
build() { local k; k="$(db key | tr -d '\r\0')"; [ -n "$k" ] || { echo '✘ 讀不到本機金鑰，資料庫沒啟動？' >&2; exit 1; }; QMS_LOCAL_KEY="$k" bash test/build-site.sh; }
case "${1:-start}" in
  build) build ;;
  reset) db reset ;;
  stop) db stop ;;
  start)
    # WSL 沒有人用就會自己關機，資料庫會跟著停；網頁開著的期間留一個程式在裡面
    if [ -n "${WINDIR:-}" ]; then wsl.exe -d "$DISTRO" -- sleep infinity & KEEP=$!; trap 'kill "$KEEP" 2>/dev/null || true' EXIT; fi
    db up; build
    echo '測試帳號見 test/README.md，密碼在 .env.local；看資料表：http://localhost:54323'
    node test/serve.js dist-local 8790 ;;
  *) sed -n '3,6p' "$0"; exit 2 ;;
esac
