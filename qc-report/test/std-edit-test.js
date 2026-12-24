/*
 * 檢驗標準管理的修改、刪除（standards.html 單獨開，資料在瀏覽器裡，假料號）。誰能做在 test/permission-ui-test.js（畫面）和 test/permission-db-test.js（資料庫）。
 *   NODE_PATH=<有 playwright 的 node_modules> [BROWSER=msedge] [SHOTS=<資料夾>] node qc-report/test/std-edit-test.js
 */
'use strict';
const path = require('path'), fs = require('fs'), { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..'), HOST = 'http://qc.test/', SHOTS = process.env.SHOTS, SS = require(path.join(ROOT, 'lib/stdstore.js')), TPL = require(path.join(ROOT, 'lib/templates.js'));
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
}

async function open(browser, rows, width) {
  const ctx = await browser.newContext({ viewport: { width: width || 1440, height: 900 } }), errors = [], said = []; let answer = true;
  await ctx.route('**/*', (r) => { const u = new URL(r.request().url()), p = path.join(ROOT, decodeURIComponent(u.pathname)); return u.origin + '/' === HOST && p.startsWith(ROOT) && fs.existsSync(p) && fs.statSync(p).isFile() ? r.fulfill({ path: p, contentType: TYPES[path.extname(p)] || 'application/octet-stream' }) : r.fulfill({ status: 404, body: '' }); });
  await ctx.addInitScript((rows) => { if (!localStorage.getItem('qc.standards')) localStorage.setItem('qc.standards', JSON.stringify(rows)); }, rows);
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e) => errors.push(String(e.stack || e))); p.on('dialog', (d) => { said.push(d.message()); answer ? d.accept() : d.dismiss(); });
  await p.goto(HOST + 'standards.html'); await p.waitForFunction(() => window.QcStdPage && QcStdPage.state.ready);
  const x = { ctx, p, errors, said, say: (v) => { answer = v; }, all: () => p.evaluate(() => JSON.parse(localStorage.getItem('qc.standards'))), toast: () => p.innerText('#toast'), cell: (n, k) => p.locator(`#items tr[data-row="${n}"] [data-k="${k}"]`), shot: (n) => SHOTS && p.screenshot({ path: path.join(SHOTS, n + '.png'), fullPage: true }) };
  x.detail = async () => { await p.click('#stds tr[data-key] button.link'); await p.waitForFunction(() => document.querySelectorAll('#items tr').length > 1); };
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
  x.say(false); await p.click('#btnDel'); ok(/SAS\.0991002\.11GN.*V3.*已送出的報告不會變[^]*改用 V2/.test(x.said.pop()) && (await x.all()).length === 4, '先問，寫清楚刪哪一版、之後用哪一版；選否不刪');
  x.say(true); await p.click('#vers button.link >> text="V1"'); await p.click('#btnDel'); await p.waitForFunction(() => document.querySelectorAll('#vers .badge').length === 2); ok(/還是 V3/.test(x.said.pop()), '刪舊版：生效的不變'); eq(await vers(), ['V3', 'V2'], '剩兩版');
  await p.click('#btnDel'); await p.waitForFunction(() => document.querySelectorAll('#vers .badge').length === 1); eq(await vers(), ['V2'], '刪掉生效的，換前一版'); ok((await p.locator('#vers .badge.on').count()) === 1 && /已刪除 V3/.test(await x.toast()), 'V2 生效中'); await x.shot('7_deleted');
  await p.click('#btnDel'); await p.waitForFunction(() => !QcStdPage.state.open); ok(/最後一版[^]*不能送出/.test(x.said.pop()), '最後一版會提醒報告不能送出'); ok(await p.isVisible('#list') && (await p.locator(key).count()) === 0 && (await p.locator('#stds tr[data-key]').count()) === 1, '回到清單，別的報告還在');
  await x.end('刪除');
}

(async () => {
  const browser = await chromium.launch(process.env.BROWSER ? { channel: process.env.BROWSER } : {});
  for (const f of [change, fields, leaving, remove, fits]) await f(browser).catch((e) => { fails++; console.log('  CRASH ' + f.name, e.stack); });
  await browser.close();
  console.log((fails ? 'FAILED ' : 'PASSED ') + (checks - fails) + '/' + checks); process.exit(fails ? 1 : 0);
})();
