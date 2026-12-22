-- 檢驗標準依廠區分開（2026-12-22 使用者決定，取代之前的全公司共用）。可重複執行，在 QMS_SF_01～04 之後跑。
-- 測試庫 qms-sf-test 已執行（2026-12-22）。正式庫尚未執行。要先跑這支再上新版網頁；舊版網頁配新資料庫可以用（沒送廠區＝本人廠區）。
--   存：一筆標準屬於一個廠區；版次按「廠區＋料號＋報告」編，各廠互不影響。
--   看：本人廠區，加上帳號上的跨廠查詢範圍（view_sites，只能看）。系統管理員名單上的人、虛擬管理員看得到全部。
--   匯入：照舊要「修改」以上（qms_sf_can_import()），而且只能匯入到本人廠區；系統管理員、虛擬管理員可以選廠區。
-- 附圖 qms_sf_figures 不分廠區：以內容的雜湊當鍵，兩廠匯入同一份 SIP 共用同一張圖，圖本身不帶料號、規則。

-- 登入者的廠區；停用、沒有 QMS 權限、供應商是 null
create or replace function public.qms_sf_my_site() returns text
language sql stable security definer set search_path = '' as $$
  select nullif(btrim(p.site_code), '') from public.qms_profiles p
  where p.id = auth.uid()
    and coalesce(p.active, true) and coalesce(p.can_access_qms, true)
    and coalesce(p.account_type, '') <> 'supplier'
$$;
-- 不受廠區限制的人：虛擬管理員帳號（沒有廠區）和系統管理員名單。「⚫ 全部」不算，各廠都有這個權限的人
create or replace function public.qms_sf_all_sites() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.qms_sf_is_sysadmin() or exists (
    select 1 from public.qms_profiles p
    where p.id = auth.uid()
      and coalesce(p.active, true) and coalesce(p.can_access_qms, true)
      and p.account_type = 'admin')
$$;
-- 看得到的廠區：本人的，加上跨廠查詢範圍
create or replace function public.qms_sf_view_sites() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(s.code), '{}') from (
    select public.qms_sf_my_site() as code
    union
    select v.code from public.qms_profiles p
      cross join lateral jsonb_array_elements_text(case when jsonb_typeof(to_jsonb(p.view_sites)) = 'array' then to_jsonb(p.view_sites) else '[]'::jsonb end) v(code)
      where p.id = auth.uid()
        and coalesce(p.active, true) and coalesce(p.can_access_qms, true)
        and coalesce(p.account_type, '') <> 'supplier'
  ) s where s.code is not null
$$;
revoke all on function public.qms_sf_my_site(), public.qms_sf_all_sites(), public.qms_sf_view_sites() from public, anon;
grant execute on function public.qms_sf_my_site(), public.qms_sf_all_sites(), public.qms_sf_view_sites() to authenticated;

-- ── 廠區欄位 ──
alter table public.qms_sf_standards add column if not exists site_code text not null default '';
-- 之前匯入的歸到匯入者的廠區；同名的人在不同廠區、或找不到人時不猜，下面會停下來
update public.qms_sf_standards s set site_code = w.site
  from (select name, min(btrim(site_code)) site from public.qms_profiles
        where btrim(coalesce(site_code, '')) <> '' group by name having count(distinct btrim(site_code)) = 1) w
  where s.site_code = '' and w.name = s.created_by;
do $$
declare n int;
begin
  select count(*) into n from public.qms_sf_standards where site_code = '';
  if n > 0 then raise exception '有 % 筆檢驗標準認不出是哪個廠區匯入的，請先用 SQL 填 site_code 再跑一次', n; end if;
end $$;
alter table public.qms_sf_standards drop constraint if exists qms_sf_standards_site_ck;
alter table public.qms_sf_standards add constraint qms_sf_standards_site_ck check (site_code <> '' and site_code = btrim(site_code));

-- ── 版次：廠區＋料號＋報告 ──
alter table public.qms_sf_standards drop constraint if exists qms_sf_standards_partno_process_ver_key;
create unique index if not exists qms_sf_standards_site_ver on public.qms_sf_standards (site_code, partno, process, ver);
create or replace function public.qms_sf_standards_site() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if btrim(coalesce(new.site_code, '')) = '' then new.site_code := coalesce(public.qms_sf_my_site(), ''); end if;
  perform pg_advisory_xact_lock(hashtext('qms_sf_standards|' || new.site_code || '|' || new.partno || '|' || new.process));
  select coalesce(max(s.ver), 0) + 1 into new.ver from public.qms_sf_standards s
    where s.site_code = new.site_code and s.partno = new.partno and s.process = new.process;
  new.created_at := now();
  return new;
end $$;
revoke all on function public.qms_sf_standards_site() from public, anon, authenticated;
drop trigger if exists qms_sf_standards_ver on public.qms_sf_standards;   -- QMS_SF_01 的，不分廠區
-- 同一時機的觸發器照名字排：z 讓它最後跑，之後有人單獨重跑 QMS_SF_01，版次還是這支說了算
drop trigger if exists qms_sf_standards_z_site on public.qms_sf_standards;
create trigger qms_sf_standards_z_site before insert on public.qms_sf_standards
  for each row execute function public.qms_sf_standards_site();

-- ── 誰看得到、誰能匯入到哪個廠區 ──
-- restrictive＝QMS_SF_01 的規則之外再加一道，兩道都要過；單獨重跑 QMS_SF_01 不會把廠區放掉
drop policy if exists sf_standards_site_read on public.qms_sf_standards;
create policy sf_standards_site_read on public.qms_sf_standards as restrictive for select to authenticated
  using ((select public.qms_sf_all_sites()) or site_code = any ((select public.qms_sf_view_sites())::text[]));
drop policy if exists sf_standards_site_add on public.qms_sf_standards;
create policy sf_standards_site_add on public.qms_sf_standards as restrictive for insert to authenticated
  with check ((select public.qms_sf_all_sites()) or site_code = (select public.qms_sf_my_site()));
