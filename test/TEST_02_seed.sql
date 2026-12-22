-- ════════════════════════════════════════════════════════════════════
-- QMS_SF 測試環境：假資料（只給測試專案 qms-sf-test 用）
-- 測試帳號密碼從 psql 變數 test_pwd 讀，不要寫進這個檔。
-- ════════════════════════════════════════════════════════════════════
--   psql "$TEST_DB_URL" -v test_pwd="$QMS_TEST_PW" -f test/TEST_02_seed.sql
\set ON_ERROR_STOP on
\if :{?test_pwd}
\else
\echo '缺少 test_pwd。請用：psql -v test_pwd="$QMS_TEST_PW" -f test/TEST_02_seed.sql'
do $$ begin raise exception 'test_pwd is missing'; end $$;
\endif
-- psql 不會把變數代進 $$ 裡面，所以先在外面算好長度
select length(:'test_pwd') >= 8 as pwd_ok \gset
\if :pwd_ok
\else
do $$ begin raise exception 'test_pwd is shorter than 8 characters'; end $$;
\endif

-- ── 測試帳號（Supabase Auth＋qms_profiles）──
create or replace function pg_temp.mk_user(p_email text, p_pwd text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select id into v from auth.users where email = p_email;
  if v is not null then return v; end if;
  v := gen_random_uuid();
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', v, 'authenticated', 'authenticated', p_email,
          crypt(p_pwd, gen_salt('bf')), now(),
          '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v, v::text,
          jsonb_build_object('sub', v::text, 'email', p_email, 'email_verified', true),
          'email', now(), now(), now());
  return v;
end $$;

insert into public.qms_profiles (id, email, name, emp_id, site_code, account_type, qms_role) values
  (pg_temp.mk_user('admin@id.syncmold.com.tw', :'test_pwd'), 'admin@id.syncmold.com.tw', 'Admin', null, null, 'admin', 'admin'),
  (pg_temp.mk_user('sf.qc@test.local', :'test_pwd'), 'sf.qc@test.local', '蘇州品檢(測試)', 'SF0001', 'SF', 'site', 'inspector'),
  (pg_temp.mk_user('sf.lead@test.local', :'test_pwd'), 'sf.lead@test.local', '蘇州主管(測試)', 'SF0003', 'SF', 'site', 'supervisor'),
  (pg_temp.mk_user('sf.view@test.local', :'test_pwd'), 'sf.view@test.local', '蘇州查詢(測試)', 'SF0002', 'SF', 'site', 'query'),
  (pg_temp.mk_user('gt.qc@test.local', :'test_pwd'), 'gt.qc@test.local', '觀音品檢(測試)', 'GT0001', 'GT', 'site', 'supervisor')
on conflict (id) do nothing;

-- ── 廠區、OMS ──
insert into public.qms_site_config (code, name, lang, active, sort_order) values
  ('SF', '蘇州富鴻齊', 'zh-CN', true, 1),
  ('GT', '敬得(觀音)', 'zh-TW', true, 2),
  ('SY', '台北總公司', 'zh-TW', true, 3),   -- 總公司帳號登入後的廠區
  ('TEST', 'TEST', 'zh-TW', true, 9)
on conflict (code) do nothing;
insert into public.oms_factories (code, name, bu) values
  ('SF', '蘇州富鴻齊', 'FHQ'), ('GT', '敬得(觀音)', 'SYNC')
on conflict (code) do nothing;
insert into public.qms_oms_people (emp_id, name, eng_name, email, factory_code, dept, title) values
  ('SF0001', '蘇州品檢(測試)', 'SF QC', 'sf.qc@test.local', 'SF', '品保', '檢驗員'),
  ('SF0002', '蘇州查詢(測試)', 'SF View', 'sf.view@test.local', 'SF', '品保', '組長'),
  ('SF0003', '蘇州主管(測試)', 'SF Lead', 'sf.lead@test.local', 'SF', '品保', '課長'),
  ('GT0001', '觀音品檢(測試)', 'GT QC', 'gt.qc@test.local', 'GT', '品保', '檢驗員')
