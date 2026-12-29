/*
 * 檢驗標準管理的修改、刪除（standards.html 單獨開，資料在瀏覽器裡，假料號）。誰能做在 test/permission-ui-test.js（畫面）和 test/permission-db-test.js（資料庫）。
 *   NODE_PATH=<有 playwright 的 node_modules> [BROWSER=msedge] [SHOTS=<資料夾>] [FONT="Microsoft JhengHei"] node qc-report/test/std-edit-test.js
 * 字會不會被切掉和字型有關，所以固定用 CI 和 Windows 都有的字寬（Liberation Sans＝Arial）；要量別的字型用 FONT。
 */
'use strict';
const path = require('path'), fs = require('fs'), { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..'), HOST = 'http://qc.test/', SHOTS = process.env.SHOTS, SS = require(path.join(ROOT, 'lib/stdstore.js')), TPL = require(path.join(ROOT, 'lib/templates.js'));
const FONT = process.env.FONT ? '"' + process.env.FONT + '", ' : '"Liberation Sans", Arial, ', page = (p) => { const s = fs.readFileSync(p, 'utf8'), t = s.replace('font: 14px/1.45 ', (m) => m + FONT); if (t === s) throw new Error('找不到字型設定'); return t; };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8' };
let fails = 0, checks = 0;
function ok(c, m) { checks++; if (!c) { fails++; console.log('  FAIL ' + m); } }
const eq = (got, want, m) => ok(JSON.stringify(got) === JSON.stringify(want), m + '：得到 ' + JSON.stringify(got) + '，應為 ' + JSON.stringify(want));

const item = (seq, group, name, more) => Object.assign({ seq, row: seq, group, name, unit: '', cls: 'MA', method: '目視', kind: 'qual', form: 'F6', flags: [], no: '', page: '4', spec: '原文 ' + name, samp: '' }, more);
const quant = (seq, group, name, lsl, usl, more) => item(seq, group, name, Object.assign({ unit: 'mm', kind: 'quant', lsl, usl, nominal: (lsl + usl) / 2, decimals: 2, form: 'F1', method: '卡尺' }, more));
const ITEMS = [quant(1, '尺寸檢驗', '① 寬度', 9.9, 10.1, { no: '①', nominal: 10 }), quant(2, '尺寸檢驗', '②A GAP 前蓋/後蓋', 0, 0.5, { no: '②A', nominal: null, fig: { h: 'a'.repeat(64), at: [] } }), item(3, '外觀', '毛刺:不可有', { noWo: ['TP'] }), item(4, '外觀', '顏色均勻，無色差', { place: 'appear.a2' })];
const row = (id, ver, more) => Object.assign({ id, partno: 'SAS.0991002.11GN', process: 'FQC', ver, source_type: 'SIP', source_file: 'SIP.pdf', doc_no: 'SF-IP-QC-9901-03', doc_rev: 'A1.0', model: 'M99', part_name: '測試支架', part_kind: 'FG', sampling: { plan: 'Z1.4', level: 'S-4', MA: 0.4, MI: 0.65, CR: 0 }, items: ITEMS, created_by: '甲', created_at: '2026-12-22T01:00:00Z' }, more);

console.log('• 哪一版生效');
{
  const use = (rows) => SS.candidates(rows).map((r) => r.ver).join();
  eq(use([row(1, 1), row(2, 2, { based_on: 1 })]), '2', '改過的取代原來的');
  eq(use([row(1, 1, { model: 'A' }), row(2, 2, { model: 'B', based_on: 1 })]), '2', '改了機種，舊機種那版不會一起生效');
  eq(use([row(1, 1, { model: 'A' }), row(2, 2, { model: 'B' })]), '2,1', '分別匯入的兩個機種照舊都生效');
  eq(use([row(1, 1, { model: 'A' })]), '1', '改的那版刪掉後，原來的重新生效');
  eq(use([row(1, 1, { model: 'A' }), row(2, 2, { model: 'A' }), row(3, 3, { model: 'B', based_on: 2 })]), '3', '改了機種，更早被取代的那版也不會回來');
  eq(use([row(1, 1, { model: 'A' }), row(2, 2, { model: '' }), row(3, 3, { model: 'B', based_on: 2 })]), '3', '沒寫機種的那版取代過全部機種，改了機種也一樣');
  eq(use([row(1, 1, { model: 'A' }), row(2, 2, { model: 'B' }), row(3, 3, { model: 'C', based_on: 2 })]), '3,1', '別的機種不受影響');
  eq(use([row(1, 1), row(2, 2, { source_type: 'XLSX', model: 'A' }), row(3, 3, { source_type: 'XLSX', model: 'B', based_on: 2 })]), '3', '工智聯的還是排在 SIP 前面');
}

async function open(browser, rows, width) {
  const ctx = await browser.newContext({ viewport: { width: width || 1440, height: 900 } }), errors = [], said = []; let answer = true;
  await ctx.route('**/*', (r) => { const u = new URL(r.request().url()), p = path.join(ROOT, decodeURIComponent(u.pathname)); return u.origin + '/' === HOST && p.startsWith(ROOT) && fs.existsSync(p) && fs.statSync(p).isFile() ? r.fulfill(Object.assign(/standards\.html$/.test(p) ? { body: page(p) } : { path: p }, { contentType: TYPES[path.extname(p)] || 'application/octet-stream' })) : r.fulfill({ status: 404, body: '' }); });
  await ctx.addInitScript((rows) => { if (!localStorage.getItem('qc.standards')) localStorage.setItem('qc.standards', JSON.stringify(rows)); }, rows);
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e) => errors.push(String(e.stack || e))); p.on('dialog', (d) => { said.push(d.message()); answer ? d.accept() : d.dismiss(); });
  await p.goto(HOST + 'standards.html'); await p.waitForFunction(() => window.QcStdPage && QcStdPage.state.ready);
  const x = { ctx, p, errors, said, say: (v) => { answer = v; }, all: () => p.evaluate(() => JSON.parse(localStorage.getItem('qc.standards'))), toast: () => p.innerText('#toast'), cell: (n, k) => p.locator(`#items tr[data-row="${n}"] [data-k="${k}"]`), shot: (n) => SHOTS && p.screenshot({ path: path.join(SHOTS, n + '.png'), fullPage: true }) };
  x.detail = async () => { await p.click('#stds tr[data-key] button.link'); await p.waitForFunction(() => document.querySelectorAll('#items tr').length > 1); };
  x.del = async () => { await p.click('#btnDel'); await p.waitForFunction(() => !QcStdPage.state.saving); };   // 先重讀清單才問
  x.edit = async () => { await x.detail(); await p.click('#btnEdit'); };
  x.end = async (m) => { ok(!errors.length, m + ' 頁面錯誤 ' + errors.slice(0, 2)); await ctx.close(); };
  return x;
}

