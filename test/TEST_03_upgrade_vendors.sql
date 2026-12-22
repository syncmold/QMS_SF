-- ════════════════════════════════════════════════════════════════════
-- QMS_SF 測試環境升級（261209）：跟上 PR 1 的 6d4dee5／b3b1909／041be25
--   ① 新增 mhr_vendors（廠區簡稱↔代碼，kind='in'／'out'），放 SF、GT 與一家委外廠
--   ② mhr_machines 拿掉 kind 欄（正式表沒有）
--   ③ 先刪掉舊的 qms_v_mhr_machines（少一欄，create or replace 換不掉），再由 QMS_MHR_01 重建
-- 可重複執行；不動既有的待驗單、出貨單、帳號與檢驗記錄。
-- ════════════════════════════════════════════════════════════════════
create table if not exists public.mhr_vendors (
  code text primary key, short text, name text, kind text default 'in'
);
alter table public.mhr_vendors enable row level security;
revoke all on public.mhr_vendors from anon, authenticated;
insert into public.mhr_vendors (code, short, name, kind) values
  ('SF', '富鴻齊(蘇州)', '蘇州富鴻齊', 'in'),
  ('GT', '敬得(觀音)', '敬得觀音廠', 'in'),
  ('OUT1', '測試委外廠', '測試委外廠（不應對應到任何 QMS 廠區）', 'out')
on conflict (code) do nothing;

drop view if exists public.qms_v_mhr_machines;
alter table public.mhr_machines drop column if exists kind;
