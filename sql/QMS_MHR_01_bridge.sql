-- ════════════════════════════════════════════════════════════════════
-- QMS ⇄ MHR 串接通道 v1（QMS_MHR_01）
-- ════════════════════════════════════════════════════════════════════
-- 目的：QMS 讀 MHR 的工單／機種／機台／模具／待驗單／出貨單，
--       QMS 送出檢驗後把檢驗單號與判定回寫到 MHR 的待驗單／出貨單。
--
-- ⚠⚠ 安全規則：本檔只能先在「另開的測試 Supabase 專案」執行驗收，
--    不可直接在正式專案（vwusebvvsqyjydddupit）執行。
--    驗收通過後由負責人審過再套用到正式環境。
--
-- 設計：
--   ① MHR → QMS：六個唯讀檢視表 qms_v_mhr_*。
--      檢視表以擁有者權限執行（不吃 MHR 表的 RLS，因為 QMS 使用者多半沒有 mhr_profiles），
--      改在檢視表內用 qms_bridge_* 函式自己過濾：只給有 QMS 權限的內部同仁，且只看自己廠區。
--      供應商帳號、匿名一律看不到。
--   ② QMS → MHR：只有一個回寫函式 qms_mhr_writeback()，只寫 QMS 單號與判定相關欄位，
--      不動 MHR 其他欄位；每次呼叫都記錄到 qms_mhr_bridge_log。
--   ③ 本檔可重複執行（create or replace／if not exists）。
--
-- 依據：MHR v128-10 前端程式的欄位對應（DB_MAPS、ordRow、loadMachines、loadMolds），
--       QMS V196 的 qms_profiles 欄位（site_code、account_type＝site／supplier／admin、qms_role、active、can_access_qms）。
--       正式表的實際欄位請在測試專案先比對；不一致處以正式表為準修改本檔。
--
-- 廠區對應：MHR 的工單／機台／出貨單存的是廠區簡稱（mhr_vendors.short，如「敬得(觀音)」），
--          QMS 存的是廠區代碼（qms_profiles.site_code，如 GT、SF）。兩者經 mhr_vendors.code 對應。
--          site='*' 的 MHR 資料＝不限廠區。
-- ════════════════════════════════════════════════════════════════════

-- ── 0. 身分判斷 ──────────────────────────────────────────────────────

-- 目前登入者的 QMS 廠區代碼；不是可用的 QMS 內部帳號就回 null（＝什麼都看不到）
create or replace function public.qms_bridge_my_site()
returns text
language sql stable security definer
set search_path = public
as $$
  select p.site_code
  from public.qms_profiles p
  where p.id = auth.uid()
    and coalesce(p.active, true)
    and coalesce(p.can_access_qms, true)
    and coalesce(p.account_type, 'internal') not in ('supplier')
  limit 1
$$;

-- 目前登入者是否為 QMS 系統管理員（可跨廠區）
--   QMS 有兩種管理員（見 QMS 人員管理頁說明）：
--   ① 虛擬管理員帳號：account_type='admin'
--   ② 個人帳號被勾「⚫ 全部」：account_type 仍是 'site'，qms_role='admin'
create or replace function public.qms_bridge_is_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.qms_profiles p
    where p.id = auth.uid()
      and coalesce(p.active, true)
      and coalesce(p.can_access_qms, true)
      and (p.account_type = 'admin' or p.qms_role = 'admin')
  )
$$;

-- MHR 廠區簡稱 → 廠區代碼
create or replace function public.qms_bridge_site_code(p_short text)
returns text
language sql stable security definer
set search_path = public
as $$
  select case
    when p_short is null or p_short = '' then null
    when p_short = '*' then '*'
    -- 廠區簡稱與代碼的對照在 mhr_vendors（MHR 的 getSites() 就是讀這張；kind='in' 自家廠、'out' 委外廠）。
    -- mhr_sites 沒有 short 欄（261209 核對正式表），不能用。
    else (select v.code from public.mhr_vendors v
           where (v.short = p_short or v.code = p_short)
             and coalesce(v.kind, 'in') <> 'out'
             and coalesce(v.code, '') <> ''
           limit 1)
  end
