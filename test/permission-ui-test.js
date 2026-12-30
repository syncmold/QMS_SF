/*
 * 誰看得到「檢驗標準管理」（原 QMS「修改」以上，或在只能看的名單上）、誰能修改和刪除標準，以及誰看得到「設定」（只有資料庫名單上的系統管理員）。假登入、假資料，網路全部攔截，不連資料庫。
 * 這裡只測畫面；真正擋寫入的是資料庫規則，測試在 permission-db-test.js。
 *   NODE_PATH=<有 playwright 的 node_modules> [BROWSER=msedge] [SHOTS=<資料夾>] node test/permission-ui-test.js
 */
'use strict';
const path = require('path'), fs = require('fs');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..'), HOST = 'http://qms.test/', SHOTS = process.env.SHOTS;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript', '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm' };
let fails = 0, checks = 0;
function ok(c, m) { checks++; if (!c) { fails++; console.log('  FAIL ' + m); } }
async function open(browser, session, stds) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }), errors = [], writes = [];
  await ctx.route('**/*', async (r) => {
    const q = r.request(), u = new URL(q.url()), json = (b, status) => r.fulfill({ status: status || 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (/supabase\.co$/.test(u.host)) {
      const at = u.pathname.replace('/rest/v1/', ''), get = q.method() === 'GET';
      if (!get) writes.push(q.method() + ' ' + at);
      if (/^\/storage\/v1\/object\/qms-sf-source\//.test(at)) { const a = stds && stds.file ? stds.file(at.split('/').pop(), q.postDataBuffer()) : null; return a ? json(a[1], a[0]) : json({ Key: 'x' }); }
      if (stds && at === 'qms_site_config' && get) return json([['SF', '蘇州'], ['GT', '觀音'], ['SH', '上海']].map(([code, name], i) => ({ code, name, active: true, sort_order: i })));
      if (stds && at === 'qms_sf_standards') { /* 回的是發問當時的內容 */ const ms = stds.slow, no = stds.fail && stds.fail(q.method()), a = JSON.parse(JSON.stringify(no ? { message: 'x' } : stds(u.searchParams, get || q.method() === 'DELETE' ? null : q.postDataJSON(), q.method()))); if (ms) await new Promise((r) => setTimeout(r, ms)); return json(a, no ? 403 : 200); }
      return json([]);
    }
    if (u.origin + '/' !== HOST) return r.abort();
    const p = path.join(ROOT, decodeURIComponent(u.pathname).replace(/^\//, '') || 'index.html');
    if (!p.startsWith(ROOT) || !fs.existsSync(p)) return r.fulfill({ status: 404, body: 'nf' });
    return r.fulfill({ path: p, contentType: TYPES[path.extname(p)] || 'application/octet-stream' });
  });
  await ctx.addInitScript((session) => {
    if (window !== window.top || sessionStorage.getItem('seeded')) return;
    const t = new Date().toISOString(); sessionStorage.setItem('seeded', '1');
    sessionStorage.setItem('qms_session', JSON.stringify(Object.assign({ sso: true, token: 'x', loginAt: t, firstLoginAt: t, site: 'SH' }, session)));
    localStorage.setItem('qms_users', JSON.stringify({ SH: { [session.userKey]: { name: session.userName, role: session.role } } }));
  }, session);
  const page = await ctx.newPage(); page.setDefaultTimeout(30000);   /* on a busy machine the browser can stop drawing for ten seconds */ const said = [];
  page.on('pageerror', (e) => errors.push(String(e.stack || e))); page.on('dialog', (d) => { said.push(d.message()); d.accept(); });
  await page.goto(HOST); await page.waitForFunction(() => getComputedStyle(document.getElementById('main-page')).display !== 'none');
  await page.waitForTimeout(300);
  const menu = () => page.evaluate(() => ['std', 'log', 'sys', 'sec-admin'].filter((k) => { const e = document.getElementById(k === 'sec-admin' ? 'qs-sec-admin' : 'qs-nav-' + k); return e.getClientRects().length > 0; }).join());
  const std = async () => { await page.click('#qs-nav-std'); await page.waitForFunction(() => { const f = document.getElementById('std-frame'); return f && f.contentWindow.QcStdPage && f.contentWindow.QcStdPage.state.ready; }); return page.frames().find((f) => /qc-report\/standards/.test(f.url())); };
  return { ctx, page, errors, writes, said, menu, std, shot: (n) => SHOTS && page.screenshot({ path: path.join(SHOTS, n + '.png') }) };
}
const who = (role, more) => Object.assign({ userName: '測試品檢', userKey: 'qc@t', email: 'qc@t', role }, more), BOSS = who('admin', { userName: '測試管理員', userKey: 'boss@t', email: 'boss@t', sysAdmin: true });
const NO = '匯入或修改檢驗標準需要「修改」以上權限', save = (p) => p.evaluate(() => QSF_HOST.saveStandards([]).then(() => 'saved', (e) => e.userMessage));
// 從主控台直接叫設定頁的存檔
const poke = (x) => { x.writes.length = 0; return x.page.evaluate(async () => { document.getElementById('e-site-code').value = 'ZZ01'; document.getElementById('e-site-name').value = 'x'; saveSiteEditor(); saveSupplierList([{ code: 'ZZ', name: 'x' }]); await sbDeleteSite('SH').catch(() => 0); await new Promise((r) => setTimeout(r, 200)); }); };

async function ordinary(browser) {
  await Promise.all(['query', 'inspector'].map(async (role) => {
    const x = await open(browser, who(role));
    ok((await x.menu()) === '', role + ' 選單沒有管理那一區：' + await x.menu());
    for (const t of ['std', 'log', 'sys']) { await x.page.evaluate((t) => switchTab(t), t); ok(!(await x.page.isVisible('#tab-' + t)), role + ' 直接叫也打不開 ' + t); }
    if (role === 'inspector') { await x.shot('inspector'); for (const l of ['zh-CN', 'vi', 'th', 'zh-TW']) { await x.page.evaluate((l) => setLang(l), l); await x.page.waitForTimeout(80); ok((await x.menu()) === '', l + ' 換語言後還是沒有'); } }
    await poke(x); ok(!x.writes.length, role + ' 從主控台叫設定的存檔也不會送出：' + x.writes);
    ok((await save(x.page)) === NO, role + ' 不能匯入');
    await x.page.evaluate(() => renderRoleMap(true)); ok(!(await x.page.evaluate(() => document.getElementById('role-map').childNodes.length + document.getElementById('role-lists').childNodes.length)) && !x.writes.length, role + ' 從主控台叫也不畫對照表、不問名單');
    ok(!x.errors.length, role + ' 頁面錯誤 ' + x.errors.slice(0, 2)); await x.ctx.close();
  }));
  for (const role of ['editor', 'supervisor']) { const s = await open(browser, who(role, { isSupplier: true, supplierCode: 'S1' })); ok((await s.menu()) === '' && (await save(s.page)) === NO, '供應商的 ' + role + ' 也沒有'); await s.ctx.close(); }
}

async function importer(browser) {
  await Promise.all(['editor', 'supervisor', 'admin'].map(async (role) => {
    const x = await open(browser, who(role)), p = x.page;
    ok((await x.menu()) === 'std,sec-admin', role + ' 看得到檢驗標準管理，看不到稽核紀錄和設定：' + await x.menu());
    const f = await x.std(); ok(await f.isVisible('#btnStd'), role + ' 看得到匯入按鈕'); await x.shot(role);
    ok((await save(p)) !== NO, role + ' 可以匯入'); ok((await p.evaluate(() => QSF_HOST.canAudit())) === (role === 'admin'), role + ' 稽核只有「全部」看得到');
    for (const t of ['log', 'sys']) { await p.evaluate((t) => switchTab(t), t); ok(!(await p.isVisible('#tab-' + t)), role + ' 直接叫也打不開 ' + t); }
    await poke(x); ok(!x.writes.length, role + ' 從主控台叫設定的存檔也不會送出：' + x.writes);
    await p.click('#qs-nav-std'); await p.reload(); await p.waitForTimeout(900); ok(await p.isVisible('#tab-std'), role + ' 重新整理還停在檢驗標準管理');
    // 正式 QMS 把角色降成「查詢」，下次登入後
    await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('qms_users')); d.SH['qc@t'].role = 'query'; localStorage.setItem('qms_users', JSON.stringify(d)); });
    await p.reload(); await p.waitForTimeout(900); ok((await x.menu()) === '' && !(await p.isVisible('#tab-std')) && await p.evaluate(() => qmsAllowedTabs().some((t) => document.getElementById('tab-' + t).getClientRects().length > 0)), role + ' 降級後選單消失，退到他能進的頁');
    ok(!x.errors.length, role + ' 頁面錯誤 ' + x.errors.slice(0, 2)); await x.ctx.close();
  }));
}

// 登入時問資料庫一次，結果記在這次登入裡
async function login(browser) {
  for (const [name, reply, profile, want] of [['名單上', [200, 'true'], {}, true], ['名單上、角色只有查詢', [200, 'true'], { qms_role: 'query' }, true], ['不在名單上的「全部」', [200, 'false'], {}, false], ['問不到', [500, '{}'], {}, false], ['還沒跑 SQL', [404, '{}'], {}, false], ['虛擬管理員帳號不在名單上', [200, 'false'], { account_type: 'admin' }, false]]) {
    const x = await open(browser, who('query')), p = x.page;
    await p.route('**/rest/v1/rpc/qms_sf_is_sysadmin', (r) => r.fulfill({ status: reply[0], contentType: 'application/json', body: reply[1] }));
    await p.route('**/rest/v1/qms_profiles?id=*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([Object.assign({ id: 'u', email: 'n@t', name: '新登入', site_code: 'SH', account_type: 'site', qms_role: 'admin', active: true, can_access_qms: true }, profile)]) }));
    await p.evaluate(async () => { const r = await sbAuthAfterToken('t', 'r', 'u', false, true); if (r.profile.account_type === 'admin') enterAdminSession(r, 'n@t'); else qmsEnterInternal(r, 'n@t', true); });
    await p.waitForTimeout(400); if (want) await p.waitForFunction(() => document.getElementById('qs-nav-sys').getClientRects().length > 0).catch(() => {}); ok(/sys/.test(await x.menu()) === want && (await p.evaluate(() => qmsIsSysAdmin())) === want, name + '：設定' + (want ? '看得到' : '看不到') + ' ' + await x.menu());
    if (want) { await p.click('#qs-nav-sys'); await p.waitForTimeout(200); ok(await p.isVisible('#sys-admin-content'), name + '：設定內容打得開'); }
    ok(!x.errors.length, name + ' 頁面錯誤 ' + x.errors.slice(0, 2)); await x.ctx.close();
  }
}

async function admin(browser) {
  const x = await open(browser, BOSS), p = x.page;
  ok((await x.menu()) === 'std,log,sys,sec-admin', '管理員三頁都有：' + await x.menu());
  const f = await x.std(); ok(await f.isVisible('#btnStd'), '管理員可以匯入');
  await p.click('#qs-nav-sys'); await p.waitForTimeout(400); ok(await p.isVisible('#tab-sys') && !/匯入名單/.test(await p.innerText('#tab-sys')), '設定頁沒有匯入名單'); await x.shot('admin_settings');
  await roleMap(x);
  await poke(x); ok(x.writes.includes('POST qms_supplier_list') && x.writes.includes('POST qms_site_config'), '管理員照常能存設定 ' + x.writes);
  ok(!x.errors.length, '頁面錯誤 ' + x.errors.slice(0, 2)); await x.ctx.close();
}

// 設定頁的「角色權限對照」：這裡寫的是使用者看過的那張表（數字＝右邊幾個角色可以；0＝只看系統管理員名單）。改規則時兩邊要一起改
const MAP = { homeSee: 5, dashSee: 5, fill: 4, ncr: 4, histSee: 5, signShop: 5, signQa: 3, amendOwn: 4, amendAny: 3, del: 2, trail: 1, cpkSee: 5, cpkSave: 4, stdEdit: 3, stdDel: 2, logSee: 0, sysSee: 0 };
async function roleMap(x) {
  const p = x.page, ticks = () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#role-map tr[data-do]')].map((r) => [r.dataset.do, [...r.querySelectorAll('td.r')].map((d) => +d.classList.contains('y')).join('')])));
  const want = Object.fromEntries(Object.entries(MAP).map(([k, n]) => [k, n ? '0'.repeat(5 - n) + '1'.repeat(n) : '']));
  // 放在設定頁最下面，預設收合；點標題展開，重畫（名單讀到了、換語言）不會自己收起來。下面量格線要展開才量得到
  const box = () => p.evaluate(() => { const m = document.getElementById('role-map').closest('.mgr-panel'), seen = ['#role-map', '#role-lists'].map((k) => document.querySelector(k + ' .rm-tbl').checkVisibility({ contentVisibilityAuto: true })); return { last: m === document.getElementById('sys-admin-content').lastElementChild, one: m.contains(document.getElementById('role-lists')), open: m.open === true, seen: seen.every(Boolean), hidden: !seen.some(Boolean) }; });
  let b = await box(); ok(b.last, '對照表在設定頁最下面'); ok(b.one, '不看角色的名單和對照表同一格'); ok(!b.open && b.hidden, '對照表和名單預設收合 ' + JSON.stringify(b)); await x.shot('role_map_closed');
  await p.locator('#role-box > .mgr-panel-title').click(); b = await box(); ok(b.open && b.seen, '點標題展開 ' + JSON.stringify(b)); await x.shot('role_map_open');
  // 它在頁尾：展開要捲進畫面，標題也不能被窄畫面的上方選單蓋住
  const inView = () => p.waitForFunction(() => { const h = document.querySelector('#role-box > .mgr-panel-title'), s = h.getBoundingClientRect(), t = document.querySelector('#role-map .rm-tbl').getBoundingClientRect(); return h.contains(document.elementFromPoint(s.left + 5, s.top + 5)) && t.top + 200 < innerHeight; }, null, { timeout: 3000 }).then(() => true, () => false);
  ok(await inView(), '展開後表格捲進畫面');
  await p.setViewportSize({ width: 800, height: 900 }); for (let i = 0; i < 2; i++) { await p.locator('#role-box > .mgr-panel-title').click(); await p.waitForTimeout(100); } ok(await inView(), '窄畫面展開後標題沒被選單蓋住'); await p.setViewportSize({ width: 1280, height: 900 });
  ok(JSON.stringify(await ticks()) === JSON.stringify(want), '對照表和說好的一樣：' + JSON.stringify(await ticks()));
  // 表上的勾要和按鈕問的判斷一致：換成每個角色實際問一次
  const real = await p.evaluate(() => { const o = getCurrentUserRole, g = getSession, s = Object.assign({}, g(), { sysAdmin: false, userName: '本人' }), out = {}; window.getSession = () => s;
    const rec = (who, sf) => ({ isRecord: true, dbId: 9, site: 'SH', header: { inspector: who, sf: Object.assign({ process: 'FAI', status: 'submitted' }, sf) } });
    for (const r of ROLE_ORDER) { window.getCurrentUserRole = () => r; const tab = qmsAllowedTabs(); SF.signs = {}; const own = qmsCanAmend('fai_record_a', rec('本人')), other = qmsCanAmend('fai_record_a', rec('同事')); SF.signs = { 9: { reviewer: { name: '別人' } } }; const signed = qmsCanAmend('fai_record_a', rec('本人')); SF.signs = {};
      const v = { dashSee: tab.includes('dash'), fill: tab.includes('fai'), histSee: tab.includes('hist'), cpkSee: tab.includes('cpk'), signShop: sfCanSign(rec('同事'), 'prodConfirm'), signQa: sfCanSign(rec('同事'), 'reviewer'), amendOwn: own, amendAny: other && signed, ncr: ncrCanEdit({ site_code: 'SH' }), cpkSave: qmsCanAmend('cpk_record_a', { site: 'SH' }), stdEdit: tab.includes('std') && sfCanImport(), stdDel: tab.includes('std') && sfCanDelStd(), trail: QSF_HOST.canAudit() };
      for (const k in v) out[k] = (out[k] || '') + +v[k]; }
    window.getCurrentUserRole = o; window.getSession = g; return out; });
  for (const k in real) ok(real[k] === want[k], k + ' 表上是 ' + want[k] + '，按鈕實際是 ' + real[k]);
  ok(!/不能編輯歷史記錄|含系統設定/.test(await p.innerText('#tab-sys')), '舊的五行角色說明拿掉了');
  // 名單：讀不到要說讀不到，不能像沒有人
  const list = (k) => p.innerText('#role-lists tr[data-list="' + k + '"] td'), settled = () => p.waitForFunction(() => !/讀取中/.test(document.getElementById('role-lists').textContent)), again = async () => { await p.evaluate(() => { _roleLists = null; renderRoleMap(true); }); await settled(); };
  await settled(); ok(await list('sysadmins') === '讀不到名單' && await list('std_viewers') === '讀不到名單', '讀不到名單：' + await list('sysadmins'));
  // 函式還沒套用到資料庫（404）、斷線：說讀不到，不停在讀取中
  const NAMES = '**/rest/v1/rpc/qms_sf_name_lists';
  for (const [why, how] of [['404', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: '{"code":"PGRST202","message":"Could not find the function"}' })], ['斷線', (r) => r.abort()]]) {
    await p.route(NAMES, how); await again(); ok(await list('sysadmins') === '讀不到名單' && await list('std_viewers') === '讀不到名單', why + '：' + await list('sysadmins')); await p.unroute(NAMES); }
  // 先問的比較晚失敗，不能蓋掉後問到的
  let first = true; const good = JSON.stringify({ sysadmins: [{ name: '丙', active: true }], std_viewers: [] });
  await p.route(NAMES, async (r) => { if (first) { first = false; await new Promise((d) => setTimeout(d, 500)); return r.abort(); } return r.fulfill({ status: 200, contentType: 'application/json', body: good }); });
  await p.evaluate(() => { renderRoleMap(true); renderRoleMap(true); }); await p.waitForTimeout(900); ok(await list('sysadmins') === '丙', '晚到的失敗不蓋掉名單：' + await list('sysadmins')); await p.unroute(NAMES);
  await p.route(NAMES, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sysadmins: [{ name: '<b>甲</b>', active: true }, { name: '乙', active: false }], std_viewers: [] }) }));
  await again(); ok(await list('sysadmins') === '<b>甲</b>、乙（已停用）' && await list('std_viewers') === '沒有人', '名單：' + await list('sysadmins') + '／' + await list('std_viewers')); await x.shot('role_map');
  b = await box(); ok(b.open && b.seen, '名單重畫後對照表還是展開的');
  // 四種語言：頁名和左側選單一樣、字沒被切、換語言格線不動
  const look = () => p.evaluate(() => { const t = ['#role-map', '#role-lists'].map((s) => document.querySelector(s + ' .rm-tbl')); return { wide: Math.min(...t.map((e) => e.getBoundingClientRect().width)), cut: t.flatMap((e) => [...e.querySelectorAll('th,td')]).filter((c) => c.scrollWidth > c.clientWidth + 1).map((c) => c.textContent), xs: [...new Set([...t[0].querySelectorAll('td.r')].map((c) => { const r = c.getBoundingClientRect(); return Math.round(r.left * 2) + '-' + Math.round(r.right * 2); }))].join(),
    pages: [...t[0].querySelectorAll('th[scope=rowgroup]')].map((e) => e.textContent).join('|'), nav: ['home', 'dash', 'fai', 'hist', 'cpk', 'std', 'log', 'sys'].map((k) => document.querySelector('#qs-nav-' + k + ' span').textContent).join('|') }; });
  const base = await look();
  for (const l of ['zh-CN', 'vi', 'th', 'zh-TW']) { await p.evaluate((l) => setLang(l), l); await p.waitForTimeout(150); const v = await look();
    ok(v.wide > 700, l + ' 兩張表都量得到 ' + v.wide); ok(v.pages === v.nav, l + ' 頁名和選單一樣：' + v.pages + ' ／ ' + v.nav); ok(!v.cut.length, l + ' 字被切：' + v.cut); ok(v.xs === base.xs, l + ' 角色欄的格線不動'); if (l !== 'zh-TW') await x.shot('role_map_' + l); }
  await p.locator('#role-box > .mgr-panel-title').click(); b = await box(); ok(!b.open && b.hidden, '再點一次收起來');
}

