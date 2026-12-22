-- QMS_MHR_03：工單檢視表加工單類別（Oracle DTO_JOBS_V 的 CLASS_CODE、CLASS_DESC）
-- 先跑 QMS_MHR_01_bridge.sql、QMS_MHR_02_order_line.sql。
-- MHR 取用 ERP 工單時把類別存在 mhr_orders.erp（jsonb）的 classCode、classDesc（見 MHR 的 erpMakeRec）。
-- 正式庫本來就有 erp 欄（2026-12-21 唯讀核對），下面的 add column 不會動到它；測試庫沒有，才補上。
-- 手動開的工單（不是從 ERP 取用）沒有類別，兩欄是 null。
-- 可重複執行；只加欄位，不動既有資料。

alter table public.mhr_orders add column if not exists erp jsonb;

-- create or replace 只能把新欄位加在最後；權限沿用 01 給的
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
  o.created_at,
  o.line,
  nullif(o.erp ->> 'classCode', '')                as class_code,
  nullif(o.erp ->> 'classDesc', '')                as class_desc
from public.mhr_orders o
left join public.mhr_products p on p.part_no = o.part_no
where o.void_at is null
  and public.qms_bridge_can_see(public.qms_bridge_site_code(o.site));
