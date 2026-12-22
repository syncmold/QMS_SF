#!/usr/bin/env bash
# 產生「測試環境版」QMS：index.html 換成測試 Supabase（qms-sf-test，蘇州在用），輸出到 dist-test/index.html。
# 帶 QMS_LOCAL_KEY 時改產生「本機開發版」：只連這台電腦的資料庫，輸出到 dist-local/index.html（由 test/local.sh 呼叫）。
# 原本的 index.html（正式設定）不改。
set -euo pipefail
cd "$(dirname "$0")/.."
TEST_URL='https://rjxdicfvzmefzsuwhcwu.supabase.co'
TEST_KEY='sb_publishable_h2GlUMSLPQogqcKzMkQG0Q_O6rXNDvX'
BAD='vwusebvvsqyjydddupit\|drfqoraijhzvvllncbei\|127\.0\.0\.1:54321'; OUT=dist-test; LABEL='(Beta SF/JS)'
if [ -n "${QMS_LOCAL_KEY:-}" ]; then
  TEST_URL='http://127.0.0.1:54321'; TEST_KEY="$QMS_LOCAL_KEY"; OUT=dist-local; LABEL='(本機開發)'
  BAD='vwusebvvsqyjydddupit\|drfqoraijhzvvllncbei\|rjxdicfvzmefzsuwhcwu'   # 本機版也不可以連到蘇州的庫
fi
export OUT
mkdir -p "$OUT"
sed -e "s#^const SUPABASE_URL = '.*';#const SUPABASE_URL = '${TEST_URL}';#" \
    -e "s#^const SUPABASE_KEY = '.*';#const SUPABASE_KEY = '${TEST_KEY}';#" \
    -e "s#^const OMS_IDENTITY_URL = '.*';#const OMS_IDENTITY_URL = '${TEST_URL}';#" \
    -e "s#^const OMS_IDENTITY_KEY = '.*';#const OMS_IDENTITY_KEY = '${TEST_KEY}';#" \
    -e "s#(Beta SF/JS)#${LABEL}#g" \
    index.html > "$OUT/index.html"
# 加上測試環境的登入替身（插在 </body> 前）
node -e '
const fs = require("fs");
const p = process.env.OUT + "/index.html";
let s = fs.readFileSync(p, "utf8");
const i = s.lastIndexOf("</body>");
if (i < 0) { console.error("找不到 </body>"); process.exit(1); }
s = s.slice(0, i) + fs.readFileSync("test/test-env-patch.html", "utf8") + "\n" + s.slice(i);
fs.writeFileSync(p, s);
'
# 全部組好再查：網頁一律不直接連正式專案（正式授權只由 oms-login 後端去問），本機版和蘇州版也不可以連到對方的庫
if grep -q "$BAD" "$OUT/index.html"; then echo '✘ 成品連到不該連的資料庫，停止' >&2; exit 1; fi
echo "✔ $OUT/index.html"