on conflict (emp_id) do nothing;
insert into public.qms_supplier_list (code, name) values ('SUP-T01', '測試供應商') on conflict (code) do nothing;

-- ── 料號規格（蘇州 scope=SF）──
insert into public.qms_part_specs (partno, scope, rev, partname, material, specs) values
 ('SF-HG-1001', 'SF', 'A', '轉軸組 L', 'SPCC', '[
   {"fai":1,"moi":"Caliper","type":"FAI","nom":12.50,"pt":0.10,"mt":0.10,"comment":""},
   {"fai":2,"moi":"Caliper","type":"FAI","nom":35.00,"pt":0.15,"mt":0.15,"comment":""},
   {"fai":3,"moi":"Height Gauge","type":"FAI","nom":4.20,"pt":0.05,"mt":0.05,"comment":""}]'::jsonb),
 ('SF-HG-1002', 'SF', 'B', '轉軸組 R', 'SPCC', '[
   {"fai":1,"moi":"Caliper","type":"FAI","nom":12.50,"pt":0.10,"mt":0.10,"comment":""},
   {"fai":2,"moi":"Pin Gauge","type":"FAI","nom":3.00,"pt":0.02,"mt":0.00,"comment":"孔徑"}]'::jsonb),
 ('SF-BK-2001', 'SF', 'A', '支架', 'SECC', '[
   {"fai":1,"moi":"Caliper","type":"FAI","nom":80.00,"pt":0.20,"mt":0.20,"comment":""},
   {"fai":2,"moi":"Caliper","type":"FAI","nom":22.00,"pt":0.10,"mt":0.10,"comment":""}]'::jsonb)
on conflict (partno, scope, rev) do nothing;

-- ── MHR 假資料 ──
insert into public.mhr_vendors (code, short, name, kind) values
  ('SF', '富鴻齊(蘇州)', '蘇州富鴻齊', 'in'),
  ('GT', '敬得(觀音)', '敬得觀音廠', 'in'),
  ('OUT1', '測試委外廠', '測試委外廠（不應對應到任何 QMS 廠區）', 'out')
on conflict (code) do nothing;

insert into public.mhr_products (part_no, name, model, customer, route, site) values
  ('SF-HG-1001', '轉軸組 L', 'NB-14A', '測試客戶甲', '沖壓>組裝>包裝', '富鴻齊(蘇州)'),
  ('SF-HG-1002', '轉軸組 R', 'NB-14A', '測試客戶甲', '沖壓>組裝>包裝', '富鴻齊(蘇州)'),
  ('SF-BK-2001', '支架',     'MN-27B', '測試客戶乙', '沖壓>烤漆>包裝', '富鴻齊(蘇州)'),
  ('GT-PL-9001', '塑膠底座', 'MN-24X', '測試客戶丙', '成型>包裝',      '敬得(觀音)')
on conflict (part_no) do nothing;

insert into public.mhr_machines (mach_id, line, model, proc, site) values
  ('SF-P01', 'SF-L1', '200T', '沖壓', '富鴻齊(蘇州)'),
  ('SF-A01', 'SF-L2', '組裝線', '組裝', '富鴻齊(蘇州)'),
  ('GT-M01', 'GT-L1', '150T', '成型', '敬得(觀音)')
on conflict (mach_id) do nothing;

insert into public.mhr_molds (mold_id, part_no, cav, kind, site) values
  ('MD-SF-1001', 'SF-HG-1001', 2, '連續模', '富鴻齊(蘇州)'),
  ('MD-SF-2001', 'SF-BK-2001', 1, '單沖模', '富鴻齊(蘇州)'),
  ('MD-GT-9001', 'GT-PL-9001', 4, '射出模', '敬得(觀音)')
on conflict (mold_id) do nothing;