async function change(browser) {
  console.log('• 修改：存成新的一版');
  const x = await open(browser, [row(1, 1)]), { p, cell } = x; await x.detail(); await x.shot('1_view');
  ok(await p.isVisible('#btnEdit') && await p.isVisible('#btnDel') && !(await p.isVisible('#edSave')), '看的時候有修改、刪除，沒有儲存');
  await p.click('#btnEdit'); await x.shot('2_edit');
  ok(!(await p.isVisible('#btnDel')) && await p.isVisible('#edSave') && !(await p.isVisible('#vers')), '修改中只有儲存、取消'); ok(/V1 保留/.test(await p.innerText('#edNote')), '說明舊版會留著');
  await p.click('#edSave'); eq(await x.toast(), '沒有改任何內容', '什麼都沒改就不存'); eq((await x.all()).length, 1, '沒多一版');
  eq([await cell(0, 'lsl').inputValue(), await cell(0, 'usl').inputValue(), await cell(2, 'lsl').inputValue()], ['9.90', '10.10', ''], '帶出原來的上下限');
  await cell(0, 'usl').fill('10.255'); await p.fill('[data-k="part_name"]', '測試支架改'); await p.selectOption('[data-k="level"]', 'II'); await p.click('#edSave'); await p.waitForFunction(() => !QcStdPage.state.edit && !QcStdPage.state.saving);
  let all = await x.all(), n = all[1];
  eq([all.length, n.ver, n.based_on, n.source_type, n.source_file, n.part_name, n.doc_rev], [2, 2, 1, 'SIP', 'SIP.pdf', '測試支架改', 'A1.0'], '新的一版');
  eq(all[0], row(1, 1), '舊版一個字都沒變'); eq(n.sampling, { plan: 'Z1.4', level: 'II', MA: 0.4, MI: 0.65, CR: 0 }, '抽樣只改水準'); eq(n.items.slice(1), ITEMS.slice(1), '沒動到的項目原封不動');
  eq([n.items[0].lsl, n.items[0].usl, n.items[0].nominal, n.items[0].decimals, n.items[0].spec, n.items[0].no], [9.9, 10.255, 10, 3, '原文 ① 寬度', '①'], '只改上限');
  ok(/已存成 V2/.test(await x.toast()) && (await p.locator('#vers .badge.on').count()) === 1 && /V2/.test(await p.innerText('#vers tr.cur')) && /修改自 V1/.test(await p.innerText('#vers tr.cur')), '停在新的一版，只有它生效，寫明修改自 V1'); await x.shot('3_saved');
  await x.end('修改');
}

