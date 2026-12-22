#!/usr/bin/env bash
# 產生整個測試站（dist-test/）：測試版 index.html ＋ 報告頁。Vercel（develop）和 GitHub Pages（main）都用這支，內容一致。
# 只放網頁需要的檔案；docs/、sql/、archive/ 和 CNAME（現有正式 QMS 的網址）都不帶。
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist-test
bash test/build-test.sh
mkdir -p dist-test/qc-report
cp -r qc-report/entry.html qc-report/standards.html qc-report/lib qc-report/vendor dist-test/qc-report/
