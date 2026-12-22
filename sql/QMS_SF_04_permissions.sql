-- 權限：誰是系統管理員、誰匯入的。可重複執行，在 QMS_SF_01、02、03 之後跑。
-- 誰能匯入在 QMS_SF_01 的 qms_sf_can_import()：原 QMS 的「修改」以上。

-- ── 系統管理員：看得到、改得動「設定」的人（2026-12-21 使用者決定，先縮到 DTO 三位）──
-- 不看「⚫ 全部」：各廠都有這個權限的人，會管到別廠的人。
-- 用 Email 認人，不用工號：正式 QMS 裡「全部」的人改得了帳號上的工號，改不了 Email。
-- 名單不寫在這裡，也沒有畫面可以改；用 SQL 加減：
--   insert into qms_sf_sysadmins (email, emp_id) values ('<公司 Email，小寫>', '<工號，只是備註>');
create table if not exists public.qms_sf_sysadmins (
  email    text primary key check (email = lower(btrim(email)) and email like '%_@_%'),
  emp_id   text not null default '',
  added_at timestamptz not null default now()
);
alter table public.qms_sf_sysadmins enable row level security;   -- 沒有任何規則＝網頁讀不到也寫不了
revoke all on public.qms_sf_sysadmins from public, anon, authenticated;
create or replace function public.qms_sf_is_sysadmin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.qms_profiles p
    join public.qms_sf_sysadmins a on a.email = lower(btrim(p.email))
    where p.id = auth.uid()
      and coalesce(p.active, true) and coalesce(p.can_access_qms, true)
      and coalesce(p.account_type, '') <> 'supplier')
$$;
revoke all on function public.qms_sf_is_sysadmin() from public, anon;
grant execute on function public.qms_sf_is_sysadmin() to authenticated;

-- 登入者的姓名；不是網頁登入（SQL、後端）時是 null
create or replace function public.qms_sf_my_name() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(p.name, ''), p.email) from public.qms_profiles p where p.id = auth.uid()
$$;
revoke all on function public.qms_sf_my_name() from public, anon, authenticated;

-- ── 匯入者照登入身分寫 ──
create or replace function public.qms_sf_stamp_by() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then new.created_by := coalesce(public.qms_sf_my_name(), ''); end if;
  return new;
end $$;
revoke all on function public.qms_sf_stamp_by() from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['qms_sf_standards', 'qms_sf_figures'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists qms_sf_stamp_by on public.%I', t);
      execute format('create trigger qms_sf_stamp_by before insert on public.%I for each row execute function public.qms_sf_stamp_by()', t);
    end if;
  end loop;
end $$;
