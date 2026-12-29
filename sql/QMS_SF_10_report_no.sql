-- 檢驗報告的單號：刪掉的不再重複使用（2026-12-29 使用者決定）。
-- 可重複執行，在 QMS_SF_09 之後跑。新版網頁送出時問這支；資料庫還沒有這支時，網頁照舊只看還在的報告。
--   單號＝廠區-報告-年月日-四位流水號，例 SF-OQC-261229-0003。以前拿「還在的最大號」加 1，最後一張刪掉後，換一台電腦送出就會再拿到同一個號碼。
--   刪掉的報告在 qms_sf_audit 留著單號（QMS_SF_02、09），所以兩邊一起看。只回一個數字，看不到是哪張報告、誰刪的。
create index if not exists qms_sf_audit_form_no on public.qms_sf_audit (form_no text_pattern_ops);

-- 這個開頭（例 SF-OQC-261229-）用過的最大流水號，沒有就是 0
-- 用 ~>=~、~<=~ 比範圍，不用 starts_with：開頭是參數時 starts_with 用不到索引，每次送出都會掃整張紀錄表
create or replace function public.qms_sf_last_no(p_prefix text) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(max(right(n.form_no, 4)::integer), 0)
  from (select r.form_no from public.qms_fai_records r where r.form_no ~>=~ (p_prefix || '0000') and r.form_no ~<=~ (p_prefix || '9999')
        union all
        select a.form_no from public.qms_sf_audit a where a.form_no ~>=~ (p_prefix || '0000') and a.form_no ~<=~ (p_prefix || '9999')) n
  where length(n.form_no) = length(p_prefix) + 4 and right(n.form_no, 4) ~ '^[0-9]{4}$'
$$;
revoke all on function public.qms_sf_last_no(text) from public, anon;
grant execute on function public.qms_sf_last_no(text) to authenticated;