async function fields(browser) {
  console.log('• 每個欄位');
  const x = await open(browser, [row(1, 1)]), { p, cell } = x; await x.edit();
  const yellow = (n, k) => cell(n, k).evaluate((e) => getComputedStyle(e).backgroundColor === 'rgb(255, 243, 205)'), place = (n) => cell(n, 'place').evaluate((e) => e.selectedOptions[0].text);
  ok(/（自動）$/.test(await place(0)) && /GAP.*（自動）$/i.test(await place(1)) && !/自動/.test(await place(3)), '報告欄位：沒指定的寫自動，指定過的留著 ' + await place(0) + '｜' + await place(1) + '｜' + await place(3));
  // OK/NG 填了單位和上下限就變成量測，欄位跟著換
  await cell(2, 'unit').fill('mm'); ok(await yellow(2, 'lsl') && await yellow(2, 'usl') && !(await yellow(2, 'name')), '有單位沒上下限：黃底'); await cell(2, 'usl').fill('0.3'); ok(!(await yellow(2, 'lsl')), '有一個限值就夠');
  ok(await cell(2, 'place').evaluate((e) => [...e.options].every((o) => !/毛/.test(o.text))), '變成量測後，不能放到打勾的格子');
  // 量測改成 OK/NG
  await cell(0, 'unit').fill(''); await cell(0, 'lsl').fill(''); await cell(0, 'usl').fill('');
  // 名稱拿掉球標、指定欄位、量具清空
  await cell(1, 'name').fill('GAP 前蓋/後蓋'); await cell(1, 'place').selectOption('size'); await cell(1, 'method').fill('');
  // 工單性質
  await p.click('#items tr[data-row="2"] .wo'); await p.check('[data-nature="RW"]'); await p.uncheck('[data-nature="TP"]'); ok(/重工/.test(await p.innerText('#items tr[data-row="2"] .wo')), '工單性質寫在項目下面 ' + await p.innerText('#items tr[data-row="2"] .wo'));
  await x.shot('4_fields'); await p.click('#edSave'); await p.waitForFunction(() => !QcStdPage.state.edit && !QcStdPage.state.saving); let I = (await x.all())[1].items;
  eq([I[2].kind, I[2].lsl, I[2].usl, I[2].nominal, I[2].unit, I[2].noWo], ['quant', null, 0.3, null, 'mm', ['RW']], 'OK／NG 變量測'); ok(TPL.placeOf('FQC', I[2]) !== 'appear.a1', '不再對到打勾的格子');
  eq([I[0].kind, 'lsl' in I[0], 'usl' in I[0], 'nominal' in I[0]], ['qual', false, false, false], '量測變 OK／NG'); eq([I[1].no, I[1].place, I[1].flags, I[1].fig], ['', 'size', ['no-method'], ITEMS[1].fig], '球標拿掉、指定欄位、附圖還在'); eq(I[3], ITEMS[3], '沒動到的不變');
  // 加一項、拿掉一項
  await p.click('#btnEdit'); await p.click('#items tr[data-row="1"] [data-act="stdAddRow"]'); ok(await cell(2, 'name').evaluate((e) => e === document.activeElement), '加的那一項可以直接打字'); eq(await cell(2, 'group').inputValue(), '尺寸檢驗', '分類照上一項');
  await p.click('#edSave'); ok(/檢驗項目名稱（1 項未填）/.test(await x.toast()) && (await x.all()).length === 2, '名稱沒填不能存 ' + await x.toast()); ok(await yellow(2, 'name'), '沒填的名稱是黃底');
  await cell(2, 'name').fill('新加的項目'); await cell(2, 'usl').fill('5'); await cell(2, 'lsl').fill('6'); await p.click('#edSave'); ok(/上限小於下限（1 項）/.test(await x.toast()), '上下限填反不能存 ' + await x.toast()); await x.shot('5_missing');
  await cell(2, 'lsl').fill('abc'); await p.click('#edSave'); ok(/要填數字（1 項）/.test(await x.toast()), '不是數字不能存 ' + await x.toast());
  await cell(2, 'cls').selectOption(''); await cell(2, 'lsl').fill('4'); await p.click('#edSave'); ok(/缺陷等級（1 項未填）/.test(await x.toast()), '缺陷等級要選 ' + await x.toast()); await cell(2, 'cls').selectOption('CR');
  await p.fill('[data-k="doc_rev"]', ' '); await p.click('#edSave'); ok(/文件版本/.test(await x.toast()) && await p.locator('[data-k="doc_rev"]').evaluate((e) => getComputedStyle(e).backgroundColor === 'rgb(255, 243, 205)'), '文件版本要填，黃底'); await p.fill('[data-k="doc_rev"]', 'A2.0');
  await p.click('#items tr[data-row="0"] [data-act="stdDelRow"]'); await p.click('#edSave'); await p.waitForFunction(() => !QcStdPage.state.edit && !QcStdPage.state.saving); I = (await x.all())[2].items;
  eq(I.map((i) => i.seq + i.name), ['1GAP 前蓋/後蓋', '2新加的項目', '3毛刺:不可有', '4顏色均勻，無色差'], '順序和編號'); eq([I[1].kind, I[1].lsl, I[1].usl, I[1].cls, I[1].decimals], ['quant', 4, 5, 'CR', 2], '新加的項目'); eq((await x.all())[2].doc_rev, 'A2.0', '文件版本');
  await x.end('欄位');
}

