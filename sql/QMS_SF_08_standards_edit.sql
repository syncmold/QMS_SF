-- 檢驗標準管理可以修改、刪除（2026-12-24 使用者要求）。可重複執行，在 QMS_SF_01～07 之後跑。
-- 要先跑這支再上新版網頁（網頁會讀 based_on）；舊版網頁配新資料庫可以用。
--   修改：原 QMS「🟠 修改」以上。存成新的一版，舊版留著，所以沿用匯入的規則 qms_sf_can_import() 和廠區規則（QMS_SF_05），資料表照舊沒有 update。
--   刪除：原 QMS「🔴 刪除」以上（刪除、全部），供應商不算；只能刪本人廠區的，系統管理員名單上的人和虛擬管理員不限。
--   和網頁 sfCanImport()、sfCanDelStd() 同一條規則，要改時兩邊一起改。
-- 已送出的報告自己存了一份標準內容，改或刪標準都不影響。單獨重跑 QMS_SF_01 會把刪除收回，再跑一次這支就好。

-- 這一版是從哪一版改來的；匯入的是空白。被改過的那一版不再生效，就算機種也改了（qc-report/lib/stdstore.js 的 candidates()）
alter table public.qms_sf_standards add column if not exists based_on integer check (based_on > 0);

create or replace function public.qms_sf_can_delete_std() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.qms_profiles p
    where p.id = auth.uid()
      and coalesce(p.active, true) and coalesce(p.can_access_qms, true)
      and coalesce(p.account_type, '') <> 'supplier'
      and (p.account_type = 'admin' or p.qms_role in ('supervisor', 'admin')))
$$;
revoke all on function public.qms_sf_can_delete_std() from public, anon;
grant execute on function public.qms_sf_can_delete_std() to authenticated;

drop policy if exists sf_standards_del on public.qms_sf_standards;
create policy sf_standards_del on public.qms_sf_standards for delete to authenticated
  using ((select public.qms_sf_can_delete_std()) and ((select public.qms_sf_all_sites()) or site_code = (select public.qms_sf_my_site())));
grant delete on public.qms_sf_standards to authenticated;

-- ── 刪掉的留一份：誰、什麼時候刪的，整筆內容 ──
-- 沒有任何規則＝網頁讀不到也寫不了。誤刪「生效中」的那一版時，用 SQL 放回去：
--   insert into qms_sf_standards select (jsonb_populate_record(null::qms_sf_standards, d.content)).* from qms_sf_standards_deleted d where d.id = <編號> and d.ver = <版次>;
-- 放回去的會變成最新的一版、馬上生效。誤刪的是舊版就不要放回去（舊內容會變成生效的），要看內容直接查這張表的 content。
create table if not exists public.qms_sf_standards_deleted (
  id         bigint not null,                        -- 原本的 qms_sf_standards.id
  site_code  text not null,
  partno     text not null,
  process    text not null,
  ver        integer not null,
  content    jsonb not null,
  deleted_by text not null default '',
  deleted_at timestamptz not null default now()
);
create index if not exists qms_sf_standards_deleted_key on public.qms_sf_standards_deleted (site_code, partno, process);
alter table public.qms_sf_standards_deleted enable row level security;
revoke all on public.qms_sf_standards_deleted from public, anon, authenticated;

-- 這一版還在就是它；刪掉了就找它改自哪一版，一直找到還在的，都不在是空白
create or replace function public.qms_sf_standards_live(p_site text, p_partno text, p_process text, p_ver integer) returns integer
language plpgsql stable security definer set search_path = '' as $$
declare v integer := p_ver;
begin
  while v is not null and not exists (select 1 from public.qms_sf_standards s where s.site_code = p_site and s.partno = p_partno and s.process = p_process and s.ver = v) loop
    v := (select max((d.content->>'based_on')::integer) from public.qms_sf_standards_deleted d
      where d.site_code = p_site and d.partno = p_partno and d.process = p_process and d.ver = v and (d.content->>'based_on')::integer < v);   -- 一定越找越小，不會繞圈
  end loop;
  return v;
end $$;
revoke all on function public.qms_sf_standards_live(text, text, text, integer) from public, anon, authenticated;

create or replace function public.qms_sf_standards_keep() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v integer := old.based_on; w integer;
begin
  perform pg_advisory_xact_lock(hashtext('qms_sf_standards|' || old.site_code || '|' || old.partno || '|' || old.process));   -- 和 QMS_SF_05 給版次同一把鎖：刪除和存檔一個一個來
  insert into public.qms_sf_standards_deleted (id, site_code, partno, process, ver, content, deleted_by)
    values (old.id, old.site_code, old.partno, old.process, old.ver, to_jsonb(old), coalesce(public.qms_sf_my_name(), ''));
  -- V3 改自 V2、V2 改自 V1，刪掉 V2：V3 接到 V1，否則 V1 會跟著重新生效
  -- 往前找到還在的那一版。一次刪好幾版時，遇到還沒輪到的那一版就先接著，輪到它時再往前接
  while v is not null and not exists (select 1 from public.qms_sf_standards s where s.site_code = old.site_code and s.partno = old.partno and s.process = old.process and s.ver = v) loop
    select case when (d.content->>'based_on')::integer < v then (d.content->>'based_on')::integer end into w from public.qms_sf_standards_deleted d
      where d.site_code = old.site_code and d.partno = old.partno and d.process = old.process and d.ver = v;
    exit when not found;
    v := w;
  end loop;
  update public.qms_sf_standards s set based_on = v
    where s.site_code = old.site_code and s.partno = old.partno and s.process = old.process and s.based_on = old.ver;
  return null;
end $$;
revoke all on function public.qms_sf_standards_keep() from public, anon, authenticated;
drop trigger if exists qms_sf_standards_keep on public.qms_sf_standards;
create trigger qms_sf_standards_keep after delete on public.qms_sf_standards
  for each row execute function public.qms_sf_standards_keep();

-- ── 刪過的版次號不再用：報告上寫的「V3」只會有一個。修改期間原來那一版被刪了，也接到還在的那一版 ──
-- 名字排在 qms_sf_standards_z_site（QMS_SF_05，給版次）後面，所以之後單獨重跑 QMS_SF_05 也不會蓋掉
create or replace function public.qms_sf_standards_ver_once() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.ver := greatest(new.ver, (select coalesce(max(d.ver), 0) + 1 from public.qms_sf_standards_deleted d
    where d.site_code = new.site_code and d.partno = new.partno and d.process = new.process));
  new.based_on := case when new.based_on < new.ver then public.qms_sf_standards_live(new.site_code, new.partno, new.process, new.based_on) end;
  return new;
end $$;
revoke all on function public.qms_sf_standards_ver_once() from public, anon, authenticated;
drop trigger if exists qms_sf_standards_zz_ver on public.qms_sf_standards;
create trigger qms_sf_standards_zz_ver before insert on public.qms_sf_standards
  for each row execute function public.qms_sf_standards_ver_once();
