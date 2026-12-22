-- 蘇州檢驗標準的附圖：檢驗項目對應的 SIP 圖面（球標圖），填表時點開看。
-- 一張圖一筆，以內容的 SHA-256 當主鍵：同一頁的項目、同一份 SIP 的各料號與各報告共用同一張，不重存。
-- 檢驗項目（qms_sf_standards.items）只記 { h: 雜湊, at: 球標在圖上的位置 }，圖有人點開才讀。
-- 和標準同一條規則：能匯入標準的人才能新增（qms_sf_can_import()，sql/QMS_SF_01_standards.sql），登入者都能讀；不能改、不能刪。可重複執行。
-- 測試庫 qms-sf-test 已執行（2026-12-20）。正式庫尚未執行；要在 QMS_SF_01 之後跑。
-- 料號類別：成品 FG／半成品 SFG／原料 RM，匯入時由廠區選（2026-12-20 使用者決定）。之前匯入的是空白。
alter table public.qms_sf_standards add column if not exists part_kind text not null default '' check (part_kind in ('', 'FG', 'SFG', 'RM'));

create table if not exists public.qms_sf_figures (
  hash       text primary key check (hash ~ '^[0-9a-f]{64}$'),
  data       text not null check (data like 'data:image/%' and length(data) < 2000000),   -- JPEG data URL，匯入時已縮小
  created_by text not null default '',
  created_at timestamptz not null default now()
);
alter table public.qms_sf_figures enable row level security;
drop policy if exists sf_figures_read on public.qms_sf_figures;
create policy sf_figures_read on public.qms_sf_figures for select to authenticated using (true);
drop policy if exists sf_figures_add on public.qms_sf_figures;
create policy sf_figures_add on public.qms_sf_figures for insert to authenticated with check ((select public.qms_sf_can_import()));
revoke all on public.qms_sf_figures from public, anon, authenticated;
grant select, insert on public.qms_sf_figures to authenticated;   -- 沒有 update／delete：舊版標準還指著它
