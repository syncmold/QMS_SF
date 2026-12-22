#!/usr/bin/env bash
# 本機開發用的資料庫（Supabase 本機版，跑在 Docker 裡）。在 Linux／WSL 執行；Windows 用 test/local.sh 會自動轉過來。
#   up     啟動；第一次會下載映像檔並建表、放假資料
#   reset  清空重建（只動本機）
#   stop   停止，資料留著
#   key    印出本機的公開金鑰
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.local/bin:$PATH" SUPABASE_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1
DB=supabase_db_qms-sf-local
# 用不到的服務不開。edge-runtime 不開：本機不走正式 QMS 的登入，只用 @test.local 測試帳號
OFF=edge-runtime,realtime,storage-api,imgproxy,mailpit,logflare,vector,supavisor
docker info >/dev/null 2>&1 || { echo '✘ 不能使用 Docker：沒啟動，或這個帳號不在 docker 群組（見 test/README.md）' >&2; exit 1; }

sql() { docker exec -i -e PGOPTIONS="-c client_min_messages=warning" "$DB" psql -q -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
load() {
  : "${QMS_TEST_PW:?缺少 QMS_TEST_PW（test/local.sh 會自動產生）}"
  for f in test/TEST_00_schema.sql sql/QMS_MHR_*.sql sql/QMS_SF_*.sql; do echo "  $f"; sql <"$f" >/dev/null; done
  echo '  test/TEST_02_seed.sql'; sql -v test_pwd="$QMS_TEST_PW" <test/TEST_02_seed.sql >/dev/null
  # 檢驗標準：用測試的假料號。同一個料號有 SIP 一版、工智聯三版，另一個只有 SIP
  { echo "insert into public.qms_sf_standards (site_code, partno, process, ver, source_type, doc_no, doc_rev, source_file, part_name, items, created_by)
      with f as (select value x from jsonb_array_elements(\$fix\$"; cat qc-report/test/standards.fixture.json; cat <<'SQL'
$fix$::jsonb)),
      s as (select x, 0 n, x->>'process' p, x->>'source_type' t from f where x->>'process' = 'IQC'
        union all select x, n, p, case when n = 1 then 'SIP' else x->>'source_type' end from f, generate_series(1, 4) n, unnest(array['FAI', 'IPQC', 'FQC', 'OQC']) p where x->>'process' = 'FAI'
        union all select x, 1, p, 'SIP' from f, unnest(array['FAI', 'IPQC', 'FQC', 'OQC']) p where x->>'process' = 'OQC')
      select 'SF', x->>'partno', p, 0, t, case t when 'SIP' then 'SF-IP-QC-9901-03' else '' end, case t when 'SIP' then 'A1.0' else x->>'doc_rev' end,
        case t when 'SIP' then 'SIP.pdf' else x->>'source_file' end, x->>'part_name', x->'items', 'test' from s order by n;   -- 版次由資料庫照順序給
SQL
  } | sql >/dev/null
  # 設定頁只有名單上的人能用；本機讓示範管理員進得去
  sql -c "insert into public.qms_sf_sysadmins (email, emp_id) values ('admin@id.syncmold.com.tw', 'local') on conflict do nothing" >/dev/null
  sql -c "notify pgrst, 'reload schema'" >/dev/null
}
up() {
  supabase --workdir test start -x "$OFF" >/dev/null
  if [ "$(sql -Atc "select to_regclass('public.qms_profiles') is null")" = t ]; then echo '建表、放假資料'; load; fi
}
case "${1:-}" in
  up) up; echo '✔ 本機資料庫已啟動' ;;
  reset) supabase --workdir test stop --no-backup >/dev/null; up; echo '✔ 本機資料庫已重建' ;;
  stop) supabase --workdir test stop >/dev/null; echo '✔ 已停止，資料留著' ;;
  key) supabase --workdir test status -o json | sed -n 's/.*"PUBLISHABLE_KEY": *"\([^"]*\)".*/\1/p' ;;
  *) sed -n '3,6p' "$0"; exit 2 ;;
esac
