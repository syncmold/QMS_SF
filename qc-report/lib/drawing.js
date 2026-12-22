/* Turn the texts of a 2D drawing (OCR or text layer) into inspection items.
 * Only for incoming parts that have no SIP. A drawing has no gauge and no defect class,
 * so every item needs the user for those; a doubtful reading is flagged, never corrected silently. */
(function (root) {
  'use strict';
  var TOLS = [0.02, 0.03, 0.05, 0.08, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 1, 1.5, 2, 5];
  function r6(x) { return Math.round(x * 1e6) / 1e6; }

  /* "S51.0991000.18G02 VESA板 ….pdf": part number(s) first, then the name */
  function fromName(file) {
    var base = String(file || '').replace(/\.[^.]+$/, ''), nos = [], rest = base;
    for (;;) { var m = /^\s*([A-Z0-9]{2,4}\.[0-9A-Z]+(?:\.[0-9A-Z]+)+)[\s_,]+/i.exec(rest + ' '); if (!m) break; nos.push(m[1].toUpperCase()); rest = rest.slice(m[0].length); }
    return { nos: nos, name: rest.replace(/\s+/g, ' ').trim() };
  }
  function clean(s) {
    return s.replace(/[：]/g, ':').replace(/[（]/g, '(').replace(/[）]/g, ')').replace(/[～]/g, '~').replace(/[，]/g, ',').replace(/[°。](?=\s*$|[±\s)])/g, '°').replace(/[×]/g, 'X')
      .replace(/(\d)\s*\.\s+(?=\d)/g, '$1.').replace(/(\d)\s+\.\s*(?=\d)/g, '$1.').replace(/±\s+/g, '±').replace(/\s+±/g, '±').trim();
  }
  function overlap(a, b) {
    var w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return w > 0 && h > 0 ? w * h / Math.min(a.w * a.h, b.w * b.h) : 0;
  }
  function quality(t) { var s = clean(t.s); return (t.cut ? -2 : 0) + (/\d(?:\.\d+)?°?±\d*\.?\d+/.test(s) ? 1 : 0) + t.score + Math.min(s.length, 30) / 100; }

  function generalTable(texts) {
    // rows of the tolerance table: "<8mm" … "±0.05"
    var rows = [[/^<\s*8/, 0, 8], [/^50\D/, 8, 50], [/^50\s*~\s*100/, 50, 100], [/^100\s*~\s*250/, 100, 250], [/^250\s*~\s*500/, 250, 500], [/^500\D/, 500, 1e9]], out = [], box = null;
    rows.forEach(function (r) {
      var k = texts.filter(function (t) { return t.rot === 0 && r[0].test(clean(t.s)) && !(r[2] === 50 && /~/.test(t.s)); })[0]; if (!k) return;
      var v = texts.filter(function (t) { return t.rot === 0 && t !== k && /^±\s*\d*\.?\d+$/.test(clean(t.s)) && Math.abs(t.y + t.h / 2 - k.y - k.h / 2) < k.h * 0.7 && t.x > k.x && t.x < k.x + 400; })[0];
      if (v) { out.push({ lo: r[1], hi: r[2], tol: +clean(v.s).slice(1) }); }
      var b = v || k; box = box ? { l: Math.min(box.l, k.x), t: Math.min(box.t, k.y), r: Math.max(box.r, b.x + b.w), b: Math.max(box.b, k.y + k.h) } : { l: k.x, t: k.y, r: b.x + b.w, b: k.y + k.h };
    });
    return { rows: out, box: out.length >= 3 ? box : null };
  }

  function parse(raw, file, size) {
    var nm = fromName(file), d = { type: 'DWG', file: file, docNo: '', rev: '', model: (/\b(AW\w+|[A-Z]{1,3}\d{3,}\w*)\s*$/.exec(nm.name) || [])[1] || '', name: nm.name, products: nm.nos.length ? [{ name: nm.name, nos: nm.nos }] : [], items: [], notes: [], warnings: [], sampling: null, processes: ['IQC'] };
    var keep = [];
    raw.slice().sort(function (a, b) { return quality(b) - quality(a); }).forEach(function (t) { if (!keep.some(function (k) { return overlap(k, t) > 0.45; })) keep.push(t); });
    var gen = generalTable(raw), seen = {};
    d.general = gen.rows; if (gen.rows.length < 5) d.warnings.push({ k: 'noGeneral' });
    var all = raw.map(function (t) { return clean(t.s); }).join('\n');
    if (nm.nos.length && !nm.nos.some(function (n) { return all.toUpperCase().indexOf(n) >= 0; })) d.warnings.push({ k: 'partDiffers' });
    if (!nm.nos.length) { var pn = /\b([A-Z][A-Z0-9]{2}\.\d{6,7}\.[0-9A-Z]{4,6})\b/.exec(all.toUpperCase()); if (pn) d.products = [{ name: nm.name, nos: [pn[1]] }]; else d.warnings.push({ k: 'noPart' }); }
    var rv = keep.filter(function (t) { return /^[A-Z]\d\.\d$/.test(clean(t.s)); }).sort(function (a, b) { return b.x + b.y - a.x - a.y; })[0];
    if (rv) d.rev = clean(rv.s); else d.warnings.push({ k: 'noRev' });
    function tolOf(n) { var r = gen.rows.filter(function (x) { return n >= x.lo && n < x.hi; })[0]; return r ? r.tol : null; }
    function push(it, t) {
      it.flags = it.flags || []; it.flags.push('no-class', 'no-method');
      if (t.score < 0.9) it.flags.push('ocr-low');
      it.x = t.x; it.y = t.y; it.page = '1'; it.cls = ''; it.method = ''; it.samp = ''; it.applies = [nm.name || ''];
      var key = it.kind + '|' + it.name + '|' + it.spec; if (seen[key] && it.kind === 'qual') return; seen[key] = 1;
      d.items.push(it);
    }
    keep.sort(function (a, b) { return Math.round(a.y / 60) - Math.round(b.y / 60) || a.x - b.x; }).forEach(function (t) {
      var s = clean(t.s), cx = t.x + t.w / 2, cy = t.y + t.h / 2, m;
      if (gen.box && cx > gen.box.l - 30 && cx < gen.box.r + 30 && cy > gen.box.t - 60 && cy < gen.box.b + 60) return;
      if (/20\d\d\s*[.\-/ ]\s*\d\d/.test(s) || (nm.nos.some(function (n) { return s.toUpperCase().indexOf(n.slice(0, 8)) >= 0; }))) return;
      if (/^\d{1,2}$/.test(s) || /^1:1$|SCALE/i.test(s) || /^[A-Z]\d\.\d$/.test(s)) return;
      // numbered remark
      if ((m = /^(\d{1,2})[.、]\s*([^\d\s].*)$/.exec(s)) && /[㐀-鿿]/.test(m[2])) {
        if (/[:]\s*[-—]*\s*$/.test(m[2])) return;
        return push({ no: '', group: '技術要求', name: m[2], spec: m[2], kind: 'qual', unit: '' }, t);
      }
      if ((m = /^(\d+(?:\.\d+)?)\s*(k?g)$/i.exec(s))) return push({ no: '', group: '重量', name: '重量', spec: s, kind: 'quant', nominal: +m[1], usl: null, lsl: null, unit: m[2].toLowerCase(), flags: ['no-tolerance'] }, t);
      if (/\bM\d+(\.\d+)?.*攻牙|攻牙/.test(s)) return push({ no: ball(s), group: '尺寸', name: s.replace(/[*①-⑳]/g, '').trim(), spec: s, kind: 'qual', unit: '', flags: /\*/.test(s) ? ['key'] : [] }, t);
      if (/[㐀-鿿]{4,}/.test(s) && !/±/.test(s)) { d.notes.push({ page: '1', s: s }); return; }
      var key = /\*/.test(s), b = ball(s), flags = key ? ['key'] : [];
      var x = s.replace(/[*①-⑳㉑-㊿@?]/g, ' ').replace(/^\s*[(]?(?=\d)/, '').trim(), times = 0, pre = '';
      if ((m = /^(\d{1,2})\s*-\s*(?=[0\dCRΦØ])/i.exec(x)) && +m[1] > 1) { times = +m[1]; x = x.slice(m[0].length); }
      if (/^[ΦØφ]/.test(x)) { pre = 'Ø'; x = x.slice(1); } else if (/^0\d/.test(x)) { pre = 'Ø'; x = x.slice(1); flags.push('dia-guess'); }   // the Ø sign reads as a zero
      else if ((m = /^([CR])(?=\d)/i.exec(x))) { pre = m[1].toUpperCase(); x = x.slice(1); }
      if ((m = /^(\d+(?:\.\s*\d+)?)\s*(°?)\s*([±+])\s*(\d*\.?\s*\d+)\s*(°?)/.exec(x))) {
        var n = +m[1].replace(/\s/g, ''), tol = +m[4].replace(/\s/g, ''), tail = x.slice(m[0].length);
        if (m[3] === '+') flags.push('pm-guess');
        if (TOLS.indexOf(tol) < 0 || tol > Math.max(n, 1)) flags.push('ocr-check');
        if (/\d/.test(tail.replace(/\(.*?\)/g, '').replace(/X\s*\d/i, ''))) flags.push('ocr-check');
        if (!/\./.test(m[4]) && tol === 0) { d.notes.push({ page: '1', s: s, unread: true }); return; }
        var xn = /\(?\s*X\s*(\d)/i.exec(tail); if (xn) times = +xn[1];
        return push({ no: b, group: '尺寸', name: nameOf(m[2] || m[5], pre, times), spec: pre + n + (m[2] || '') + '±' + tol + (m[5] || ''), kind: 'quant', nominal: n, usl: r6(n + tol), lsl: r6(n - tol), unit: m[2] || m[5] ? '°' : 'mm', flags: flags }, t);
      }
      if ((m = /^(\d+\.\d+)\s*(mm|°)?(\s*\(.*\))?$/.exec(x)) || (pre && (m = /^(\d+(?:\.\d+)?)()(\s*\(.*\))?$/.exec(x)))) {
        var v = +m[1], g = m[2] === '°' ? null : tolOf(v);
        if (v <= 0.2 && !pre) { d.notes.push({ page: '1', s: s, unread: true }); return; }   // a loose tolerance or a geometric frame
        if ((m[1].split('.')[1] || '').length > 2) flags.push('ocr-check');
        if (key) flags.push('key-no-tol');
        flags.push('general-tol'); if (g == null) flags.push('no-tolerance');
        return push({ no: b, group: '尺寸', name: nameOf(m[2] === '°' ? '°' : '', pre, times) + (m[3] ? ' ' + m[3].trim() : ''), spec: pre + m[1] + (m[2] || ''), kind: 'quant', nominal: v, usl: g == null ? null : r6(v + g), lsl: g == null ? null : r6(v - g), unit: m[2] === '°' ? '°' : 'mm', flags: flags }, t);
      }
      if (/\d/.test(s) && /[±+*.]/.test(s)) d.notes.push({ page: '1', s: s, unread: true });
    });
    return d;
  }
  function ball(s) { var m = /[①-⑳㉑-㊿]/.exec(s); return m ? m[0] : ''; }
  function nameOf(ang, pre, times) { return (ang ? '角度' : pre === 'Ø' ? '孔徑／外徑' : pre === 'C' ? 'C角' : pre === 'R' ? 'R角' : '尺寸') + (times ? ' (' + times + '處)' : ''); }

  var api = { parse: parse, fromName: fromName, clean: clean };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.QcDrawing = api;
})(typeof window !== 'undefined' ? window : this);
