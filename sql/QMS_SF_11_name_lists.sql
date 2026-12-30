-- 設定頁「不看角色的名單」：把系統管理員、只能看檢驗標準這兩份名單上的人列給系統管理員看（2026-12-29 使用者決定）。
-- 可重複執行，在 QMS_SF_04、07 之後跑。只新增一支讀取用的函式，不改表、不改規則；名單照舊只能用 SQL 加減。
-- 還沒執行時，設定頁的名單欄會顯示「讀不到名單」，其他照常。
-- 回傳 { sysadmins: [{ name, active }], std_viewers: [...] }；還沒登入過的人沒有姓名，用 Email；active＝false 是帳號已停用或沒有權限
create or replace function public.qms_sf_name_lists() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.qms_sf_is_sysadmin() then raise exception 'sf-lists:not-allowed' using errcode = '42501'; end if;
  return (
    with listed as (
      select 'sysadmins' as list, a.email from public.qms_sf_sysadmins a
      union all
      select 'std_viewers', v.email from public.qms_sf_std_viewers v
    ), named as (
      select l.list, coalesce(nullif(btrim(p.name), ''), l.email) as name,
             p.id is null or (coalesce(p.active, true) and coalesce(p.can_access_qms, true) and coalesce(p.account_type, '') <> 'supplier') as active
      from listed l
      left join lateral (select * from public.qms_profiles q where lower(btrim(q.email)) = l.email order by q.id limit 1) p on true
    )
    select jsonb_build_object(
      'sysadmins',   coalesce(jsonb_agg(jsonb_build_object('name', name, 'active', active) order by name) filter (where list = 'sysadmins'), '[]'::jsonb),
      'std_viewers', coalesce(jsonb_agg(jsonb_build_object('name', name, 'active', active) order by name) filter (where list = 'std_viewers'), '[]'::jsonb))
    from named);
end $$;
revoke all on function public.qms_sf_name_lists() from public, anon;
grant execute on function public.qms_sf_name_lists() to authenticated;
