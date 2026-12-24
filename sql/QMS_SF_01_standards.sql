-- 蘇州檢驗標準（由 PDF／xlsx 匯入）。一個料號＋一種報告一組標準，每次匯入或修改新增一版，舊版不改；最新一版生效。刪除見 QMS_SF_08_standards_edit.sql。
-- 誰能新增見下面 qms_sf_can_import()。可重複執行。
-- 測試庫 qms-sf-test 已執行（2026-12-16）。正式庫尚未執行。
-- 廠區欄位、按廠區的版次和權限在 QMS_SF_05_standards_by_site.sql，兩支都要跑
create table if not exists public.qms_sf_standards (
  id          bigserial primary key,
  partno      text not null check (partno = upper(btrim(partno)) and partno <> ''),
  process     text not null check (process in ('IQC','FAI','IPQC','FQC','OQC')),
  ver         integer not null,                      -- 系統版次，由觸發器給號
  doc_rev     text not null default '',              -- 來源文件上的版本，例：A1.0
  doc_no      text not null default '',
  source_type text not null check (source_type in ('SIP','DRAWING','XLSX')),
  source_file text not null default '',
  part_name   text not null default '',
  model       text not null default '',
  sampling    jsonb,                                 -- 文件上的抽樣設定，先存不套用
  items       jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) > 0),
  created_by  text not null default '',
  created_at  timestamptz not null default now(),
  unique (partno, process, ver)
);

create or replace function public.qms_sf_standards_ver() returns trigger
language plpgsql set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('qms_sf_standards|' || new.partno || '|' || new.process));
  select coalesce(max(ver), 0) + 1 into new.ver from public.qms_sf_standards where partno = new.partno and process = new.process;
  new.created_at := now();
  return new;
end $$;
drop trigger if exists qms_sf_standards_ver on public.qms_sf_standards;
create trigger qms_sf_standards_ver before insert on public.qms_sf_standards
  for each row execute function public.qms_sf_standards_ver();

-- 原 QMS 的「🟠 修改」以上（修改、刪除、全部）可以匯入，供應商帳號不算（2026-12-21 使用者決定；和網頁 sfCanImport() 同一條規則，要改時兩邊一起改）
create or replace function public.qms_sf_can_import() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.qms_profiles p
    where p.id = auth.uid()
      and coalesce(p.active, true) and coalesce(p.can_access_qms, true)
      and coalesce(p.account_type, '') <> 'supplier'
      and (p.account_type = 'admin' or p.qms_role in ('editor', 'supervisor', 'admin')))
$$;
revoke all on function public.qms_sf_can_import() from public, anon;
grant execute on function public.qms_sf_can_import() to authenticated;

alter table public.qms_sf_standards enable row level security;
drop policy if exists sf_standards_read on public.qms_sf_standards;
create policy sf_standards_read on public.qms_sf_standards for select to authenticated using (true);
drop policy if exists sf_standards_add on public.qms_sf_standards;
create policy sf_standards_add on public.qms_sf_standards for insert to authenticated with check ((select public.qms_sf_can_import()));
revoke all on public.qms_sf_standards from public, anon, authenticated;
grant select, insert on public.qms_sf_standards to authenticated;   -- 沒有 update：修改也是存成新的一版。刪除在 QMS_SF_08
grant usage on sequence public.qms_sf_standards_id_seq to authenticated;