async function leaving(browser) {
  console.log('• 取消、換語言、別人同時存');
  const x = await open(browser, [row(1, 1)]), { p, cell } = x; await x.edit();
  await p.click('#edCancel'); ok(!x.said.length && await p.isVisible('#btnEdit'), '沒改就取消，不用問');
  await p.click('#btnEdit'); await cell(0, 'name').fill('打到一半'); x.say(false); await p.click('#edCancel'); ok(/還沒儲存/.test(x.said.pop()) && await cell(0, 'name').inputValue() === '打到一半', '改了要取消會問，選否就留著'); await p.click('#btnBack'); ok(/還沒儲存/.test(x.said.pop()) && await p.isVisible('#edSave'), '返回清單也會問');
  for (const l of ['cn', 'vi', 'th', 'tw']) { await p.selectOption('#langSel', l).catch(() => {}); await p.evaluate((l) => QcStdPage.setLang(l), l); eq(await cell(0, 'name').inputValue(), '打到一半', l + ' 換語言，打的字還在'); ok(!/\b(std|imp|woN)[A-Z_]\w+|\{\w\}/.test(await p.innerText('#detail')), l + ' 沒有漏翻的字'); await x.shot('6_' + l); }
  await p.evaluate(() => QcStdPage.reload()); eq(await cell(0, 'name').inputValue(), '打到一半', '切到別頁再回來（重新讀清單），打的字還在');
  // 這段時間別人存了 V2
  const other = (rows) => p.evaluate((r) => { const a = JSON.parse(localStorage.getItem('qc.standards')); a.push(r); localStorage.setItem('qc.standards', JSON.stringify(a)); }, rows); await other(row(2, 2, { part_name: '別人改的' }));
  await p.click('#edSave'); await p.waitForFunction(() => !QcStdPage.state.saving); ok(/有人已經存了 V2/.test(x.said.pop()) && (await x.all()).length === 2 && await cell(0, 'name').inputValue() === '打到一半', '別人先存了會問，選否不存、打的字還在');
  x.say(true); await p.click('#edSave'); await p.waitForFunction(() => !QcStdPage.state.edit && !QcStdPage.state.saving); eq((await x.all()).map((r) => r.ver + '<' + (r.based_on || '')), ['1<', '2<', '3<1'], '選是就存成 V3'); await x.end('離開');
}

