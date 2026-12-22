-- 報告簽核：審核、核准、班長、生產確認由本人登入後按「簽核」，不再打字（2026-12-22 使用者決定）。
-- 可重複執行，在 QMS_SF_01～05 之後跑。測試庫 qms-sf-test 已執行。正式庫尚未執行。
-- 規則（網頁 QSF_HOST.canSign 照同一條，畫面只是提早說明，擋在這裡）：
--   審核、核准：原 QMS「修改」以上（同 qms_sf_can_import()）
--   班長、生產確認：任何有效的內部帳號；生產端開「查詢」帳號就能簽，簽核之外什麼都改不了
--   都不能是存過這張報告的人（填表、修改過的都算，檢驗員欄是本人名字也算）；同一張報告一人只簽一格；要看得到那個廠區
--   報告內容改了（修改後再送出），之前的簽核全部作廢，要重簽；作廢的留著不刪
-- 哪張報告有哪幾格：qms_sf_sign_slots()，要和 qc-report/lib/templates.js 各報告的 sign 一致（測試會比對）

-- 存過報告的人：觸發器照登入身分記，網頁送什麼都不算
create table if not exists public.qms_sf_report_editors (
  record_id bigint not null,                 -- qms_fai_records.id；不設外鍵，同稽核紀錄
  user_id   uuid   not null,
  first_at  timestamptz not null default now(),
  primary key (record_id, user_id)
);
alter table public.qms_sf_report_editors enable row level security;
drop policy if exists sf_editors_mine on public.qms_sf_report_editors;
create policy sf_editors_mine on public.qms_sf_report_editors for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.qms_sf_report_editors from public, anon, authenticated;
grant select on public.qms_sf_report_editors to authenticated;   -- 只看得到自己存過哪些；只有觸發器寫得進去

create table if not exists public.qms_sf_signoffs (
  id          bigserial primary key,
  record_id   bigint not null,
  slot        text not null check (slot in ('reviewer', 'approver', 'leader', 'prodConfirm')),
  signer      uuid not null,
  signer_name text not null,
  signer_emp  text not null default '',
  signed_at   timestamptz not null default now(),
  voided_at   timestamptz,                   -- 報告改了就作廢
  void_reason text not null default ''
);
create unique index if not exists qms_sf_signoffs_slot on public.qms_sf_signoffs (record_id, slot) where voided_at is null;      -- 一格一人
create unique index if not exists qms_sf_signoffs_person on public.qms_sf_signoffs (record_id, signer) where voided_at is null;  -- 一人一格
create index if not exists qms_sf_signoffs_record on public.qms_sf_signoffs (record_id);
alter table public.qms_sf_signoffs enable row level security;
drop policy if exists sf_signoffs_read on public.qms_sf_signoffs;
-- 看得到報告就看得到誰簽的（報告本身的讀取規則照舊）
create policy sf_signoffs_read on public.qms_sf_signoffs for select to authenticated
  using (exists (select 1 from public.qms_fai_records r where r.id = record_id));
revoke all on public.qms_sf_signoffs from public, anon, authenticated;
grant select on public.qms_sf_signoffs to authenticated;          -- 沒有 insert／update／delete：只能用 qms_sf_sign()
revoke all on sequence public.qms_sf_signoffs_id_seq from public, anon, authenticated;

create or replace function public.qms_sf_sign_slots(p_process text) returns text[]
language sql immutable set search_path = '' as $$
  select case p_process
    when 'IQC'  then array['reviewer']
    when 'IPQC' then array['reviewer', 'leader']
    when 'FAI'  then array['reviewer', 'prodConfirm']
    when 'FQC'  then array['approver', 'reviewer']
    when 'OQC'  then array['approver', 'reviewer']
    else '{}'::text[] end
$$;

