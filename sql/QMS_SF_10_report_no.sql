-- 單號由資料庫發：同時送出也不會有兩張報告拿到同一個號碼，刪掉的也不再使用（2026-12-29 使用者決定）。
-- 可重複執行，在 QMS_SF_09 之後跑。新版網頁一定要有這支才能送出報告：先跑這支，接著就上新版網頁。
-- 中間舊版網頁平常照樣能送，但它還會去拿別張用過、或刪掉的號碼；這裡會擋下來，那一張只留在那台電腦、上不了雲端。所以兩步不要隔太久。
-- 已有的報告若有重複的單號，下面的唯一索引會建不起來，要先處理那幾張。
--   單號＝廠區-報告-年月日-四位流水號，例 SF-OQC-261229-0003。以前是網頁自己「查最大號，再加 1」：兩台電腦同時查到 2，就都用了 3。

-- 發出去的每一個號碼。request_id 是那一次送出的編號：同一個人用同一個編號再問，拿到同一個號碼
create table if not exists public.qms_sf_form_nos (
  form_no    text primary key,
  prefix     text not null,                   -- 例 SF-OQC-261229-
  seq        integer not null,
  taken_by   uuid not null,                   -- 伺服器認定的登入者
  request_id uuid not null,
  taken_at   timestamptz not null default now(),
  unique (prefix, seq),
  unique (taken_by, request_id)
);
alter table public.qms_sf_form_nos enable row level security;                      -- 沒有任何規則：只能透過下面的函式
revoke all on public.qms_sf_form_nos from public, anon, authenticated;

create index if not exists qms_sf_audit_form_no on public.qms_sf_audit (form_no text_pattern_ops);
create unique index if not exists qms_fai_records_form_no on public.qms_fai_records (form_no text_pattern_ops);

-- 發一個號碼。查最大號和占用它在同一個鎖裡，後到的要等前一個做完，查到的一定是新的最大號
create or replace function public.qms_sf_take_no(p_prefix text, p_request uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_no text; v_seq integer; v_from text := p_prefix || '0000'; v_to text := p_prefix || '9999';
begin
  if v_uid is null or p_request is null or coalesce(p_prefix, '') !~ '^.{1,60}-[0-9]{6}-$' then raise exception 'sf-no:bad-request'; end if;
  perform pg_advisory_xact_lock(hashtextextended('qms_sf_form_nos:' || p_prefix, 0));
  select n.form_no into v_no from public.qms_sf_form_nos n where n.taken_by = v_uid and n.request_id = p_request;
  if found then return v_no; end if;
  -- 這支之前存的、舊版網頁存的、刪掉的也都算用過。用 ~>=~ 比範圍才用得到索引，starts_with 用不到
  select greatest(coalesce((select max(n.seq) from public.qms_sf_form_nos n where n.prefix = p_prefix), 0), coalesce(max(right(u.form_no, 4)::integer), 0)) + 1 into v_seq
    from (select r.form_no from public.qms_fai_records r where r.form_no ~>=~ v_from and r.form_no ~<=~ v_to
          union all select a.form_no from public.qms_sf_audit a where a.form_no ~>=~ v_from and a.form_no ~<=~ v_to
          union all select c.form_no from public.qms_cpk_records c where c.form_no ~>=~ v_from and c.form_no ~<=~ v_to) u
    where length(u.form_no) = length(p_prefix) + 4 and right(u.form_no, 4) ~ '^[0-9]{4}$';
  insert into public.qms_sf_form_nos (form_no, prefix, seq, taken_by, request_id)
    values (p_prefix || lpad(v_seq::text, greatest(4, length(v_seq::text)), '0'), p_prefix, v_seq, v_uid, p_request) returning form_no into v_no;
  return v_no;
end $$;
revoke all on function public.qms_sf_take_no(text, uuid) from public, anon;
grant execute on function public.qms_sf_take_no(text, uuid) to authenticated;

-- 存檔時再擋一次：這個號碼已經是別張報告的（包括刪掉的），就不收。
-- 要在唯一索引之前擋：網頁收到「唯一索引重複」會當成同一張已經在雲端、顯示送出成功（舊版網頁也是），那一張其實沒存進去。
create or replace function public.qms_sf_no_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then if new.form_no is not distinct from old.form_no then return new; end if; end if;
  perform pg_advisory_xact_lock(hashtextextended('qms_fai_records:' || new.form_no, 0));
  if exists (select 1 from public.qms_fai_records r where r.form_no = new.form_no and r.id <> new.id and (r.local_key = new.local_key) is not true)
     or exists (select 1 from public.qms_sf_audit a where a.form_no = new.form_no and a.record_id <> new.id and (a.local_key = new.local_key) is not true) then
    raise exception 'sf-no:taken';
  end if;
  return new;
end $$;
revoke all on function public.qms_sf_no_guard() from public, anon, authenticated;
drop trigger if exists qms_sf_no_guard on public.qms_fai_records;
create trigger qms_sf_no_guard before insert or update on public.qms_fai_records
  for each row when (new.form_no is not null) execute function public.qms_sf_no_guard();