/* 審查時找到的：畫面說的和實際存的、刪的要一樣 */
async function careful(browser) {
  console.log('• 畫面說的和做的一樣');
  const done = (p) => p.waitForFunction(() => !QcStdPage.state.edit && !QcStdPage.state.saving), last = async (x) => (await x.all()).slice(-1)[0], first = '#stds tr[data-key] button.link';
  // 修改中切到別頁再回來，取消後刪除：說的還是真的要刪的那一版
  let x = await open(browser, [row(1, 1), row(2, 2, { based_on: 1 })]), { p, cell } = x; await x.edit(); await p.evaluate(() => QcStdPage.reload()); await p.click('#edCancel'); eq(await p.locator('#vers tr.cur').count(), 1, '取消後，版本表還標著目前這一版');
  x.say(false); await x.del(); ok(/改用 V1/.test(x.said.pop()), '刪除前說會改用 V1'); await x.end('重讀後刪除');
  // 打字途中變一下量測／打勾，指定過的欄位不會不見
  x = await open(browser, [row(1, 1, { items: ITEMS.concat(quant(5, '尺寸檢驗', '寬度', 0.1, 0.5, { unit: '', place: 'func' })) })]); ({ p, cell } = x); await x.edit();
  await cell(3, 'lsl').fill('5'); await cell(3, 'lsl').fill(''); await cell(4, 'lsl').fill(''); await cell(4, 'usl').fill(''); await cell(4, 'usl').fill('0.60'); eq([await cell(3, 'place').inputValue(), await cell(4, 'place').inputValue()], ['appear.a2', 'func'], '打字途中，指定的欄位還在');
  await p.click('#edSave'); await done(p); eq((await last(x)).items.slice(3).map((i) => i.kind + ' ' + i.place), ['qual appear.a2', 'quant func'], '存進去的欄位也沒變');
  await p.click('#btnEdit'); await cell(3, 'unit').fill('mm'); await cell(3, 'usl').fill('1'); await p.click('#edSave'); await done(p); const turned = (await last(x)).items[3]; eq([turned.kind, turned.place], ['quant', undefined], '真的改成量測，打勾的格子就不留'); await x.end('指定欄位');
  // 只改一邊，另一邊的小數不動（SIP 的 ±% 會有六位小數，畫面只顯示四位）
  x = await open(browser, [row(1, 1, { items: [quant(1, '重量', '重量', 0.11305, 0.12495, { unit: 'kg', decimals: 4, nominal: 0.119 })] })]); ({ p, cell } = x); await x.edit(); await cell(0, 'lsl').fill('0.1'); await p.click('#edSave'); await done(p); const w = (await last(x)).items[0]; eq([w.lsl, w.usl], [0.1, 0.12495], '沒動到的上限不會被四捨五入'); await x.end('小數');
  // 球標：畫面上寫的欄位就是存進去的欄位
  const gap = (n, no) => quant(n, '尺寸檢驗', no + ' 前蓋/後蓋', 0, 0.5, { no, nominal: null }); x = await open(browser, [row(1, 1, { items: [gap(1, '②A'), gap(2, '⑤A'), gap(3, '⑥A')] })]); ({ p, cell } = x); await x.edit();
  await cell(0, 'name').fill('③A 前蓋/後蓋'); await cell(1, 'name').fill('前蓋/後蓋'); await cell(2, 'usl').fill('0.6'); const said = await p.locator('#items [data-k="place"]').evaluateAll((l) => l.map((e) => e.selectedOptions[0].text.replace('（自動）', ''))); await p.click('#edSave'); await done(p);
  let saved = (await last(x)).items; eq(saved.map((i) => i.no), ['③A', '', '⑥A'], '球標跟著名稱改'); eq(await p.locator('#items td[data-place]').allInnerTexts(), said, '畫面上的報告欄位和存進去的一樣'); ok(/GAP/.test(said[0]) && !/GAP/.test(said[1]), '拿掉球標的不算 GAP ' + said); await x.end('球標');
  // 抽樣：沒寫的向別版借，寫明是哪一版；沒動就不抄，只改一格也帶整組
  const lend = [row(1, 1), row(2, 2, { source_type: 'XLSX', sampling: null })], pick = '#stds tr[data-key] button.link'; x = await open(browser, lend); ({ p, cell } = x); await x.detail(); ok(/S-4 · MA 0\.4 · MI 0\.65（文件沒有寫，用 V1 的）/.test(await p.innerText('#vMeta')), '寫明抽樣是借用的 ' + await p.innerText('#vMeta'));
  x.say(false); await p.click('#vers button.link >> text="V1"'); await x.del(); ok(/還是 V2[^]*抽樣計劃也會變：Z1\.4 · S-4 · MA 0\.4 · MI 0\.65 \(V1\) → 系統預設值/.test(x.said[x.said.length - 1]), '刪掉借出抽樣的那版會說 ' + x.said.pop()); x.say(true); await p.click('#vers button.link >> text="V2"');
  await p.click('#btnEdit'); eq([await p.inputValue('[data-k="level"]'), await p.inputValue('[data-k="MA"]'), await p.inputValue('[data-k="MI"]')], ['S-4', '0.4', '0.65'], '修改時看到的是現在用的抽樣'); await cell(0, 'name').fill('① 寬'); await p.click('#edSave'); await done(p); eq((await last(x)).sampling, null, '沒動抽樣就不抄');
  await p.click('#btnEdit'); await p.selectOption('[data-k="MI"]', '1'); await p.click('#edSave'); await done(p); eq((await last(x)).sampling, { plan: 'Z1.4', level: 'S-4', MA: 0.4, MI: 1, CR: 0 }, '只改 MI，水準和 MA 照舊'); await x.end('借用抽樣');
  x = await open(browser, [row(1, 1, { sampling: null })]); ({ p } = x); await x.edit(); await p.selectOption('[data-k="MI"]', '1'); await p.click('#edSave'); ok(/檢驗水準/.test(await x.toast()) && (await x.all()).length === 1, '哪一版都沒有抽樣：填了 MI 就要選水準 ' + await x.toast()); await p.selectOption('[data-k="level"]', 'II'); await p.click('#edSave'); await done(p); eq((await last(x)).sampling, { plan: '', level: 'II', MA: null, MI: 1 }, '選了水準就能存'); ok(!/null/.test(await p.innerText('#vMeta')), '沒寫的不會顯示 null'); await x.end('沒有抽樣');
  // 修改期間，別人改了同一版、或把它刪了
  const put = (x, f) => x.p.evaluate(([s]) => { const a = JSON.parse(localStorage.getItem('qc.standards')); localStorage.setItem('qc.standards', JSON.stringify(eval(s)(a))); }, [String(f)]);
  x = await open(browser, [row(1, 1)]); ({ p, cell } = x); await x.edit(); await cell(0, 'name').fill('我改的'); await put(x, (a) => a.concat(Object.assign({}, a[0], { id: 2, ver: 2, based_on: 1, model: 'M98' }))); await p.click('#edSave'); await done(p); ok(/有人已經存了 V2/.test(x.said.pop()), '會問'); eq((await x.all()).map((r) => r.ver + '<' + (r.based_on || '')), ['1<', '2<1', '3<2'], '接在對方那版後面，兩個機種不會一起生效'); eq(await p.locator('#vers .badge.on').count(), 1, '只有一版生效'); await x.end('同時改');
  x = await open(browser, [row(1, 1), row(2, 2, { based_on: 1 })]); ({ p, cell } = x); await x.edit(); await cell(0, 'name').fill('我改的'); await put(x, (a) => a.filter((r) => r.ver !== 2)); x.say(false); await p.click('#edSave'); await p.waitForFunction(() => !QcStdPage.state.saving); ok(/V2 已經被刪掉/.test(x.said.pop()) && (await x.all()).length === 1 && await cell(0, 'name').inputValue() === '我改的', '正在改的那版被刪了會問，選否不存');
  x.say(true); await p.click('#edCancel'); await p.waitForFunction(() => document.querySelectorAll('#vers .badge').length === 1); ok(/^V1$/.test(await p.innerText('#vers tr.cur td:first-child')), '取消後回到還在的那一版'); await x.end('被刪了');
  x = await open(browser, [row(1, 1)]); ({ p, cell } = x); await x.edit(); await cell(0, 'name').fill('我改的'); await put(x, (a) => a.concat(Object.assign({}, a[0], { id: 2, ver: 2, based_on: 1 }))); x.say(false); await p.click('#edSave'); await p.waitForFunction(() => !QcStdPage.state.saving); x.say(true); await p.click('#edCancel'); await p.waitForFunction(() => document.querySelectorAll('#vers .badge').length === 2); ok(/生效中/.test(await p.innerText('#vers tr:nth-child(2)')) && /保留/.test(await p.innerText('#vers tr:nth-child(3)')), '選否再取消，看得到別人存的那一版 ' + await p.innerText('#vers')); await x.end('選否再取消');
  // 開著舊版時，別人把生效的那版刪了：刪除前說的是現在的情況
  x = await open(browser, [row(1, 1), row(2, 2, { based_on: 1 })]); ({ p } = x); await x.detail(); await p.click('#vers button.link >> text="V1"'); await put(x, (a) => a.filter((r) => r.ver !== 2)); x.say(false); await x.del(); ok(/V1？[^]*最後一版/.test(x.said.pop()) && (await x.all()).length === 1, '別人刪了另一版，剩這版：提醒是最後一版'); ok(await p.isVisible('#btnDel') && !(await p.isDisabled('#btnDel')) && await p.locator('#items tr').count() > 1, '選否之後還能操作，項目還在');
  await put(x, () => []); x.said.length = 0; await x.del(); ok(!x.said.length && /V1 已經被別人刪掉了/.test(await x.toast()) && await p.isVisible('#list'), '已經被刪的不再問，直接說明 ' + await x.toast()); await x.end('刪除前重讀');
}

