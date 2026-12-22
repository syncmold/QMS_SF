#!/usr/bin/env bash
# GET the public test site and fail unless that page is the test build.
# Production and test project refs are read from index.html and test/build-test.sh.
# Site to check: first argument, or the Vercel site when there is none.
# GET only: no login, no writes.
set -euo pipefail
cd "$(dirname "$0")/.."

die() { echo "✘ $*" >&2; exit 1; }

test_url=$(sed -n "s/^TEST_URL='\(https:\/\/[a-z0-9][a-z0-9]*\.supabase\.co\)'.*/\1/p" test/build-test.sh)
[[ -n "$test_url" ]] || die "test/build-test.sh 沒有 TEST_URL"
test_ref=${test_url#https://}
test_ref=${test_ref%%.supabase.co}
[[ "$test_ref" =~ ^[a-z0-9]{20}$ ]] || die "測試專案 ref 無法辨認"

mapfile -t prod_refs < <(sed -n "s/^const \\(SUPABASE_URL\\|OMS_IDENTITY_URL\\) = 'https:\\/\\/\\([a-z0-9]\\{20\\}\\)\\.supabase\\.co'.*/\\2/p" index.html | sort -u)
[[ ${#prod_refs[@]} -ge 1 ]] || die "index.html 沒有正式專案網址"
for ref in "${prod_refs[@]}"; do
  [[ "$ref" != "$test_ref" ]] || die "正式專案 ref 和測試專案相同"
done

# every deny list in build-test.sh (BAD=...: one for this site, one for the local version) must name every production project
deny_n=0
while IFS= read -r line; do
  for ref in "${prod_refs[@]}"; do
    [[ "$line" == *"$ref"* ]] || die "build-test.sh 擋下的專案和 index.html 的正式網址不一致"
  done
  deny_n=$((deny_n + 1))
done < <(grep -E "^ *BAD='" test/build-test.sh)
[[ "$deny_n" -eq 2 ]] || die "build-test.sh 沒有擋正式專案"
grep -q 'grep -q "$BAD" "$OUT/index.html"; then echo .*exit 1' test/build-test.sh || die "build-test.sh 有名單但沒有用它檢查成品"

marker='function testLocalLogin'
grep -q "$marker" test/test-env-patch.html || die "測試補丁裡找不到登入替身"
if grep -q "$marker" index.html; then
  die "正式 index.html 不該含測試補丁"
fi

site=${1:-}
if [[ -z "$site" ]]; then
  site=$(grep -h -o 'https://qms-sf-test\.vercel\.app' README.md | sort -u)
  [[ "$site" == "https://qms-sf-test.vercel.app" ]] || die "repo 裡的測試站網址不一致"
fi

# Push to main: Vercel needs a moment. Schedule and local runs just recheck what is already live.
# CHECK_ATTEMPTS / CHECK_INITIAL_SLEEP / CHECK_PAUSE override the defaults (used by a local failure drill).
case "${GITHUB_EVENT_NAME:-}" in
  push)
    attempts=16
    initial=25
    pause=15
    ;;
  *)
    attempts=3
    initial=0
    pause=10
    ;;
esac
attempts=${CHECK_ATTEMPTS:-$attempts}
initial=${CHECK_INITIAL_SLEEP:-$initial}
pause=${CHECK_PAUSE:-$pause}

if [[ "$initial" -gt 0 ]]; then
  sleep "$initial"
fi

tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
reason=""
for ((i = 1; i <= attempts; i++)); do
  reason=""
  code="000"
  if ! code=$(curl -sS -L --compressed --max-time 30 -o "$tmp" -w '%{http_code}' "$site"); then
    reason="連不上"
  elif [[ "$code" != "200" ]]; then
    reason="HTTP ${code}"
  elif ! grep -q "$test_url" "$tmp"; then
    reason="沒有測試專案 ${test_ref}"
  elif ! grep -q "$marker" "$tmp"; then
    reason="不是測試版（沒有登入替身）"
  else
    for ref in "${prod_refs[@]}"; do
      if grep -q "$ref" "$tmp"; then
        reason="含有正式專案 ${ref}"
        break
      fi
    done
  fi
  if [[ -z "$reason" ]]; then
    echo "✔ ${site} 是測試版（${test_ref}，第 ${i}/${attempts} 次）"
    exit 0
  fi
  echo "第 ${i}/${attempts} 次：${reason}"
  if [[ "$i" -lt "$attempts" ]]; then
    sleep "$pause"
  fi
done
die "${site} 不是測試版：${reason}"
