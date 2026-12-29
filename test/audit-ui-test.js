/*
 * 稽核紀錄（管理 → 稽核紀錄，qc-report/audit.html）的畫面：篩選、分頁、一版的內容、改了哪些、打開原檔、檢驗報告的紀錄、四種語言。
 * 假登入、假資料，網路全部攔截，不連資料庫。誰問得到紀錄由資料庫決定，測在 permission-db-test.js（audit-log-cases.js）；真的登入走一遍在 audit-live-test.js。
 *   NODE_PATH=<有 playwright 的 node_modules> [BROWSER=msedge] [SHOTS=<資料夾>] node test/audit-ui-test.js
 */
'use strict';
const path = require('path'), fs = require('fs'), crypto = require('crypto'), { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..'), HOST = 'http://qms.test/', SHOTS = process.env.SHOTS;
const DIFF = require('../qc-report/lib/stddiff.js'), sha256 = require('../qc-report/lib/sha256.js');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript', '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm' };
let fails = 0, checks = 0;
function ok(c, m) { checks++; if (!c) { fails++; console.log('  FAIL ' + m); } }
const eq = (got, want, m) => ok(JSON.stringify(got) === JSON.stringify(want), m + '：得到 ' + JSON.stringify(got) + '，應為 ' + JSON.stringify(want));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

console.log('• 用到的字，四種語言都有');
const SAY = require('../qc-report/lib/i18n.js').S, PAGE = fs.readFileSync(path.join(ROOT, 'qc-report/audit.html'), 'utf8');
{
  const used = [...PAGE.matchAll(/(?:\bt|\bfill)\((?:[^()']*\? ?)?'(\w+)'/g), ...PAGE.matchAll(/data-(?:i18n|label)="(\w+)"/g)].map((m) => m[1]), lists = [...PAGE.matchAll(/(?:var name = \{|what = \{|\[)((?:[^\]}{]|\{[^}]*\})*)(?:\}|\])/g)].flatMap((m) => [...m[1].matchAll(/'(\w+)'/g)].map((y) => y[1])).filter((k) => /^(log|imp|std|fig|audit)[A-Z]/.test(k));
  const made = ['import', 'edit', 'delete', 'restore', 'send'].map((a) => 'logA_' + a).concat(['FG', 'SFG', 'RM'].map((a) => 'stdKind_' + a), ['MP', 'TP', 'OS', 'RW', 'DS'].map((a) => 'woN_' + a), ['logAlone', 'auditFailed', 'stdInForce', 'logOldVer', 'logGone', 'logBadFile', 'ecnBefore', 'ecnAfter', 'have', 'none', 'yes', 'no', 'na', 'ok', 'ng']);
  const keys = [...new Set(used.concat(lists, made))].filter((k) => !/_$/.test(k)); ok(keys.length > 90, '數得到 ' + keys.length + ' 個'); eq(keys.filter((k) => !SAY[k] || SAY[k].length !== 4 || SAY[k].some((w) => !w)), [], '沒有漏的');
}

console.log('• 檔案指紋');
for (const n of [0, 1, 55, 56, 63, 64, 65, 119, 120, 5000]) { const b = crypto.randomBytes(n); ok(sha256.bytes(new Uint8Array(b)) === sha(b), n + ' 位元組'); }
for (const s of ['', 'abc', '檢驗①ไทย', 'é😀']) ok(sha256(s) === sha(Buffer.from(s)), '字串 ' + s);

console.log('• 兩版比對');
const it = (group, name, more) => Object.assign({ group, name, kind: 'qual', cls: 'MA', method: '目視', unit: '' }, more), qt = (name, lsl, usl, more) => it('尺寸', name, Object.assign({ kind: 'quant', lsl, usl, unit: 'mm', method: '卡尺', decimals: 2 }, more));
const said = (a, b, place) => { const d = DIFF.diff({ items: a }, { items: b }, place); return d.items.map((x) => x.k + ':' + x.name).concat(d.order ? 'order' : []).join(); };
{
  const A = [qt('寬', 1, 2), qt('高', 3, 4), it('外觀', '刮傷'), it('外觀', '髒污')];
  eq(said(A, A), '', '一樣的沒有差異');
  eq(said(A, A.map((i, n) => Object.assign({}, i, { seq: n + 9, row: n + 40, flags: ['x'] }))), '', '序號、列號、讀檔提示不算');
  eq(said([qt('寬', 1, 2, { nominal: null })], [qt('寬', '1.0', 2.00, { nominal: '' })]), '', '1 和 1.0、空白和沒有，算一樣');
  eq(said(A, [A[1], A[2], A[3]]), 'removed:寬', '刪第一項，後面的不會全部算成改過');
  eq(said(A, [it('外觀', '新')].concat(A)), 'added:新', '插在最前面也一樣');
  eq(said(A, [A[1], A[0], A[2], A[3]]), 'order', '只有順序不同');
  eq(said(A, [qt('寬度', 1, 2), A[1], A[2], A[3]]), 'name:寬度', '改名字認得出是同一項');
  eq(said(A, [it('包裝', '標籤', { method: '掃描', cls: 'MI' }), A[1], A[2], A[3]]), 'added:標籤,removed:寬', '同一位置換成別的項目，是刪一項加一項');
  const S = [qt('厚', 1, 2), qt('厚', 1, 3), qt('厚', 1, 4)];
  eq(said(S, [S[0], qt('厚', 1, 3.5), S[2]]), 'usl:厚', '同名三項，只有中間那項改了'); eq(said(S, [S[0], S[2]]), 'removed:厚', '同名三項刪一項');
  eq(DIFF.diff({ items: S }, { items: [S[0], S[2]] }).items[0].was.usl, 3, '刪的是中間那項');
  eq(said(A, [Object.assign({}, A[0], { noWo: ['TP'] }), A[1], A[2], Object.assign({}, A[3], { fig: { h: 'x', at: [] } })]), 'noWo:寬,fig:髒污', '不驗的工單、附圖');
  eq(said([it('外觀', 'a')], [it('外觀', 'a', { place: 'p1' })], (i) => i.place || 'p1'), '', '放的位置沒變，寫法不同不算'); eq(said([it('外觀', 'a')], [it('外觀', 'a', { place: 'p2' })], (i) => i.place || 'p1'), 'place:a', '換了位置');
  eq(DIFF.diff({ doc_no: 'A', model: null, sampling: { plan: 'Z', level: 'II', MA: 0.4, CR: 0 }, items: [] }, { doc_no: 'B', model: '', sampling: { level: 'II', plan: 'Z', MA: 0.65 }, items: [] }).head.map((h) => h.k), ['doc_no', 'sampling'], '標準本身的欄位');
}

// 兩份原檔：一份 PDF、一份其實是網頁（檔名寫成 PDF）
const PDF = Buffer.from('%PDF-1.4 fake'), EVIL = Buffer.from('<script>document.title="ran"</script>'), H = sha(PDF), HE = sha(EVIL), HX = 'ab'.repeat(32);
const ITEMS = [qt('寬度', 9.5, 10.5), qt('高度', 19.5, 20.5), it('外觀', '無刮傷', { noWo: ['TP'] })];
const std = (id, ver, more) => Object.assign({ id, ver, site_code: 'SH', partno: 'P-' + id, process: 'FQC', source_type: 'SIP', source_file: 'SIP-' + id + '.pdf', doc_no: 'D-' + id, doc_rev: 'A1', model: 'M' + id, part_name: '支架', part_kind: 'FG', sampling: null, items: ITEMS, created_by: '甲', created_at: '2026-12-20T01:02:00Z' }, more);
const ONE = {
  '1/1': { row: std(1, 1, { items: [Object.assign({}, ITEMS[0], { fig: { h: HX, at: [] } })].concat(ITEMS.slice(1)) }), base: null, made_from: null, restored: false, created_email: 'a@t', deleted_by: null, deleted_at: null, deleted_email: null, file: { hash: H, size: 1536 }, same: [{ id: 9, ver: 1, partno: 'P-9', process: 'OQC' }] },
  '2/2': { row: std(2, 2, { items: [qt('寬度', 9.5, 10.2), ITEMS[1], it('包裝', '標籤')], doc_rev: 'A2' }), base: std(2, 1), made_from: 1, restored: false, created_email: 'a@t', deleted_by: null, deleted_at: null, deleted_email: null, file: { hash: HX, size: 2 * 1024 * 1024 }, same: [] },
  '3/1': { row: std(3, 1), base: null, made_from: null, restored: false, created_email: 'a@t', deleted_by: '乙', deleted_at: '2026-12-21T03:04:00Z', deleted_email: 'b@t', file: null, same: [] },
  '4/3': { row: std(4, 3), base: null, made_from: 2, restored: true, created_email: null, deleted_by: null, deleted_at: null, deleted_email: null, file: { hash: HE, size: 40 }, same: [] },
  '9/1': { row: std(9, 1, { process: 'OQC', partno: '<img src=x onerror=alert(1)>' }), base: null, made_from: null, restored: false, created_email: 'a@t', deleted_by: null, deleted_at: null, deleted_email: null, file: null, same: [] }
};
const line = (id, ver, act, at, more) => Object.assign({ id, ver, act, at, who: '甲', site_code: 'SH', partno: 'P-' + id, process: 'FQC', made_from: act === 'edit' ? ver - 1 : null, model: 'M' + id, doc_no: 'D-' + id, source_type: 'SIP', source_file: 'SIP-' + id + '.pdf', has_file: id !== 3, items: 3 }, more);
const STD = [line(3, 1, 'delete', '2026-12-21T03:04:00Z', { who: '乙' }), line(4, 3, 'restore', '2026-12-20T09:00:00Z'), line(2, 2, 'edit', '2026-12-20T08:00:00Z'), line(1, 1, 'import', '2026-12-20T01:02:00Z')].concat(Array.from({ length: 56 }, (_, n) => line(100 + n, 1, 'import', '2026-12-19T00:00:00Z', { partno: n ? 'P-' + (100 + n) : '<img src=x onerror=alert(1)>' })));
const rep = (id, act, p, old, val, more) => Object.assign({ id, act, at: '2026-12-20T01:00:00Z', saved_at: '2026-12-20T01:00:05Z', who: '甲', typed: null, site_code: 'SH', form_no: 'SF-FQC-261220-0001', partno: 'P-1', gone: false, rev: 1, path: p, old, val, reason: '寫錯', item: null }, more);
const REP = [rep(1, 'delete', 'deleted', null, null, { form_no: 'FQC-009', gone: true, rev: null, reason: null }), rep(2, 'send', 'status', 'draft', 'submitted', { rev: 0, reason: null }), rep(3, 'edit', 'quant.2.values.0', '10', '10.1', { item: '高度' }), rep(4, 'edit', 'qual.3.result', 'pass', 'fail', { item: '無刮傷' }),
  rep(5, 'edit', 'header.result', 'pass', 'reject', { typed: '丙', saved_at: '2026-12-20T05:00:00Z' }), rep(6, 'edit', 'qual.7.photos.1', null, 'data:image/png;base64,AAAA'), rep(7, 'edit', 'something.new', { a: 1 }, ['x', 'y']), rep(8, 'edit', 'sampling.aql.MA', 0.4, 0.65), rep(9, 'edit', 'header.result', 'pass', 'reject', { form_no: 'SF-IQC-261220-0001' }),
  rep(10, 'edit', 'blocks.appear.a1', 'ok', 'ng'), rep(11, 'edit', 'blocks.gp.gpRef', 'R-1', 'R-2'), rep(12, 'edit', 'qual.3.codes', [0], [0, 2], { item: '無刮傷' }), rep(13, 'edit', 'blocks.remark.ecnBefore', '5', '6', { form_no: 'SF-IQC-261220-0001' }), rep(14, 'edit', 'blocks.appear.a1', 'ok', 'ng', { form_no: 'X-1' })];

async function open(browser, session, opt) {
  const ctx = await browser.newContext({ viewport: { width: (opt || {}).width || 1440, height: 900 }, acceptDownloads: true }), errors = [], asks = [], fake = { fail: false, slow: {} };
  await ctx.route('**/*', async (r) => {
    const q = r.request(), u = new URL(q.url()), json = (b, status) => r.fulfill({ status: status || 200, contentType: 'application/json', body: JSON.stringify(b) }).catch(() => {});
    if (/supabase\.co$/.test(u.host)) {
      const fn = (/\/rest\/v1\/rpc\/(qms_sf_log_\w+)$/.exec(u.pathname) || [])[1], file = (/\/storage\/v1\/object\/authenticated\/qms-sf-source\/(\w+)$/.exec(u.pathname) || [])[1];
      if (file) { asks.push({ file }); return file === H ? r.fulfill({ status: 200, contentType: 'text/html', body: PDF }) : file === HE ? r.fulfill({ status: 200, contentType: 'text/html', body: EVIL }) : file === HX ? r.fulfill({ status: 200, contentType: 'application/pdf', body: PDF }) : json({}, 400); }
      if (fn) {
        const a = q.postDataJSON(); asks.push({ fn, a }); if (fake.fail) return json({ message: 'x' }, 500); if (a.p_part && fake.slow[a.p_part]) await new Promise((go) => setTimeout(go, fake.slow[a.p_part]));
        if (fn === 'qms_sf_log_standard') return json(ONE[a.p_id + '/' + a.p_ver] || null);
        if (fake.rep && fn === 'qms_sf_log_reports') return json({ total: fake.rep.length, people: [], sites: [], rows: fake.rep });
        const all = (fn === 'qms_sf_log_reports' ? REP : STD).filter((x) => (!a.p_act || x.act === a.p_act) && (!a.p_who || x.who === a.p_who) && (!a.p_part || String(x.partno).toLowerCase().includes(a.p_part.toLowerCase())));
        return json({ total: all.length, people: ['乙', '甲'], sites: ['GT', 'SH'], rows: all.slice(a.p_offset, a.p_offset + a.p_limit) });
      }
      if (/\/qms_sf_figures$/.test(u.pathname)) return json([{ data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' }]);
      if (/qms_site_config$/.test(u.pathname)) return json([['SH', '上海'], ['GT', '觀音']].map(([code, name], i) => ({ code, name, active: true, sort_order: i })));
      if (/\/qms_sf_standards$/.test(u.pathname)) return json(u.searchParams.get('partno') === 'eq.P-1' ? [std(1, 1)] : u.searchParams.get('partno') === 'eq.P-2' ? [std(2, 1), std(2, 2, { based_on: 1 }), std(22, 3, { based_on: 2 })] : []);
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
    sessionStorage.setItem('qms_session', JSON.stringify(Object.assign({ sso: true, token: 'x', loginAt: t, firstLoginAt: t, site: 'SH', userName: '測試管理員', userKey: 'boss@t', email: 'boss@t', role: 'admin' }, session)));
    localStorage.setItem('qms_users', JSON.stringify({ SH: { 'boss@t': { name: '測試管理員', role: 'admin' } } }));
  }, session);
  const page = await ctx.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', (e) => errors.push(String(e.stack || e))); page.on('dialog', (d) => { errors.push('dialog ' + d.message()); d.accept(); });
  await page.goto(HOST); await page.waitForFunction(() => getComputedStyle(document.getElementById('main-page')).display !== 'none'); await page.waitForTimeout(300);
  const x = { ctx, page, errors, asks, fake, shot: (n) => SHOTS && page.screenshot({ path: path.join(SHOTS, 'audit_' + n + '.png'), fullPage: true }) };
  x.log = async () => { await page.click('#qs-nav-log'); await page.waitForFunction(() => { const f = document.getElementById('log-frame'); return f && f.contentWindow.QcLogPage && f.contentWindow.QcLogPage.state.ready; }); return page.frames().find((f) => /qc-report\/audit/.test(f.url())); };
  x.lists = () => asks.filter((a) => a.a && a.fn !== 'qms_sf_log_standard'); x.end = async (m) => { ok(!errors.length, m + ' 頁面錯誤 ' + errors.slice(0, 2)); await ctx.close(); };
  return x;
}
const cells = (f, t) => f.evaluate((t) => [...document.querySelectorAll(t + ' tbody tr')].map((r) => [...r.cells].map((c) => c.innerText.replace(/\s+/g, ' ').trim())), t);
const settle = async (x, f, act) => { const n = x.lists().length; await act(); for (let i = 0; i < 80 && x.lists().length === n; i++) await f.waitForTimeout(25); await f.waitForTimeout(120); return x.lists().slice(n); };
const toast = (f) => f.innerText('#toast');

async function list(browser) {
  console.log('• 清單、篩選、分頁');
  const x = await open(browser, { sysAdmin: true }), p = x.page; ok(!x.asks.length, '還沒打開這一頁就不問紀錄'); const f = await x.log(); let R = await cells(f, '#std');
  const local = await f.evaluate(() => { const d = new Date('2026-12-21T03:04:00Z'), z = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes()); });
  eq(R[0], [local, '刪除', '乙', 'SH', 'P-3', 'FQC', 'V1', 'M3', 'D-3', 'SIP-3.pdf 沒有原檔', '3'], '刪除那一列，時間是當地時間'); eq([R[1][1], R[1][2], R[2][6], R[3][1], R[3][9]], ['放回', '後台', 'V1 → V2', '匯入', 'SIP-1.pdf 有原檔'], '放回、修改、匯入');
  ok(R.length === 50 && /共 60 筆/.test(await f.innerText('#count')) && /1／2/.test(await f.innerText('#page')) && await f.isDisabled('#prev'), '一頁 50 筆，共 60 筆'); ok((await f.locator('#std img').count()) === 0 && R[4][4] === '<img src=x onerror=alert(1)>', '料號裡的標籤當文字顯示'); await x.shot('list');
  let q = await settle(x, f, () => f.click('#next')); ok(q[0].a.p_offset === 50 && q[0].a.p_limit === 50 && (await cells(f, '#std')).length === 10 && await f.isDisabled('#next'), '下一頁');
  q = await settle(x, f, () => f.selectOption('#fAct', 'edit')); ok(q.length === 1 && q[0].a.p_act === 'edit' && q[0].a.p_offset === 0 && (await cells(f, '#std')).length === 1, '篩動作，回到第一頁 ' + JSON.stringify(q[0].a));
  q = await settle(x, f, () => f.click('#fClear')); ok(!q[0].a.p_act && (await cells(f, '#std')).length === 50 && await f.isDisabled('#fClear'), '清除篩選');
  await settle(x, f, () => f.fill('#fFrom', '2026-12-20')); q = await settle(x, f, () => f.fill('#fTo', '2026-12-21')); const days = await f.evaluate(() => [new Date(2026, 11, 20).toISOString(), new Date(2026, 11, 22).toISOString()]); eq([q[0].a.p_from, q[0].a.p_to], days, '日期是當地的整天，含最後一天');
  q = await settle(x, f, () => f.selectOption('#fWho', '乙')); ok(q[0].a.p_who === '乙' && q[0].a.p_from === days[0], '篩選一起算'); q = await settle(x, f, () => f.selectOption('#fSite', 'GT')); ok(q[0].a.p_site === 'GT' && /GT 觀音/.test(await f.locator('#fSite option:checked').innerText()), '篩廠區，選單有廠名'); await settle(x, f, () => f.click('#fClear'));
  q = await settle(x, f, async () => { await f.locator('#fPart').pressSequentially(' p-15', { delay: 20 }); await f.waitForTimeout(350); }); ok(q.length === 1 && q[0].a.p_part === 'p-15', '料號打完才問一次，前後空白不算 ' + q.map((a) => a.a.p_part)); ok((await cells(f, '#std')).every((r) => /P-15/.test(r[4])), '只剩符合的');
  q = await settle(x, f, () => f.fill('#fPart', 'NO-SUCH')); ok(/沒有符合的紀錄/.test(await f.innerText('#std tbody')) && /共 0 筆/.test(await f.innerText('#count')), '查不到就說沒有');
  // 先問的晚回來，不能蓋掉後問的
  x.fake.slow['P-1'] = 900; await f.fill('#fPart', 'P-1'); await f.waitForTimeout(320); await f.fill('#fPart', 'P-2'); await f.waitForTimeout(1300); ok((await cells(f, '#std')).every((r) => r[4] === 'P-2'), '晚回來的舊答案丟掉'); await settle(x, f, () => f.click('#fClear'));
  x.fake.fail = true; await settle(x, f, () => f.selectOption('#fAct', 'delete')); ok(await f.isVisible('#err') && (await f.innerText('#err span')).length > 3, '讀不到要說出來 ' + await f.innerText('#err')); x.fake.fail = false; await settle(x, f, () => f.click('#retry')); ok(!(await f.isVisible('#err')) && (await cells(f, '#std')).length === 1, '重新讀取');
  await x.end('清單');
}

async function one(browser) {
  console.log('• 一版的內容、改了哪些、原檔');
  const x = await open(browser, { sysAdmin: true }), p = x.page, f = await x.log(), row = (id, act) => `#std tr[data-id="${id}"][data-act="${act}"]`, meta = (k) => f.innerText(`[data-k="${k}"]`);
  await f.click(row(2, 'edit') + ' .link'); await f.waitForSelector('#diff'); await x.shot('edit');
  eq(await cells(f, '#diff'), [['（標準本身）', '文件版本', 'A1', 'A2'], ['寬度 第 1 項', '上限', '10.50', '10.20'], ['標籤 第 3 項', '新增項目', '', '包裝、MA、目視'], ['無刮傷 第 3 項', '刪除項目', '外觀、MA、目視', '']], '改了哪些'); ok(/V1 和 V2 比對，4 處/.test(await f.innerText('#detail')) && /舊版/.test(await meta('logState')), '標題、目前狀態是舊版 ' + await meta('logState'));
  await f.click('#fOpen').catch(() => {}); await f.waitForTimeout(400); ok(/指紋不一樣/.test(await toast(f)) && p.context().pages().length === 1, '檔案和指紋不合就不打開 ' + await toast(f)); await f.click('#fDown'); await f.waitForTimeout(300); ok(/指紋不一樣/.test(await toast(f)) && !(await f.isDisabled('#fDown')), '也不給下載');
  await settle(x, f, () => f.click('#back')); ok(await f.isVisible('#std') && await f.evaluate(() => document.activeElement.closest('tr') && document.activeElement.closest('tr').dataset.id === '2'), '返回清單，停在剛才那一列');
  await f.click(row(1, 'import')); await f.waitForSelector('#back'); ok(/生效中/.test(await meta('logState')) && !(await f.$('#diff')) && /2 KB/.test(await f.innerText('.file')) && (await f.innerText('.file')).includes(H.slice(0, 12)) && /不驗/.test(await f.innerText('#items')), '匯入的那一版 ' + await f.innerText('.file')); await x.shot('import');
  await f.click('[data-fig]'); await f.waitForSelector('#figDlg[open][data-state="ok"]').catch(() => {}); ok(await f.evaluate(() => { const d = document.getElementById('figDlg'); return !!d && d.open && d.dataset.state === 'ok' && /寬度/.test(d.innerText) && /關閉/.test(d.innerText); }), '附圖打得開'); await f.click('#figDlg button'); ok(!(await f.evaluate(() => document.getElementById('figDlg').open)), '附圖關得掉');
  await f.evaluate(() => { const was = URL.createObjectURL; window.made = []; URL.createObjectURL = (b) => { made.push(b.type); return was.call(URL, b); }; });
  // CI 的 Chromium 沒有 PDF 檢視器：分頁裡的 PDF 會變成下載，所以看分頁網址或分頁的下載都算
  const left = () => x.ctx.pages().filter((t) => /^(about|blob):/.test(t.url())), viewer = (on) => f.evaluate((on) => Object.defineProperty(navigator, 'pdfViewerEnabled', { value: on, configurable: true }), on), went = async (tab) => Promise.any([tab.waitForURL(/^blob:/, { timeout: 8000 }).then(() => tab.url()), tab.waitForEvent('download', { timeout: 8000 }).then((d) => d.url())]).catch(() => tab.url());
  await viewer(true); let [tab] = await Promise.all([x.ctx.waitForEvent('page').then((t) => [t, went(t)]), f.click('#fOpen')]), to = await tab[1]; ok(/^blob:/.test(to) && (await f.evaluate(() => made.join())) === 'application/pdf', '在新分頁打開，當 PDF ' + to); await tab[0].close(); await f.waitForFunction(() => !document.getElementById('fOpen').disabled);
  await viewer(false); const [got] = await Promise.all([p.waitForEvent('download', { timeout: 8000 }).catch(() => null), f.click('#fOpen')]); ok(got && got.suggestedFilename() === 'SIP-1.pdf' && !left().length, '瀏覽器不能顯示 PDF 就直接下載，不留空白分頁 ' + left().map((t) => t.url())); await Promise.all(left().map((t) => t.close())); await f.waitForFunction(() => !document.getElementById('fOpen').disabled); await viewer(true);
  const [dl] = await Promise.all([p.waitForEvent('download'), f.click('#fDown')]); ok(dl.suggestedFilename() === 'SIP-1.pdf' && fs.readFileSync(await dl.path()).equals(PDF), '下載用原來的檔名'); await f.waitForFunction(() => !document.getElementById('fOpen').disabled);
  await f.evaluate(() => { window.realOpen = window.open; window.open = () => null; }); await f.click('#fOpen'); ok(/擋住了新分頁/.test(await toast(f)), '新分頁被擋就說');
  await f.click('.chips .btn'); await f.waitForFunction(() => /OQC/.test(document.querySelector('#detail h1').innerText)); ok((await f.locator('#detail img').count()) === 0 && /<img src=x/.test(await f.innerText('#detail h1')), '同一次匯入的另一份，標籤當文字顯示'); ok(/沒有原檔/.test(await f.innerText('.file')) && !(await f.$('#fDown')), '沒有原檔就說明，沒有按鈕'); await settle(x, f, () => f.click('#back'));
  await f.click(row(3, 'delete')); await f.waitForSelector('#back'); ok(/乙/.test(await meta('logDelBy')) && /b@t/.test(await meta('logDelBy')) && /甲/.test(await meta('logMade')) && /已刪除/.test(await meta('logState')) && /刪除前的內容/.test(await f.innerText('#detail')) && (await cells(f, '#items')).length === 3, '刪掉的：誰刪的、原本誰存的、內容'); await x.shot('deleted'); await settle(x, f, () => f.click('#back'));
  // 檔名是 PDF、內容是網頁：只能當 PDF 打開，不會在 QMS 的網址上執行
  await f.click(row(4, 'restore')); await f.waitForSelector('#back'); ok(/後台/.test(await meta('logWho')) && /改自 V2，但那一版的內容找不到/.test(await f.innerText('#detail')), '放回的'); await f.evaluate(() => { window.open = realOpen; made.length = 0; });
  [tab] = await Promise.all([x.ctx.waitForEvent('page'), f.click('#fOpen')]); await tab.waitForTimeout(600); ok((await f.evaluate(() => made.join())) === 'application/pdf' && (await tab.title().catch(() => '')) !== 'ran', '內容是網頁也不會執行'); await tab.close();
  await x.end('一版');
}

async function reports(browser) {
  console.log('• 檢驗報告的紀錄');
  const x = await open(browser, { sysAdmin: true }), f = await x.log(); await settle(x, f, () => f.click('[data-tab="reports"]')); await x.shot('reports'); const R = await cells(f, '#rep'), at = (n) => R[n].slice(7);
  ok(x.lists().pop().fn === 'qms_sf_log_reports' && !(await f.isVisible('#std')) && R.length === REP.length, '換到檢驗報告'); eq([R[0][1], R[0][4], R[0][6]].concat(at(0)), ['刪除', 'FQC-009', '', '整張報告', '', '', ''], '刪除報告'); eq([R[1][1], R[1][6]].concat(at(1)), ['送出', 'r0', '狀態', '草稿', '已送出', ''], '送出');
  eq(at(2), ['高度 第 1 個讀數', '10', '10.1', '寫錯'], '讀數'); eq(at(3), ['無刮傷 檢驗結果', 'OK', 'NG', '寫錯'], '判定'); eq(at(4), ['判定', '合格', '批退', '寫錯'], '選項顯示文字'); eq(at(8), ['判定', '合格', '退貨', '寫錯'], '同一個欄位，用那張表單自己的字'); ok(/報告上寫：丙/.test(R[4][2]) && /存檔/.test(R[4][0]) && !/存檔/.test(R[3][0]), '名字不同、晚很久才存，都看得到 ' + R[4].slice(0, 3));
  eq(at(5), ['第 7 項 第 2 張圖片', '', '圖片', '寫錯'], '圖片不印內容'); eq(at(6), ['something.new', '{"a":1}', 'x、y', '寫錯'], '不認得的欄位照原樣'); eq(at(7)[0], '檢驗水準 主要缺點 抽樣計劃', '抽樣');
  eq(at(9), ['1.毛邊 外觀檢驗', 'OK', 'NG', '寫錯'], '固定檢查項用表單的字'); eq(at(10), ['GP判定 報告編號 其他檢驗', 'R-1', 'R-2', '寫錯'], '檢查項的報告編號'); eq(at(11), ['無刮傷 ' + SAY.logCodes[0], '1. 毛邊', '1. 毛邊、3. 缺料', '寫錯'], '不良代碼顯示名稱'); eq(at(12), ['變更前（PCS） 其它事項', '5', '6', '寫錯'], 'ECN 庫存'); eq(at(13)[0], 'blocks.appear.a1', '不知道是哪張表單就不猜');
  ok((await f.locator('#fAct option').allInnerTexts()).join() === '全部動作,送出,修改,刪除', '動作的選項跟著換'); const q = await settle(x, f, () => f.selectOption('#fAct', 'send')); ok(q[0].a.p_act === 'send' && (await cells(f, '#rep')).length === 1, '篩動作'); await settle(x, f, () => f.click('[data-tab="standards"]')); ok((await cells(f, '#std')).length === 50 && !(await f.inputValue('#fAct')), '換回來，不留另一邊的動作');
  await x.end('檢驗報告');
}

/* 報告上每一個填得到的欄位，都從填表畫面自己讀出來：稽核紀錄不可以露出代碼，選項要和填表時看到的字一樣 */
async function every(browser) {
  console.log('• 五張報告的每一個欄位');
  const x = await open(browser, { sysAdmin: true }), e = await x.ctx.newPage(), rows = [], want = []; e.on('pageerror', (z) => x.errors.push(String(z)));
  await e.goto(HOST + 'qc-report/entry.html'); await e.waitForFunction(() => window.QcApp && QcApp.state.r);
  for (const [p, no] of [['IQC', 'IQC'], ['FAI', 'IPQC1'], ['IPQC', 'IPQC2'], ['FQC', 'FQC'], ['OQC', 'OQC']]) {
    const got = await e.evaluate((p) => { QcApp.setProcess(p); QcApp.newReport(); return [...document.querySelectorAll('main [data-path]')].flatMap((n) => { const path = n.dataset.path, c = n.tagName === 'SELECT' ? [...n.options].map((o) => [o.value, o.text]) : [...n.querySelectorAll('button[data-v]')].map((b) => [b.dataset.v, b.dataset.w]); return (c.filter((z) => z[0]).length && !/\.aql\./.test(path) ? c.filter((z) => z[0]) : [['x', 'x']]).map((z) => [path, z[0], z[1]]); }); }, p);
    ok(got.length > 30 && got.some((g) => /^blocks\./.test(g[0])), p + ' 讀到欄位 ' + got.length);
    got.filter((g) => g[0] !== 'standard').forEach((g) => { rows.push(rep(rows.length + 1, 'edit', g[0], null, g[1], { form_no: 'SF-' + no + '-261220-0001' })); want.push([p + ' ' + g[0], g[2]]); });
  }
  x.fake.rep = rows; const f = await x.log(); await settle(x, f, () => f.click('[data-tab="reports"]')); const R = await cells(f, '#rep'); ok(R.length === rows.length, '全部列出 ' + rows.length);
  const raw = R.map((r, n) => [want[n][0], r[7]]).filter((r) => !r[1] || /\b(header|blocks|sampling|undefined|null)\b/.test(r[1])); eq(raw, [], '沒有露出代碼'); eq(R.map((r, n) => [want[n][0], r[9], want[n][1]]).filter((r) => r[1] !== r[2].replace(/\s+/g, ' ').trim()), [], '選項的字和填表時一樣');
  await x.shot('every'); await x.end('每一個欄位');
}

async function words(browser) {
  console.log('• 四種語言、字看得清楚、格子不動');
  for (const width of [1440, 1100]) {
    const x = await open(browser, { sysAdmin: true }, { width }), p = x.page, f = await x.log(), lines = () => f.evaluate(() => [...document.querySelectorAll('#std thead th')].map((t) => Math.round(t.getBoundingClientRect().left)).join());
    const cut = () => f.evaluate(() => [...document.querySelectorAll('main *')].filter((e) => e.getClientRects().length && !/^(INPUT|SELECT|OPTION)$/.test(e.tagName) && getComputedStyle(e).overflowX !== 'auto' && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && getComputedStyle(e).display !== 'inline').map((e) => e.tagName + ' ' + e.innerText.slice(0, 20)).slice(0, 3));
    const was = await lines(); await x.shot(width + '_list');
    for (const l of ['zh-CN', 'vi', 'th', 'zh-TW']) for (const where of ['standards', 'reports', 'one']) {
      await p.evaluate((l) => setLang(l), l);
      if (where === 'one') { await f.click('[data-tab="standards"]'); await f.waitForSelector('#std tr[data-id="2"]'); await f.click('#std tr[data-id="2"]'); await f.waitForSelector('#diff'); } else { await f.click('[data-tab="' + where + '"]'); await f.waitForFunction((t) => document.querySelectorAll(t + ' tbody tr').length > 3, where === 'reports' ? '#rep' : '#std'); }
      const s = await f.evaluate(() => document.querySelector('main').innerText + [...document.querySelectorAll('[aria-label],[placeholder],option')].map((e) => [e.getAttribute('aria-label'), e.placeholder, e.textContent].join(' ')).join(' ')), miss = s.match(/\b(log|imp|std|audit)[A-Z_]\w*|\{\w\}|undefined|null|NaN/g); ok(!miss, l + ' ' + where + ' 漏翻 ' + miss);
      if (where === 'standards') ok((await lines()) === was, width + ' ' + l + ' 欄線不動'); ok(await f.evaluate(() => [...document.querySelectorAll('#std:not([hidden]) thead th, #rep:not([hidden]) thead th')].every((h) => !h.getClientRects().length || h.offsetWidth >= 40)), width + ' ' + l + ' ' + where + ' 沒有欄位被擠扁'); ok(!(await cut()).length, width + ' ' + l + ' ' + where + ' 字被切掉 ' + await cut()); if (where !== 'one') ok(await f.evaluate((t) => document.querySelector(t + ' thead th:nth-child(2)').getClientRects()[0].height > 0 && (() => { const r = document.createRange(); r.selectNodeContents(document.querySelector(t + ' thead th:nth-child(2)')); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size === 1; })(), where === 'reports' ? '#rep' : '#std'), width + ' ' + l + ' ' + where + ' 「動作」表頭一行放得下'); if (where === 'reports') await x.shot(width + '_reports_' + l); if (where === 'one') { await x.shot(width + '_' + l); await settle(x, f, () => f.click('#back')); }
    }
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), width + ' 整頁不用左右捲'); if (width !== 1440) { await x.end('四種語言'); continue; }
    // 滑過、按下、選到時對比都要 4.5 以上，而且格子不動
    const look = (e) => e.evaluate((e) => { const n = (c) => c.match(/[\d.]+/g).map(Number), lum = (c) => { const v = c.slice(0, 3).map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; }; let b = e, bg; do { bg = n(getComputedStyle(b).backgroundColor); b = b.parentElement; } while (bg.length === 4 && !bg[3] && b); const x = lum(n(getComputedStyle(e).color)), y = lum(bg), r = e.getBoundingClientRect(); return { ratio: (Math.max(x, y) + .05) / (Math.min(x, y) + .05), box: [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 10)).join() }; });
    const probe = async (list) => { for (const s of list) for (const e of (await f.$$(s + ':visible')).slice(0, 2)) { await p.mouse.move(2, 2); const a = await look(e); await e.hover({ force: true }); const b = await look(e); ok(a.ratio >= 4.5 && b.ratio >= 4.5, s + ' 對比 ' + a.ratio.toFixed(1) + '／滑過 ' + b.ratio.toFixed(1)); ok(a.box === b.box, s + ' 滑過時動了'); } };
    await f.waitForSelector('#std .act.delete'); await probe(['.tabs button', '#fClear', '#next', '#prev', '#std .link', '#std tr[data-id] td small', '.act.import', '.act.edit', '.act.delete', '.muted']); await f.click('#std tr[data-id="2"]'); await f.waitForSelector('#diff'); await probe(['#back', '#fOpen', '#fDown', '.old', '.new', '.flag', '.meta span', '.meta small', '.muted']); await x.end('四種語言');
  }
}

async function others(browser) {
  console.log('• 不是系統管理員、換人登入');
  for (const s of [{}, { role: 'supervisor' }, { sysAdmin: true, isSupplier: true, supplierCode: 'S1' }]) {
    const x = await open(browser, s), p = x.page; ok(!(await p.isVisible('#qs-nav-log')), JSON.stringify(s) + ' 選單沒有稽核紀錄'); await p.evaluate(() => { switchTab('log'); logEnsure(); }); await p.waitForTimeout(300); ok(!(await p.isVisible('#tab-log')) && !(await p.$('#log-frame')) && !x.asks.length, JSON.stringify(s) + ' 直接叫也打不開，也不問資料庫'); await x.end('不是系統管理員');
  }
  const x = await open(browser, { sysAdmin: true }), p = x.page; await x.log(); await p.reload(); await p.waitForFunction(() => { const f = document.getElementById('log-frame'); return f && f.contentWindow.QcLogPage && f.contentWindow.QcLogPage.state.ready; }); ok(await p.isVisible('#tab-log'), '重新整理還停在稽核紀錄');
  await p.evaluate(() => { const s = JSON.parse(sessionStorage.getItem('qms_session')); s.sysAdmin = false; sessionStorage.setItem('qms_session', JSON.stringify(s)); logRelogin(); }); ok(!(await p.$('#log-frame')) && !(await p.isVisible('#tab-log')), '換成別人登入，前一個人看到的紀錄不留著'); await x.end('換人');
}

(async () => {
  const browser = await chromium.launch(process.env.BROWSER ? { channel: process.env.BROWSER } : {});
  for (const t of [list, one, reports, every, words, others]) await t(browser).catch((e) => { fails++; console.log('  CRASH ' + t.name + ' ' + e.stack.slice(0, 700)); });
  await browser.close(); console.log((fails ? 'FAILED ' : 'PASSED ') + (checks - fails) + '/' + checks); process.exit(fails ? 1 : 0);
})();