/* 每種語言、常用寬度：選單裡的字和數字放得下，表格不用左右捲。828、1008、1168＝視窗 1100、1280、1440 時嵌在 QMS 裡的寬度 */
async function fits(browser) {
  console.log('• 字不被切掉、不用左右捲');
  for (const width of [828, 1008, 1168]) for (const proc of ['IQC', 'IPQC', 'FAI', 'FQC', 'OQC']) {
    const x = await open(browser, [row(1, 1, { process: proc, items: ITEMS.concat(quant(5, '標注尺寸檢測', '長度', 1134.85, 1135.15)) })], width), { p } = x; await x.edit();
    for (const l of ['tw', 'cn', 'vi', 'th']) {
      await p.evaluate((l) => QcStdPage.setLang(l), l);
      const bad = await p.evaluate(() => {
        const c = document.createElement('canvas').getContext('2d'), out = [], box = document.querySelector('#items').parentNode; if (box.scrollWidth > box.clientWidth + 1) out.push('左右捲 ' + box.scrollWidth + '>' + box.clientWidth);
        document.querySelectorAll('#detail select').forEach((s) => { const cs = getComputedStyle(s), room = s.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 20; c.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily; const o = s.selectedOptions[0]; if (o && c.measureText(o.text).width > room) out.push(o.text + ' ' + Math.round(c.measureText(o.text).width) + '>' + Math.round(room)); });
        document.querySelectorAll('#items input.num').forEach((i) => { if (i.scrollWidth > i.clientWidth + 1) out.push('數字 ' + i.value); });
        document.querySelectorAll('#items th').forEach((h) => { if (h.scrollWidth > h.clientWidth + 1) out.push('標題 ' + h.textContent); }); return [...new Set(out)];
      });
      ok(!bad.length, [width, proc, l].join(' ') + '：' + bad.join('、')); if (proc === 'FQC') await x.shot('8_' + width + '_' + l);
    }
    await x.end(width + proc);
  }
}

