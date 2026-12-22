-- QMS_MHR_02：工單檢視表加線別（Oracle DTO_JOBS_V 的 LINE_CODE）
-- 先跑 QMS_MHR_01_bridge.sql。mhr_orders 是 MHR 的表：正式庫執行前要先跟 MHR 確認，橋樑取用工單時也要把 LINE_CODE 寫進 line。
-- 可重複執行；只加欄位，不動既有資料。

alter table public.mhr_orders add column if not exists line text;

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
  o.line
from public.mhr_orders o
left join public.mhr_products p on p.part_no = o.part_no
where o.void_at is null
  and public.qms_bridge_can_see(public.qms_bridge_site_code(o.site));
