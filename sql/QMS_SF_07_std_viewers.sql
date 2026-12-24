-- 只能看「檢驗標準管理」的人（2026-12-24 使用者要求開給稽核主管）。可重複執行，在 QMS_SF_01～05 之後跑。
-- 給角色不到「修改」、但工作上要查標準的人：看得到清單、版本、項目、附圖，不能匯入（匯入照舊看 qms_sf_can_import()）。
-- 看得到哪些廠區不變：本人廠區加上帳號上的跨廠查詢範圍（QMS_SF_05）。角色照舊由正式 QMS 帶過來，這裡不改。
-- 和系統管理員名單一樣用 Email 認人，名單不寫在這裡，也沒有畫面可以改；用 SQL 加減，下次登入生效：
--   insert into qms_sf_std_viewers (email, emp_id) values ('<公司 Email，小寫>', '<工號，只是備註>');
create table if not exists public.qms_sf_std_viewers (
  email    text primary key check (email = lower(btrim(email)) and email like '%_@_%'),
  emp_id   text not null default '',
  added_at timestamptz not null default now()
);
alter table public.qms_sf_std_viewers enable row level security;   -- 沒有任何規則＝網頁讀不到也寫不了
revoke all on public.qms_sf_std_viewers from public, anon, authenticated;
create or replace function public.qms_sf_is_std_viewer() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.qms_profiles p
    join public.qms_sf_std_viewers a on a.email = lower(btrim(p.email))
    where p.id = auth.uid()
      and coalesce(p.active, true) and coalesce(p.can_access_qms, true)
      and coalesce(p.account_type, '') <> 'supplier')
$$;
revoke all on function public.qms_sf_is_std_viewer() from public, anon;
grant execute on function public.qms_sf_is_std_viewer() to authenticated;
