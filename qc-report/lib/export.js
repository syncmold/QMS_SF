/* Excel export of a report (filled or blank) with ExcelJS.
 * Sheet 1 is the paper form, cell by cell (form.js): heading left, entry right, boxes to tick (☑ □).
 * Sheet 2 lists every inspection item with tool, remark and pictures, which the paper has no room for.
 * Sheet 3 has the fields the paper form does not have (班別, 版次, 內容指紋 ...).
 * The PDF prints sheets 1 and 2.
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

  /* Build a workbook. opts: { lang, blank, exportedAt, hash, audit } */
  function build(ExcelJS, r, opts) {
    opts = opts || {};
    var lang = opts.lang || 'tw', blank = !!opts.blank;
    var t = function (k) { return I18N.t(k, lang); }, P = function (l) { return I18N.pick(l, lang); };
    var tpl = TPL.T[r.process], nS = r.samples, COLS = 9 + nS;
    var wb = new ExcelJS.Workbook();
    wb.creator = 'QMS_SF'; wb.created = new Date();
    var no = blank ? '' : String(r.header.archiveNo || r.header.lotNo || '');
    var fs = wb.addWorksheet((no || r.process).replace(/[\\/?*:\[\]]/g, '-').slice(0, 31),
      { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.3, right: 0.3, top: 0.35, bottom: 0.35, header: 0.1, footer: 0.1 } } });
    var widths = Array.from({ length: FORM.COLS }, function () { return UNIT; });
    fs.columns = widths.map(function (w) { return { width: w }; });
    formSheet(fs);

    // ---------- every item: sheet 2 ----------
    var ws = wb.addWorksheet(t('detailSheet'), { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    ws.columns = [14, 34, 18, 28].map(function (w) { return { width: w }; }).concat(Array.from({ length: COLS - 4 }, function () { return { width: 11 }; }));
    function put(rr, cc, v, o) { return putCell(ws, rr, cc, v, o); }
    /* One row of cells [{ c, v, o }]: the last one reaches the last column. */
    function line(rr, cells) {
      cells.forEach(function (x, k) {
        put(rr, x.c, x.v, x.o);
        var end = k + 1 < cells.length ? cells[k + 1].c - 1 : COLS;
        if (end > x.c) ws.mergeCells(rr, x.c, rr, end);
      });
    }
    function bar(rr, text, o, height) { line(rr, [{ c: 1, v: text, o: o }]); if (height) ws.getRow(rr).height = height; }
    var row = 1;
    bar(row++, t('company'), { center: true, size: 14 }, 24);
    bar(row++, P(tpl.title) + '　' + t('detailSheet') + (no ? '　' + no : ''), { center: true, size: 12 }, 20);

    /* The paper form. */
    function formSheet(ws) {
      var N = FORM.cols(), busy = {}, rr = 3, high = {};
      [t('company'), P(tpl.title)].forEach(function (x, i) { putCell(ws, i + 1, 1, x, { center: true, size: 18 - 2 * i, plain: true }); ws.mergeCells(i + 1, 1, i + 1, N); ws.getRow(i + 1).height = 28; });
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
      Object.keys(high).forEach(function (k) { ws.getRow(Number(k)).height = Math.max(18, Math.ceil(high[k] * 14 + 4)); });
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

    /* Pictures sit in their cell; a row with one gets taller. */
    function photos(rr, c0, e) {
      ((!blank && e.photos) || []).forEach(function (d, i) {
        var m = /^data:image\/(png|jpe?g);base64,/.exec(d || '');
        if (!m) return;
        var id = wb.addImage({ base64: d, extension: m[1] === 'png' ? 'png' : 'jpeg' });
        ws.addImage(id, { tl: { col: c0 - 1 + i + 0.06, row: rr - 1 + 0.06 }, ext: { width: 72, height: 54 }, editAs: 'oneCell' });
        ws.getRow(rr).height = 46;
      });
    }
    function tail(c0) { return [1, 2, 3].map(function (i) { return { c: c0 + i - 1, v: t('photo') + i, o: { label: true } }; }); }
    function empty3(c0) { return [0, 1, 2].map(function (i) { return { c: c0 + i, v: '', o: { text: true } }; }); }

    // 定性
    var qual = r.items.filter(function (it) { return it.kind === 'qual'; });
    if (qual.length) {
      bar(row++, t('qualTitle'), { label: true }, 18);
      line(row++, ['category', 'item', 'tool', 'result', 'note'].map(function (k, i) { return { c: i + 1, v: t(k), o: { label: true } }; }).concat(tail(6)));
      qual.forEach(function (it) {
        var q = r.qual[it.seq] || {}, note = [];
        // the records have no column for the count and the defect codes of a failed item
        if (!blank && q.result === 'fail') note.push(t('ngCount') + ' ' + (q.ngQty || 0), (q.codes || []).map(function (c) { return (c + 1) + '.' + P(TPL.DEFECT_CODES[c]); }).join('、'));
        if (!blank && q.note) note.push(q.note);
        line(row, [it.group, it.name, it.method, blank ? '' : wordOf(q.result, lang), note.filter(Boolean).join('；')].map(function (v, i) { return { c: i + 1, v: v, o: { text: true } }; }).concat(empty3(6)));
        photos(row, 6, q); row++;
      });
      row++;
    }

    // 定量
    var quant = r.items.filter(function (it) { return it.kind === 'quant'; });
    quant = FORM.byBubble(quant);   // in the order of the paper form above (2026-12-18)
    if (quant.length) {
      bar(row++, t('quantTitle'), { label: true }, 18);
      var heads = ['category', 'item', 'tool', 'stdRange'].map(t);
      for (var s = 0; s < nS; s++) heads.push(t('value') + (s + 1));
      heads.push(t('result'), t('note'));
      line(row++, heads.map(function (h, i) { return { c: i + 1, v: h, o: { label: true } }; }).concat(tail(7 + nS)));
      quant.forEach(function (it) {
        var m = r.quant[it.seq] || { values: [] }, fmt = '0.' + new Array(Math.max(3, it.decimals || 0) + 1).join('0');
        var cells = [it.group, it.name, it.method, specText(it)].map(function (v, i) { return { c: i + 1, v: v, o: { text: true } }; });
        for (var i = 0; i < nS; i++) cells.push({ c: 5 + i, v: i >= m.values.length ? '—' : blank || m.values[i] == null ? '' : m.values[i], o: { numFmt: fmt } });
        cells.push({ c: 5 + nS, v: blank ? '' : wordOf(RPT.itemResult(r, it), lang), o: { text: true } }, { c: 6 + nS, v: blank ? '' : (m.note || ''), o: { text: true } });
        line(row, cells.concat(empty3(7 + nS)));
        photos(row, 7 + nS, m); row++;
      });
    }

    // Last sheet: what the form does not have
    var wx = wb.addWorksheet(t('extraSheet')); wx.columns = [{ width: 24 }, { width: 70 }];
    var xs = TPL.beside(r).extra.map(function (k) { var c = TPL.cell(r.process, k); return [P(c.l), blank ? '' : cellValue(r, c, lang).v]; });
    xs.push([t('standard'), r.standardSource || r.part || '']);
    if (!blank && r.mhr && r.mhr.woClass) xs.push([t('woClass'), [r.mhr.woClassDesc, r.mhr.woClass].filter(Boolean).join(' ')]);
    if (!blank) {
      if (r.sampling.plan) xs.push([t('lotSize'), r.sampling.plan.lotSize], ['CR Ac / Re', r.sampling.plan.classes.CR ? r.sampling.plan.classes.CR.ac + ' / ' + r.sampling.plan.classes.CR.re : ''], ['CR ' + t('defects'), (r.defects || {}).CR || 0]);
      if (r.decision) xs.push([t('autoJudge'), t(r.decision)]);
      xs.push([t('status'), t(r.status === 'submitted' ? 'submitted' : 'draft')], [t('revision'), r.revision],
        [t('printedAt'), opts.exportedAt || RPT.localTime().slice(0, 16)]);
      if (opts.hash) xs.push([t('hash'), 'SHA-256 ' + opts.hash]);
    }
    xs.forEach(function (x, i) { putCell(wx, i + 1, 1, x[0], { label: true, text: true }); putCell(wx, i + 1, 2, x[1], { text: typeof x[1] !== 'number' }); });
    // the items of the standard the paper has no box for, with their verdict (2026-12-18)
    var loose = r.items.filter(function (it) { return it.kind === 'qual' && !FORM.holds(r, it); }), xr = xs.length + 2;
    if (loose.length) {
      putCell(wx, xr, 1, t('noSlotItems'), { label: true, text: true, grey: true }); wx.mergeCells(xr, 1, xr, 2); xr++;
      loose.forEach(function (it) {
        var q = r.qual[it.seq] || {}, v = [];
        if (!blank) {
          v.push(wordOf(q.result, lang));
          if (q.result === 'fail') v.push(t('ngCount') + ' ' + (q.ngQty || 0), (q.codes || []).map(function (c) { return (c + 1) + '.' + P(TPL.DEFECT_CODES[c]); }).join('、'));
          if (q.note) v.push(q.note);
        }
        putCell(wx, xr, 1, [it.group, it.name].filter(Boolean).join('　'), { label: true, text: true }); putCell(wx, xr++, 2, v.filter(Boolean).join('；'), { text: true });
      });
    }

    // Audit sheet: only for a system administrator, the caller hands over the log
    if (opts.audit && !blank && opts.audit.length) {
      var wa = wb.addWorksheet(t('audit'));
      wa.columns = [{ width: 20 }, { width: 14 }, { width: 8 }, { width: 28 }, { width: 18 }, { width: 18 }, { width: 30 }];
      [t('auditTime'), t('user'), t('revision'), t('auditField'), t('auditOld'), t('auditNew'), t('auditReason')].forEach(function (h, k) { putCell(wa, 1, k + 1, h, { label: true }); });
      opts.audit.forEach(function (a, k) {
        putCell(wa, k + 2, 1, RPT.localTime(a.at), { text: true });
        putCell(wa, k + 2, 2, a.user, { text: true }); putCell(wa, k + 2, 3, a.rev);
        putCell(wa, k + 2, 4, a.path, { text: true });
        putCell(wa, k + 2, 5, typeof a.old === 'object' ? JSON.stringify(a.old) : a.old);
        putCell(wa, k + 2, 6, typeof a.val === 'object' ? JSON.stringify(a.val) : a.val);
        putCell(wa, k + 2, 7, a.reason, { text: true });
      });
    }
    return wb;
  }

  var api = { build: build, put: putCell, specText: specText, cellValue: cellValue, formValue: formValue };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QcExport = api;
})(typeof window !== 'undefined' ? window : this);
