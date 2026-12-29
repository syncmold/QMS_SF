/*
 * 稽核紀錄頁的資料庫部分（sql/QMS_SF_09_audit_log.sql），由 permission-db-test.js 呼叫：誰問得到、內容對不對、改不改得掉。
 */
'use strict';
module.exports = async ({ db, as, ok, WHO, ALL, SYS, NOTSYS, IMPORT, uid, wipe, unlocked, read }) => {
  const H = (c) => c.repeat(64), one = async (sql, a) => (await db.query(sql, a)).rows[0], fails = async (sql) => { try { await db.exec(sql); return ''; } catch (e) { await db.exec('rollback').catch(() => {}); return e.message; } };
  const LIST = 'select qms_sf_log_standards(p_from => $1, p_to => $2, p_who => $3, p_act => $4, p_site => $5, p_part => $6, p_limit => $7, p_offset => $8) v', REPS = LIST.replace('log_standards', 'log_reports');
  const ask = async (sql, f) => { f = f || {}; const r = await as('dto', sql, [f.from || null, f.to || null, f.who || '', f.act || '', f.site || '', f.part || '', f.limit || 50, f.offset || 0]); if (r.err) throw new Error(r.err); return r.rows[0].v; };
  const detail = async (id, ver) => (await as('dto', 'select qms_sf_log_standard($1,$2) v', [id, ver])).rows[0].v;
  const std = (o) => { const k = Object.keys(o); return [`insert into qms_sf_standards (${k.join()}) values (${k.map((x, i) => '$' + (i + 1) + (x === 'items' ? '::jsonb' : '')).join()}) returning *`, k.map((x) => (x === 'items' ? JSON.stringify(o[x]) : o[x]))]; };
  const add = async (who, o) => { const [q, a] = std(Object.assign({ site_code: 'SF', partno: 'A1', process: 'FQC', source_type: 'SIP', source_file: 'a.pdf', items: [{ seq: 1, name: '寬' }, { seq: 2, name: '長' }] }, o)); const r = await as(who, q, a, true); if (r.err) throw new Error(r.err); return r.rows[0]; };

  console.log('• 稽核紀錄：原檔');
  const PUT = "insert into storage.objects (bucket_id,name,version,metadata) values ($1,$2,'v1','{\"size\":1234}')";
  const b = await one("select * from storage.buckets where id='qms-sf-source'"); ok(b && b.public === false && +b.file_size_limit === 52428800 && b.allowed_mime_types.length === 2, '不公開、有大小和格式限制 ' + JSON.stringify(b));
  for (const w of ALL) {
    let r = await as(w, PUT, ['qms-sf-source', H('a')]); ok(r.n === (IMPORT.includes(w) ? 1 : 0), w + ' 放原檔' + (r.err || r.n));
    ok(!(await as(w, PUT, ['qms-sf-source', 'x.pdf'])).n, w + ' 檔名要是雜湊'); await db.exec("insert into storage.buckets (id,name) values ('other','other') on conflict do nothing"); ok(!(await as(w, PUT, ['other', H('a')])).n, w + ' 別的空間放不進去');
  }
  await as('editor', PUT, ['qms-sf-source', H('a')], true);
  for (const w of ALL) {
    ok((await as(w, 'select * from storage.objects')).rows.length === (SYS.includes(w) ? 1 : 0), w + ' 讀原檔');
    for (const q of ["update storage.objects set metadata='{}'", "update storage.objects set name='x'", 'delete from storage.objects', "update storage.buckets set public=true"]) ok((await as(w, q)).n === 0, w + ' 動不了原檔：' + q);
  }
  ok(/sf-log:locked/.test(await fails('delete from storage.objects')) && /sf-log:locked/.test(await fails("update storage.objects set version='v2'")), '用 SQL 也不能刪、不能換');
  await db.exec("update storage.objects set metadata='{\"size\":1234,\"eTag\":\"1\"}'"); ok(true, 'Storage 自己記的東西照常更新');

  console.log('• 稽核紀錄：檢驗標準');
  await wipe();
  let r = await as('editor', ...std({ partno: 'A1', process: 'FQC', source_type: 'SIP', items: [{}], source_hash: H('b') })); ok(/sf-source:missing/.test(r.err || ''), '原檔沒存進去，標準就存不進去 ' + r.err);
  await as('editor', "insert into qms_sf_standards (site_code,partno,process,source_type,source_file,source_hash,items) values ('SF','A1','FQC','SIP','a.pdf',repeat('a',64),'[{\"seq\":1},{\"seq\":2}]'), ('SF','A1','OQC','SIP','a.pdf',repeat('a',64),'[{\"seq\":1}]'), ('SF','A2','OQC','SIP','b.pdf',null,'[{}]')", [], true);
  const v2 = await add('supervisor', { based_on: 1, source_hash: H('b'), made_from: 77, created_uid: uid(99) });
  ok(v2.made_from === 1 && v2.source_hash === H('a') && v2.created_uid === WHO.supervisor.id, '改自哪一版、原檔、是誰，都由資料庫寫 ' + JSON.stringify([v2.made_from, v2.source_hash, v2.created_uid]));
  const v3 = await add('editor', { based_on: 2, items: [{ seq: 1 }] });
  await as('supervisor', "delete from qms_sf_standards where partno='A1' and process='FQC' and ver=2", [], true);
  ok((await one('select based_on, made_from from qms_sf_standards where id=$1', [v3.id])).based_on === 1 && (await one('select made_from from qms_sf_standards where id=$1', [v3.id])).made_from === 2, '中間那版刪掉：based_on 改接，當初改自哪一版不變');
  const v4 = await add('editor', { based_on: 2 }); ok(v4.made_from === 2 && v4.based_on === 1 && v4.source_hash === H('a'), '修改期間原來那版被刪，還是記得，原檔也接得上 ' + JSON.stringify([v4.made_from, v4.based_on]));
  const v5 = await add('editor', { based_on: 99 }); ok(v5.made_from === null, '寫沒有的版次不算修改');
  const old = await as('editor', "insert into qms_sf_standards (partno,process,source_type,items,created_by) values ('B1','IQC','XLSX','[{}]','x') returning source_hash, made_from", [], true); ok(old.n === 1 && old.rows[0].source_hash === null, '舊版網頁沒送原檔也存得進去 ' + (old.err || ''));

  for (const w of ALL) {
    for (const q of ['select qms_sf_log_standards() v', 'select qms_sf_log_reports() v', `select qms_sf_log_standard(${v3.id}, 3) v`]) { r = await as(w, q); ok(SYS.includes(w) ? !r.err && r.rows[0].v : !!r.err && !r.rows.length, w + ' ' + q + ' ' + (r.err || '')); }
  }
  let L = await ask(LIST); const line = (x) => [x.act, x.partno, x.process, x.ver, x.who, x.items].join(' ');
  ok(L.total === 9 && L.rows.length === 9, '匯入 5（含寫錯版次的）、修改 3、刪除 1，共 9 筆 ' + L.total + '\n    ' + L.rows.map(line).join('\n    '));
  ok(L.rows.filter((x) => x.act === 'delete').map(line).join() === 'delete A1 FQC 2 supervisor 2' && L.rows.filter((x) => x.act === 'edit').length === 3, '刪掉的版本：自己的修改和刪除都在');
  ok(L.rows.every((x, i) => !i || Date.parse(L.rows[i - 1].at) >= Date.parse(x.at)), '新的在前'); ok(L.people.join() === 'editor,supervisor' && L.sites.join() === 'SF', '可以選的人和廠區 ' + L.people + ' ' + L.sites);
  ok(L.rows.find((x) => x.partno === 'A2').has_file === false && L.rows.find((x) => x.act === 'delete').has_file === true, '有沒有原檔');
  for (const [f, n] of [[{ who: 'supervisor' }, 2], [{ act: 'delete' }, 1], [{ act: 'edit', who: 'editor' }, 2], [{ part: 'a2' }, 1], [{ part: ' A1 ' }, 7], [{ part: '%' }, 0], [{ site: 'GT' }, 0], [{ from: '2100-01-01' }, 0], [{ to: '2000-01-01' }, 0], [{ from: '2000-01-01', to: '2100-01-01' }, 9]]) { r = await ask(LIST, f); ok(r.total === n && r.rows.length === n, '篩選 ' + JSON.stringify(f) + ' 應該 ' + n + ' 筆，得到 ' + r.total); }
  const pages = [0, 3, 6].map((offset) => ask(LIST, { limit: 3, offset })), got = [].concat(...(await Promise.all(pages)).map((x) => x.rows.map(line))); ok(got.join() === L.rows.map(line).join(), '分頁接得起來、不重複');
  let D = await detail(v2.id, 2); ok(D.deleted_by === 'supervisor' && D.deleted_email === WHO.supervisor.email && D.row.items.length === 2 && D.base.ver === 1 && +D.file.size === 1234, '刪掉的版本打得開，看得到內容、改自哪一版、原檔 ' + JSON.stringify(D).slice(0, 200));
  D = await detail(v3.id, 3); ok(D.base && D.base.ver === 2 && D.made_from === 2 && D.deleted_at === null && D.created_email === WHO.editor.email, '改自的那一版已經刪掉，還是比得出來');
  const v1 = L.rows.find((x) => x.act === 'import' && x.partno === 'A1' && x.process === 'FQC' && x.ver === 1); D = await detail(v1.id, 1); ok(D.same.map((x) => x.partno + x.process).join() === 'A1OQC' && D.base === null, '同一份檔一起匯入的，不含別的檔 ' + JSON.stringify(D.same));
  ok((await detail(123456, 1)) === null, '沒有這一版');
  // 時間、編號自己寫的都不算
  const forged = await as('editor', "insert into qms_sf_standards (id,created_at,created_by,partno,process,source_type,items) values ($1,'2020-01-01','別人','Z9','IQC','SIP','[{}]') returning *", [v2.id], true);
  ok(forged.n === 1 && forged.rows[0].id !== v2.id && new Date(forged.rows[0].created_at).getFullYear() > 2020 && forged.rows[0].created_by === 'editor', '假造的時間、編號、人都不算 ' + (forged.err || JSON.stringify(forged.rows[0])));
  ok((await ask(LIST, { part: 'Z9' })).rows.map((x) => x.act + x.who).join() === 'importeditor', '還是記成他自己匯入的'); await as('supervisor', "delete from qms_sf_standards where partno='Z9'", [], true); await unlocked('qms_sf_standards_deleted', "delete from qms_sf_standards_deleted where partno='Z9'");
  // 用 SQL 放回去：不能算成原本那個人又匯入一次
  await db.query('insert into qms_sf_standards select (jsonb_populate_record(null::qms_sf_standards, d.content)).* from qms_sf_standards_deleted d where d.id=$1 and d.ver=2', [v2.id]);
  L = await ask(LIST); r = L.rows.filter((x) => x.act === 'restore'); ok(r.length === 1 && r[0].who === '' && r[0].ver === 6 && L.total === 10 && line(L.rows[0]) === line(r[0]), '放回去的另外標示，時間是放回去的時候 ' + r.map(line)); ok((await detail(v2.id, 2)).row.ver === 2 && (await detail(v2.id, 6)).restored === true, '放回去的和原來的分得開');
  // 這支上線前刪掉的：內容裡沒有新的欄位，看得到也放得回去
  await unlocked('qms_sf_standards_deleted', "update qms_sf_standards_deleted set content = content - 'source_hash' - 'made_from' - 'created_uid', deleted_uid = null"); D = await detail(v2.id, 2); ok(D.file === null && D.made_from === 1 && D.deleted_email === null, '上線前刪掉的也打得開 ' + JSON.stringify(D.file));
  ok(!(await fails(`insert into qms_sf_standards select (jsonb_populate_record(null::qms_sf_standards, d.content)).* from qms_sf_standards_deleted d where d.id=${v2.id} and d.ver=2 and not exists (select 1 from qms_sf_standards s where s.id = d.id)`)), '上線前刪掉的也放得回去');

  console.log('• 稽核紀錄：上鎖');
  await db.exec("insert into qms_sf_figures (hash,data) values (repeat('c',64),'data:image/x') on conflict do nothing; insert into qms_fai_records (local_key,partno,header) values ('lock','X','{\"sf\":{\"audit\":[{\"at\":1}]}}')");
  for (const [t, set] of [['qms_sf_standards_deleted', "partno='x'"], ['qms_sf_audit', "form_no='x'"], ['qms_sf_figures', "data='data:image/y'"], ['qms_sf_standards', "part_name='x'"]]) {
    ok(/sf-log:locked/.test(await fails(`update ${t} set ${set}`)), t + ' 用 SQL 改不了'); ok(/sf-log:locked/.test(await fails(`truncate ${t}`)), t + ' 用 SQL 清不掉');
    if (t !== 'qms_sf_standards') ok(/sf-log:locked/.test(await fails(`delete from ${t}`)), t + ' 用 SQL 刪不了');
    ok(/sf-log:locked|permission denied/.test(await fails(`begin; set local role service_role; update ${t} set ${set}; commit`)), t + ' 後端金鑰也改不了');
  }
  await add('editor', { partno: 'LOOSE' }); await add('editor', { partno: 'LOOSE', based_on: 1 }); await unlocked('qms_sf_standards', "update qms_sf_standards set made_from = null where partno = 'LOOSE'");   // 有 based_on、沒有 made_from 的標準，重跑時不能撞到自己的鎖
  const again = await fails(read('sql/QMS_SF_09_audit_log.sql')); ok(!again, '重跑這支不會失敗 ' + again); ok(/sf-log:locked/.test(await fails("update qms_sf_audit set form_no='x'")), '鎖著的時候可以重跑這支，跑完還是鎖著');
  await db.exec('delete from qms_fai_records'); await unlocked('qms_sf_audit', 'delete from qms_sf_audit');

  console.log('• 稽核紀錄：檢驗報告');
  const at = (m) => '2027-01-05T0' + m + ':00:00.000Z', log = [{ at: at(1), user: 'inspector', path: 'status', old: 'draft', val: 'submitted', rev: 0, reason: '' }, { at: at(2), user: '別人', path: 'quant.2.values.1', old: 1.5, val: 1.2, rev: 1, reason: '抄錯' }, { at: '亂寫', user: 'inspector', path: 'header.wo', old: '', val: 'W1', rev: 1 }, { at: '2099-01-01T00:00:00.000Z', user: 'inspector', path: 'header.line', val: 'L1' }, { at: '2027-99-99T00:00:00.000Z', path: 'qual.1.result', val: { a: 1 } }];
  const rec = (await as('inspector', "insert into qms_fai_records (local_key,form_no,site_code,partno,header) values ('k1','FQC-1','SF','P-77',$1) returning id", [JSON.stringify({ sf: { status: 'submitted', revision: 1, items: [[1, '外觀', '① 無刮傷'], [2, '尺寸', '② 孔距']], audit: log } })], true)).rows[0].id;
  await db.exec("alter table qms_sf_audit disable trigger user; update qms_sf_audit set saved_at='2027-01-05T09:00:00Z'; alter table qms_sf_audit enable trigger user");
  L = await ask(REPS); ok(L.total === 5 && L.rows.every((x) => x.partno === 'P-77' && x.who === 'Inspector' && x.form_no === 'FQC-1'), '每一筆都在，記的是登入的人 ' + JSON.stringify(L.rows.map((x) => [x.path, x.who, x.partno])));
  ok(L.rows.every((x) => Date.parse(x.at) <= Date.parse('2027-01-05T09:00:00Z')), '亂寫或超前的時間改用存檔時間 ' + L.rows.map((x) => x.at)); const q = L.rows.find((x) => /^quant/.test(x.path)); ok(q.item === '② 孔距' && q.typed === '別人' && q.act === 'edit' && q.old === 1.5 && q.reason === '抄錯', '項目名稱、報告上寫的人 ' + JSON.stringify(q)); ok(L.rows.find((x) => x.path === 'status').act === 'send', '送出');
  await as('supervisor', 'delete from qms_fai_records where id=$1', [rec], true); await as('supervisor', "delete from qms_fai_records where form_no='FQC-1'", [], true);
  L = await ask(REPS); r = L.rows.filter((x) => x.act === 'delete'); ok(L.total === 6 && r.length === 1 && r[0].who === 'supervisor' && r[0].partno === 'P-77' && r[0].form_no === 'FQC-1' && r[0].gone, '刪報告記一筆，刪了還查得到料號 ' + JSON.stringify(r)); ok(L.rows.every((x) => x.partno === 'P-77'), '報告刪了，之前的紀錄也還有料號');
  ok(L.rows.find((x) => /^quant/.test(x.path)).item === '② 孔距', '報告刪了，改值紀錄還是看得出是哪一項');
  for (const [f, n] of [[{ act: 'send' }, 1], [{ act: 'delete' }, 1], [{ act: 'edit' }, 4], [{ who: 'supervisor' }, 1], [{ part: '77' }, 6], [{ part: 'zz' }, 0], [{ from: '2027-01-05T01:30:00Z', to: '2027-01-05T02:30:00Z' }, 1]]) { r = await ask(REPS, f); ok(r.total === n, '篩選 ' + JSON.stringify(f) + ' 應該 ' + n + ' 筆，得到 ' + r.total); }
  await unlocked('qms_sf_audit', 'delete from qms_sf_audit');
  // 填到一半換過檢驗標準：之前改的那一項已經不在報告裡，不能配上新標準同一個序號的名稱
  const swap = [{ at: at(1), user: 'inspector', path: 'quant.2.values.0', old: '1', val: '2', rev: 0 }, { at: at(2), user: 'inspector', path: 'standard', old: 'P-A', val: 'P-B', rev: 0 }, { at: at(3), user: 'inspector', path: 'quant.2.values.0', old: '5', val: '6', rev: 1 }];
  const two = (await as('inspector', "insert into qms_fai_records (local_key,form_no,site_code,partno,header) values ('k2','FQC-2','SF','P-B',$1) returning id", [JSON.stringify({ sf: { items: [[2, '尺寸', '新標準的第二項']], audit: swap } })], true)).rows[0].id;
  const names = async () => (await ask(REPS)).rows.filter((x) => /^quant/.test(x.path)).map((x) => x.item).join(); ok((await names()) === '新標準的第二項,', '換標準以前的不配名稱 ' + await names());
  await as('supervisor', 'delete from qms_fai_records where id=$1', [two], true); ok((await names()) === '新標準的第二項,', '報告刪掉後也一樣 ' + await names());
  // 原版表單存的單、什麼都沒填的單：記得下來，也不能擋住刪除
  await db.exec("insert into qms_fai_records (partno, header) values (null, null), ('OLD', '{\"process\":\"IQC\"}'), ('ODD', '{\"sf\":{\"items\":\"x\"}}'), ('ODD2', '{\"sf\":{\"items\":[1,null,[],{\"seq\":3}]}}')"); const why = await fails('delete from qms_fai_records'); ok(!why && (await ask(REPS, { act: 'delete' })).total === 5, '舊單、空單、怪單都刪得掉 ' + why);
  await unlocked('qms_sf_audit', 'delete from qms_sf_audit');

  console.log('• 單號：資料庫發，刪掉的不再用（QMS_SF_10）；同時搶號在 form-no-live-test.js');
  const P = 'SF-OQC-270105-', rid = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0'); let nth = 0; const take = async (w, id, p) => { const x = await as(w, 'select qms_sf_take_no($1,$2) n', [p || P, id === undefined ? rid(++nth) : id], true); return x.err || x.rows[0].n.slice((p || P).length); };
  const put = (k, no, w) => as(w || 'inspector', 'insert into qms_fai_records (local_key,form_no,site_code,partno,header) values ($1,$2,$3,$4,$5)', [k, no, 'SF', 'P-1', '{}'], true);
  ok((await take('inspector')) === '0001' && (await take('query')) === '0002' && (await take('inspector', rid(1))) === '0001', '依序發，同一次送出再問還是同一個'); ok((await take('query', rid(1))) === '0003', '別人用同一個編號，拿到別的號碼');
  await put('n5', P + '0005'); await put('n9', 'SF-OQC-270106-0009'); await put('nx', P + '00077'); await put('ny', P + 'ABCD'); await put('nz', 'SF-OQC-270105X0008'); await put('nn', null); await put('nm', null); ok((await take('inspector')) === '0006', '舊網頁存的也算用過；別天、別的寫法不算');
  await put('n7', P + '0007'); await as('supervisor', 'delete from qms_fai_records where form_no=$1', [P + '0007'], true); ok((await take('inspector')) === '0008', '刪掉的不再用');
  await db.exec("insert into qms_cpk_records (local_key, form_no) values ('c1','SF-CPK-270105-0004')"); ok((await take('inspector', undefined, 'SF-CPK-270105-')) === '0005', 'CPK 也一樣'); ok((await take('inspector', undefined, 'SF-IQC-270105-')) === '0001' && (await take('inspector', undefined, 'SF-OQC-270106-')) === '0010', '每種報告、每天各自編');
  await db.exec("insert into qms_sf_form_nos values ('SF-FQC-270105-9999','SF-FQC-270105-',9999,gen_random_uuid(),gen_random_uuid())"); ok((await take('inspector', undefined, 'SF-FQC-270105-')) === '10000', '超過 9999 也不會重複');
  for (const [p, id] of [['', undefined], ['SF-OQC-', undefined], ['SF-OQC-270105-%', undefined], [P, null]]) { const x = (await as('inspector', 'select qms_sf_take_no($1,$2)', [p, id === undefined ? rid(++nth) : id])).err; ok(/sf-no:bad-request/.test(x), '不像單號的開頭、沒有編號都不發 ' + p + ' ' + x); }
  ok(/permission denied/.test((await as('anon', 'select qms_sf_take_no($1,$2)', [P, rid(1)])).err), '沒登入不能要號碼');
  for (const w of Object.keys(WHO)) for (const q of ['select * from qms_sf_form_nos', "insert into qms_sf_form_nos values ('x','x',1,gen_random_uuid(),gen_random_uuid())", 'update qms_sf_form_nos set seq=0', 'delete from qms_sf_form_nos']) ok(/permission denied/.test((await as(w, q)).err), w + ' 碰不到發號紀錄 ' + q);
  ok(/sf-no:taken/.test((await put('m5', P + '0005')).err) && /sf-no:taken/.test((await put(null, P + '0005')).err), '別張的號碼不能用'); ok(/sf-no:taken/.test((await put('m7', P + '0007')).err), '刪掉的號碼也不能用');
  ok(/local_key/.test((await put('n5', P + '0005')).err), '同一張重送：回的是「已經有這一張」 ' + (await put('n5', P + '0005')).err); ok(!(await put('n7', P + '0007')).err, '刪掉的那一張自己補傳回來可以');
  ok(/sf-no:taken/.test((await as('supervisor', 'update qms_fai_records set form_no=$1 where local_key=$2', [P + '0005', 'n9'])).err) && (await as('supervisor', "update qms_fai_records set form_no=form_no, partno='P-2' where local_key='n5'")).n === 1, '改成別張的號碼不行，照常修改可以');
  await db.exec('delete from qms_cpk_records; delete from qms_sf_form_nos'); await unlocked('qms_sf_audit', 'delete from qms_sf_audit'); await db.exec('delete from qms_fai_records'); await unlocked('qms_sf_audit', 'delete from qms_sf_audit'); await wipe();
};
