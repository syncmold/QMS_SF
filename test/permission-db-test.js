/*
 * 資料庫權限：用每一種角色實際去寫，擋不住就失敗。Postgres 跑在這支程式裡（PGlite），不連任何資料庫。
 *   NODE_PATH=<有 @electric-sql/pglite 的 node_modules> node test/permission-db-test.js
 * 依序執行 TEST_00_schema.sql 和 sql/QMS_SF_*.sql，每支跑兩次（說好可以重複執行）。
 * 新增一張表時，在最下面的清單說明它該怎麼擋；沒列的表會讓測試失敗。
 */
'use strict';
const fs = require('fs'), path = require('path');
const { PGlite } = require('@electric-sql/pglite'), { pgcrypto } = require('@electric-sql/pglite/contrib/pgcrypto');
const ROOT = path.resolve(__dirname, '..'), read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let fails = 0, checks = 0;
function ok(c, m) { checks++; if (!c) { fails++; console.log('  FAIL ' + m); } }

const uid = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const P = (n, email, role, more) => Object.assign({ id: uid(n), email, name: email.split('@')[0], qms_role: role, account_type: 'site', active: true, can_access_qms: true, site_code: 'SF', view_sites: [] }, more);
const WHO = {
  admin: P(1, 'admin@t.test', 'admin'), adminOld: P(2, 'adminold@t.test', 'admin'), virtual: P(3, 'virtual@t.test', 'inspector', { account_type: 'admin', site_code: null }),
  supervisor: P(4, 'supervisor@t.test', 'supervisor'), editor: P(5, 'editor@t.test', 'editor'), inspector: P(6, 'Inspector@T.test', 'inspector'), query: P(7, 'query@t.test', 'query'),
  supplier: P(8, 'supplier@t.test', 'admin', { account_type: 'supplier' }), supplierEditor: P(11, 'supplier2@t.test', 'editor', { account_type: 'supplier' }), stopped: P(9, 'stopped@t.test', 'admin', { active: false }), removed: P(10, 'removed@t.test', 'admin', { can_access_qms: false }),
};
Object.assign(WHO, { dto: P(12, 'DTO@t.test', 'admin', { site_code: 'SY' }), dtoLow: P(13, 'dtolow@t.test', 'query', { site_code: 'SY' }),
  gtAdmin: P(14, 'gtadmin@t.test', 'admin', { site_code: 'GT' }), gtLook: P(15, 'gtlook@t.test', 'editor', { site_code: 'GT', view_sites: ['SF', 'S1'] }), noSite: P(16, 'nosite@t.test', 'editor', { site_code: null }), gtBoss: P(18, 'gtboss@t.test', 'supervisor', { site_code: 'GT', view_sites: ['SF', 'SY'] }),   // gtBoss：能刪、又看得到別廠
 
  auditor: P(17, 'Auditor@t.test', 'query', { site_code: 'SY', view_sites: ['SF', 'SY'] }) });   // 只能看檢驗標準的名單上
// ADMINS＝「⚫ 全部」（看稽核）；SYS＝系統管理員名單（改設定）。停用、沒權限、供應商就算在名單上也不算
const ADMINS = ['admin', 'adminOld', 'virtual', 'dto', 'gtAdmin'], SYS = ['dto', 'dtoLow'], LISTED = SYS.concat('stopped', 'removed', 'supplier');
const ALL = Object.keys(WHO).concat('stranger', 'anon'), OTHERS = ALL.filter((k) => !ADMINS.includes(k)), NOTSYS = ALL.filter((k) => !SYS.includes(k));