$$;

-- 這筆 MHR 資料（廠區代碼）目前登入者看得到嗎
create or replace function public.qms_bridge_can_see(p_site_code text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.qms_bridge_is_admin()
      or (p_site_code is not null
          and public.qms_bridge_my_site() is not null
          and (p_site_code = '*' or p_site_code = public.qms_bridge_my_site()))
$$;

revoke all on function public.qms_bridge_my_site()        from public, anon;
revoke all on function public.qms_bridge_is_admin()       from public, anon;
revoke all on function public.qms_bridge_site_code(text)  from public, anon;
revoke all on function public.qms_bridge_can_see(text)    from public, anon;
grant execute on function public.qms_bridge_my_site()       to authenticated;
grant execute on function public.qms_bridge_is_admin()      to authenticated;
grant execute on function public.qms_bridge_site_code(text) to authenticated;
grant execute on function public.qms_bridge_can_see(text)   to authenticated;

-- ── 1. MHR → QMS 唯讀檢視表 ──────────────────────────────────────────

-- 1-1 工單（指令單）：工單號＋料號為主鍵；客戶空白時用機種主檔補
create or replace view public.qms_v_mhr_orders
with (security_barrier = true) as
select
  o.no                                             as order_no,
  o.part_no,
  coalesce(nullif(o.customer, ''), p.customer)     as customer,
  p.model,
  p.name                                           as part_name,
  o.qty,
  o.unit,
  o.date                                           as order_date,
  o.due_date,
  o.status,
  o.source,
  public.qms_bridge_site_code(o.site)              as site_code,
  o.created_at
from public.mhr_orders o
left join public.mhr_products p on p.part_no = o.part_no
where o.void_at is null
  and public.qms_bridge_can_see(public.qms_bridge_site_code(o.site));

-- 1-2 機種主檔：料號、品名、機種、客戶、製程路線（非敏感，給所有內部 QMS 帳號）
create or replace view public.qms_v_mhr_products
with (security_barrier = true) as
select p.part_no, p.name as part_name, p.model, p.customer, p.route,
       public.qms_bridge_site_code(p.site) as site_code
from public.mhr_products p
where public.qms_bridge_my_site() is not null or public.qms_bridge_is_admin();

-- 1-3 機台／線別
create or replace view public.qms_v_mhr_machines
with (security_barrier = true) as
select m.mach_id, m.line, m.model, m.proc,   -- 正式表無 kind 欄（261209 核對）
       public.qms_bridge_site_code(m.site) as site_code
from public.mhr_machines m
where coalesce(m.active, true)
  and public.qms_bridge_can_see(public.qms_bridge_site_code(m.site));

-- 1-4 模具
create or replace view public.qms_v_mhr_molds
with (security_barrier = true) as
select d.mold_id, d.part_no, d.cav, d.kind,
       public.qms_bridge_site_code(d.site) as site_code
from public.mhr_molds d
where coalesce(d.active, true)
  and public.qms_bridge_can_see(public.qms_bridge_site_code(d.site));

-- 1-5 待驗單（質控斷點）：廠區看工單（MHR 99-46 規則：工單號＋料號 join）
create or replace view public.qms_v_mhr_pending_insp
with (security_barrier = true) as
select
  pi.pid,
  pi.part_no,
  coalesce(nullif(pi.name, ''), p.name)            as part_name,
  pi.lot,
  pi.order_no,
  pi.process_code,
  pi.qty_prod,
  pi.operator,
  pi.machine,
  m.line,
  pi.shift,
  pi.team,
  pi.mold,
  pi.cavity,
  pi.pdate,
  pi.status,
  pi.qms_no,
  coalesce(nullif(o.customer, ''), p.customer)     as customer,
  p.model,
  public.qms_bridge_site_code(o.site)              as site_code,
  pi.created_at
from public.mhr_pending_insp pi
left join public.mhr_orders   o on o.no = pi.order_no and o.part_no = pi.part_no
left join public.mhr_products p on p.part_no = pi.part_no
left join public.mhr_machines m on m.mach_id = pi.machine
where pi.void_at is null
  and public.qms_bridge_can_see(public.qms_bridge_site_code(o.site));

-- 1-6 出貨單
create or replace view public.qms_v_mhr_shipments
with (security_barrier = true) as
select
  sh.ship_id,
  sh.ship_no,
  sh.so_no,
  sh.ship_date,
  sh.customer,
  sh.part_no,
  p.name                                           as part_name,
  p.model,
  sh.qty,
  sh.status,
  sh.oqc_no,
  sh.oqc_result,
  sh.oqc_src,
  public.qms_bridge_site_code(sh.site)             as site_code,
  sh.created_at
from public.mhr_shipments sh
left join public.mhr_products p on p.part_no = sh.part_no
where sh.void_at is null
  and coalesce(sh.status, '') <> 'void'
  and public.qms_bridge_can_see(public.qms_bridge_site_code(sh.site));

revoke all on public.qms_v_mhr_orders       from public, anon;
revoke all on public.qms_v_mhr_products     from public, anon;
revoke all on public.qms_v_mhr_machines     from public, anon;
revoke all on public.qms_v_mhr_molds        from public, anon;
revoke all on public.qms_v_mhr_pending_insp from public, anon;
revoke all on public.qms_v_mhr_shipments    from public, anon;
grant select on public.qms_v_mhr_orders       to authenticated;
grant select on public.qms_v_mhr_products     to authenticated;
grant select on public.qms_v_mhr_machines     to authenticated;
grant select on public.qms_v_mhr_molds        to authenticated;
grant select on public.qms_v_mhr_pending_insp to authenticated;
grant select on public.qms_v_mhr_shipments    to authenticated;

-- ── 2. QMS → MHR 回寫 ────────────────────────────────────────────────

create table if not exists public.qms_mhr_bridge_log (
  id          bigserial primary key,
  at          timestamptz not null default now(),
  uid         uuid,
  kind        text not null,          -- 'pending' | 'shipment'
  mhr_key     text not null,          -- pid 或 ship_id
  qms_no      text,
  qms_result  text,                   -- PASS / ALERT / REJECT
  ok          boolean not null,
  msg         text
);
alter table public.qms_mhr_bridge_log enable row level security;
revoke all on public.qms_mhr_bridge_log from public, anon, authenticated;
-- 只有 QMS 管理員能查紀錄；寫入只經回寫函式
drop policy if exists qms_mhr_bridge_log_admin_read on public.qms_mhr_bridge_log;
create policy qms_mhr_bridge_log_admin_read on public.qms_mhr_bridge_log
  for select to authenticated using (public.qms_bridge_is_admin());
grant select on public.qms_mhr_bridge_log to authenticated;

-- 回寫：
--   kind='pending'  ：待驗單填入 qms_no（MHR 視為已驗、不可作廢），判定記在 extra。
--                     只在待驗單仍為 pending、未作廢、尚未有 QMS 單號時寫入；
--                     OK/NR/NG 數與產箱仍由 MHR 質控檢驗頁完成（MHR 原流程不變）。
--   kind='shipment' ：出貨單填 oqc_no／oqc_result（合格／不合格）／oqc_src='qms'／oqc_by／oqc_at。
--                     已由人工判定（oqc_src='manual' 且有單號）的不覆蓋。
-- 回傳：{ ok: bool, msg: text }
create or replace function public.qms_mhr_writeback(
  p_kind       text,
  p_key        text,
  p_qms_no     text,
  p_qms_result text
) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid    uuid := auth.uid();
  v_email  text;
  v_site   text;
  v_n      int := 0;
  v_ok     boolean := false;
  v_msg    text;
  v_oqc    text;
begin
  if p_kind is null or p_key is null or coalesce(p_qms_no, '') = '' then
    return jsonb_build_object('ok', false, 'msg', '缺少參數');
  end if;
  if public.qms_bridge_my_site() is null and not public.qms_bridge_is_admin() then
    return jsonb_build_object('ok', false, 'msg', '沒有 QMS 內部帳號權限');
  end if;
  select email into v_email from public.qms_profiles where id = v_uid;

  if p_kind = 'pending' then
    select public.qms_bridge_site_code(o.site) into v_site
      from public.mhr_pending_insp pi
      left join public.mhr_orders o on o.no = pi.order_no and o.part_no = pi.part_no
     where pi.pid = p_key;
    if not found then
      v_msg := '找不到待驗單';
    elsif not public.qms_bridge_can_see(v_site) then
      v_msg := '不是你的廠區';
    else
      update public.mhr_pending_insp
         set qms_no = p_qms_no,
             extra  = coalesce(extra, '{}'::jsonb) || jsonb_build_object(
                        'qms_result', p_qms_result, 'qms_by', v_email, 'qms_at', now()),
             updated_at = now()
       where pid = p_key
         and status = 'pending'
         and void_at is null
         and coalesce(qms_no, '') = '';
      get diagnostics v_n = row_count;
      v_ok  := v_n = 1;
      v_msg := case when v_ok then '已回寫待驗單' else '待驗單已結案、作廢或已有 QMS 單號，未覆蓋' end;
    end if;

  elsif p_kind = 'shipment' then
    select public.qms_bridge_site_code(site) into v_site
      from public.mhr_shipments where ship_id = p_key;
    if not found then
      v_msg := '找不到出貨單';
    elsif not public.qms_bridge_can_see(v_site) then
      v_msg := '不是你的廠區';
    else
      -- QMS 判定：REJECT＝不合格；PASS、ALERT（CPK 警告但在規格內）＝合格
      v_oqc := case upper(coalesce(p_qms_result, '')) when 'REJECT' then '不合格'
                                                       when 'PASS'   then '合格'
                                                       when 'ALERT'  then '合格'
                                                       else null end;
      if v_oqc is null then
        v_msg := '判定無法對應（需 PASS／ALERT／REJECT）';
      else
        update public.mhr_shipments
           set oqc_no = p_qms_no, oqc_result = v_oqc, oqc_src = 'qms',
               oqc_by = v_email, oqc_at = now(), updated_at = now()
         where ship_id = p_key
           and void_at is null
           and coalesce(status, '') <> 'void'
           and not (coalesce(oqc_src, '') = 'manual' and coalesce(oqc_no, '') <> '');
        get diagnostics v_n = row_count;
        v_ok  := v_n = 1;
        v_msg := case when v_ok then '已回寫出貨單' else '出貨單已作廢或已有人工 OQC 判定，未覆蓋' end;
      end if;
    end if;

  else
    v_msg := '不支援的類型：' || p_kind;
  end if;

  insert into public.qms_mhr_bridge_log(uid, kind, mhr_key, qms_no, qms_result, ok, msg)
  values (v_uid, p_kind, p_key, p_qms_no, p_qms_result, v_ok, v_msg);

  return jsonb_build_object('ok', v_ok, 'msg', v_msg);
end;
$$;

revoke all on function public.qms_mhr_writeback(text, text, text, text) from public, anon;
grant execute on function public.qms_mhr_writeback(text, text, text, text) to authenticated;

-- ── 3. 驗收（在測試專案）────────────────────────────────────────────
-- select * from qms_v_mhr_pending_insp where status = 'pending' limit 5;   -- 以 QMS 內部帳號
-- select qms_mhr_writeback('pending', '<pid>', 'SF-IPQC1-261209-0001', 'PASS');
-- select * from qms_mhr_bridge_log order by id desc limit 5;              -- 以 QMS 管理員
