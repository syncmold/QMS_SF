-- ════════════════════════════════════════════════════════════════════
-- QMS_SF 測試環境：表結構（只給測試專案 qms-sf-test 用，不可在正式專案執行）
-- 依 index.html（V196＋MHR 串接）實際讀寫的欄位反推；正式表可能還有其他欄位。
-- MHR 表只建 QMS_MHR_01_bridge.sql 用得到的欄位。
-- ════════════════════════════════════════════════════════════════════
create extension if not exists pgcrypto;

-- ── QMS ──────────────────────────────────────────────────────────────
create table if not exists public.qms_profiles (
  id             uuid primary key references auth.users(id) on delete cascade,
  email          text unique,
  name           text,
  emp_id         text,
  site_code      text,
  account_type   text not null default 'site',     -- site | supplier | admin
  qms_role       text default 'inspector',
  supplier_code  text,
  can_access_qms boolean default true,
  active         boolean default true,
  view_sites     jsonb default '[]'::jsonb,
  view_sups      jsonb,
  view_bus       jsonb,
  created_at     timestamptz default now()
);

create table if not exists public.qms_site_config (
  code text primary key, name text, lang text default 'zh-TW',
  active boolean default true, sort_order int default 0, updated_at timestamptz default now()
);

create table if not exists public.qms_supplier_list (
  code text primary key, name text, active boolean default true, updated_at timestamptz default now()
);

create table if not exists public.qms_fai_records (
  id bigserial primary key,
  local_key text unique, form_no text, site_code text, process text,
  partno text, partname text, inspector text, date text, overall text,
  cpk_pass int default 0, cpk_total int default 0,
  header jsonb, rows jsonb default '[]'::jsonb, photos jsonb default '[]'::jsonb,
  saved_at timestamptz default now()
);

create table if not exists public.qms_cpk_records (
  id bigserial primary key,
  local_key text unique, form_no text, site_code text, partno text, partname text,
  inspector text, date text, lot_size text, points jsonb default '[]'::jsonb,
  saved_by text, overall text, saved_at timestamptz default now()
);

create table if not exists public.qms_part_specs (
  id bigserial primary key,
  partno text not null, scope text not null default 'shared', rev text not null default '',
  partname text, material text, supplier text, specs jsonb default '[]'::jsonb,
  active boolean default true, deactivated_at timestamptz, deactivated_by text,
  updated_at timestamptz default now(),
  unique (partno, scope, rev)
);

create table if not exists public.qms_ncr_records (
  id bigserial primary key,
  ncr_no text, site_code text, process text, partno text, partname text,
  nc_type text, nc_qty numeric, severity text, description text, cause text,
  disposition text, corrective_action text, items jsonb default '[]'::jsonb,
  created_by text, created_at timestamptz default now(),
  updated_by text, updated_at timestamptz
);

-- 人員同步表與 OMS 廠別（正式環境來自 synchub／OMS；測試環境放假資料）
create table if not exists public.qms_oms_people (
  emp_id text primary key, name text, eng_name text, email text, factory_code text,
  dept text, title text, status text default 'authorized', qms_authorized boolean default true,
  has_synchub_account boolean default false
);
create table if not exists public.oms_factories (
  code text primary key, name text, bu text, active boolean default true
);

