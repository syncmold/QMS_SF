-- 稽核紀錄頁（2026-12-28 使用者要求）：檢驗標準的匯入、修改、刪除，檢驗報告的稽核紀錄，以及匯入時的原檔。
-- 可重複執行，在 QMS_SF_01～08 之後跑；要先有 Supabase Storage（storage.buckets、storage.objects）。
-- 要先跑這支再上新版網頁（網頁會存原檔、會問下面兩支函式）；舊版網頁配新資料庫可以用，只是匯入的標準沒有原檔。
--   誰看得到：只有系統管理員名單上的人（qms_sf_is_sysadmin()，QMS_SF_04），「⚫ 全部」不算。
--   紀錄從哪裡來：標準本來就只新增不修改，刪掉的整筆留在 qms_sf_standards_deleted，所以不另外記一份，直接從這兩張表排出來。
--   原檔：不公開的空間 qms-sf-source，以內容的 SHA-256 當檔名，同一份檔只存一次。能匯入的人只能放進去，只有系統管理員讀得出來。
--   上鎖：連用 SQL、後端金鑰也不能改、刪紀錄。這是防手誤和防一般後台操作；資料庫擁有者仍然解得開。要清測試資料時：
--     alter table qms_sf_standards_deleted disable trigger user;  …清完…  alter table qms_sf_standards_deleted enable trigger user;