(async () => {
  const db = await PGlite.create({ extensions: { pgcrypto } });
  // Supabase 本來就有的東西
  await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth; create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;`);
  // Storage：表和規則照 Supabase 的樣子，檔案本身不在這裡測（真的上傳測在 test/audit-live-test.js）
  await db.exec(`create schema storage; create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets, name text, version text, metadata jsonb, unique (bucket_id, name));
    alter table storage.objects enable row level security; alter table storage.buckets enable row level security;
    grant usage on schema storage to anon, authenticated, service_role; grant all on storage.objects, storage.buckets to anon, authenticated, service_role;`);
  // 新表在 Supabase 預設就開放給這兩個角色，這裡照樣，才測得出「忘了收回」
  await db.exec('alter default privileges in schema public grant all on tables to anon, authenticated; alter default privileges in schema public grant all on sequences to anon, authenticated;');
  await db.exec(read('test/TEST_00_schema.sql'));
  for (const p of Object.values(WHO)) {
    await db.query('insert into auth.users values ($1,$2)', [p.id, p.email]);
    await db.query('insert into qms_profiles (id,email,name,account_type,qms_role,active,can_access_qms,site_code,view_sites) values ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)', [p.id, p.email, p.name, p.account_type, p.qms_role, p.active, p.can_access_qms, p.site_code, JSON.stringify(p.view_sites)]);
  }
  const files = fs.readdirSync(path.join(ROOT, 'sql')).filter((f) => /^QMS_SF_\d+.*\.sql$/.test(f)).sort();
  for (const f of files) {
    // 分廠區之前就匯入的標準：歸到匯入者的廠區；認不出是誰匯入的就停下來，不猜
    if (/^QMS_SF_05/.test(f)) {
      await db.exec("insert into qms_sf_standards (partno,process,source_type,items,created_by) values ('OLD','IQC','SIP','[{}]','editor'), ('OLD','IQC','SIP','[{}]','editor'), ('OLD','IQC','SIP','[{}]','查無此人')");
      let stop = ''; try { await db.exec('begin;' + read('sql/' + f) + ';commit;'); } catch (e) { stop = e.message; await db.exec('rollback'); }
      ok(/有 1 筆/.test(stop), '認不出廠區的舊標準會停下來 ' + stop); await db.exec("delete from qms_sf_standards where created_by='查無此人'");
    }
    await db.exec(read('sql/' + f));
  }
  ok((await db.query("select string_agg(site_code||ver, ',' order by ver) v from qms_sf_standards where partno='OLD'")).rows[0].v === 'SF1,SF2', '舊標準歸到匯入者的廠區，版次不變'); await db.exec('delete from qms_sf_standards');
  await db.exec(read('test/TEST_00_schema.sql')); for (const f of files) await db.exec(read('sql/' + f));
  for (const w of LISTED) await db.query('insert into qms_sf_sysadmins (email,emp_id) values ($1,$2)', [WHO[w].email.toLowerCase(), 'EMP-' + w]);

  for (const w of ['auditor', 'stopped', 'removed', 'supplier']) await db.query('insert into qms_sf_std_viewers (email) values ($1)', [WHO[w].email.toLowerCase()]);

  // 用這個人的身分跑一句，跑完復原。keep＝留著。回傳 { rows, n } 或 { err }
  const as = async (who, sql, args, keep) => {
    let out;
    await db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [who === 'anon' ? '' : who === 'stranger' ? uid(99) : WHO[who].id]);
      await tx.exec('set local role ' + (who === 'anon' ? 'anon' : 'authenticated'));
      try { const r = await tx.query(sql, args || []); out = { rows: r.rows, n: r.affectedRows || 0 }; } catch (e) { out = { err: e.message, n: 0, rows: [] }; }
      if (!keep || out.err) await tx.rollback();
    });
    return out;
  };
  // 紀錄上了鎖（QMS_SF_09），清測試資料要先解開。刪過的版次號不重用，要兩張一起清
  const unlocked = (t, sql) => db.exec(`alter table ${t} disable trigger user; ${sql}; alter table ${t} enable trigger user`);
  const wipe = () => unlocked('qms_sf_standards_deleted', 'delete from qms_sf_standards; delete from qms_sf_standards_deleted');
  const canImport = async (who) => { const r = await as(who, 'select qms_sf_can_import() v'); return !r.err && r.rows[0].v; };
  const STD = "insert into qms_sf_standards (partno,process,source_type,items,created_by) values ('P1','IQC','SIP','[{}]','別人的名字') returning created_by";

  console.log('• 設定頁管的資料：只有名單上的系統管理員能改，「全部」不行');
  await db.exec("insert into qms_site_config (code,name) values ('SF','x'); insert into qms_supplier_list (code,name) values ('S1','x'); insert into qms_oms_people (emp_id,name) values ('E1','x'); insert into oms_factories (code,name) values ('SF','x');");
  for (const [t, key] of [['qms_site_config', 'code'], ['qms_supplier_list', 'code'], ['qms_oms_people', 'emp_id'], ['oms_factories', 'code']]) {
    for (const [what, sql] of [['新增', `insert into ${t} (${key},name) values ('NEW','y')`], ['修改', `update ${t} set name='y'`], ['刪除', `delete from ${t}`]]) {
      for (const w of SYS) ok((await as(w, sql)).n === 1, t + ' ' + what + '：' + w + ' 應該可以');
      for (const w of NOTSYS) ok((await as(w, sql)).n === 0, t + ' ' + what + '：' + w + ' 應該擋下');
    }
    ok((await as('query', 'select * from ' + t)).rows.length === 1, t + ' 一般帳號讀得到');
  }

  console.log('• 帳號：不能自己升權限');
  for (const w of NOTSYS) for (const s of ["update qms_profiles set qms_role='admin'", "update qms_profiles set email='adminold@t.test' where email='query@t.test'", 'delete from qms_profiles', `insert into qms_profiles (id,email,qms_role) values ('${uid(99)}','z@t.test','admin')`]) ok((await as(w, s)).n === 0, w + '：' + s);
  for (const w of ALL) ok(((await as(w, 'select qms_sf_is_sysadmin() v')).rows[0] || {}).v === SYS.includes(w) || w === 'anon', w + ' is_sysadmin');
  for (const w of ALL) for (const q of ['select * from qms_sf_sysadmins', "insert into qms_sf_sysadmins (email) values ('query@t.test')", "delete from qms_sf_sysadmins"]) { const r = await as(w, q); ok(!!r.err && !r.n, w + ' 碰不到系統管理員名單：' + q); }
  ok((await as('dto', "update qms_profiles set qms_role='editor' where email='query@t.test'")).n === 1, '系統管理員可以改別人的角色');
  // 正式 QMS 的「全部」改得了工號：工號改成一樣也不會變系統管理員
  await db.query("update qms_profiles set emp_id=(select emp_id from qms_sf_sysadmins where email='dto@t.test') where email='admin@t.test'"); ok(!(await as('admin', 'select qms_sf_is_sysadmin() v')).rows[0].v, '冒用工號沒用');

  console.log('• 匯入標準：原 QMS「修改」以上，供應商、停用、沒有 QMS 權限的都不行');
  const IMPORT = ADMINS.concat('supervisor', 'editor', 'gtLook', 'gtBoss', 'noSite'), HOMELESS = ['virtual', 'noSite'];   // 沒有廠區的人，不寫廠區就存不進去
  let r;
  for (const w of Object.keys(WHO).concat('stranger', 'anon')) {
    const yes = IMPORT.includes(w); r = await as(w, STD);
    ok((await canImport(w)) === yes, w + ' can_import'); ok(r.n === (yes && !HOMELESS.includes(w) ? 1 : 0), w + ' 新增標準（沒寫廠區，舊版網頁）' + (r.err || r.n));
    if (yes && r.n) ok(r.rows[0].created_by === WHO[w].name, '匯入者是登入的人，不是網頁送的名字：' + r.rows[0].created_by);
    ok((await as(w, "update qms_sf_standards set part_name='x'")).n === 0, w + ' 不能直接改舊版（修改是存成新的一版）');
  }
  // 只能看的名單：不會因此能匯入（上面 IMPORT 沒有 auditor），名單本身網頁碰不到
  for (const w of ALL) ok(((await as(w, 'select qms_sf_is_std_viewer() v')).rows[0] || {}).v === (w === 'auditor') || w === 'anon', w + ' is_std_viewer');
  ok(!!(await as('anon', 'select qms_sf_is_std_viewer()')).err, '沒登入不能問名單');
  for (const w of ALL) for (const q of ['select * from qms_sf_std_viewers', "insert into qms_sf_std_viewers (email) values ('query@t.test')", 'delete from qms_sf_std_viewers']) { r = await as(w, q); ok(!!r.err && !r.n, w + ' 碰不到檢視名單：' + q); }
  // 設定頁列出兩份名單（QMS_SF_11）：只有系統管理員問得到
  await db.exec("insert into qms_sf_std_viewers (email) values ('newcomer@t.test')");
  for (const w of ALL) { r = await as(w, 'select qms_sf_name_lists() v'); ok(SYS.includes(w) ? !r.err && !!r.rows[0].v : !!r.err, w + ' 問名單上有誰：' + (r.err || '')); }
  const lists = (await as('dto', 'select qms_sf_name_lists() v')).rows[0].v, names = (k, on) => lists[k].filter((x) => x.active === on).map((x) => x.name).sort().join();
  ok(names('sysadmins', true) === 'DTO,dtolow' && names('sysadmins', false) === 'removed,stopped,supplier', '系統管理員名單：姓名對、停用的有標出來 ' + JSON.stringify(lists.sysadmins));
  ok(names('std_viewers', true) === 'Auditor,newcomer@t.test' && names('std_viewers', false) === 'removed,stopped,supplier', '只能看檢驗標準的名單：沒登入過的用 Email ' + JSON.stringify(lists.std_viewers));
  await db.exec("delete from qms_sf_std_viewers where email='newcomer@t.test'");
  // 登入時 oms-login 會照正式 QMS 覆蓋角色，資料庫每次都看當下的角色
  await db.query("update qms_profiles set qms_role='query' where id=$1", [WHO.editor.id]); ok(!(await canImport('editor')) && (await as('editor', STD)).n === 0, '降成「查詢」後馬上不能匯入');
  await db.query("update qms_profiles set qms_role='editor' where id=$1", [WHO.editor.id]);

  const bySite = async (again) => {
    console.log('• 標準依廠區分開' + (again || ''));
    await wipe(); await db.exec("insert into qms_sf_standards (site_code,partno,process,source_type,items) values ('SF','P1','IQC','SIP','[{}]'), ('SF','P1','IQC','SIP','[{}]'), ('GT','P1','IQC','XLSX','[{}]'), ('SY','P1','IQC','SIP','[{}]')");
    ok((await db.query("select string_agg(site_code||ver, ',' order by id) v from qms_sf_standards")).rows[0].v === 'SF1,SF2,GT1,SY1', '各廠自己編版次');
    const ALLSITES = SYS.concat('virtual'), OUT = ['supplier', 'supplierEditor', 'stopped', 'removed', 'stranger', 'anon', 'noSite'];
    for (const w of ALL) {
      const sees = OUT.includes(w) ? '' : ALLSITES.includes(w) || w === 'gtBoss' ? 'GT,SF,SY' : w === 'gtLook' ? 'GT,SF' : w === 'auditor' ? 'SF,SY' : w === 'gtAdmin' ? 'GT' : 'SF';
      ok((await as(w, 'select distinct site_code s from qms_sf_standards order by 1')).rows.map((x) => x.s).join() === sees, w + ' 看得到的廠區應該是「' + sees + '」');
      for (const s of ['SF', 'GT', 'SY']) {
        const may = IMPORT.includes(w) && (ALLSITES.includes(w) || WHO[w].site_code === s);
        r = await as(w, `insert into qms_sf_standards (site_code,partno,process,source_type,items) values ('${s}','P1','IQC','SIP','[{}]') returning site_code, ver`);
        ok(r.n === (may ? 1 : 0), w + ' 匯入到 ' + s + (may ? ' 應該可以 ' : ' 應該擋下 ') + (r.err || r.n));
        if (may && r.n) ok(r.rows[0].site_code === s && r.rows[0].ver === (s === 'SF' ? 3 : 2), w + ' 接著本廠的版次 ' + JSON.stringify(r.rows[0]));
      }
    }
    r = await as('gtLook', "insert into qms_sf_standards (partno,process,source_type,items) values ('P1','IQC','SIP','[{}]') returning site_code"); ok(r.n === 1 && r.rows[0].site_code === 'GT', '沒寫廠區＝本人廠區');
    for (const s of ['', ' ', ' SF']) ok(!!(await as('virtual', `insert into qms_sf_standards (site_code,partno,process,source_type,items) values ('${s}','P1','IQC','SIP','[{}]')`)).err, '廠區不能空白「' + s + '」');
  };
  await bySite();
  await db.exec(read('sql/QMS_SF_01_standards.sql')); await bySite('（之後有人單獨重跑 QMS_SF_01，還是擋得住）');
  ok((await as('dto', 'delete from qms_sf_standards')).n === 0, '單獨重跑 QMS_SF_01 會收回刪除，不會放寬'); await db.exec(read('sql/QMS_SF_05_standards_by_site.sql')); await db.exec(read('sql/QMS_SF_08_standards_edit.sql'));

  console.log('• 修改、刪除標準：修改要「修改」以上，存成新的一版；刪除要「刪除」以上，只能刪本廠的');
  {
    const DEL = ADMINS.concat('supervisor', 'gtBoss'), ROWS = "insert into qms_sf_standards (site_code,partno,process,source_type,items,created_by) values ('SF','P1','IQC','SIP','[{\"n\":1}]','a'), ('GT','P1','IQC','SIP','[{}]','a'), ('SY','P1','IQC','SIP','[{}]','a')";
    await wipe(); await db.exec(ROWS);
    for (const w of ALL) {
      ok(((await as(w, 'select qms_sf_can_delete_std() v')).rows[0] || {}).v === DEL.includes(w) || w === 'anon', w + ' can_delete_std');
      for (const s of ['SF', 'GT', 'SY']) {
        const mine = SYS.concat('virtual').includes(w) || (WHO[w] || {}).site_code === s, del = DEL.includes(w) && mine, mod = IMPORT.includes(w) && mine;
        r = await as(w, `delete from qms_sf_standards where site_code='${s}' returning ver`); ok(r.n === (del ? 1 : 0), w + ' 刪 ' + s + (del ? ' 應該可以 ' : ' 應該擋下 ') + (r.err || r.n));
        r = await as(w, `insert into qms_sf_standards (site_code,partno,process,source_type,items,based_on) values ('${s}','P1','IQC','SIP','[{}]',1) returning ver, based_on, created_by`);
        ok(r.n === (mod ? 1 : 0), w + ' 改 ' + s + (mod ? ' 應該可以 ' : ' 應該擋下 ') + (r.err || r.n)); if (mod && r.n) ok(r.rows[0].ver === 2 && r.rows[0].based_on === 1 && r.rows[0].created_by === WHO[w].name, w + ' 改完是新的一版，記是誰改的 ' + JSON.stringify(r.rows[0]));
      }
      for (const q of ['select * from qms_sf_standards_deleted', "insert into qms_sf_standards_deleted (id,site_code,partno,process,ver,content) values (1,'SF','P1','IQC',9,'{}')", 'delete from qms_sf_standards_deleted']) { r = await as(w, q); ok(!!r.err && !r.n, w + ' 碰不到刪除的備份：' + q); }
    }
    ok(!!(await as('anon', 'select qms_sf_can_delete_std()')).err, '沒登入不能問');
    ok((await db.query('select count(*)::int n from qms_sf_standards')).rows[0].n === 3, '上面都復原了');
    // 刪掉的留一份，版次號不重用，放得回去
    const NEXT = (based) => `insert into qms_sf_standards (site_code,partno,process,source_type,items,based_on) values ('SF','P1','IQC','SIP','[{}]',${based}) returning ver`, now = async () => (await db.query("select string_agg(ver||'<'||coalesce(based_on::text,''), ',' order by ver) v from qms_sf_standards where site_code='SF'")).rows[0].v;
    await as('editor', NEXT(1), [], true); await as('editor', NEXT(2), [], true); ok((await now()) === '1<,2<1,3<2', '連續修改兩次 ' + await now());
    await as('supervisor', "delete from qms_sf_standards where site_code='SF' and ver=2", [], true); ok((await now()) === '1<,3<1', '刪掉中間那版，後面的接到更前面，舊的不會重新生效 ' + await now());
    await as('supervisor', "delete from qms_sf_standards where site_code='SF' and ver=3", [], true); r = await as('editor', NEXT('null'), [], true); ok(r.n === 1 && r.rows[0].ver === 4, '刪了 V3，下一版是 V4 不是 V3 ' + JSON.stringify(r));
    ok((await as('gtLook', "insert into qms_sf_standards (partno,process,source_type,items) values ('P1','IQC','SIP','[{}]') returning ver")).rows[0].ver === 2, '別廠的版次不受影響');
    await db.exec(read('sql/QMS_SF_05_standards_by_site.sql')); await db.exec("delete from qms_sf_standards where site_code='SF' and ver=4"); r = await as('editor', NEXT('null'), [], true); ok(r.rows[0].ver === 5, '單獨重跑 QMS_SF_05，刪過的版次號還是不重用 ' + JSON.stringify(r));
    await as('supervisor', "delete from qms_sf_standards where site_code='SF' and ver=1", [], true); r = (await db.query("select id, ver, deleted_by, content->'items' i from qms_sf_standards_deleted where site_code='SF' order by ver")).rows;
    ok(r.map((x) => x.ver).join() === '1,2,3,4' && r[0].deleted_by === 'supervisor' && r[3].deleted_by === '' && JSON.stringify(r[0].i) === '[{"n":1}]', '備份記了誰刪的、整份內容 ' + JSON.stringify(r));
    await db.query('insert into qms_sf_standards select (jsonb_populate_record(null::qms_sf_standards, d.content)).* from qms_sf_standards_deleted d where d.id = $1 and d.ver = $2', [r[0].id, 1]);
    ok((await db.query("select ver, items from qms_sf_standards where site_code='SF' order by ver desc limit 1")).rows.map((x) => x.ver + JSON.stringify(x.items)).join() === '6[{"n":1}]', '照說明用 SQL 放得回去，接在最後面');
    await as('supervisor', "delete from qms_sf_standards where site_code='SF' and ver=6", [], true); await db.query('insert into qms_sf_standards select (jsonb_populate_record(null::qms_sf_standards, d.content)).* from qms_sf_standards_deleted d where d.id = $1 and d.ver = $2', [r[0].id, 6]); ok(/7</.test(await now()), '放回去又刪掉，還放得回去 ' + await now());
    // 改自哪一版：永遠指到還在的那一版，更舊的才不會重新生效
    await wipe(); await db.exec(ROWS); for (const b of [1, 2, 3]) await as('editor', NEXT(b), [], true); r = await as('supervisor', "delete from qms_sf_standards where site_code='SF' and ver in (2,3)", [], true); ok(r.n === 2 && (await now()) === '1<,4<1', '一次刪掉相鄰兩版 ' + await now());
    for (const more of ['3,4', '3,4,5']) {   // 先刪過 V2 再一次刪好幾版：資料庫處理的順序不一定由小到大
      await wipe(); await db.exec(ROWS); for (let b = 1; b <= more.split(',').length + 2; b++) await as('editor', NEXT(b), [], true);
      await as('supervisor', "delete from qms_sf_standards where site_code='SF' and ver=2", [], true); r = await as('supervisor', `delete from qms_sf_standards where site_code='SF' and ver in (${more})`, [], true); ok(r.n === more.split(',').length && (await now()) === '1<,' + (+more.slice(-1) + 1) + '<1', '刪過 V2 再一次刪 V' + more + ' ' + await now());
    }
    await wipe(); await db.exec(ROWS); for (const b of [1, 2, 3]) await as('editor', NEXT(b), [], true); await as('supervisor', "delete from qms_sf_standards where site_code='SF' and ver in (2,3)", [], true);
    await as('supervisor', "delete from qms_sf_standards where site_code='SF' and ver=4", [], true); r = await as('editor', NEXT(4), [], true); ok(r.n === 1 && (await now()) === '1<,5<1', '修改期間原來那版被刪了，存檔時接到更前面 ' + await now());
    await as('editor', NEXT(99), [], true); await as('editor', NEXT(7), [], true); ok((await now()) === '1<,5<1,6<,7<', '寫還沒有的版次不算 ' + await now());
    ok(!!(await as('admin', "select qms_sf_standards_live('SF','P1','IQC',1)")).err, '內部用的函式不能直接叫');
    // 降級後馬上不能刪
    await db.query("update qms_profiles set qms_role='editor' where id=$1", [WHO.supervisor.id]); ok((await as('supervisor', 'delete from qms_sf_standards')).n === 0, '降成「修改」後馬上不能刪'); await db.query("update qms_profiles set qms_role='supervisor' where id=$1", [WHO.supervisor.id]);
    await wipe();
  }

  if ((await db.query("select to_regclass('public.qms_sf_figures') t")).rows[0].t) {
    console.log('• 附圖：和標準同一條規則');
    const FIG = "insert into qms_sf_figures (hash,data,created_by) values (repeat('a',64),'data:image/x','別人的名字') returning created_by";
    for (const w of OTHERS) if (!IMPORT.includes(w)) ok((await as(w, FIG)).n === 0, w + ' 不能存圖');
    r = await as('editor', FIG); ok(r.n === 1 && r.rows[0].created_by === WHO.editor.name, '「修改」可以存圖，匯入者是登入的人 ' + JSON.stringify(r));
  }

  console.log('• 簽核：本人登入按簽核，不能簽自己存過的報告，報告改了就作廢');
  {
    const TPL = require(path.join(ROOT, 'qc-report/lib/templates.js'));
    for (const proc of ['IQC', 'IPQC', 'FAI', 'FQC', 'OQC']) {
      const want = TPL.T[proc].sign.filter((f) => f.sign).map((f) => f.k).sort().join(',');
      const got = (await db.query('select array_to_string(array(select unnest(qms_sf_sign_slots($1)) order by 1), \',\') v', [proc])).rows[0].v;
      ok(want === got, proc + ' 的簽核格要和報告一致：報告 ' + want + '／資料庫 ' + got);
    }
    // 檢驗員（inspector）存一張首件、一張草稿；寫進去的人由觸發器記
    const save = async (who, sf, site, insp) => (await as(who, "insert into qms_fai_records (local_key,site_code,inspector,header) values ('s'||gen_random_uuid(),$1,$2,jsonb_build_object('sf',$3::jsonb)) returning id", [site || 'SF', insp || WHO[who].name, JSON.stringify(sf)], true)).rows[0].id;
    const FAI = { process: 'FAI', status: 'submitted', revision: 0 };
    const sign = (who, id, slot) => as(who, 'select qms_sf_sign($1,$2) v', [id, slot], true);
    const code = (r) => (/sf-sign:[\w-]+/.exec(r.err || '') || ['ok'])[0];
    const r1 = await save('inspector', FAI);
    ok(code(await sign('inspector', r1, 'prodConfirm')) === 'sf-sign:own-report', '填表的人不能簽自己的報告');
    ok(code(await sign('inspector', r1, 'reviewer')) === 'sf-sign:role', '「輸入」不能簽審核');
    ok(code(await sign('query', r1, 'reviewer')) === 'sf-sign:role', '「查詢」不能簽審核');
    for (const w of ['supplier', 'supplierEditor', 'stopped']) ok(code(await sign(w, r1, 'prodConfirm')) === 'sf-sign:not-allowed', w + ' 不能簽');
    ok(/permission denied/.test((await sign('anon', r1, 'prodConfirm')).err || ''), '沒登入不能簽');
    ok(code(await sign('editor', r1, 'approver')) === 'sf-sign:bad-slot', '首件沒有核准這一格');
    ok(code(await sign('gtAdmin', r1, 'reviewer')) === 'sf-sign:other-site', '別廠的人看不到就不能簽');
    const s1 = await sign('editor', r1, 'reviewer');
    ok(!s1.err && s1.rows[0].v.signer_name === 'editor', '「修改」可以簽審核，名字由資料庫寫 ' + (s1.err || ''));
    ok(code(await sign('supervisor', r1, 'reviewer')) === 'sf-sign:taken', '簽過的格子不能再簽');
    ok(code(await sign('editor', r1, 'prodConfirm')) === 'sf-sign:one-slot', '同一張報告一人只簽一格');
    ok(code(await sign('query', r1, 'prodConfirm')) === 'ok', '「查詢」帳號可以簽生產確認');
    ok((await as('inspector', 'select slot from qms_sf_signoffs where record_id=$1 and voided_at is null', [r1])).rows.length === 2, '看得到報告就看得到誰簽了');
    ok((await as('anon', 'select * from qms_sf_signoffs')).rows.length === 0, '沒登入看不到簽核');
    for (const [what, sql] of [['新增', "insert into qms_sf_signoffs (record_id,slot,signer,signer_name) values ($1,'reviewer','" + WHO.inspector.id + "','x')"], ['修改', "update qms_sf_signoffs set signer_name='x' where record_id=$1"], ['作廢', 'update qms_sf_signoffs set voided_at=now() where record_id=$1'], ['刪除', 'delete from qms_sf_signoffs where record_id=$1']])
      for (const w of ['admin', 'dto', 'editor', 'inspector']) ok((await as(w, sql, [r1])).n === 0, w + ' 不能直接' + what + '簽核');
    ok((await as('editor', 'select record_id from qms_sf_report_editors')).rows.length === 0 && (await as('inspector', 'select record_id from qms_sf_report_editors')).rows.some((x) => +x.record_id === +r1), '存過哪些報告只看得到自己的');
    await as('inspector', "update qms_fai_records set inspector=inspector where id=$1", [r1], true);
    ok((await db.query('select count(*)::int n from qms_sf_signoffs where record_id=$1 and voided_at is null', [r1])).rows[0].n === 2, '內容沒變，簽核還在');
    await as('supervisor', "update qms_fai_records set header=jsonb_set(header,'{sf,revision}','1') where id=$1", [r1], true);
    ok((await db.query('select count(*)::int n from qms_sf_signoffs where record_id=$1 and voided_at is null', [r1])).rows[0].n === 0, '報告改了，簽核全部作廢');
    ok((await db.query('select count(*)::int n from qms_sf_signoffs where record_id=$1', [r1])).rows[0].n === 2, '作廢的簽核留著');
    ok(code(await sign('supervisor', r1, 'reviewer')) === 'sf-sign:own-report', '改過報告的人也不能簽');
    ok(code(await sign('editor', r1, 'reviewer')) === 'ok', '作廢後別人可以重簽');
    // 只看清單不算修改：舊版網頁看歷史清單時會回寫 overall；其他欄位真的改了才算，就算改的不是 header.sf
    const r4 = await save('inspector', FAI), wrote = async (who, set) => (await as(who, 'update qms_fai_records set ' + set + ' where id=$1', [r4], true)).n;
    ok(await wrote('editor', "overall='ALERT'") === 1 && await wrote('editor', 'header=header') === 1 && code(await sign('editor', r4, 'reviewer')) === 'ok', '只看清單（回寫 overall）不算修改，還能簽核');
    ok(await wrote('query', "inspector='別人'") === 1 && code(await sign('query', r4, 'prodConfirm')) === 'sf-sign:own-report', '只改檢驗員欄也算修改，不能簽');
    ok(await wrote('inspector', "overall='PASS',inspector='別人'") === 1 && code(await sign('inspector', r4, 'prodConfirm')) === 'sf-sign:own-report', '填表的人回寫 overall 之後還是不能簽');
    const r2 = await save('inspector', Object.assign({}, FAI, { status: 'amending' }));
    ok(code(await sign('editor', r2, 'reviewer')) === 'sf-sign:not-submitted', '還沒送出的報告不能簽');
    const r3 = (await db.query("insert into qms_fai_records (local_key,site_code,inspector,header) values ('old','SF','Supervisor ','{\"sf\":{\"process\":\"FQC\",\"status\":\"submitted\"}}') returning id")).rows[0].id;
    ok(code(await sign('supervisor', r3, 'reviewer')) === 'sf-sign:own-report', '舊報告：檢驗員欄是本人名字也不能簽');
    ok(code(await sign('gtLook', r3, 'approver')) === 'ok' && code(await sign('dto', r3, 'reviewer')) === 'ok', '跨廠查得到的「修改」、系統管理員可以簽');
    await db.exec('delete from qms_sf_signoffs; delete from qms_sf_report_editors; delete from qms_fai_records');
    ok((await db.query("select count(*)::int n from qms_sf_audit where entry->>'path'='deleted'")).rows[0].n === 4, '刪掉的報告各記一筆'); await unlocked('qms_sf_audit', 'delete from qms_sf_audit');
  }

  await require('./audit-log-cases.js')({ db, as, ok, WHO, ALL, SYS, NOTSYS, IMPORT, uid, wipe, unlocked, read });

  console.log('• 稽核紀錄、沒登入的人、漏掉的表');
  await db.exec(`insert into qms_fai_records (local_key,header) values ('k','{"sf":{"audit":[{"at":1}]}}')`);
  for (const w of ADMINS) ok((await as(w, 'select * from qms_sf_audit')).rows.length === 1, w + ' 看得到稽核');
  for (const w of OTHERS) ok((await as(w, 'select * from qms_sf_audit')).rows.length === 0 && (await as(w, "insert into qms_sf_audit (record_id,entry) values (1,'{}')")).n === 0, w + ' 看不到也寫不進稽核');
  const tables = (await db.query("select c.relname t, c.relrowsecurity rls from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r' order by 1")).rows;
  ok(tables.every((x) => x.rls || /^mhr_/.test(x.t)), '每張表都開了 RLS：' + tables.filter((x) => !x.rls).map((x) => x.t));
  // 每張 QMS 表都要在這裡：records＝登入者都能寫的檢驗紀錄；其餘上面各有測試
  const KNOWN = { records: ['qms_fai_records', 'qms_cpk_records', 'qms_part_specs', 'qms_ncr_records'], tested: ['qms_site_config', 'qms_supplier_list', 'qms_oms_people', 'oms_factories', 'qms_profiles', 'qms_sf_standards', 'qms_sf_standards_deleted', 'qms_sf_figures', 'qms_sf_sysadmins', 'qms_sf_std_viewers', 'qms_sf_audit', 'qms_sf_signoffs', 'qms_sf_report_editors', 'qms_sf_form_nos'] };
  const unknown = tables.map((x) => x.t).filter((t) => !/^mhr_/.test(t) && !KNOWN.records.concat(KNOWN.tested).includes(t));
  ok(!unknown.length, '有表沒說明誰能寫，請補上測試：' + unknown);
  for (const { t } of tables) if (t !== 'qms_site_config' && t !== 'oms_factories') ok((await as('anon', `select * from ${t}`)).rows.length === 0, '沒登入讀不到 ' + t);

  console.log((fails ? 'FAILED ' : 'PASSED ') + (checks - fails) + '/' + checks);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
