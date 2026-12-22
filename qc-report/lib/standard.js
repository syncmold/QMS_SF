/* Parse a Suzhou "系统检验标准 / 作业标准书" sheet into inspection items.
 * Input: rows as a 2-D array (SheetJS sheet_to_json(ws, {header:1, defval:''}) or openpyxl).
 * Layout: row 1 = title (part), row 2 = headers, row 3 = 填写规范, data from row 4.
 * Columns: B 作業群組, C 檢驗項目, D 標準值, E 規格上限, F 規格下限, G 單位, H 缺陷類別, I 檢驗方法.
 *
 * Item kind: a unit means a measured value (定量); no unit means OK/NG (定性).
 * This matches how Suzhou's current system splits 定性 / 定量 in its reports.
 */
(function (root) {
  'use strict';

  var HEAD = ['作業群組', '檢驗項目', '標準值', '規格上限', '規格下限', '單位', '缺陷類別', '檢驗方法'];
  var ONE_SIDED = 9999;

  function s(v) { return v == null ? '' : String(v).trim(); }
  function num(v) {
    if (v === '' || v == null) return null;
    var n = Number(String(v).replace(/,/g, ''));
    return isFinite(n) ? n : null;
  }
  function unitOf(u) {
    u = s(u);
    if (u === '。' || u === '度' || u === '°') return '°';
    return u;
  }
  function defectClass(v) {
    v = s(v);
    if (/CR|嚴重|严重|致命/.test(v)) return 'CR';
    if (/MA|主要/.test(v)) return 'MA';
    if (/MI|次要/.test(v)) return 'MI';
    return '';
  }
  function decimalsOf() {
    var d = 0;
    for (var k = 0; k < arguments.length; k++) {
      var v = arguments[k];
      if (v == null) continue;
      var m = String(v).split('.')[1];
      if (m && m.length > d) d = m.length;
    }
    return Math.max(2, Math.min(4, d));
  }

  /* Which fixed form an item uses (F1–F12 in the mapping doc). */
  function formType(group, name, unit, kind) {
    var t = group + ' ' + name;
    if (/壽命|寿命/.test(t)) return 'F12';
    if (/GAP|STEP|段差|間隙|间隙|平面度/i.test(t) && kind === 'quant') return 'F2';
    if (/高低差|高底差/.test(t)) return 'F5';
    if (unit === 'kgf' || /推力|拉力|壓力|压力|扭力/.test(t) && kind === 'quant') return 'F3';
    if (unit === '°') return 'F4';
    if (unit === 'g' || unit === 'kg' || /重量/.test(t) && kind === 'quant') return 'F8';
    if (/色差|光泽|光澤/.test(t)) return 'F9';
    if (/螺纹|螺紋|牙/.test(t) && kind === 'quant') return 'F10';
    if (/治具/.test(t)) return 'F10';
    if (/RoHS|MSDS|報告|报告|版本|綠色|绿色|編碼|编码|GP/i.test(t)) return 'F7';
    if (/實配|实配|干涉|組裝|组装|異音|异音/.test(t)) return 'F11';
    return kind === 'quant' ? 'F1' : 'F6';
  }

  function parseRows(rows, meta) {
    meta = meta || {};
    var title = s((rows[0] || [])[0]).replace(/[|\s]+$/, '');
    var hdr = (rows[1] || []).map(s);
    var off = hdr.indexOf('作業群組');
    if (off < 0) throw new Error('找不到「作業群組」表頭，請確認是系统检验标准格式');
    var items = [];
    for (var r = 3; r < rows.length; r++) {
      var row = rows[r] || [];
      var g = s(row[off]), name = s(row[off + 1]);
      if (!g && !name) continue;
      var unit = unitOf(row[off + 5]);
      var kind = unit ? 'quant' : 'qual';
      var nom = num(row[off + 2]), usl = num(row[off + 3]), lsl = num(row[off + 4]);
      var flags = [];
      var it = {
        seq: items.length + 1, row: r + 1, group: g, name: name,
        unit: unit, cls: defectClass(row[off + 6]), method: s(row[off + 7]), kind: kind
      };
      if (kind === 'quant') {
        if (usl === ONE_SIDED) { usl = null; flags.push('one-sided-upper'); }
        if (usl != null && lsl != null && usl < lsl) { var t = usl; usl = lsl; lsl = t; flags.push('swapped'); }
        if (usl != null && lsl != null && usl === lsl) flags.push('usl-equals-lsl');
        if (nom === 0 && lsl != null && lsl > 0) flags.push('nominal-zero');
        if (nom === 0 && usl != null && usl < 0) flags.push('nominal-zero');
        it.nominal = nom; it.usl = usl; it.lsl = lsl;
        it.decimals = decimalsOf(row[off + 2], row[off + 3], row[off + 4]);
      }
      if (!it.method) flags.push('no-method');
      if (!it.cls) flags.push('no-class');
      it.form = formType(g, name, unit, kind);
      it.flags = flags;
      items.push(it);
    }
    return {
      title: title, part: meta.part || title, process: meta.process || '',
      source: meta.source || '', items: items
    };
  }

  /* A finished inspection report (檢驗報告) exported from the same system: results, not a standard. */
  function isReport(rows) { return rows.some(function (r) { return /^(检验详情|檢驗詳情)/.test(s((r || [])[0])); }); }

  /* Guess the process from the file name: …作业标准书_IQC.xlsx etc. */
  function processFromName(name) {
    name = String(name || '');
    if (/首末|首\/末|首件|末件|FAI|LAI/i.test(name)) return 'FAI';
    if (/IPQC|巡檢|巡检|製中|制中/i.test(name)) return 'IPQC';
    if (/OQC|出貨|出货/i.test(name)) return 'OQC';
    if (/FQC|入庫|入库|成品/i.test(name)) return 'FQC';
    if (/IQC|進料|进料/i.test(name)) return 'IQC';
    return '';
  }

  /* Judge one measured value. Returns 'pass' | 'fail' | null (empty). */
  function judgeValue(it, v) {
    if (v === '' || v == null) return null;
    var x = Number(v);
    if (!isFinite(x)) return 'fail';
    var eps = 1e-9;
    if (it.usl != null && x > it.usl + eps) return 'fail';
    if (it.lsl != null && x < it.lsl - eps) return 'fail';
    return 'pass';
  }

  /* A value far outside the spec is more likely a typo than a reading. */
  function looksLikeTypo(it, v) {
    var x = Number(v);
    if (!isFinite(x)) return true;
    var hi = it.usl != null ? it.usl : (it.lsl != null ? it.lsl : it.nominal);
    var lo = it.lsl != null ? it.lsl : (it.usl != null ? it.usl : it.nominal);
    if (hi == null || lo == null) return false;
    var span = Math.max(Math.abs(hi - lo), Math.abs(hi) * 0.05, 0.5);
    // one-sided spec: no typo bound on the open side (e.g. LSL 10, no USL)
    return (it.usl != null && x > hi + 5 * span) || (it.lsl != null && x < lo - 5 * span) ||
      (it.usl == null && it.lsl == null && Math.abs(x - hi) > 5 * span);
  }

  var api = { HEAD: HEAD, parseRows: parseRows, isReport: isReport, processFromName: processFromName,
              judgeValue: judgeValue, looksLikeTypo: looksLikeTypo, formType: formType };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QcStandard = api;
})(typeof window !== 'undefined' ? window : this);
