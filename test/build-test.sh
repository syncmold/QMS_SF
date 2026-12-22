#!/usr/bin/env bash
# 產生「測試環境版」QMS：index.html 換成測試 Supabase（qms-sf-test），輸出到 dist-test/index.html。
# 原本的 index.html（正式設定）不改。
set -euo pipefail
cd "$(dirname "$0")/.."
TEST_URL='https://rjxdicfvzmefzsuwhcwu.supabase.co'
TEST_KEY='sb_publishable_h2GlUMSLPQogqcKzMkQG0Q_O6rXNDvX'
mkdir -p dist-test
sed -e "s#^const SUPABASE_URL = '.*';#const SUPABASE_URL = '${TEST_URL}';#" \
    -e "s#^const SUPABASE_KEY = '.*';#const SUPABASE_KEY = '${TEST_KEY}';#" \
    -e "s#^const OMS_IDENTITY_URL = '.*';#const OMS_IDENTITY_URL = '${TEST_URL}';#" \
    -e "s#^const OMS_IDENTITY_KEY = '.*';#const OMS_IDENTITY_KEY = '${TEST_KEY}';#" \
    index.html > dist-test/index.html
# 保險：主程式裡不可以再出現正式專案
if grep -q 'vwusebvvsqyjydddupit\|drfqoraijhzvvllncbei' dist-test/index.html; then
  echo '✘ 成品裡還有正式專案網址，停止' >&2; exit 1
fi
# 加上測試環境的登入替身（插在 </body> 前）
node -e '
const fs = require("fs");
const p = "dist-test/index.html";
let s = fs.readFileSync(p, "utf8");
const i = s.lastIndexOf("</body>");
if (i < 0) { console.error("找不到 </body>"); process.exit(1); }
s = s.slice(0, i) + fs.readFileSync("test/test-env-patch.html", "utf8") + "\n" + s.slice(i);
fs.writeFileSync(p, s);
'
# 插入後再查一次：網頁一律不直接連正式專案（正式授權只由 oms-login 後端去問）
if grep -q 'vwusebvvsqyjydddupit\|drfqoraijhzvvllncbei' dist-test/index.html; then echo '✘ 出現正式專案網址，停止' >&2; exit 1; fi
echo "✔ dist-test/index.html"
