/* Reads an inspection report (檢驗報告) exported by Suzhou's own system: header, results and readings.
 * For tests only. A report is what an inspector filled in, so it is the INPUT of a test; it never becomes a standard. */
'use strict';
const path = require('path'), fs = require('fs'), XLSX = require('../vendor/xlsx.full.min.js'), STD = require('../lib/standard.js');
const s = (v) => (v == null ? '' : String(v).trim());
/* rows of the first sheet; its name is the number of the report */
function rowsOf(file) { const wb = XLSX.read(fs.readFileSync(file), { type: 'buffer' }), n = wb.SheetNames[0]; return Object.assign(XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' }), { sheet: n }); }
function parse(rows) {
  const items = [], first = rows.findIndex((r) => /^(检验详情|檢驗詳情)/.test(s((r || [])[0])));
  if (first < 0) return null;
  // a heading stands above its value
  const below = (...names) => { for (let r = 0; r < first - 1; r++) { const c = rows[r].findIndex((v) => names.includes(s(v))); if (c >= 0) return s(rows[r + 1][c]); } return ''; };
  let kind = '', head = null;
  rows.slice(first).forEach((raw) => {
    const v = raw.map(s);
    if (/^(检验详情|檢驗詳情)/.test(v[0])) { kind = /定量/.test(v[0]) ? 'quant' : 'qual'; head = null; return; }
    if (/^分[类類]$/.test(v[0])) { head = v; return; }
    if (!head || !v[0]) return;
    const at = (re) => v[head.findIndex((h) => re.test(h))] || '';
    const it = { kind, group: v[0], name: v[1], result: /^pass$/i.test(at(/^(检验|檢驗)[结結]果$/)) ? 'pass' : 'fail', note: at(/^(备注|備註)$/), usl: null, lsl: null, values: [] };
    const m = /\((-?[\d.]+)~(-?[\d.]+)\)/.exec(at(/^(标准值|標準值)/));
    if (m) { const a = +m[1] === 9999 ? null : +m[1], b = +m[2]; it.usl = a != null && a < b ? b : a; it.lsl = a != null && a < b ? a : b; }
    if (kind === 'quant') head.forEach((h, i) => { if (/^[实實][际際]值/.test(h) && v[i] !== '') it.values.push(String(Number(v[i]))); });
    items.push(it);
  });
  const title = s(rows[1][0]);
  return { no: rows.sheet || '', title, process: STD.processFromName(title), partNo: below('料號'), name: below('品名規格'), wo: below('工單號碼'), line: below('線別', '綫別'), timing: below('檢驗時機'),
    lot: below('報檢數', '交貨數'), short: below('短裝數', '短收數'), ng: below('不良數'), vendor: below('廠商名稱'), verdict: below('檢驗判定'),
    plan: { n: below('抽樣數'), MA: [below('MA_AC'), below('MA_RE')].join('/'), MI: [below('MI_AC'), below('MI_RE')].join('/') }, items };
}
/* Same kind, name and limits. */
function key(i) { return [i.kind, s(i.name).replace(/\s/g, '')].concat(i.kind === 'quant' ? [i.usl, i.lsl] : []).join('|'); }
function files(dir) { return fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((f) => f.isDirectory() ? files(path.join(dir, f.name)) : /\.xlsx$/i.test(f.name) && !f.name.startsWith('~$') ? [path.join(dir, f.name)] : []) : []; }
module.exports = { rowsOf, parse, key, files };
