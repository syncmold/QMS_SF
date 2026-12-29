#!/usr/bin/env bash
# 產生整個測試站（dist-test/）：測試版 index.html ＋ 報告頁。GitHub Pages（main）和本機開發（test/local.sh）都用這支，內容一致。
# 只放網頁需要的檔案；docs/、sql/、archive/ 和 CNAME（現有正式 QMS 的網址）都不帶。
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=dist-test; [ -z "${QMS_LOCAL_KEY:-}" ] || OUT=dist-local
rm -rf "$OUT"
bash test/build-test.sh
mkdir -p "$OUT/qc-report"
cp -r qc-report/entry.html qc-report/standards.html qc-report/audit.html qc-report/lib qc-report/vendor "$OUT/qc-report/"