async function remove(browser) {
  console.log('• 刪除一版');
  const x = await open(browser, [row(1, 1), row(2, 2, { based_on: 1 }), row(3, 3, { based_on: 2 }), row(4, 1, { process: 'OQC' })]), { p } = x, vers = () => p.locator('#vers td:first-child').allInnerTexts();
  const key = '#stds tr[data-key$="|FQC"] button.link'; await p.click(key); await p.waitForFunction(() => document.querySelectorAll('#items tr').length > 1);
  x.say(false); await x.del(); ok(/SAS\.0991002\.11GN.*V3.*已送出的報告不會變[^]*改用 V2/.test(x.said.pop()) && (await x.all()).length === 4, '先問，寫清楚刪哪一版、之後用哪一版；選否不刪');
  x.say(true); await p.click('#vers button.link >> text="V1"'); await x.del(); await p.waitForFunction(() => document.querySelectorAll('#vers .badge').length === 2); ok(/還是 V3/.test(x.said.pop()), '刪舊版：生效的不變'); eq(await vers(), ['V3', 'V2'], '剩兩版');
  await x.del(); await p.waitForFunction(() => document.querySelectorAll('#vers .badge').length === 1); eq(await vers(), ['V2'], '刪掉生效的，換前一版'); ok((await p.locator('#vers .badge.on').count()) === 1 && /已刪除 V3/.test(await x.toast()), 'V2 生效中'); await x.shot('7_deleted');
  await x.del(); await p.waitForFunction(() => !QcStdPage.state.open); ok(/最後一版[^]*不能送出/.test(x.said.pop()), '最後一版會提醒報告不能送出'); ok(await p.isVisible('#list') && (await p.locator(key).count()) === 0 && (await p.locator('#stds tr[data-key]').count()) === 1, '回到清單，別的報告還在');
  await x.end('刪除');
}