insert into public.mhr_orders (no, part_no, customer, qty, unit, date, due_date, status, source, site) values
  ('SF-WO-261201', 'SF-HG-1001', '',          5000, 'PCS', '2026-12-01', '2026-12-15', 'open', 'ERP', '富鴻齊(蘇州)'),
  ('SF-WO-261201', 'SF-HG-1002', '',          5000, 'PCS', '2026-12-01', '2026-12-15', 'open', 'ERP', '富鴻齊(蘇州)'),
  ('SF-WO-261205', 'SF-BK-2001', '測試客戶乙', 2000, 'PCS', '2026-12-05', '2026-12-20', 'open', 'ERP', '富鴻齊(蘇州)'),
  ('SF-WO-261208', 'SF-HG-1001', '',          3000, 'PCS', '2026-12-08', '2026-12-22', 'open', 'MHR', '富鴻齊(蘇州)'),
  ('GT-WO-261203', 'GT-PL-9001', '測試客戶丙', 8000, 'PCS', '2026-12-03', '2026-12-18', 'open', 'ERP', '敬得(觀音)')
on conflict (no, part_no) do nothing;

insert into public.mhr_pending_insp (pid, part_no, name, lot, order_no, process_code, qty_prod, operator, machine, shift, team, mold, cavity, pdate, status, created_at) values
  ('PI-SF-0001', 'SF-HG-1001', '', 'L261208A', 'SF-WO-261201', '沖壓', 1200, '張三', 'SF-P01', '白班', 'A', 'MD-SF-1001', '1,2', '2026-12-08', 'pending', now() - interval '3 hour'),
  ('PI-SF-0002', 'SF-HG-1002', '', 'L261208B', 'SF-WO-261201', '組裝',  800, '李四', 'SF-A01', '白班', 'A', '',          '',    '2026-12-08', 'pending', now() - interval '2 hour'),
  ('PI-SF-0003', 'SF-BK-2001', '', 'L261209A', 'SF-WO-261205', '沖壓',  500, '王五', 'SF-P01', '夜班', 'B', 'MD-SF-2001', '1',   '2026-12-09', 'pending', now() - interval '1 hour'),
  ('PI-SF-0004', 'SF-HG-1001', '', 'L261209B', 'SF-WO-261208', '組裝', 1500, '趙六', 'SF-A01', '夜班', 'B', 'MD-SF-1001', '1,2', '2026-12-09', 'pending', now()),
  ('PI-SF-0005', 'SF-HG-1001', '', 'L261207A', 'SF-WO-261201', '沖壓', 1000, '張三', 'SF-P01', '白班', 'A', 'MD-SF-1001', '1,2', '2026-12-07', 'done',    now() - interval '1 day'),
  ('PI-GT-0001', 'GT-PL-9001', '', 'L261208G', 'GT-WO-261203', '成型', 4000, '陳七', 'GT-M01', '白班', 'A', 'MD-GT-9001', '1-4', '2026-12-08', 'pending', now())
on conflict (pid) do nothing;

insert into public.mhr_shipments (ship_id, ship_no, so_no, ship_date, customer, part_no, qty, status, site) values
  ('SH-SF-0001', 'SF-SH-261210-01', 'SO-SF-88001', '2026-12-10', '測試客戶甲', 'SF-HG-1001', 2000, 'open', '富鴻齊(蘇州)'),
  ('SH-SF-0002', 'SF-SH-261210-02', 'SO-SF-88002', '2026-12-10', '測試客戶甲', 'SF-HG-1002', 2000, 'open', '富鴻齊(蘇州)'),
  ('SH-SF-0003', 'SF-SH-261212-01', 'SO-SF-88010', '2026-12-12', '測試客戶乙', 'SF-BK-2001',  500, 'open', '富鴻齊(蘇州)'),
  ('SH-GT-0001', 'GT-SH-261211-01', 'SO-GT-77001', '2026-12-11', '測試客戶丙', 'GT-PL-9001', 3000, 'open', '敬得(觀音)')
on conflict (ship_id) do nothing;