// 標準依廠區分開：假資料庫，三個廠同一個料號各有一份
const SITES = ['SF', 'GT', 'SH'];
function fakeStds(sees) {
  const row = (id, site_code, part_name, source_type) => ({ id, site_code, partno: 'P-1', process: 'IQC', ver: 1, source_type, source_file: site_code + '.pdf', doc_no: '', doc_rev: 'A', model: '', part_kind: 'FG', part_name, sampling: null, created_by: 'x', created_at: '2026-12-22T00:00:00Z', items: [{ seq: 1, group: '外觀', name: site_code + ' 的項目', kind: 'qual', cls: 'MI', method: '', unit: '', flags: [] }] });
  const db = [row(1, 'SF', '蘇州標準', 'XLSX'), row(2, 'GT', '觀音標準', 'SIP'), row(3, 'SH', '上海標準', 'SIP')], asked = [], posted = [], sent = [], deleted = [];   // sent：網頁送出的原文；posted：存好的樣子
  const f = (q, body, method) => {
    if (method === 'DELETE') { const i = f.refuse ? -1 : db.findIndex((x) => 'eq.' + x.id === q.get('id')); if (i < 0) return []; deleted.push(db[i]); return db.splice(i, 1).map((x) => ({ id: x.id })); }
    if (body) { sent.push(...body); const add = body.map((r, i) => Object.assign({}, r, { id: 100 + db.length + i, ver: 1 + db.filter((x) => x.site_code === r.site_code && x.partno === r.partno && x.process === r.process).length, created_at: '2026-12-22T01:00:00Z' })); posted.push(...add); db.push(...add); return add; }
    asked.push(String(q)); const eq = (k) => (q.get(k) || '').replace(/^eq\./, ''), ids = (q.get('id') || '').replace(/^in\.\(|\)$/g, '').split(',').filter(Boolean).map(Number), nos = /^in\./.test(q.get('partno') || '') ? q.get('partno') : '';
    return +q.get('offset') ? [] : db.filter((x) => sees.includes(x.site_code) && (!eq('site_code') || x.site_code === eq('site_code')) && (nos ? nos.includes('"' + x.partno + '"') : !eq('partno') || x.partno === eq('partno')) && (!eq('process') || x.process === eq('process')) && (!ids.length || ids.includes(x.id)));
  };
  return Object.assign(f, { asked, posted, sent, deleted, db });
}
// 匯入畫面放一份讀好的檔案
const stored = async (f) => { await f.waitForTimeout(60); await f.waitForFunction(() => !QcStdImport.state().docs.some((d) => d.saving)); };   // 按了匯入：等真的做完，不猜要多久
const putDoc = (f, file, no) => f.evaluate(([file, no]) => { QcStdImport.state().docs.push({ file, blob: new File(['%PDF ' + file], file), size: 9, type: 'SIP', state: 'ok', noted: true, procs: ['IQC'], groups: [{ name: 'g', on: true, nos: no, all: [], kind: 'FG' }], doc: { file, docNo: 'D', rev: 'B', model: '', name: 'n', sampling: null, warnings: [], notes: [], items: [{ on: true, no: '', page: '1', fig: null, group: '外觀', name: '新項目', spec: '', unit: '', cls: 'MI', method: 'x', kind: 'qual', samp: '', flags: [], applies: ['g'] }] } }); }, [file, no || 'P-1']);
const keys = (f) => f.evaluate(() => [...document.querySelectorAll('#stds tr[data-key]')].map((x) => x.dataset.site).join());
async function bySite(browser) {
  await Promise.all([plantUser, sysAdmin, noPlant].map((f) => f(browser)));
}
async function plantUser(browser) {
  const db = fakeStds(['SH', 'GT']), x = await open(browser, who('editor', { viewSites: ['GT'] }), db), p = x.page, f = await x.std();   // 上海的人，可以看觀音
  ok((await keys(f)) === 'GT,SH' && /SH 上海/.test(await f.locator('tr[data-site="SH"] td').first().getAttribute('title')), '清單有廠區，別廠的分開列 ' + await keys(f));
  await f.selectOption('#site', 'SH'); ok((await keys(f)) === 'SH', '可以只看一個廠區'); await f.click('tr[data-site="SH"]'); ok(/SH 上海/.test(await f.innerText('#dTitle')) && (await f.locator('#vers .badge').count()) === 1, '版本只列本廠的'); await f.click('#btnBack');
  await f.click('#btnStd'); ok((await f.locator('select#impSite').count()) === 0 && /SH 上海/.test(await f.innerText('#impSite')), '一般人只能匯入到本廠，沒有選單'); await x.shot('site_plant');
  await putDoc(f, 'mine.pdf'); await f.evaluate(() => document.getElementById('impSave').disabled = false); await f.evaluate(() => document.getElementById('impSave').click()); await stored(f);
  ok(db.posted.length === 5 && db.posted.every((r) => r.site_code === 'SH' && r.ver === (r.process === 'IQC' ? 2 : 1)), '存到本廠，接本廠版次 ' + JSON.stringify(db.posted.map((r) => [r.site_code, r.ver])));
  // 原檔先存，標準上記它的指紋；存過的同一份（Storage 回 400，409 在內容裡）照樣可以；存不進去就整批不匯入，再按一次會成功
  const hash = require('crypto').createHash('sha256').update('%PDF mine.pdf').digest('hex'), order = x.writes.filter((w) => /qms_sf_standards$|qms-sf-source/.test(w)); ok(db.posted.every((r) => r.source_hash === hash) && order.join() === 'POST /storage/v1/object/qms-sf-source/' + hash + ',POST qms_sf_standards', '原檔先存，標準上有它的指紋 ' + order);
  const again = async (name, answer) => { db.file = answer; await f.evaluate(() => { QcStdImport.state().docs.length = 0; }); await putDoc(f, name, 'P-7'); await f.evaluate(() => { const b = document.getElementById('impSave'); b.disabled = false; b.click(); }); await stored(f); return f.evaluate(() => [QcStdImport.state().docs[0].state, document.getElementById('toast').textContent].join(' ')); };
  let n = db.posted.length, r = await again('mine.pdf', () => [400, { statusCode: '409', error: 'Duplicate' }]); ok(/^saved/.test(r) && db.posted.length === n + 5, '同一份原檔存過了，照樣匯入 ' + r); n = db.posted.length;
  for (const [name, a] of [['沒有權限', [400, { statusCode: '403', error: 'Unauthorized' }]], ['太大', [400, { statusCode: '413', error: 'Payload too large' }]], ['主機壞了', [502, 'x']]]) { r = await again('no.pdf', () => a); ok(/^ok 原檔沒有存進去/.test(r) && db.posted.length === n, '原檔存不進去（' + name + '），標準也不存 ' + r); }
  db.file = null; await f.evaluate(() => { const b = document.getElementById('impSave'); b.disabled = false; b.click(); }); await stored(f); ok(db.posted.length === n + 5, '再按一次就存進去'); n = db.posted.length;
  await f.evaluate(() => { QcStdImport.state().docs.length = 0; }); await putDoc(f, 'big.pdf', 'P-7'); await f.evaluate(() => { QcStdImport.state().docs[0].size = 51 * 1024 * 1024; const b = document.getElementById('impSave'); b.disabled = false; b.click(); }); await stored(f); ok(db.posted.length === n && /50 MB/.test(await f.innerText('#toast')), '超過 50 MB 先擋下 ' + await f.innerText('#toast')); await f.evaluate(() => { QcStdImport.state().docs.length = 0; });
  // 填表：只問本廠的，同料號別廠有也不帶
  db.asked.length = 0; const std = await p.evaluate(() => QSF_HOST.stdList('P-1', 'IQC')); ok(std.length === 2 && std.every((r) => r.site_code === 'SH'), '填表只用本廠標準');
  await p.evaluate(() => localStorage.setItem('fai_record_gt', JSON.stringify({ isRecord: true, site: 'GT' }))); ok((await p.evaluate(() => QSF_HOST.stdList('P-1', 'IQC', 'fai_record_gt'))).every((r) => r.site_code === 'GT'), '打開已存的單，用那張單的廠區');
  await p.click('#qs-nav-fai'); const fr = () => p.frames().find((g) => /qc-report\/entry/.test(g.url())); await p.waitForFunction(() => { const e = [...document.querySelectorAll('iframe')].find((i) => /entry\.html/.test(i.src)); return e && e.contentWindow.QcApp && e.contentWindow.QcApp.state.r; });
  db.asked.length = 0; await fr().fill('[data-path="header.partNo"]', 'P-1'); await fr().dispatchEvent('[data-path="header.partNo"]', 'change'); await p.waitForTimeout(500);
  ok((await fr().evaluate(() => QcApp.state.r.items.map((i) => i.name).join())) === '新項目' && db.asked.some((q) => /site_code=eq\.SH/.test(decodeURIComponent(q))), '填表頁帶入本廠剛匯入的那一版 ' + db.asked);
  ok(!x.errors.length, '頁面錯誤 ' + x.errors.slice(0, 2)); await x.ctx.close();
}
async function sysAdmin(browser) {
  const db = fakeStds(SITES), x = await open(browser, BOSS, db), p = x.page, f = await x.std(); ok((await keys(f)) === 'GT,SF,SH', '系統管理員看得到全部廠區 ' + await keys(f));
  await f.click('#btnStd'); ok((await f.inputValue('#impSite')) === 'SH' && (await f.locator('#impSite option').count()) === 3, '可以選廠區，預設本廠 ' + await f.locator('#impSite option').allInnerTexts());
  await putDoc(f, 'for-sf.pdf'); await f.selectOption('#impSite', 'SF'); await f.waitForFunction(() => !QcStdImport.state().busy && !document.getElementById('impSite').disabled);
  ok(await f.evaluate(() => QcStdImport.state().docs[0].doc.warnings.map((w) => w.k + w.page).join()) === 'hasSystemSF.pdf', '換成蘇州，提示蘇州已有工智聯標準'); await x.shot('site_admin');
  await f.selectOption('#impSite', 'GT'); await f.waitForFunction(() => !QcStdImport.state().busy); ok(await f.evaluate(() => QcStdImport.state().docs[0].doc.warnings.length) === 0, '換成觀音，那個提示就沒了');
  for (const l of ['zh-CN', 'vi', 'th', 'zh-TW']) { await p.evaluate((l) => setLang(l), l); await p.waitForTimeout(80); ok((await f.inputValue('#impSite')) === 'GT' && !/(imp|std)[A-Z]\w+/.test(await f.innerText('#imp .imphead')), l + ' 換語言，選的廠區還在'); }
  await f.evaluate(() => document.getElementById('impSave').click()); await stored(f); ok(db.posted.length === 5 && db.posted.every((r) => r.site_code === 'GT') && /GT P-1 IQC #2/.test(await f.innerText('#impFiles')), '存到選的廠區 ' + JSON.stringify(db.posted.map((r) => r.site_code)));
  // 同一批：SIP 存到觀音後，同料號的圖紙在觀音略過；換成蘇州，蘇州沒有這個料號的標準，圖紙要讀
  await putDoc(f, 'nine.pdf', 'P-9'); await f.evaluate(() => { const b = document.getElementById('impSave'); b.disabled = false; b.click(); }); await stored(f);
  await f.evaluate(() => { QcStdImport.state().docs.push({ file: 'nine-dwg.pdf', type: 'DWG', state: 'drawing', nos: ['P-9'], hasText: true, texts: [], pages: 1 }); });
  const dwg = async (s) => { await f.evaluate((s) => { const e = document.getElementById('impSite'); e.disabled = false; e.value = s; e.dispatchEvent(new Event('change')); }, s); await f.waitForFunction(() => !QcStdImport.state().busy); return f.evaluate(() => { const d = QcStdImport.state().docs.find((x) => x.file === 'nine-dwg.pdf'); return d.state + ' ' + (d.by || ''); }); };
  let g = await dwg('GT'); ok(g === 'skip nine.pdf', '存到觀音的 SIP 讓觀音的圖紙略過 ' + g); g = await dwg('SF'); ok(g === 'ok ', '存到觀音的 SIP 不會讓蘇州的圖紙略過 ' + g);
  await f.evaluate(() => { const D = QcStdImport.state().docs; D.splice(D.findIndex((x) => x.file === 'nine-dwg.pdf'), 1); });
  // 讀取途中換廠區：真的用鍵盤和滑鼠選，查標準先卡住。選單一直能用、游標不跑掉；這一輪查完才換到最後選的廠，查完之前不能匯入，提示和存進去的都是畫面上那個廠
  const plants = await f.locator('#impSite option').evaluateAll((l) => l.map((x) => x.value)), key = (from, to) => { const n = plants.indexOf(to) - plants.indexOf(from); return Array(Math.abs(n)).fill(n > 0 ? 'ArrowDown' : 'ArrowUp'); };
  for (const [how, route] of [['鍵盤', ['SF', 'GT', 'SH']], ['鍵盤', ['SF', 'SH', 'SF']], ['滑鼠', ['SF', 'GT', 'SH']], ['滑鼠', ['SH', 'GT', 'SF']]]) {
    await f.evaluate(() => { QcStdImport.state().docs.length = 0; }); await f.selectOption('#impSite', 'GT'); await f.waitForFunction(() => !QcStdImport.state().busy); await putDoc(f, 'busy.pdf'); const posted = db.posted.length; db.asked.length = 0;
    await f.evaluate(() => { const H = parent.QSF_HOST, was = H.sfStd; let go; const gate = new Promise((r) => { go = r; }); H.sfStd = function () { const a = arguments, me = this; return gate.then(() => was.apply(me, a)); }; window.openGate = () => { H.sfStd = was; go(); }; });
    const el = await f.locator('#impSite').elementHandle(), seen = []; if (how === '鍵盤') await el.focus(); let at = 'GT';
    for (const to of route) {
      if (how === '滑鼠') await el.click({ timeout: 2000 }); for (const k of key(at, to)) { await p.keyboard.press(k); await p.waitForTimeout(30); } if (how === '滑鼠') await p.keyboard.press('Enter'); await p.waitForTimeout(60); at = to;
      seen.push(await f.evaluate((e) => [e.isConnected && document.activeElement === e ? '' : '游標跑掉', e.value, QcStdImport.state().busy, document.getElementById('impSave').disabled, parent.document.getElementById('sf-impSave').disabled].join(), el));
    }
    ok(seen.join(' ') === route.map((x) => ',' + x + ',true,true,true').join(' '), how + '連換三個廠區，游標都在，查完之前不能匯入 ' + seen.join(' '));
    const b = await p.locator('#sf-impSave').boundingBox(); await p.mouse.click(b.x + 9, b.y + 9); await f.evaluate(() => { const x = document.getElementById('impSave'); x.disabled = false; x.click(); }); await p.waitForTimeout(60); ok(db.posted.length === posted, '還在查的時候按匯入，不會存');
    await f.evaluate(() => openGate()); await f.waitForFunction(() => !QcStdImport.state().busy); const hint = await f.evaluate(() => QcStdImport.state().docs[0].doc.warnings.map((w) => w.page).join()), end = await f.inputValue('#impSite');
    ok(end === at && hint === (at === 'SF' ? 'SF.pdf' : ''), how + '換完，提示是畫面上那個廠的 ' + [at, end, hint]); await p.locator('#sf-impSave').click(); await stored(f); const got = [...new Set(db.posted.slice(posted).map((r) => r.site_code))].join(); ok(got === at, how + '換完馬上匯入，存到畫面上那個廠 ' + at + ' → ' + got);
  }
  // 換廠區要等這一輪：等的時候不留上一個廠的提示；兩個查詢一個失敗、一個晚到，也不會把別廠的提示留在畫面上
  const gate = () => f.evaluate(() => { const H = parent.QSF_HOST, was = H.sfStd; window.asks = []; H.sfStd = function () { const a = arguments, me = this; return new Promise((go, no) => asks.push({ go: () => go(was.apply(me, a)), no: () => no(new Error('offline')) })); }; window.ungate = () => { H.sfStd = was; }; }), idle = () => f.waitForFunction(() => !QcStdImport.state().busy), hints = () => f.evaluate(() => QcStdImport.state().docs.map((d) => d.doc.warnings.map((w) => w.page).join()).join('|')), shows = () => f.locator('#impHints [data-k="hasSystem"]').count(), asked = (n) => f.waitForFunction((n) => asks.length >= n, n);
  await f.evaluate(() => { QcStdImport.state().docs.length = 0; }); await f.selectOption('#impSite', 'GT'); await idle(); await putDoc(f, 'h1.pdf'); await putDoc(f, 'h2.pdf'); await f.selectOption('#impSite', 'SF'); await idle(); await f.evaluate(() => document.querySelector('#impFiles tr.pickable').click()); ok(await shows() === 1 && await hints() === 'SF.pdf|SF.pdf', '蘇州的提示先在 ' + await hints());
  await gate(); await f.selectOption('#impSite', 'SH'); await asked(2); await f.selectOption('#impSite', 'SF'); await p.waitForTimeout(40); await f.evaluate(() => { asks.forEach((x) => x.go()); }); await asked(4); await p.waitForTimeout(40); await f.selectOption('#impSite', 'SH'); await p.waitForTimeout(40); await f.evaluate(() => { asks[2].no(); }); await p.waitForTimeout(80); const early = await f.evaluate(() => QcStdImport.state().busy && document.getElementById('impSave').disabled); await f.evaluate(() => { asks[3].go(); }); await p.waitForTimeout(60);
  ok(early, '一個查詢失敗，另一個還沒回來，不能匯入'); ok(await shows() === 0, '選了上海，還在查的時候不顯示蘇州的提示'); await asked(6); await f.evaluate(() => { asks.slice(4).forEach((x) => x.go()); ungate(); }); await idle(); ok(await hints() === '|' && await shows() === 0, '查完後，上海沒有蘇州的提示 ' + await hints());
  // 「仍要讀」按下去就算在讀了：畫面馬上換，讀完之前不能匯入
  await f.selectOption('#impSite', 'SF'); await idle(); await f.evaluate(() => { const D = QcStdImport.state().docs; D.splice(1); ['f-dwg.pdf', 'f2-dwg.pdf'].forEach((file) => D.push({ file, type: 'DWG', state: 'skip', by: 'x.pdf', nos: ['P-9'], hasText: true, texts: [], pages: 1 })); document.querySelector('#impFiles tr.pickable').click(); }); await gate(); await f.click('#impFiles [data-force="f-dwg.pdf"]'); await p.waitForTimeout(40);
  ok(await f.evaluate(() => document.getElementById('impSave').disabled && !document.querySelector('#impFiles [data-force="f-dwg.pdf"]')), '按了「仍要讀」，按鈕換成等待中，「全部匯入」先鎖住'); const h1 = await shows(); await f.selectOption('#impSite', 'SH'); await p.waitForTimeout(40); ok(h1 === 1 && await shows() === 0 && (await f.inputValue('#impSite')) === 'SH', '還在讀的時候換廠區，上一個廠的提示就不再顯示');
  await f.click('#impFiles [data-force="f2-dwg.pdf"]'); await p.waitForTimeout(40); ok(await f.evaluate(() => QcStdImport.state().busy && !document.querySelector('#impFiles [data-force]')), '還在讀的時候按另一個「仍要讀」，也馬上換成等待中'); await f.evaluate(() => { asks.forEach((x) => x.go()); ungate(); }); await idle(); ok(await f.evaluate(() => QcStdImport.state().docs.map((d) => d.state).join()) === 'ok,ok,ok', '兩個都讀了 ' + await f.evaluate(() => QcStdImport.state().docs.map((d) => d.state).join()));
  // 存檔要一點時間：存的時候不能改正在存的檔案，畫面上的就是存進去的；別的檔案可以繼續改，打的字不會跑到另一個檔案
  const more = async (n, cls) => { await putDoc(f, n, 'P-9'); await f.evaluate(([n, cls]) => { const d = QcStdImport.state().docs.find((x) => x.file === n); d.view = ''; d.open = { 尺寸: true }; d.procs = ['FQC']; Object.assign(d.doc.items[0], { kind: 'quant', group: '尺寸', unit: 'mm', lsl: 1, usl: 2, cls }); }, [n, cls]); }, three = async (l) => { await f.evaluate(() => { QcStdImport.state().docs.length = 0; }); for (const [n, cls] of l) await more(n, cls); await f.selectOption('#impSite', 'GT'); await idle(); await f.evaluate(() => document.querySelector('#impFiles tr.pickable').click()); }, open3 = (k) => f.evaluate((k) => document.querySelectorAll('#impFiles tr.pickable')[k].click(), k), of3 = () => f.evaluate(() => QcStdImport.state().docs.map((d) => d.file + ' ' + d.doc.items[0].lsl + '~' + d.doc.items[0].usl + ' ' + d.state).join('|'));
  await three([['v.pdf', 'MA'], ['x.pdf', '']]); let n0 = db.posted.length; await gate(); await p.locator('#sf-impSave').click(); await asked(1); await p.waitForTimeout(60);
  ok(await f.evaluate(() => [...document.querySelectorAll('tr[data-i] input, tr[data-i] select, tr[data-i] textarea')].length > 4 && [...document.querySelectorAll('tr[data-i] input, tr[data-i] select, tr[data-i] textarea')].every((e) => e.disabled)), '存的時候，正在存的檔案鎖住');
  const lim = f.locator('tr[data-i="0"] input.num'), into = async (k) => { const b = await lim.nth(k).boundingBox(); await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await p.keyboard.press('Control+a'); }; await into(0); await p.keyboard.type('1.5'); await p.keyboard.press('Tab');
  await more('w.pdf', ''); await open3(0); await open3(2); await p.waitForTimeout(40); await into(0); await p.keyboard.type('1.5'); await f.evaluate(() => { asks.forEach((x) => x.go()); ungate(); }); await f.waitForFunction(() => QcStdImport.state().docs[0].state === 'saved'); await p.waitForTimeout(80); await p.keyboard.press('Tab'); await p.waitForTimeout(40); await p.keyboard.type('1.9'); await p.keyboard.press('Tab'); await p.waitForTimeout(40);
  ok(await of3() === 'v.pdf 1~2 saved|x.pdf 1~2 ok|w.pdf 1.5~1.9 ok' && db.posted.length > n0 && db.posted.slice(n0).every((r) => r.source_file === 'v.pdf' && r.items[0].lsl === 1), '存完，打的字留在正在改的檔案，存進去的和畫面一樣 ' + await of3());
  await three([['v.pdf', 'MA']]); n0 = db.posted.length; await gate(); await p.locator('#sf-impSave').click(); await asked(1); await f.evaluate(() => { asks[0].no(); ungate(); }); await p.waitForTimeout(120); await into(0); await p.keyboard.type('1.2'); await p.keyboard.press('Tab'); await p.waitForTimeout(40); ok(await of3() === 'v.pdf 1.2~2 ok' && db.posted.length === n0, '沒存成功就可以再改 ' + await of3()); x.errors.splice(0, x.errors.length, ...x.errors.filter((e) => !/offline/.test(e))); 
  // 正在存到觀音的檔案，不算蘇州的標準：這時換到蘇州，同料號的圖紙要讀
  await three([['v.pdf', 'MA']]); await f.evaluate(() => { QcStdImport.state().docs.push({ file: 's-dwg.pdf', type: 'DWG', state: 'skip', by: 'v.pdf', nos: ['P-9'], hasText: true, texts: [], pages: 1 }); }); await gate(); await p.locator('#sf-impSave').click(); await asked(1); await f.selectOption('#impSite', 'SF'); await p.waitForTimeout(60); await f.evaluate(() => { asks.forEach((x) => x.go()); ungate(); }); await f.waitForFunction(() => QcStdImport.state().docs[0].state === 'saved'); await idle(); ok(await f.evaluate(() => QcStdImport.state().docs[1].state) === 'ok', '存檔途中換廠區，圖紙不會因為存到別廠的檔案而略過 ' + await f.evaluate(() => QcStdImport.state().docs[1].state));
  await f.evaluate(() => { QcStdImport.state().docs.length = 0; }); await f.selectOption('#impSite', 'GT'); await p.evaluate(() => setLang('vi')); await p.waitForTimeout(60); const vi = await f.inputValue('#impSite'); await p.evaluate(() => setLang('zh-TW')); await p.waitForTimeout(60); ok(vi === 'GT' && (await f.inputValue('#impSite')) === 'GT', '還沒選檔案時換語言，選的廠區也還在 ' + vi);
  await f.evaluate(() => document.getElementById('impClose').click()); await f.evaluate(() => document.getElementById('btnStd').click()); await f.waitForFunction(() => document.body.classList.contains('importing')); ok((await f.inputValue('#impSite')) === 'SH', '下一次匯入回到本廠'); ok(!x.errors.length, '頁面錯誤 ' + x.errors.slice(0, 2)); await x.ctx.close();
}
// 只能看檢驗標準的名單：角色照舊是「查詢」，多這一頁，沒有匯入
async function viewer(browser) {
  const db = fakeStds(['SF', 'SH']), x = await open(browser, who('query', { stdView: true, viewSites: ['SF'] }), db), p = x.page;
  ok((await x.menu()) === 'std,sec-admin', '名單上的「查詢」看得到檢驗標準管理，看不到設定：' + await x.menu());
  const f = await x.std(); ok((await keys(f)) === 'SF,SH', '看得到本廠和跨廠範圍的標準 ' + await keys(f)); ok(!(await f.isVisible('#btnStd')), '沒有匯入按鈕'); await x.shot('viewer');
  for (const l of ['zh-CN', 'vi', 'th', 'zh-TW']) { await p.evaluate((l) => setLang(l), l); await p.waitForTimeout(80); ok((await x.menu()) === 'std,sec-admin' && !(await f.isVisible('#btnStd')), l + ' 換語言後一樣'); }
  await f.click('tr[data-site="SF"]'); await f.waitForFunction(() => /SF 的項目/.test(document.getElementById('items').innerText)); ok(await f.isVisible('#detail'), '打得開版本和項目'); await x.shot('viewer_detail');
  ok((await save(p)) === NO && !db.posted.length, '從主控台叫也不能匯入');
  for (const t of ['log', 'sys', 'fai']) { await p.evaluate((t) => switchTab(t), t); ok(!(await p.isVisible('#tab-' + t)), '其他權限不變，打不開 ' + t); }
  await poke(x); ok(!x.writes.length, '從主控台叫設定的存檔也不會送出：' + x.writes);
  await p.click('#qs-nav-std'); await p.reload(); await p.waitForTimeout(900); ok(await p.isVisible('#tab-std'), '重新整理還停在檢驗標準管理');
  ok(!x.errors.length, '頁面錯誤 ' + x.errors.slice(0, 2)); await x.ctx.close();
  const e = await open(browser, who('editor', { stdView: true }), db), g = await e.std(); ok(await g.isVisible('#btnStd'), '「修改」在名單上，匯入照舊'); await e.ctx.close();
  const s = await open(browser, who('query', { stdView: true, isSupplier: true, supplierCode: 'S1' })); ok((await s.menu()) === '', '供應商在名單上也沒有'); await s.ctx.close();
  // 登入時問資料庫；問不到、還沒跑 SQL 就當不在名單上
  for (const [name, status, body, want] of [['名單上', 200, 'true', 'std,sec-admin'], ['不在名單上', 200, 'false', ''], ['問不到', 500, '{}', ''], ['還沒跑 SQL', 404, '{}', '']]) {
    const y = await open(browser, who('query')), q = y.page;
    await q.route('**/rest/v1/rpc/qms_sf_is_std_viewer', (r) => r.fulfill({ status, contentType: 'application/json', body }));
    await q.route('**/rest/v1/qms_profiles?id=*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ id: 'u', email: 'n@t', name: '新登入', site_code: 'SH', account_type: 'site', qms_role: 'query', active: true, can_access_qms: true }]) }));
    await q.evaluate(async () => qmsEnterInternal(await sbAuthAfterToken('t', 'r', 'u', false, true), 'n@t', true)); await q.waitForTimeout(500);
    ok((await y.menu()) === want && (await q.evaluate(() => getCurrentUserRole())) === 'query', '登入，' + name + '：' + await y.menu()); ok(!y.errors.length, name + ' 頁面錯誤 ' + y.errors.slice(0, 2)); await y.ctx.close();
  }
}
// 修改要「修改」以上，刪除要「刪除」以上，都只能動本廠的；系統管理員、虛擬管理員不限。只能看的名單兩個都沒有
async function editDelete(browser) {
  const boss = { sysAdmin: true }, virt = { isAdmin: true, site: '__admin__' };
  await Promise.all([['query', { stdView: true }, '', ''], ['editor', {}, 'SH', ''], ['editor', { stdView: true }, 'SH', ''], ['supervisor', {}, 'SH', 'SH'], ['admin', {}, 'SH', 'SH'], ['admin', boss, 'SF,GT,SH', 'SF,GT,SH'], ['admin', virt, 'SF,GT,SH', 'SF,GT,SH']].map(async ([role, more, edit, del]) => {
    const db = fakeStds(SITES), x = await open(browser, who(role, Object.assign({ viewSites: ['SF', 'GT'] }, more)), db), p = x.page, f = await x.std(), name = role + JSON.stringify(more), got = { edit: [], del: [] };
    for (const s of SITES) {
      await f.click(`tr[data-site="${s}"]`); await f.waitForFunction((s) => document.getElementById('items').innerText.includes(s + ' 的項目'), s);
      if (await f.isVisible('#btnEdit')) got.edit.push(s); if (await f.isVisible('#btnDel')) got.del.push(s); await f.click('#btnBack');
    }
    ok(got.edit.join() === edit, name + ' 可以修改的廠區應該是「' + edit + '」，得到 ' + got.edit); ok(got.del.join() === del, name + ' 可以刪除的廠區應該是「' + del + '」，得到 ' + got.del);
    // 從主控台直接叫刪除：角色不夠的不會送出
    const said = await p.evaluate(() => QSF_HOST.deleteStandard(999).then(() => 'deleted', (e) => e.userMessage)); ok(/「刪除」以上/.test(said) && x.writes.some((w) => /^DELETE/.test(w)) === !!del, name + ' 主控台刪除：' + said + ' ' + x.writes);
    ok(!x.errors.length, name + ' 頁面錯誤 ' + x.errors.slice(0, 2)); await x.ctx.close();
  }));
  // 走一次：修改用 QMS 頁面底部的按鈕儲存，再刪掉
  const db = fakeStds(['SH']), x = await open(browser, who('supervisor'), db), p = x.page, f = await x.std(), bar = () => p.locator('#std-bar button').allInnerTexts();
  await f.click('tr[data-site="SH"]'); await f.waitForSelector('#btnEdit:not([hidden])'); ok((await bar()).length === 0, '看的時候底部沒有按鈕'); await f.click('#btnEdit'); ok((await bar()).sort().join() === '儲存,取消'.split(',').sort().join() && !(await f.isVisible('#edSave')), '修改中，儲存、取消在底部 ' + await bar());
  for (const l of ['zh-CN', 'vi', 'th', 'zh-TW']) { await p.evaluate((l) => setLang(l), l); await p.waitForTimeout(80); ok((await bar()).length === 2 && await f.isVisible('[data-k="name"]'), l + ' 換語言還在修改'); }
  await f.fill('[data-k="name"]', '改過的名稱'); await p.click('#qs-nav-hist'); await p.click('#qs-nav-std'); await p.waitForTimeout(300); ok((await f.inputValue('[data-k="name"]')) === '改過的名稱', '切到別頁再回來，打的字還在'); await x.shot('edit_embed');
  db.slow = 800; await p.click('#std-bar button >> text="儲存"'); await f.waitForFunction(() => !QcStdPage.state.edit);
  // 已經存好、清單還在重讀：底部按鈕馬上收起來，這時再按什麼都不會多做
  const again = await f.evaluate(() => { const was = QcStdPage.state.saving; ['edSave', 'btnEdit', 'btnDel'].forEach((k) => document.getElementById(k).dispatchEvent(new MouseEvent('click'))); return [was, !!QcStdPage.state.edit]; }); ok(again.join() === 'true,false' && (await bar()).length === 0, '重讀清單時不能再按 ' + again); await f.waitForFunction(() => !QcStdPage.state.saving); db.slow = 0; const n = db.posted[0];
  ok(db.posted.length === 1 && n.site_code === 'SH' && n.based_on === 1 && n.ver === 2 && n.items[0].name === '改過的名稱' && !('id' in db.sent[0]) && !('ver' in db.sent[0]), '存成本廠的新一版，編號和版次由資料庫給 ' + JSON.stringify(db.sent[0]));
  // 資料庫擋下（例：角色剛被降級）：不會報錯，只是 0 筆
  db.refuse = true; await f.click('#btnDel'); await f.waitForFunction(() => !QcStdPage.state.saving); ok(/「刪除」以上/.test(await f.innerText('#toast')) && await f.isVisible('#btnDel') && !(await f.isDisabled('#btnDel')), '資料庫擋下時說明原因 ' + await f.innerText('#toast'));
  db.refuse = false; await f.click('#btnDel'); await f.waitForFunction(() => document.querySelectorAll('#vers .badge').length === 1); ok(db.deleted.length === 1 && db.deleted[0].ver === 2 && /改用 V1/.test(x.said[x.said.length - 1]), '刪掉剛存的那版 ' + x.said.slice(-1));
  ok(!x.errors.length, '頁面錯誤 ' + x.errors.slice(0, 2)); await x.ctx.close();
}
// 網路、同事、換人登入：畫面說的要和實際一樣
async function editTrouble(browser) {
  const db = fakeStds(['SH', 'GT']), x = await open(browser, who('supervisor', { viewSites: ['GT'] }), db), p = x.page, f = await x.std(), toast = () => f.innerText('#toast'), idle = () => f.waitForFunction(() => !QcStdPage.state.saving), saveBtn = '#std-bar button >> text="儲存"', name = '[data-k="name"]';
  await f.click('tr[data-site="SH"]'); await f.waitForSelector('#btnEdit:not([hidden])'); await f.click('#btnEdit'); await f.fill(name, '第一次改');
  // 存不進去：說的是標準，不是報告；打的字還在
  db.fail = (m) => m === 'POST'; await p.click(saveBtn); await idle(); ok(/沒有存到。修改的內容還在/.test(await toast()) && (await f.inputValue(name)) === '第一次改', '存檔失敗的說明 ' + await toast()); db.fail = null;
  // 儲存途中不能再打字，不然打的字會不見
  db.slow = 500; db.fail = (m) => m === 'GET' && db.sent.length > 0; await p.click(saveBtn); await f.waitForFunction(() => QcStdPage.state.saving); ok(await f.evaluate(() => { const e = document.querySelector('[data-k="name"]'); e.focus(); return !!e.closest('[inert]') && document.activeElement !== e; }), '儲存途中欄位鎖住');
  // 存好了、清單重讀失敗：畫面還是新的一版，並說讀不到
  await idle(); db.slow = 0;
  ok(db.db.length === 4 && /V2/.test(await f.innerText('#vers tr.cur')) && (await f.locator('#vers .badge.on').count()) === 1 && await f.isVisible('#err') && await f.evaluate(() => !document.querySelector('#items').inert), '存好但重讀失敗，畫面是新的一版，看得到錯誤 ' + await f.innerText('#vers'));
  await f.click('#btnDel'); await idle(); ok(!db.deleted.length && /刪除失敗/.test(await toast()), '讀不到清單就不刪 ' + await toast());
  db.fail = (m) => m === 'GET' && db.deleted.length > 0; await f.click('#btnDel'); await idle(); ok(db.deleted.length === 1 && (await f.locator('#vers .badge').count()) === 1 && /V1/.test(await f.innerText('#vers tr.cur')), '刪好但重讀失敗，刪掉的那版不再顯示 ' + await f.innerText('#vers'));
  // 修改中讀不到清單：不叫人重新整理，不然打的字會不見
  await f.click('#btnEdit'); await f.evaluate(() => QcStdPage.reload()); ok(!(await f.isVisible('#err')), '修改中不顯示「請重新整理」'); await f.click('#edCancel', { force: true }).catch(() => {}); await f.evaluate(() => { const b = document.getElementById('edCancel'); if (QcStdPage.state.edit) b.dispatchEvent(new MouseEvent('click')); }); await f.waitForFunction(() => !document.getElementById('err').hidden); ok(true, '取消後才顯示'); db.fail = null; await f.evaluate(() => QcStdPage.reload());
  // 存檔前發出、存好後才回來的舊清單，不會蓋掉剛存的
  await f.click('#btnEdit'); await f.fill(name, '比較快的'); db.slow = 1500; const old = f.evaluate(() => QcStdPage.reload()); await p.waitForTimeout(100); db.slow = 0; await p.click(saveBtn); await f.waitForFunction(() => !QcStdPage.state.edit && !QcStdPage.state.saving); await old; ok(/V2/.test(await f.innerText('#vers tr.cur')) && /比較快的/.test(await f.innerText('#items')), '晚到的舊清單不會蓋掉剛存的 ' + await f.innerText('#vers tr.cur'));
  await f.click('#btnDel'); await idle();
  // 同事先刪了：說已經刪掉，不說沒有權限，畫面跟著更新
  await f.click('#btnEdit'); await f.fill(name, '第二次改'); await p.click(saveBtn); await f.waitForFunction(() => !QcStdPage.state.edit && !QcStdPage.state.saving); ok(!(await f.isVisible('#err')), '讀得到之後錯誤就收起來'); db.db.pop(); x.said.length = 0; await f.click('#btnDel'); await idle(); ok(!x.said.length && /V2 已經被別人刪掉了/.test(await toast()) && (await f.locator('#vers .badge').count()) === 1, '同事先刪了 ' + await toast());
  // 匯入後刪掉，同一個檔可以再選；沒刪的不會重讀
  await f.click('#btnBack'); await f.click('#btnStd'); await f.waitForFunction(() => document.body.classList.contains('importing')); await putDoc(f, 'again.pdf', 'P-7'); await f.evaluate(() => { const b = document.getElementById('impSave'); b.disabled = false; b.click(); }); await f.waitForFunction(() => QcStdImport.state().docs.some((d) => d.state === 'saved')); await putDoc(f, 'open.pdf', 'P-8');
  await f.click('#impFiles tr:has-text("again.pdf")');
  const files = () => f.evaluate(() => QcStdImport.state().docs.map((d) => d.file).join()); await f.evaluate(() => document.getElementById('impClose').click()); ok((await files()) === 'again.pdf,open.pdf', '兩個檔都在 ' + await files());
  await f.click('tr[data-key="P-7|IQC"]'); await f.waitForSelector('#btnDel:not([hidden])'); await f.click('#btnDel'); await f.waitForFunction(() => !QcStdPage.state.open && !QcStdPage.state.saving); ok((await files()) === 'open.pdf', '刪掉後那個檔可以再選 ' + await files()); ok(await f.evaluate(() => (QcStdImport.state().cur || {}).file) === 'open.pdf', '匯入畫面停在還沒處理的檔');
  // 登入逾時後換別人登入：看不到前一個人改到一半的內容；同一個人就留著
  await f.click('tr[data-site="SH"]'); await f.waitForSelector('#btnEdit:not([hidden])'); await f.click('#btnEdit'); await f.fill(name, '前一個人打的'); await f.evaluate(() => QcStdPage.reload()); ok((await f.inputValue(name)) === '前一個人打的', '同一個人，打的字還在');
  const late = () => p.evaluate(() => { const s = JSON.parse(sessionStorage.getItem('qms_session')); s.loginAt = new Date(Date.now() - 9 * 3600e3).toISOString(); sessionStorage.setItem('qms_session', JSON.stringify(s)); return checkSessionTimeout(); });
  const enter = async (nameOf, site_code, qms_role) => { ok(await late() && await p.isVisible('#login-screen'), '逾時，回到登入畫面'); await p.evaluate(([name, site_code, qms_role]) => qmsEnterInternal({ ok: true, token: 'x', refresh: 'y', uid: 'u', mustChange: false, profile: { name, email: name + '@t', site_code, qms_role } }, name + '@t', true), [nameOf, site_code, qms_role]); await p.waitForTimeout(600); };
  await enter('測試品檢', 'SH', 'supervisor'); ok((await f.inputValue(name)) === '前一個人打的', '逾時後同一個人再登入，打的字還在');
  await enter('另一個人', 'GT', 'editor'); ok(await f.isVisible('#list') && !(await f.isVisible('#detail')) && (await p.locator('#std-bar button').count()) === 0 && !/前一個人打的/.test(await f.evaluate(() => JSON.stringify(QcStdPage.state.edit))), '換人登入就回到清單');
  await f.click('tr[data-site="GT"]'); await f.waitForSelector('#btnEdit:not([hidden])'); await f.click('#btnEdit'); await f.fill(name, '又一個人打的'); await enter('檢驗員', 'GT', 'inspector'); ok(!(await p.isVisible('#tab-std')) && await p.isVisible('#main-page') && await p.evaluate(() => document.getElementById('tab-fai').classList.contains('active')) && await f.evaluate(() => !QcStdPage.state.edit), '沒有這一頁的人回到首頁');
  ok(!x.errors.length, '頁面錯誤 ' + x.errors.slice(0, 2)); await x.ctx.close();
  // 發布前就開著的 QMS 頁，配上新的管理頁：看得到內容，沒有修改、刪除
  const y = await open(browser, who('supervisor'), fakeStds(['SH'])); await y.page.evaluate(() => { delete QSF_HOST.canEditStd; delete QSF_HOST.canDeleteStd; }); const g = await y.std(); await g.click('tr[data-site="SH"]'); await g.waitForFunction(() => /SH 的項目/.test(document.getElementById('items').innerText)); ok(!(await g.isVisible('#btnEdit')) && !(await g.isVisible('#btnDel')) && !y.errors.length, '舊的 QMS 頁也看得到內容 ' + y.errors.slice(0, 1)); await y.ctx.close();
}
async function noPlant(browser) {
  const db = fakeStds(SITES), x = await open(browser, who('admin', { isAdmin: true, site: '__admin__' }), db), p = x.page, f = await x.std();
  await f.click('#btnStd'); await f.waitForFunction(() => document.body.classList.contains('importing')); await putDoc(f, 'a.pdf'); await f.evaluate(() => { const b = document.getElementById('impSave'); b.disabled = false; b.click(); }); await p.waitForTimeout(200);
  ok(!db.posted.length && (await f.inputValue('#impSite')) === '' && /請先選擇要匯入到哪個廠區/.test(await f.innerText('#toast')), '虛擬管理員沒有廠區，要先選才能存');
  ok((await p.evaluate(() => QSF_HOST.stdList('P-1', 'IQC'))).length === 0, '沒有廠區的人填表不會帶到任一廠的標準'); ok(!x.errors.length, '頁面錯誤 ' + x.errors.slice(0, 2)); await x.ctx.close();
}

(async () => {
  const browser = await chromium.launch(process.env.BROWSER ? { channel: process.env.BROWSER } : {});
  const run = (f) => f(browser).catch((e) => { fails++; console.log('  CRASH ' + f.name, e.stack); });
  await Promise.all([ordinary, importer, login, admin, bySite].map(run));
  await run(viewer); await run(editDelete); await run(editTrouble);
  await browser.close();
  console.log((fails ? 'FAILED ' : 'PASSED ') + (checks - fails) + '/' + checks); process.exit(fails ? 1 : 0);
})();