async function order(browser) {
  console.log('• 清單：最新匯入或修改的在最上面');
  const at = (id, partno, process, created_at, more) => row(id, 1, Object.assign({ partno, process, created_at }, more));
  const x = await open(browser, [at(1, 'P-A', 'FQC', '2026-12-22T01:00:00+00:00'), at(2, 'P-C', 'OQC', '2026-12-24T08:18:00.5+00:00'), at(3, 'P-C', 'FQC', '2026-12-24T08:18:00.5+00:00'), at(4, 'P-B', 'FQC', '2026-12-24T08:18:00.5+00:00'),
    at(5, 'P-D', 'FQC', '2026-12-28T03:20:00+00:00', { model: 'M1' }), at(6, 'P-D', 'FQC', '2026-12-21T00:00:00+00:00', { ver: 2, model: 'M2' }), at(7, 'P-E', 'FQC', '2026-12-28T10:00:00+08:00')]), { p } = x;
  const list = () => p.evaluate(() => [...document.querySelectorAll('#stds tr[data-key]')].map((r) => r.dataset.key + ' ' + r.cells[r.cells.length - 1].innerText.slice(0, 10)));
  const was = ['P-D|FQC 2026-12-28', 'P-E|FQC 2026-12-28', 'P-B|FQC 2026-12-24', 'P-C|FQC 2026-12-24', 'P-C|OQC 2026-12-24', 'P-A|FQC 2026-12-22', 'P-D|FQC 2026-12-21'];
  eq(await list(), was, '照時間由新到舊，同時存的照料號、報告；同料號兩個機種各照自己的時間'); await x.shot('8_order');
  await p.selectOption('#proc', 'FQC'); eq(await list(), was.filter((k) => /FQC/.test(k)), '篩選後順序一樣'); await p.selectOption('#proc', '');
  await p.click('#stds tr[data-key="P-A|FQC"] button.link'); await p.click('#btnEdit'); await x.cell(0, 'usl').fill('10.2'); await p.click('#edSave'); await p.waitForFunction(() => !QcStdPage.state.edit && !QcStdPage.state.saving); await p.click('#btnBack');
  eq((await list()).map((k) => k.split(' ')[0]), ['P-A|FQC', 'P-D|FQC', 'P-E|FQC', 'P-B|FQC', 'P-C|FQC', 'P-C|OQC', 'P-D|FQC'], '改過的跳到最上面');
  await x.end('清單順序');
}

(async () => {
  const browser = await chromium.launch(process.env.BROWSER ? { channel: process.env.BROWSER } : {});
  for (const f of [change, fields, leaving, remove, order, careful, fits]) await f(browser).catch((e) => { fails++; console.log('  CRASH ' + f.name, e.stack); });
  await browser.close();
  console.log((fails ? 'FAILED ' : 'PASSED ') + (checks - fails) + '/' + checks); process.exit(fails ? 1 : 0);
})();