-- ── 原檔 ──
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('qms-sf-source', 'qms-sf-source', false, 52428800, array['application/pdf', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists sf_source_add on storage.objects;
create policy sf_source_add on storage.objects for insert to authenticated
  with check (bucket_id = 'qms-sf-source' and name ~ '^[0-9a-f]{64}$' and (select public.qms_sf_can_import()));
drop policy if exists sf_source_read on storage.objects;
create policy sf_source_read on storage.objects for select to authenticated
  using (bucket_id = 'qms-sf-source' and (select public.qms_sf_is_sysadmin()));
-- 沒有 update／delete 的規則：放進去就不能換、不能刪

-- ── 標準多記三件事，都由資料庫寫，不看網頁送什麼 ──
alter table public.qms_sf_standards add column if not exists source_hash text check (source_hash ~ '^[0-9a-f]{64}$');   -- 原檔的 SHA-256；空白＝沒有原檔（開始保存之前匯入的）
alter table public.qms_sf_standards add column if not exists made_from integer check (made_from > 0);   -- 當初從哪一版改的。based_on 在那一版被刪時會改接，這個不會
alter table public.qms_sf_standards add column if not exists created_uid uuid;                          -- 登入帳號；created_by 只有姓名，同名分不出來
alter table public.qms_sf_standards_deleted add column if not exists deleted_uid uuid;
create index if not exists qms_sf_standards_deleted_id on public.qms_sf_standards_deleted (id);
do $$
begin   -- 這支之前改過的：只在第一次跑的時候補，之後表已經上鎖，made_from 由下面的觸發器寫
  if not exists (select 1 from pg_trigger where tgrelid = 'public.qms_sf_standards'::regclass and tgname = 'qms_sf_lock') then
    update public.qms_sf_standards set made_from = based_on where made_from is null and based_on is not null;
  end if;
end $$;

-- 名字裡的 a 讓它排在 qms_sf_standards_zz_ver（QMS_SF_08，會改寫 based_on）前面
create or replace function public.qms_sf_standards_origin() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_site text := coalesce(nullif(btrim(new.site_code), ''), public.qms_sf_my_site()); v_hash text; v_back boolean := exists (select 1 from public.qms_sf_standards_deleted d where d.id = new.id);
begin
  -- 時間和編號也不看網頁送什麼：否則可以寫成別的日子，或拿刪掉的編號來，看起來像後台放回去的
  if auth.uid() is not null and v_back then new.id := nextval(pg_get_serial_sequence('public.qms_sf_standards', 'id')); end if;
  if auth.uid() is not null or v_back then new.created_at := now(); end if;
  new.created_uid := auth.uid();
  new.made_from := null;
  if new.based_on is not null then
    select x.h into v_hash from (
      select s.source_hash h from public.qms_sf_standards s where s.site_code = v_site and s.partno = new.partno and s.process = new.process and s.ver = new.based_on
      union all
      select d.content->>'source_hash' from public.qms_sf_standards_deleted d where d.site_code = v_site and d.partno = new.partno and d.process = new.process and d.ver = new.based_on) x limit 1;
    if found then new.made_from := new.based_on; new.source_hash := v_hash; end if;   -- 修改沒有新的檔案，原檔就是那一版的
  end if;
  if new.made_from is null and new.source_hash is not null
     and not exists (select 1 from storage.objects o where o.bucket_id = 'qms-sf-source' and o.name = new.source_hash) then
    raise exception 'sf-source:missing' using errcode = '23503', detail = '原檔還沒存進去，這次匯入不算';
  end if;
  return new;
end $$;
revoke all on function public.qms_sf_standards_origin() from public, anon, authenticated;
drop trigger if exists qms_sf_standards_a_origin on public.qms_sf_standards;
create trigger qms_sf_standards_a_origin before insert on public.qms_sf_standards
  for each row execute function public.qms_sf_standards_origin();

create or replace function public.qms_sf_standards_deleted_uid() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.deleted_uid := auth.uid();
  return new;
end $$;
revoke all on function public.qms_sf_standards_deleted_uid() from public, anon, authenticated;
drop trigger if exists qms_sf_standards_deleted_uid on public.qms_sf_standards_deleted;
create trigger qms_sf_standards_deleted_uid before insert on public.qms_sf_standards_deleted
  for each row execute function public.qms_sf_standards_deleted_uid();

-- ── 刪除檢驗報告也記一筆（從這支上線後開始）：誰、什麼時候、哪一張。報告的內容不留，只留項目名稱，它以前的改值紀錄才看得懂 ──
create or replace function public.qms_sf_report_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.qms_sf_audit (record_id, local_key, form_no, site_code, entry, saved_by)
    values (old.id, old.local_key, old.form_no, old.site_code,
      jsonb_build_object('at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'user', coalesce(public.qms_sf_my_name(), ''), 'path', 'deleted',
        'old', coalesce(old.header #>> '{sf,status}', ''), 'val', '', 'rev', old.header #> '{sf,revision}', 'reason', '', 'partno', coalesce(old.partno, ''),
        'items', (select coalesce(jsonb_object_agg(coalesce(i.v->>0, i.v->>'seq'), coalesce(i.v->>2, i.v->>'name')), '{}')
          from jsonb_array_elements(case when jsonb_typeof(old.header #> '{sf,items}') = 'array' then old.header #> '{sf,items}' else '[]'::jsonb end) i(v) where coalesce(i.v->>0, i.v->>'seq') is not null)), auth.uid())
    on conflict do nothing;
  return null;
end $$;
revoke all on function public.qms_sf_report_deleted() from public, anon, authenticated;
drop trigger if exists qms_sf_report_deleted on public.qms_fai_records;
create trigger qms_sf_report_deleted after delete on public.qms_fai_records
  for each row execute function public.qms_sf_report_deleted();

-- ── 上鎖 ──
create or replace function public.qms_sf_log_lock() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'sf-log:locked %.%', tg_table_schema, tg_table_name using errcode = '42501', detail = '稽核紀錄不能修改或刪除', hint = '見 sql/QMS_SF_09_audit_log.sql';
end $$;
revoke all on function public.qms_sf_log_lock() from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['qms_sf_standards_deleted', 'qms_sf_audit', 'qms_sf_figures'] loop
    execute format('drop trigger if exists qms_sf_lock on public.%I', t);
    execute format('create trigger qms_sf_lock before update or delete on public.%I for each row execute function public.qms_sf_log_lock()', t);
  end loop;
  foreach t in array array['qms_sf_standards_deleted', 'qms_sf_audit', 'qms_sf_figures', 'qms_sf_standards'] loop
    execute format('drop trigger if exists qms_sf_lock_all on public.%I', t);
    execute format('create trigger qms_sf_lock_all before truncate on public.%I for each statement execute function public.qms_sf_log_lock()', t);
  end loop;
end $$;
-- 標準可以刪（會留一份），不可以改；只有 based_on 例外，刪掉中間那一版時要改接（QMS_SF_08）
drop trigger if exists qms_sf_lock on public.qms_sf_standards;
create trigger qms_sf_lock before update on public.qms_sf_standards
  for each row when ((to_jsonb(old) - 'based_on') is distinct from (to_jsonb(new) - 'based_on')) execute function public.qms_sf_log_lock();
-- 原檔：後台和後端金鑰也不能刪、不能換。storage.objects 是 Supabase 的表，哪天不讓加觸發器時不要讓整支失敗：網頁那邊照樣改不了，打開時也會核對內容
create or replace function public.qms_sf_source_lock() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.bucket_id, new.name, new.version) is not distinct from (old.bucket_id, old.name, old.version) then return new; end if;
  raise exception 'sf-log:locked %', old.name using errcode = '42501', detail = '匯入的原檔不能換或刪除', hint = '見 sql/QMS_SF_09_audit_log.sql';
end $$;
revoke all on function public.qms_sf_source_lock() from public, anon, authenticated;
do $$
begin
  create or replace trigger qms_sf_source_lock before update or delete on storage.objects
    for each row when (old.bucket_id = 'qms-sf-source') execute function public.qms_sf_source_lock();
exception when insufficient_privilege then raise warning '原檔的鎖加不上去：%', sqlerrm;
end $$;

-- ── 網頁問的三支函式。都先看名單，不在名單上就停 ──
-- 檢驗標準的清單。一個版本至少一筆（匯入／修改），刪掉的多一筆。total＝符合的筆數，people、sites＝可以選的人和廠區
create or replace function public.qms_sf_log_standards(p_from timestamptz default null, p_to timestamptz default null, p_who text default '', p_act text default '',
  p_site text default '', p_part text default '', p_limit integer default 50, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.qms_sf_is_sysadmin() then raise exception 'sf-log:not-allowed' using errcode = '42501'; end if;
  return (
    with v as (
      select s.id, s.ver, s.site_code, s.partno, s.process, s.doc_no, s.source_type, s.source_file, s.source_hash, s.model, s.made_from, s.created_by, s.created_at, null::text deleted_by, null::timestamptz deleted_at
        from public.qms_sf_standards s
      union all
      select d.id, d.ver, d.site_code, d.partno, d.process, d.content->>'doc_no', d.content->>'source_type', d.content->>'source_file', d.content->>'source_hash', d.content->>'model',
          coalesce(d.content->>'made_from', d.content->>'based_on')::integer, d.content->>'created_by', (d.content->>'created_at')::timestamptz, d.deleted_by, d.deleted_at
        from public.qms_sf_standards_deleted d
    ), w as (   -- 用 SQL 放回去的（QMS_SF_08）：同一個 id、比較新的版次。是後台做的，不是原本那個人又匯入一次
      select v.*, exists (select 1 from public.qms_sf_standards_deleted d where d.id = v.id and d.ver < v.ver) back from v
    ), e as (
      select w.*, w.created_at at, case when back then 'restore' when made_from is not null then 'edit' else 'import' end act, case when back then '' else w.created_by end who from w
      union all
      select w.*, w.deleted_at, 'delete', w.deleted_by from w where w.deleted_at is not null
    ), hit as (
      select * from e where (p_from is null or at >= p_from) and (p_to is null or at < p_to) and (coalesce(p_who, '') = '' or who = p_who) and (coalesce(p_act, '') = '' or act = p_act)
        and (coalesce(p_site, '') = '' or site_code = p_site) and position(upper(btrim(coalesce(p_part, ''))) in upper(partno)) > 0
    ), page as (
      select * from hit order by at desc, id, ver limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object(
      'total', (select count(*) from hit),
      'people', (select coalesce(jsonb_agg(distinct who), '[]') from e where who <> ''),
      'sites', (select coalesce(jsonb_agg(distinct site_code), '[]') from e),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'ver', p.ver, 'act', p.act, 'at', p.at, 'who', p.who, 'site_code', p.site_code, 'partno', p.partno, 'process', p.process, 'made_from', p.made_from,
          'model', p.model, 'doc_no', p.doc_no, 'source_type', p.source_type, 'source_file', p.source_file, 'has_file', p.source_hash is not null,
          'items', coalesce((select jsonb_array_length(s.items) from public.qms_sf_standards s where s.id = p.id and s.ver = p.ver),
                            (select jsonb_array_length(d.content->'items') from public.qms_sf_standards_deleted d where d.id = p.id and d.ver = p.ver limit 1)))
          order by p.at desc, p.id, p.ver), '[]') from page p)));
end $$;

-- 一個版本的全部內容：row＝這一版，base＝當初改自的那一版（刪掉了也找得到），same＝同一份檔同一次匯入的其他標準，file＝原檔（null＝沒有）
create or replace function public.qms_sf_log_standard(p_id bigint, p_ver integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb; d public.qms_sf_standards_deleted; b jsonb; v_from integer;
begin
  if not public.qms_sf_is_sysadmin() then raise exception 'sf-log:not-allowed' using errcode = '42501'; end if;
  select to_jsonb(s) into r from public.qms_sf_standards s where s.id = p_id and s.ver = p_ver;
  if r is null then select * into d from public.qms_sf_standards_deleted x where x.id = p_id and x.ver = p_ver limit 1; r := d.content; end if;
  if r is null then return null; end if;
  v_from := coalesce(r->>'made_from', r->>'based_on')::integer;
  if v_from is not null then
    select x.c into b from (
      select to_jsonb(s) c from public.qms_sf_standards s where s.site_code = r->>'site_code' and s.partno = r->>'partno' and s.process = r->>'process' and s.ver = v_from
      union all
      select o.content from public.qms_sf_standards_deleted o where o.site_code = r->>'site_code' and o.partno = r->>'partno' and o.process = r->>'process' and o.ver = v_from) x limit 1;
  end if;
  return jsonb_build_object('row', r, 'base', b, 'made_from', v_from,
    'restored', exists (select 1 from public.qms_sf_standards_deleted o where o.id = p_id and o.ver < p_ver),
    'created_email', (select p.email from public.qms_profiles p where p.id = (r->>'created_uid')::uuid),
    'deleted_by', d.deleted_by, 'deleted_at', d.deleted_at, 'deleted_email', (select p.email from public.qms_profiles p where p.id = d.deleted_uid),
    'file', case when r->>'source_hash' is not null then jsonb_build_object('hash', r->>'source_hash',
      'size', (select (o.metadata->>'size')::bigint from storage.objects o where o.bucket_id = 'qms-sf-source' and o.name = r->>'source_hash')) end,
    'same', case when v_from is null then (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'ver', x.ver, 'partno', x.partno, 'process', x.process) order by x.id), '[]') from (
        select s.id, s.ver, s.partno, s.process from public.qms_sf_standards s
          where s.created_at = (r->>'created_at')::timestamptz and s.source_file = r->>'source_file' and s.site_code = r->>'site_code' and s.based_on is null
        union all
        select o.id, o.ver, o.partno, o.process from public.qms_sf_standards_deleted o
          where (o.content->>'created_at')::timestamptz = (r->>'created_at')::timestamptz and o.content->>'source_file' = r->>'source_file' and o.site_code = r->>'site_code' and o.content->>'based_on' is null) x
      where (x.id, x.ver) <> (p_id, p_ver)) else '[]'::jsonb end);
end $$;

-- 檢驗報告的稽核紀錄。who＝存檔時登入的人（資料庫認的）；typed＝報告上寫的人，不一樣才有。時間用填的當下，網頁送來的時間不合理時用存進資料庫的時間
create or replace function public.qms_sf_log_reports(p_from timestamptz default null, p_to timestamptz default null, p_who text default '', p_act text default '',
  p_site text default '', p_part text default '', p_limit integer default 50, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.qms_sf_is_sysadmin() then raise exception 'sf-log:not-allowed' using errcode = '42501'; end if;
  return (
    with a as (
      select x.id, x.record_id, x.form_no, coalesce(x.site_code, '') site_code, x.entry, x.saved_at, coalesce(x.entry->>'path', '') path, coalesce(x.entry->>'user', '') typed,
        case when x.entry->>'at' ~ '^\d{4}-\d\d-\d\dT[\d:.]+Z$' and pg_input_is_valid(x.entry->>'at', 'timestamptz') then least((x.entry->>'at')::timestamptz, x.saved_at) else x.saved_at end at,
        coalesce(nullif(p.name, ''), p.email, x.entry->>'user', '') who,
        coalesce(r.partno, x.entry->>'partno', (select g.entry->>'partno' from public.qms_sf_audit g where g.record_id = x.record_id and g.entry->>'path' = 'deleted' limit 1), '') partno,
        r.id is null gone
      from public.qms_sf_audit x
      left join public.qms_profiles p on p.id = x.saved_by
      left join public.qms_fai_records r on r.id = x.record_id
    ), e as (
      select a.*, case when path = 'deleted' then 'delete' when path = 'status' and entry->>'val' = 'submitted' then 'send' else 'edit' end act from a
    ), hit as (
      select * from e where (p_from is null or at >= p_from) and (p_to is null or at < p_to) and (coalesce(p_who, '') = '' or who = p_who) and (coalesce(p_act, '') = '' or act = p_act)
        and (coalesce(p_site, '') = '' or site_code = p_site) and position(upper(btrim(coalesce(p_part, ''))) in upper(partno)) > 0
    ), page as (
      select * from hit order by at desc, id desc limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object(
      'total', (select count(*) from hit),
      'people', (select coalesce(jsonb_agg(distinct who), '[]') from e where who <> ''),
      'sites', (select coalesce(jsonb_agg(distinct site_code), '[]') from e where site_code <> ''),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'act', p.act, 'at', p.at, 'saved_at', p.saved_at, 'who', p.who, 'typed', case when p.typed <> '' and p.typed <> p.who then p.typed end, 'site_code', p.site_code,
          'form_no', p.form_no, 'partno', p.partno, 'gone', p.gone, 'rev', p.entry->'rev', 'path', p.path, 'old', p.entry->'old', 'val', p.entry->'val', 'reason', p.entry->>'reason',
          -- 項目名稱：報告裡的項目是 [序號, 類別, 名稱, …]（qc-report/lib/report.js 的 ITEM_KEYS），更早的是物件。
          -- 後來換過檢驗標準的，報告裡已經是別的項目：不配名稱，網頁只寫第幾項
          'item', case when p.path ~ '^(qual|quant)\.\d+\.' and not exists (select 1 from public.qms_sf_audit g where g.record_id = p.record_id and g.id > p.id and g.entry->>'path' = 'standard') then coalesce((
              select coalesce(i.v->>2, i.v->>'name') from public.qms_fai_records r
              cross join lateral jsonb_array_elements(case when jsonb_typeof(r.header #> '{sf,items}') = 'array' then r.header #> '{sf,items}' else '[]'::jsonb end) i(v)
              where r.id = p.record_id and coalesce(i.v->>0, i.v->>'seq') = split_part(p.path, '.', 2) limit 1),
              (select g.entry->'items'->>split_part(p.path, '.', 2) from public.qms_sf_audit g where g.record_id = p.record_id and g.entry->>'path' = 'deleted' limit 1)) end)
          order by p.at desc, p.id desc), '[]') from page p)));
end $$;

do $$
declare f text;
begin
  foreach f in array array['qms_sf_log_standards(timestamptz,timestamptz,text,text,text,text,integer,integer)', 'qms_sf_log_reports(timestamptz,timestamptz,text,text,text,text,integer,integer)', 'qms_sf_log_standard(bigint,integer)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
