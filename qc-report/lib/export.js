/* Excel export of a report (filled or blank) with ExcelJS.
 * One sheet: the paper form, cell by cell (form.js): heading left, entry right, boxes to tick (☑ □).
 * What the paper has no place for (remarks and pictures of an item, 班別, 版次, 內容指紋, the audit log ...)
 * is not exported; it stays in the record and on the page (decided 2026-12-23).
 * The PDF is drawn from the same sheet.
 * Alignment rule, enforced in ONE place (put()): text left, numbers right.
 * Numbers are written as real numbers (not text) with a fixed number format.
 * The two title rows are the only centred cells.
 */
(function (root) {
  'use strict';
  var TPL = root.QcTemplates || require('./templates.js');
  var I18N = root.QcI18n || require('./i18n.js');
  var RPT = root.QcReport || require('./report.js');
  var FORM = root.QcForm || require('./form.js');

  var thin = { style: 'thin', color: { argb: 'FF808080' } };
  var GREY = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } };
  var UNIT = 2.7;   // width of one grid unit in characters
  var PAGE = 1200;   // points of row height on one A4 page, with the 48 units scaled to its width
  var BORDER = { top: thin, left: thin, bottom: thin, right: thin };

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function toNum(v) {
    if (isNum(v)) return v;
    if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v.trim());
    return v;
  }

  /* The single place that writes a cell. */
  function putCell(ws, row, col, value, o) {
    o = o || {};
    var c = ws.getCell(row, col);
    var v = o.text ? (value == null ? '' : String(value)) : toNum(value);
    if (v == null) v = '';
    c.value = v;
    if (!o.plain) c.border = BORDER;
    var horizontal = o.center ? 'center' : (isNum(v) ? 'right' : 'left');
    c.alignment = { horizontal: horizontal, vertical: 'middle', wrapText: !isNum(v) };
    if (isNum(v)) c.numFmt = o.numFmt || (Number.isInteger(v) ? '0' : '0.000');
    if (o.label) c.font = { bold: true };
    if (o.size) c.font = { size: o.size, bold: !!o.label };
    if (o.grey) c.fill = GREY;
    return c;
  }

  function fieldValue(r, f, lang) {
    var v = RPT.shown(r, f.k);
    if (f.t === 'enum' && TPL.OPTS[f.opts]) { var ol = TPL.optLabel(f.opts, v); return ol ? I18N.pick(ol, lang) : String(v); }
    if (f.t === 'int' || f.t === 'num') return v === '' ? '' : toNum(v);
    return String(v);
  }
  function wordOf(v, lang) {
    var t = function (k) { return I18N.t(k, lang); };
    return { ok: t('ok'), ng: t('ng'), yes: t('yes'), no: t('no'), pass: t('pass'), fail: t('fail'), na: t('na') }[v] || (v == null ? '' : v);
  }

  function f3(x, d) { return x == null ? '-' : Number(x).toFixed(Math.max(3, d || 0)); }
  /* 標準值（範圍）: 22.620(22.620~22.420)mm. No upper limit = 9999, as in the records. */
  function specText(it) {
    var d = it.decimals;
    return f3(it.nominal, d) + '(' + f3(it.usl == null ? 9999 : it.usl, d) + '~' + f3(it.lsl, d) + ')' + (it.unit || '');
  }
  /* The value shown for one layout cell: { v, text, fmt }. Also used by the tests. */
  function cellValue(r, c, lang) {
    var t = function (k) { return I18N.t(k, lang); };
    if (c.kind === 'field') return { v: fieldValue(r, c.f, lang), text: c.f.t !== 'int' && c.f.t !== 'num' };
    if (c.kind === 'samp') {
      var p = r.sampling.plan, cls = c.key.slice(-2), pc = p && p.classes[cls], k = c.key.slice(0, -2);
      if (c.key === 'std') return { v: TPL.sampStd(r.process), text: true };
      if (c.key === 'level') return { v: r.sampling.level, text: true };
      if (c.key === 'n') return { v: p ? p.n : '' };
      if (k === 'aql') return { v: r.sampling.aql[cls] == null ? '' : r.sampling.aql[cls], fmt: '0.0##' };
      if (k === 'ng') return { v: (r.defects || {})[cls] || 0 };
      return { v: pc ? pc[k] : '' };
    }
    var v = RPT.getPath(r, c.path), b = r.blocks[c.blockKey] || {};
    if (c.kind === 'check') return { v: (b.list || []).indexOf(c.idx) >= 0 ? '✓' : '', text: true };
    if (c.kind === 'have') return { v: v === 'yes' ? t('have') : v === 'no' ? t('none') : '', text: true };
    if (c.kind === 'okng' || c.kind === 'yesno') return { v: wordOf(v, lang), text: true };
    if (c.kind === 'enum') return { v: v === undefined || v === '' ? '' : I18N.pick(TPL.optLabel(c.opts, v), lang), text: true };
    if (c.kind === 'score' || c.kind === 'auto') return { v: v == null ? '' : v };
    if (c.kind === 'stock') {
      var parts = [];
      if (b.ecnBefore) parts.push(t('ecnBefore') + ' ' + b.ecnBefore);
      if (b.ecnAfter) parts.push(t('ecnAfter') + ' ' + b.ecnAfter);
      if (v) parts.push(String(v));   // reports saved before 2026-12-16 have one number here
      return { v: parts.join('；'), text: true };
    }
    return { v: v == null ? '' : v, text: true };
  }

  /* A value the way the paper form shows it: every answer with a box, the given one ticked. */
  function ticks(list, cur) { return list.map(function (x) { return (x[0] === cur ? '☑' : '□') + x[1]; }).join('  '); }
  function formValue(r, c, lang, blank) {
    var t = function (k) { return I18N.t(k, lang); }, v = c.kind === 'samp' ? null : RPT.getPath(r, c.path);
    if (blank) v = '';
    function opts(name) {
      var list = TPL.OPTS[name].map(function (o, i) { return [TPL.optValue(name, i), I18N.pick(o, lang)]; }), has = list.some(function (x) { return x[0] === String(v); });
      if (v !== '' && v != null && !has) list.push([String(v), I18N.pick(TPL.optLabel(name, v), lang) || String(v)]);   // saved before the options changed
      return { v: ticks(list, String(v)), text: true };
    }
    if (c.kind === 'field' && c.f.t === 'enum') return opts(c.f.opts);
    if (c.kind === 'enum') return opts(c.opts);
    if (c.kind === 'stock') {
      var rm = r.blocks.remark || {}, gap = function (x) { return blank || x == null || x === '' ? '____' : x; };
      return { v: t('ecnBefore') + ' ' + gap(rm.ecnBefore) + '　' + t('ecnAfter') + ' ' + gap(rm.ecnAfter) + (v ? '；' + v : ''), text: true };
    }
    if (c.na && v === 'na') return { v: t('na'), text: true };
    if (c.kind === 'okng') return { v: ticks([['ok', t('ok')], ['ng', t('ng')]], v), text: true };
    if (c.kind === 'yesno') return { v: ticks([['yes', t('yes')], ['no', t('no')]], v), text: true };
    if (c.kind === 'have') return { v: ticks([['yes', t('have')], ['no', t('none')]], v), text: true };
    if (c.key === 'level') {
      var lv = r.sampling.level, std = ['I', 'II', 'III'];
      return { v: (std.indexOf(lv) < 0 && lv ? lv + '  ' : '') + ticks(std.map(function (x) { return [x, x]; }), lv), text: true };
    }
    if (blank && !(c.kind === 'samp' && /^(std|aql)/.test(c.key))) return { v: '', text: true };
    return cellValue(r, c, lang);
  }
  /* As many decimals as the standard has, and never fewer than were typed. */
  function decimals(it, v) { var d = Math.max(it.decimals || 0, (/\.(\d+)$/.exec(String(v)) || ['', ''])[1].length); return d ? '0.' + new Array(d + 1).join('0') : '0'; }
  /* Rows a text needs in a cell of `w` units: Chinese characters are two wide. */
  function linesOf(v, chars) {
    return String(v == null ? '' : v).split('\n').reduce(function (n, line) {
      var len = 0; for (var i = 0; i < line.length; i++) len += line.charCodeAt(i) > 0x2e7f || /[☑□①-⑳]/.test(line.charAt(i)) ? 2 : 1.05;
      return n + Math.max(1, Math.ceil(len / (chars - 1)));
    }, 0);
  }

  /* Build a workbook. opts: { lang, blank, company }; company = the name at the top, see QcI18n.company() */
  function build(ExcelJS, r, opts) {
    opts = opts || {};
    var lang = opts.lang || 'tw', blank = !!opts.blank;
    var t = function (k) { return I18N.t(k, lang); }, P = function (l) { return I18N.pick(l, lang); };
    var tpl = TPL.T[r.process];
    var wb = new ExcelJS.Workbook();
    wb.creator = 'QMS_SF'; wb.created = new Date();
    var no = blank ? '' : String(r.header.archiveNo || r.header.lotNo || '');
    var fs = wb.addWorksheet((no || r.process).replace(/[\\/?*:\[\]]/g, '-').slice(0, 31),
      { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.3, right: 0.3, top: 0.35, bottom: 0.35, header: 0.1, footer: 0.1 } } });
    var widths = Array.from({ length: FORM.COLS }, function () { return UNIT; });
    fs.columns = widths.map(function (w) { return { width: w }; });
    formSheet(fs);

    /* The paper form. */
    function formSheet(ws) {
      var N = FORM.cols(), busy = {}, rr = 3, high = {};
      [opts.company || '', P(tpl.title)].forEach(function (x, i) { putCell(ws, i + 1, 1, x, { center: true, size: 18 - 2 * i, plain: true }); ws.mergeCells(i + 1, 1, i + 1, N); ws.getRow(i + 1).height = 28; });
      FORM.rows(r).forEach(function (cells, i) {
        var col = 1; rr = i + 3; high[rr] = high[rr] || 1;
        cells.forEach(function (c) {
          while (busy[rr + '.' + col]) col++;
          var x = content(c), big = c.bar ? 12 : 10, room = widths.slice(col - 1, col - 1 + c.w).reduce(function (a, b) { return a + b; }, 0);
          putCell(ws, rr, col, x.v, { text: x.text, numFmt: x.fmt, plain: c.plain, size: big, grey: c.t === 'lab' || c.t === 'head', label: c.bar });
          if (c.w > 1 || c.h > 1) ws.mergeCells(rr, col, rr + c.h - 1, col + c.w - 1);
          for (var a = 0; a < c.h; a++) for (var b = 0; b < c.w; b++) busy[(rr + a) + '.' + (col + b)] = 1;
          var need = linesOf(x.v, room) / c.h;
          for (a = 0; a < c.h; a++) high[rr + a] = Math.max(high[rr + a] || 1, need);
          col += c.w;
        });
      });
      // The paper is one page. A form a little too long for it gets lower rows, not smaller letters; a much longer one runs on.
      function heights(air) { return Object.keys(high).map(function (k) { return [Number(k), Math.max(14 + air, Math.ceil(high[k] * 14 + air))]; }); }
      function total(list) { return list.reduce(function (n, x) { return n + x[1]; }, 2 * 28); }
      var roomy = heights(4), tight = heights(1);
      (total(roomy) > PAGE && total(tight) <= PAGE ? tight : roomy).forEach(function (x) { ws.getRow(x[0]).height = x[1]; });
    }
    function content(c) {
      var m;
      if (c.t === 'lab') return { v: P(c.l), text: true };
      if (c.t === 'head') return { v: c.num ? String(c.num) : P(c.l), text: true };   // the reading's number is a label, not a value
      if (c.t === 'text') return { v: c.raw ? (c.key ? t(c.key) + '：' : '') + c.raw : P(c.l), text: true };
      if (c.t === 'name') return { v: FORM.itemName(c.it), text: true };
      if (c.t === 'spec') return { v: (c.slot ? P(c.slot) + '  ' : '') + (c.bare ? '' : FORM.itemName(c.it) + '  ') + FORM.tolerance(c.it), text: true };
      if (c.t === 'read') { m = (r.quant[c.it.seq] || {}).values || []; return blank || m[c.i] == null || m[c.i] === '' ? { v: '', text: true } : { v: m[c.i], fmt: decimals(c.it, m[c.i]) }; }
      if (c.t === 'judge') { m = blank ? null : RPT.itemResult(r, c.it); return { v: m ? t(m === 'pass' ? 'ok' : 'ng') : '', text: true }; }
      if (c.t === 'qual') return { v: ticks([['pass', t('ok')], ['fail', t('ng')]], blank ? '' : (r.qual[c.it.seq] || {}).result), text: true };
      if (c.t === 'val') {
        var xs = c.cells.map(function (x) { return formValue(r, x, lang, blank); });
        if (xs.length === 1 && c.h > 1 && /[☑□]/.test(xs[0].v)) {   // a tall cell: the boxes stand below each other, as on paper
          var boxes = xs[0].v.split('  '), per = boxes.length > 3 ? 2 : 1, out = [];
          while (boxes.length) out.push(boxes.splice(0, per).join('  '));
          return { v: out.join('\n'), text: true };
        }
        if (xs.length === 1) return xs[0];
        return { v: xs.map(function (x) { return x.v; }).filter(function (v) { return v !== '' && v != null; }).join(c.cells[1].kind === 'samp' ? '  ' : '：'), text: true };
      }
      return { v: '', text: true };
    }
    return wb;
  }

  var api = { build: build, put: putCell, specText: specText, cellValue: cellValue, formValue: formValue };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QcExport = api;
})(typeof window !== 'undefined' ? window : this);