-- 報告存檔時：內容變了才記下是誰存的，之前的簽核也作廢
-- 只改 overall 不算：它是從 header.sf 的判定算出來的，舊版網頁光看歷史清單就會重算回寫。其他欄位（檢驗員、料號、照片…）改了都算
create or replace function public.qms_sf_report_saved() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null
     and (tg_op = 'INSERT' or (to_jsonb(old) - 'overall') is distinct from (to_jsonb(new) - 'overall')) then
    insert into public.qms_sf_report_editors (record_id, user_id) values (new.id, auth.uid()) on conflict do nothing;
  end if;
  if tg_op = 'UPDATE' and (old.header -> 'sf') is distinct from (new.header -> 'sf') then
    update public.qms_sf_signoffs set voided_at = now(), void_reason = 'report changed'
      where record_id = new.id and voided_at is null;
  end if;
  return null;
end $$;
revoke all on function public.qms_sf_report_saved() from public, anon, authenticated;
drop trigger if exists qms_sf_report_saved on public.qms_fai_records;
create trigger qms_sf_report_saved after insert or update on public.qms_fai_records
  for each row when (new.header -> 'sf' is not null) execute function public.qms_sf_report_saved();

-- 簽一格。錯誤訊息以 sf-sign: 開頭，網頁照代碼顯示原因
create or replace function public.qms_sf_sign(p_record bigint, p_slot text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me public.qms_profiles;
  rec record;
  s public.qms_sf_signoffs;
begin
  select * into me from public.qms_profiles p
    where p.id = auth.uid() and coalesce(p.active, true) and coalesce(p.can_access_qms, true)
      and coalesce(p.account_type, '') <> 'supplier';
  if not found then raise exception 'sf-sign:not-allowed' using errcode = '42501'; end if;

  select r.id, r.site_code, r.inspector, r.header -> 'sf' as sf into rec
    from public.qms_fai_records r where r.id = p_record for update;   -- 同一張報告一次一個人簽
  if not found or rec.sf is null then raise exception 'sf-sign:no-record' using errcode = 'P0002'; end if;
  if not (public.qms_sf_all_sites() or rec.site_code = any(public.qms_sf_view_sites())) then
    raise exception 'sf-sign:other-site' using errcode = '42501'; end if;
  if coalesce(rec.sf ->> 'status', '') <> 'submitted' then raise exception 'sf-sign:not-submitted' using errcode = '22023'; end if;
  if not (p_slot = any(public.qms_sf_sign_slots(rec.sf ->> 'process'))) then raise exception 'sf-sign:bad-slot' using errcode = '22023'; end if;
  if p_slot in ('reviewer', 'approver') and not public.qms_sf_can_import() then raise exception 'sf-sign:role' using errcode = '42501'; end if;
  if exists (select 1 from public.qms_sf_report_editors e where e.record_id = p_record and e.user_id = me.id)
     or (btrim(coalesce(me.name, '')) <> '' and lower(btrim(coalesce(rec.inspector, ''))) = lower(btrim(me.name))) then
    raise exception 'sf-sign:own-report' using errcode = '42501'; end if;
  if exists (select 1 from public.qms_sf_signoffs x where x.record_id = p_record and x.slot = p_slot and x.voided_at is null) then
    raise exception 'sf-sign:taken' using errcode = '23505'; end if;
  if exists (select 1 from public.qms_sf_signoffs x where x.record_id = p_record and x.signer = me.id and x.voided_at is null) then
    raise exception 'sf-sign:one-slot' using errcode = '23505'; end if;

  insert into public.qms_sf_signoffs (record_id, slot, signer, signer_name, signer_emp)
    values (p_record, p_slot, me.id, coalesce(nullif(btrim(me.name), ''), me.email), coalesce(me.emp_id, ''))
    returning * into s;
  return jsonb_build_object('record_id', s.record_id, 'slot', s.slot, 'signer_name', s.signer_name, 'signed_at', s.signed_at);
end $$;
revoke all on function public.qms_sf_sign(bigint, text) from public, anon;
grant execute on function public.qms_sf_sign(bigint, text) to authenticated;
