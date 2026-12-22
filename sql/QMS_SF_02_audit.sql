-- 蘇州報告的稽核紀錄：從報告（qms_fai_records.header.sf.audit）搬到獨立的表，只有系統管理員讀得到。
-- 由資料庫觸發器搬：報告和紀錄在同一筆交易裡，報告存了紀錄就一定在；報告本身不再帶紀錄，一般帳號從哪裡都拿不到。
-- 可重複執行。測試庫 qms-sf-test 已執行（2026-12-16）。正式庫尚未執行：蘇州版上正式前一定要先跑，否則修改過的單會蓋掉舊紀錄。
create table if not exists public.qms_sf_audit (
  id         bigserial primary key,
  record_id  bigint not null,                 -- qms_fai_records.id；不設外鍵，報告刪掉紀錄也要留著
  local_key  text,
  form_no    text,
  site_code  text,
  entry      jsonb not null,                  -- { at, user, path, old, val, rev, reason }，at 是 UTC
  saved_by   uuid default auth.uid(),         -- 伺服器認定的登入者，不靠網頁送來的名字
  saved_at   timestamptz not null default now()
);
create unique index if not exists qms_sf_audit_once on public.qms_sf_audit (record_id, md5(entry::text));   -- 重送不會重複
create index if not exists qms_sf_audit_key on public.qms_sf_audit (local_key);

-- 系統管理員＝權限「⚫ 全部」，供應商帳號不算（和網頁 QSF_HOST.canAudit 同一條規則）
create or replace function public.qms_sf_can_audit() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.qms_profiles p
    where p.id = auth.uid()
      and coalesce(p.active, true) and coalesce(p.can_access_qms, true)
      and coalesce(p.account_type, '') <> 'supplier'
      and (p.account_type = 'admin' or p.qms_role = 'admin'))
$$;
revoke all on function public.qms_sf_can_audit() from public, anon;
grant execute on function public.qms_sf_can_audit() to authenticated;

alter table public.qms_sf_audit enable row level security;
drop policy if exists sf_audit_read on public.qms_sf_audit;
create policy sf_audit_read on public.qms_sf_audit for select to authenticated using ((select public.qms_sf_can_audit()));
revoke all on public.qms_sf_audit from public, anon, authenticated;
grant select on public.qms_sf_audit to authenticated;     -- 沒有 insert／update／delete：只有觸發器寫得進去
revoke all on sequence public.qms_sf_audit_id_seq from public, anon, authenticated;

create or replace function public.qms_sf_audit_take() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if jsonb_typeof(new.header #> '{sf,audit}') = 'array' then
    insert into public.qms_sf_audit (record_id, local_key, form_no, site_code, entry)
      select new.id, new.local_key, new.form_no, new.site_code, e.v
      from jsonb_array_elements(new.header #> '{sf,audit}') with ordinality e(v, n) order by e.n
      on conflict do nothing;
  end if;
  new.header := new.header #- '{sf,audit}';
  return new;
end $$;
revoke all on function public.qms_sf_audit_take() from public, anon, authenticated;
drop trigger if exists qms_sf_audit_take on public.qms_fai_records;
create trigger qms_sf_audit_take before insert or update on public.qms_fai_records
  for each row when (new.header #> '{sf,audit}' is not null) execute function public.qms_sf_audit_take();

-- 已存的報告：照同一條路搬過去
update public.qms_fai_records set header = header where header #> '{sf,audit}' is not null;