-- 測試環境的權限：登入者可讀寫檢驗紀錄（正式環境另有更細的規則，這裡不模擬）；設定頁管的資料和帳號見下面
do $$
declare t text;
begin
  foreach t in array array['qms_fai_records','qms_cpk_records','qms_part_specs','qms_ncr_records'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists test_auth_all on public.%I', t);
    execute format('create policy test_auth_all on public.%I for all to authenticated using (true) with check (true)', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
-- 帳號資料：登入者都能讀，只有系統管理員能改（否則任何人都能把自己改成管理員）。登入後端用 service_role 寫，不受影響
-- 誰是系統管理員在 sql/QMS_SF_04_permissions.sql 的名單；那支還沒跑時會報錯＝一律擋下
create or replace function public.qms_test_is_admin() returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin return public.qms_sf_is_sysadmin(); end $$;
revoke all on function public.qms_test_is_admin() from public, anon;
grant execute on function public.qms_test_is_admin() to authenticated;
alter table public.qms_profiles enable row level security;
drop policy if exists test_auth_all on public.qms_profiles;
drop policy if exists test_profiles_read on public.qms_profiles;
create policy test_profiles_read on public.qms_profiles for select to authenticated using (true);
drop policy if exists test_profiles_add on public.qms_profiles;
create policy test_profiles_add on public.qms_profiles for insert to authenticated with check ((select public.qms_test_is_admin()));
drop policy if exists test_profiles_edit on public.qms_profiles;
create policy test_profiles_edit on public.qms_profiles for update to authenticated using ((select public.qms_test_is_admin())) with check ((select public.qms_test_is_admin()));
drop policy if exists test_profiles_del on public.qms_profiles;
create policy test_profiles_del on public.qms_profiles for delete to authenticated using ((select public.qms_test_is_admin()));
revoke all on public.qms_profiles from anon, authenticated;
grant select, insert, update, delete on public.qms_profiles to authenticated;
-- 設定頁管的資料（廠區、供應商、人員名單、OMS 廠別）：登入者都能讀，只有系統管理員能改（2026-12-21）
do $$
declare t text;
begin
  foreach t in array array['qms_site_config','qms_supplier_list','qms_oms_people','oms_factories'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists test_auth_all on public.%I', t);
    execute format('drop policy if exists test_settings_read on public.%I', t);
    execute format('create policy test_settings_read on public.%I for select to authenticated using (true)', t);
    execute format('drop policy if exists test_settings_admin on public.%I', t);
    execute format('create policy test_settings_admin on public.%I for all to authenticated using ((select public.qms_test_is_admin())) with check ((select public.qms_test_is_admin()))', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
-- 登入前要讀的：廠區清單、OMS 廠別
drop policy if exists test_anon_read on public.qms_site_config;
create policy test_anon_read on public.qms_site_config for select to anon using (true);
grant select on public.qms_site_config to anon;
drop policy if exists test_anon_read on public.oms_factories;
create policy test_anon_read on public.oms_factories for select to anon using (true);
grant select on public.oms_factories to anon;
grant usage, select on all sequences in schema public to authenticated;

-- ── MHR（只建串接用得到的欄位）──────────────────────────────────────
-- 廠區簡稱↔代碼對照（MHR getSites() 讀這張；kind='in' 自家廠、'out' 委外廠）
create table if not exists public.mhr_vendors (
  code text primary key, short text, name text, kind text default 'in'
);
create table if not exists public.mhr_products (
  part_no text primary key, name text, model text, customer text, route text, site text
);
create table if not exists public.mhr_orders (
  no text not null, part_no text not null, customer text, qty numeric, unit text,
  date date, due_date date, status text, source text, site text, line text,
  created_at timestamptz default now(), void_at timestamptz,
  primary key (no, part_no)
);
create table if not exists public.mhr_machines (
  mach_id text primary key, line text, model text, proc text, site text, active boolean default true
);
create table if not exists public.mhr_molds (
  mold_id text primary key, part_no text, cav int, kind text, site text, active boolean default true
);
create table if not exists public.mhr_pending_insp (
  pid text primary key, part_no text, name text, lot text, order_no text, process_code text,
  qty_prod numeric, operator text, machine text, shift text, team text, mold text, cavity text,
  pdate date, status text default 'pending', qms_no text, extra jsonb default '{}'::jsonb,
  created_at timestamptz default now(), updated_at timestamptz, void_at timestamptz
);
create table if not exists public.mhr_shipments (
  ship_id text primary key, ship_no text, so_no text, ship_date date, customer text, part_no text,
  qty numeric, status text, oqc_no text, oqc_result text, oqc_src text, oqc_by text, oqc_at timestamptz,
  site text, created_at timestamptz default now(), updated_at timestamptz, void_at timestamptz
);
-- MHR 表本身不開放給 QMS 使用者直接讀（跟正式環境一樣只經 qms_v_mhr_* 檢視表）
do $$
declare t text;
begin
  foreach t in array array['mhr_vendors','mhr_products','mhr_orders','mhr_machines','mhr_molds','mhr_pending_insp','mhr_shipments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
