/* Read an inspection specification (SIP) PDF that has a text layer.
 *
 *   readPage(pdfjs, page)  -> { w, h, rotation, texts, v, hl, d }   text positions + ruling lines, always upright
 *   parse(pages, file)     -> { docNo, rev, model, products, items, notes, sampling, unread, ... }
 *   fill(page, box, texts, ink)   adds what text recognition read in a box of "unread"; then parse() again
 *
 * Cells come from the ruling lines of the PDF, so merged cells (one ▲ for a whole block) work.
 * One cell can hold several specs ("上推/下推：1.2~2.8kgf"): parseSpec() splits them.
 * Nothing is guessed silently: whatever the page does not say gets a flag for the review screen.
 */
(function (root) {
  'use strict';
  var STD = root.QcStandard || (typeof require !== 'undefined' ? require('./standard.js') : null);

  /* ---------- page -> texts + lines ---------- */
  function mul(a, b) { return [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]]; }
  /* Some files are printed sideways without saying so (/Rotate is missing): turn the page until its text reads left to right. */
  function readPage(P, page) {
    return readAs(P, page, page.rotate || 0).then(function (pg) {
      var n = [0, 0, 0, 0], all = 0; pg.texts.forEach(function (t) { n[t.dir] += t.s.length; all += t.s.length; });
      var k = n.indexOf(Math.max.apply(null, n));
      return k && all > 60 && n[k] > all * 0.8 ? readAs(P, page, ((page.rotate || 0) + 360 - k * 90) % 360) : pg;
    });
  }
  function readAs(P, page, rotation) {
    var vp = page.getViewport({ scale: 2, rotation: rotation });
    return Promise.all([page.getTextContent(), page.getOperatorList()]).then(function (res) {
      var texts = res[0].items.filter(function (x) { return x.str && x.str.trim(); }).map(function (x) {
        var m = mul(vp.transform, x.transform), size = Math.hypot(m[2], m[3]), rot = Math.abs(m[1]) > Math.abs(m[0]);
        var w = x.width * 2;
        return { s: x.str.trim(), x: m[4], y: m[5], w: w, size: size, rot: rot, dir: rot ? (m[1] > 0 ? 1 : 3) : m[0] < 0 ? 2 : 0, cx: m[4] + (rot ? -size * 0.35 : w / 2), cy: m[5] - (rot ? w / 2 : size * 0.35) };
      }).filter(function (x) { return x.w > 0.5; });
      var O = P.OPS, ctm = vp.transform, st = [], V = [], H = [], D = [], ops = res[1];
      function seg(x0, y0, x1, y1) {
        var a = [ctm[0] * x0 + ctm[2] * y0 + ctm[4], ctm[1] * x0 + ctm[3] * y0 + ctm[5]], b = [ctm[0] * x1 + ctm[2] * y1 + ctm[4], ctm[1] * x1 + ctm[3] * y1 + ctm[5]];
        var dx = Math.abs(a[0] - b[0]), dy = Math.abs(a[1] - b[1]);
        if (dx < 0.8 && dy > 5) V.push([a[0], Math.min(a[1], b[1]), Math.max(a[1], b[1])]);
        else if (dy < 0.8 && dx > 5) H.push([a[1], Math.min(a[0], b[0]), Math.max(a[0], b[0])]);
        else if (dx > 14 && dy > 8) D.push([Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]);
      }
      ops.fnArray.forEach(function (f, i) {
        var a = ops.argsArray[i];
        if (f === O.save) st.push(ctm);
        else if (f === O.restore) ctm = st.pop() || ctm;
        else if (f === O.transform) ctm = mul(ctm, a);
        else if (f === O.constructPath) {
          var nx = ops.fnArray[i + 1]; if (nx === O.clip || nx === O.eoClip || nx === O.endPath) return;
          var c = a[1], k = 0, x = 0, y = 0, sx = 0, sy = 0;
          a[0].forEach(function (op) {
            if (op === O.moveTo) { x = sx = c[k++]; y = sy = c[k++]; }
            else if (op === O.lineTo) { var nX = c[k++], nY = c[k++]; seg(x, y, nX, nY); x = nX; y = nY; }
            else if (op === O.curveTo) { k += 4; x = c[k++]; y = c[k++]; }
            else if (op === O.curveTo2 || op === O.curveTo3) { k += 2; x = c[k++]; y = c[k++]; }
            else if (op === O.closePath) { seg(x, y, sx, sy); x = sx; y = sy; }
            else if (op === O.rectangle) { var rx = c[k++], ry = c[k++], rw = c[k++], rh = c[k++]; seg(rx, ry, rx + rw, ry); seg(rx, ry + rh, rx + rw, ry + rh); seg(rx, ry, rx, ry + rh); seg(rx + rw, ry, rx + rw, ry + rh); }
          });
        }
      });
      return { w: vp.width, h: vp.height, rotation: rotation, texts: texts, v: join(V), hl: join(H), d: D };
    });
  }
  /* Collinear pieces that touch become one line. */
  function join(L) {
    L.sort(function (a, b) { return Math.round(a[0]) - Math.round(b[0]) || a[1] - b[1]; });
    var out = [];
    L.forEach(function (l) { var p = out[out.length - 1]; if (p && Math.abs(p[0] - l[0]) < 1.5 && l[1] <= p[2] + 3) { p[2] = Math.max(p[2], l[2]); } else out.push(l.slice()); });
    return out.filter(function (l) { return l[2] - l[1] > 14; });
  }

  /* ---------- cells ---------- */
  function cellAt(pg, x, y) {
    var c = { l: 0, r: pg.w, t: 0, b: pg.h };
    pg.v.forEach(function (l) { if (l[1] <= y + 1 && l[2] >= y - 1) { if (l[0] < x && l[0] > c.l) c.l = l[0]; if (l[0] > x && l[0] < c.r) c.r = l[0]; } });
    pg.hl.forEach(function (l) { if (l[1] <= x + 1 && l[2] >= x - 1) { if (l[0] < y && l[0] > c.t) c.t = l[0]; if (l[0] > y && l[0] < c.b) c.b = l[0]; } });
    return c;
  }
  function inCell(pg, c) { return pg.texts.filter(function (t) { return t.cx > c.l && t.cx < c.r && t.cy > c.t - 1 && t.cy < c.b + 1; }); }
  function linesOf(list) {
    var rows = [];
    list.slice().sort(function (a, b) { return a.y - b.y || a.x - b.x; }).forEach(function (t) {
      var p = rows[rows.length - 1];
      if (p && Math.abs(p.y - t.y) < Math.max(4, t.size * 0.45)) p.t.push(t); else rows.push({ y: t.y, t: [t] });
    });
    return rows.map(function (r) {
      r.t.sort(function (a, b) { return a.x - b.x; });
      return { y: r.y, x: r.t[0].x, t: r.t, s: r.t.map(function (t, i) { var p = r.t[i - 1]; return (p && t.x - p.x - p.w > t.size * 1.2 ? ' ' : '') + t.s; }).join('') };
    });
  }
  /* Text next to the pictures: callouts stand side by side and run over several lines. */
  var RULE = /不可|不能|不得|不允[許许]|必[須须]|需|[無无](破|刻|晃|毛|[髒脏])|正[確确]|清晰|[≤≥]|[貼贴]附位置|\d\s*[±]\s*\d|[為为]\s*0|全[檢检]|出[貨货]|使用|判定|以\S{1,6}[測测][試试]|[規规]格\s*[:：]\s*\S/;
  /* A balloon number of the drawing standing alone: it is no sentence of its own, and it does not belong to the line below it. */
  var BALL = /^([①-⑳㉑-㊿]|\d{1,2})$/;
  function blocksOf(list) {
    var out = [];
    linesOf(list).forEach(function (l) {
      var seg = null, segs = [];
      l.t.forEach(function (t) { if (seg && t.x - seg.r < t.size * 1.2) { seg.s += t.s; seg.r = t.x + t.w; } else segs.push(seg = { s: t.s, x: t.x, r: t.x + t.w, y: l.y, size: t.size }); if (t.drawn && t.s.replace(/\s/g, '').length >= 2) seg.drawn = true; });   // drawn: a piece of it was a drawing read by recognition
      segs.forEach(function (g) {
        if (BALL.test(g.s.trim())) return;
        var up = out.filter(function (b) { return g.y > b.y && g.y - b.y < g.size * 2.1 && Math.abs(b.size - g.size) < 3 && Math.min(b.r, g.r) - Math.max(b.x, g.x) > Math.min(b.r - b.x, g.r - g.x) * 0.5; })[0];
        // a new sentence starts with its own number, a label, or after one that is already complete
        if (up && !/^\d{1,2}[.、]|^.{1,8}[：:]/.test(g.s) && !/[。；;：:]$/.test(up.s) && !(/不可|不能|不得/.test(up.last) && /不可|不能|不得/.test(g.s) && !/[，,、]$/.test(up.s))) { up.s += ' / ' + g.s; up.last = g.s; up.y = g.y; if (g.drawn) up.drawn = true; up.x = Math.min(up.x, g.x); up.r = Math.max(up.r, g.r); }
        else { g.last = g.s; out.push(g); }
      });
    });
    return out;
  }
  /* The lines of a cell. A line with a piece that was a drawing read by recognition is remembered: an item made of it says so. */
  function cellLines(pg, c) {
    var ls = linesOf(inCell(pg, c));
    if (pg.drawnIn) ls.forEach(function (l) {
      var parts = l.t.filter(function (t) { return t.drawn; }).map(function (t) { return t.s.replace(/\s/g, ''); });
      if (parts.length) pg.drawnIn.push({ s: l.s.replace(/\s/g, ''), parts: parts });
    });
    return ls;
  }
  function textIn(pg, c, sep) { return cellLines(pg, c).map(function (l) { return l.s; }).join(sep == null ? ' ' : sep).trim(); }
  /* CAD text puts blanks between the two characters of a label: "顏 色" */
  function tight(s) { return s.replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g, '$1').trim(); }
  function find(pg, re) { return pg.texts.filter(function (t) { return re.test(t.s.replace(/\s/g, '')); }); }

  /* Two readings of one sentence: the same digits and Latin letters, and at most one letter in eight different. */
  /* A "~" that recognition lost between the two numbers of a range ("1.22.8kgf", "+90°+92°"). It is put back where only
   * one place fits - both halves numbers with as many decimals, the second the larger - as "∼", which marks the guess. */
  function mend(s) {
    return String(s).replace(/(^|[^\w.])(\d+\.\d+\.\d+)(?![\d.])/g, function (all, pre, m) {
      var fits = [], i, a, b, num = /^\d+\.\d+$/;
      for (i = 3; i < m.length - 2; i++) {
        a = m.slice(0, i); b = m.slice(i);
        if (num.test(a) && num.test(b) && a.split('.')[1].length === b.split('.')[1].length && +a < +b) fits.push(a + '∼' + b);
      }
      return pre + (fits.length === 1 ? fits[0] : m);
    }).replace(/(\d°)\s*(?=[+\-]\d+(?:\.\d+)?°)/g, '$1∼');
  }
  /* The revision of a page. On a scan the label of the next cell can be read with it ("A1.0 頁碼"): the number alone stays. */
  function revOf(pg) {
    var s = valueRight(pg, /^版本$/), m = pg.scan && /^\s*[A-Za-z]{0,2}\d+(?:\.\d+)*/.exec(s || '');
    return m && /^[\s\u3400-\u9fff]*$/.test(s.slice(m[0].length)) ? m[0].trim() : s;
  }
  function alike(a, b) {
    var bare = function (x) { return x.replace(/[\s，,。.；;：:、！!？?（）()\-]/g, ''); }, hard = function (x) { return (x.match(/[0-9A-Za-z]/g) || []).join('').toUpperCase(); };
    a = bare(a); b = bare(b);
    if (a.length < 6 || Math.abs(a.length - b.length) > 2 || hard(a) !== hard(b)) return a === b;
    var row = [], i, j; for (j = 0; j <= b.length; j++) row[j] = j;
    for (i = 1; i <= a.length; i++) { var prev = row[0]; row[0] = i; for (j = 1; j <= b.length; j++) { var t = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; } }
    return row[b.length] <= Math.max(1, Math.floor(Math.max(a.length, b.length) / 8));
  }
  /* The same sentence in traditional and simplified characters is one item. */
  var TRAD = '渍漬许許观觀颜顏匀勻铁鐵锈鏽标標准準验驗检檢参參环環静靜测測动動时時异異现現机機装裝实實际際认認组組确確', SIMP = {};
  for (var ti = 0; ti < TRAD.length; ti += 2) SIMP[TRAD[ti + 1]] = TRAD[ti];
  function simp(s) { return s.replace(/[\u3400-\u9fff]/g, function (c) { return SIMP[c] || c; }); }

  /* ---------- one spec text -> one or more items ---------- */
  var N = '[-+]?\\d+(?:\\.\\d+)?', U = '(mm+|kgf|kg|g|°|度|N)?';
  var SPEC = new RegExp([
    '(?<![A-Za-z\\d.])(?:(\\d+)\\*)?(' + N + ')\\s*' + U + '\\s*±\\s*(\\d+(?:\\.\\d+)?)\\s*(%|' + U.slice(1, -2) + ')?',                // 1 mult 2 nom 3 u 4 tol 5 u|%
    '(?<![A-Za-z\\d.])(' + N + ')\\s*\\+\\s*(\\d+(?:\\.\\d+)?)\\s*/\\s*-\\s*(\\d+(?:\\.\\d+)?)\\s*' + U,                              // 6 nom 7 + 8 - 9 u
    '(?<![A-Za-z\\d.])(' + N + ')\\s*(?:mm|kgf|°)?\\s*[~-]\\s*(' + N + ')\\s*' + U,                                                  // 10 lo 11 hi 12 u
    '([≤≦<≥≧>])\\s*(' + N + ')\\s*' + U                                                                                           // 13 op 14 val 15 u
  ].join('|'), 'gi');
  function norm(s) {
    return String(s || '').replace(/[：]/g, ':').replace(/[；]/g, ';').replace(/[，]/g, ',').replace(/[～〜∼]/g, '~').replace(/[＜]/g, '<').replace(/[＞]/g, '>')
      .replace(/[－–—−]/g, '-').replace(/[（]/g, '(').replace(/[）]/g, ')').replace(/[＋]/g, '+').replace(/\+\s*\/\s*-/g, '±').replace(/[％]/g, '%').replace(/\+\s*~/g, '~').replace(/\s+/g, ' ').trim();
  }
  function unit(u) { u = String(u || '').toLowerCase(); return /^m+$/.test(u) ? 'mm' : u === '度' ? '°' : u === 'n' ? 'N' : u; }
  function r6(x) { return Math.round(x * 1e6) / 1e6; }
  function label(s) { return s.replace(/^.*?:\s*(?=[△ΔE]*CMC)/i, '').replace(/^[\s,;:.、]+|[\s,;:、]+$/g, '').replace(/^\(([^()]*)\)$/, '$1').replace(/规格/g, '規格').replace(/^(正面|反面|單體|单体)規格$/, '$1').trim(); }
  function parseSpec(raw) {
    var s = norm(raw), out = [], pre = '', m, last = 0, hit = false;
    var single = /^(单体规格|單體規格)\s*:\s*/.exec(s); if (single) { s = s.slice(single[0].length); }
    SPEC.lastIndex = 0;
    while ((m = SPEC.exec(s))) {
      var it = { label: label(s.slice(last, m.index)), kind: 'quant', nominal: null, usl: null, lsl: null, unit: '', flags: [] };
      if (m[2] != null) {
        var n = +m[2], tol = +m[4]; if (m[5] === '%') tol = r6(Math.abs(n) * tol / 100);
        it.nominal = n; it.usl = r6(n + tol); it.lsl = r6(n - tol); it.unit = unit(m[5] === '%' ? m[3] : m[5] || m[3]);
        if (m[1]) it.times = +m[1];
      } else if (m[6] != null) { it.nominal = +m[6]; it.usl = r6(+m[6] + +m[7]); it.lsl = r6(+m[6] - +m[8]); it.unit = unit(m[9]); }
      else if (m[10] != null) { var a = +m[10], b = +m[11]; it.lsl = Math.min(a, b); it.usl = Math.max(a, b); it.unit = unit(m[12]); }
      else { var v = +m[14]; if (/[≤≦<]/.test(m[13])) { it.usl = v; it.lsl = v >= 0 ? 0 : null; } else it.lsl = v; it.unit = unit(m[15]); }
      // "左/右高低差：+90°~+92°/-90°~-92°": the second pair of limits belongs to the second name
      var prev = out[out.length - 1], sides = prev && /^\/?$/.test(it.label) && s.slice(last, m.index).trim() === '/' && /^(.*?)([\u3400-\u9fff])\/([\u3400-\u9fff])([\u3400-\u9fff]+)$/.exec(prev.label);
      if (sides) { var what = sides[4].replace(/規格$/, ''); prev.label = sides[1] + sides[2] + what; it.label = sides[1] + sides[3] + what; }
      last = SPEC.lastIndex; hit = true;
      var tail = /^\s*(\([^()]*\))/.exec(s.slice(last)); if (tail) { it.where = label(tail[1]); last += tail[0].length; SPEC.lastIndex = last; }
      var st = /^\s*([A-Z])\s*[狀状][態态]?/.exec(s.slice(last)); if (st) { it.label = st[1] + '狀態'; last += st[0].length; SPEC.lastIndex = last; }
      // "上推/下推：1.2~2.8" is two readings with the same limits
      var lb = it.label.split(/[:]/).pop(), two = /^(.{0,2}?)([\u3400-\u9fff]{1,2})\/([\u3400-\u9fff]{1,2})$/.exec(lb), names = [it.label];
      if (two) { var end = two[3].slice(-1); names = [two[2].length < two[3].length ? two[2] + end : two[2], two[3]]; }
      names.forEach(function (x) { var c = Object.assign({}, it, { label: x, flags: it.flags.slice() }); out.push(c); });
    }
    if (!hit) {
      m = new RegExp('^(?:(.*?):)?\\s*(' + N + ')\\s*(mm+|kgf|kg|g|°)$', 'i').exec(s);
      out.push({ label: '', kind: 'qual', text: String(raw).replace(/\s+/g, ' ').trim(), flags: m ? ['no-tolerance'] : [], value: m ? +m[2] : undefined, unit: m ? unit(m[3]) : '' });
    } else {
      var rest = label(s.slice(last)); if (rest && /[\u3400-\u9fff]/.test(rest)) out.push({ label: '', kind: 'qual', text: rest, flags: [], unit: '' });
    }
    if (single) out.forEach(function (o) { o.single = true; });
    return out;
  }

  /* ---------- parse ---------- */
  var PROC_OF = [['IQC', /進料|进料/], ['FAI', /首件/], ['IPQC', /首件|製程|制程|巡檢|巡检/], ['FQC', /成品|入庫|入库/], ['OQC', /出貨|出货/]];
  function isSip(pages) {
    return pages.some(function (pg) { return find(pg, /檢驗標準|检验标准|檢驗內容|检验内容/).length && find(pg, /檢驗規範|检验规范|檢驗標準書|检验标准书/).length; });
  }
  function valueRight(pg, re) {
    // labels are often spread over the cell: "料" "號"
    var seen = null;
    function look(re) { pg.texts.some(function (t) {
      if (t.cy > pg.h * 0.14) return false;
      var c = cellAt(pg, t.cx, t.cy), s = textIn(pg, c, '').replace(/\s/g, '');
      if (!re.test(s)) return false;
      seen = cellAt(pg, c.r + 4, t.cy); return true;
    }); }
    look(re); if (!seen) look(new RegExp(re.source.replace(/^\^/, '')));   // a missing line joins the label with the cell before it
    return seen ? textIn(pg, seen, '\n') : '';
  }
  function products(s, whole) {
    var out = [];
    s.split(/\n/).forEach(function (l) {
      l = l.trim(); if (!l) return;
      // the colon can be missing: its glyph is not always in the font of the PDF
      // "171209003120 (Column)/171212002690(Base)": each number with its own name behind it
      var each = l.split(/[\/、,，]/).map(function (x) { return /^\s*([A-Z0-9][A-Z0-9-]{5,})\s*[(（]\s*([A-Za-z][A-Za-z ]*)\s*[)）]\s*$/.exec(x); });
      if (each.length && each.every(Boolean)) { each.forEach(function (e) { out.push({ name: e[2].trim(), nos: [e[1]] }); }); return; }
      var m = /^([A-Z][a-z]+(?: [A-Z][a-z]+)*)[^A-Za-z0-9]*\s*([A-Z0-9].*)$/.exec(l) || /^([^\d:：]+)[:：]\s*(.+)$/.exec(l), nos = (m ? m[2] : l).split(/[\/、,，\s]+/).filter(function (x) { return /\d/.test(x) && x.length >= 4; });
      if (nos.length) out.push({ name: m ? m[1].trim() : whole || '', nos: nos });
    });
    return out;
  }
  function column(pg, t) { var c = cellAt(pg, t.cx, t.cy); return { l: c.l, r: c.r, t: c.t, b: c.b, x: (c.l + c.r) / 2 }; }
  /* The cells below a heading. A line written across this column and the next one (up to maxR) is still a line of the table. */
  function rowsOf(pg, col, maxR) {
    var out = [], y = col.b;
    for (var g = 0; g < 200 && y < pg.h - 4; g++) {
      var c = cellAt(pg, col.x, y + 3);
      if (Math.abs(c.l - col.l) > 4 || (Math.abs(c.r - col.r) > 4 && !(maxR && c.r > col.r && c.r <= maxR + 4)) || c.b <= y + 1) break;
      if (c.b - c.t > 7) out.push(c);
      y = c.b;
    }
    return out;
  }
  function parse(pages, file) {
    var d = { type: 'SIP', file: file || '', docNo: '', rev: '', model: '', name: '', products: [], items: [], notes: [], warnings: [], sampling: null, processes: [], unread: [], figs: [] };
    var seen = {}, title = '', pageNos = {}, groups = {}, later = [], noBalls = [], noPart = {};
    pages.forEach(function (pg, pi) {
      pg.texts.forEach(function (t) { if (pg.scan || t.drawn) t.s = mend(t.s); }); pg.drawnIn = [];
      // the headings of the gap list with their unit: "GAP(mm)"
      pg.texts.forEach(function (t) { var h = /^(GAP|STEP)\s*[(（]\s*mm\s*[)）]?$/.exec(t.s.trim()); if (h) t.s = h[1]; });
      var ttl = (find(pg, /檢驗規範|检验规范|檢驗標準書|检验标准书/)[0] || {}).s || '';
      title += ' ' + ttl;
      if (!d.docNo) d.docNo = valueRight(pg, /^文件[編编][號号]$/);
      if (!d.rev) d.rev = revOf(pg);
      if (!d.model) d.model = valueRight(pg, /^[機机][種种]$/);
      if (!d.name) d.name = valueRight(pg, /^(品名|名[稱称])$/);
      var rev = revOf(pg); if (rev && rev !== d.rev) d.warnings.push({ k: 'revDiffers', page: pi + 1, v: rev });
      var no = valueRight(pg, /^[頁页][碼码]$/).replace(/\s/g, '') || String(pi + 1); pageNos[pi] = no;
      var prods = products(valueRight(pg, /^料[號号]$/), valueRight(pg, /^(品名|名[稱称])$/));
      var partRead = prods.length > 0; noPart[pi] = !partRead;
      // a part number written as a drawing was read by recognition: a letter of it can be wrong
      var wasDrawn = function (s) { s = String(s).replace(/\s/g, ''); return s.length >= 4 && pg.texts.some(function (t) { return t.drawn && t.s.replace(/\s/g, '').indexOf(s) >= 0; }); };
      if (prods.some(function (p) { return p.nos.some(wasDrawn); }) && !d.warnings.some(function (x) { return x.k === 'partDrawn'; })) d.warnings.push({ k: 'partDrawn', page: no });
      if (!prods.length && d.products.length) { prods = d.products.slice(); d.warnings.push({ k: 'partUnread', page: no }); }
      prods.forEach(function (p) { var o = d.products.filter(function (x) { return x.nos.some(function (n) { return p.nos.indexOf(n) >= 0; }); })[0]; if (!o) d.products.push(p); });
      var forNames = prods.map(function (p) { return (d.products.filter(function (x) { return x.nos.some(function (n) { return p.nos.indexOf(n) >= 0; }); })[0] || p).name; });
      var used = [], first = d.items.length;
      // the item is made of that line (or the line of it), and holds the drawn piece itself
      function wasDrawnIn(s) { s = String(s || '').replace(/\s/g, ''); return pg.drawnIn.some(function (r) { return (s.indexOf(r.s) >= 0 || (s.length >= 4 && r.s.indexOf(s) >= 0)) && r.parts.some(function (x) { return s.indexOf(x) >= 0; }); }); }
      function add(o) {
        var gk = simp(o.group || ''); groups[gk] = groups[gk] || o.group;   // one heading, however the page writes it
        var it = { no: o.no, page: no, pi: pi, xy: o.xy || null, group: groups[gk], name: o.name, spec: o.spec, unit: o.p.unit || '', cls: o.cls, method: o.method, kind: o.p.kind, samp: o.samp || '', flags: o.p.flags.concat(o.flags || []), applies: o.applies };
        if (it.kind === 'quant') { it.nominal = o.p.nominal; it.usl = o.p.usl; it.lsl = o.p.lsl; if (!it.unit) it.flags.push('no-unit'); }
        if (!it.cls) it.flags.push('no-class');
        if (!it.method) it.flags.push('no-method');
        if (pg.scan) it.flags.push('scan-read');   // read from a picture: a person compares it with the paper
        else if (wasDrawnIn(it.spec) || wasDrawnIn(it.name)) it.flags.push('drawn-text');   // part of it was a drawing in the file
        // a lost ~ leaves "1.22.8" or "-90°-92°": numbers that cannot be trusted
        if (pg.scan && (/\d\.\d+\.\d/.test(it.spec) || /\d°?\s*-\s*\d/.test(it.spec) || /\d°\s*[+\-]?\d/.test(it.spec) || /∼/.test(it.spec)) && it.flags.indexOf('ocr-check') < 0) it.flags.push('ocr-check');
        var key = [it.no || '', it.group, it.name, it.spec, it.usl, it.lsl, it.applies.join()].join('|').replace(/\s/g, ''); key = simp(key);
        // two lines of one page with the same dimension are two places to measure
        if (seen[key] != null && (seen[key] !== pi || it.kind !== 'quant')) return; if (seen[key] == null) seen[key] = pi;   // the appearance block repeats on every page
        // on a scan the repeat is not read letter for letter the same: a sentence of another page that differs by a letter or two is that sentence
        // (only where the page's part number was read: a page for another part says the same things, and they are its own)
        if (pg.scan && partRead && !it.no && it.kind === 'qual' && d.items.some(function (o) { return o.pi !== pi && !noPart[o.pi] && !o.no && o.kind === 'qual' && o.applies.join() === it.applies.join() && simp(o.group) === simp(it.group) && alike(simp(o.name + o.spec), simp(it.name + it.spec)); })) return;
        d.items.push(it);
      }
      var sampText = textIn(pg, { l: 0, r: pg.w, t: pg.h * 0.7, b: pg.h }, ' '), sm = /(Z1\.4|GB\/?T ?2828(?:\.1)?|MIL-STD-105)(?:\s*[A-Z](?=\s))?\s*(S-[1-4]|III|II|I)?/.exec(sampText);
      if (!d.sampling && sm) {
        var aql = function (c) { var m = new RegExp(c + '\\s*[:=]?\\s*(\\d+(?:\\.\\d+)?)').exec(sampText); return m ? +m[1] : null; };
        d.sampling = { plan: sm[1], level: sm[2] || '', MA: aql('MA'), MI: aql('MI'), CR: aql('CR') };
      }

      /* table A: 類別 | 檢驗項目 | 檢驗標準 | 方法/工具 | 抽樣數 | MA | MI */
      var hd = find(pg, /^(檢驗標準|检验标准)$/)[0];
      var gapRows = gapTable(pg), mm = find(pg, /^[單单]位$/).length > 0 && find(pg, /^mm$/).length > 0;
      if (hd) {
        var cs = column(pg, hd), y = hd.cy, item = column(pg, find(pg, /^(檢驗項目|检验项目)$/)[0] || hd); leftBorder(pg, item);
        var cat = cellAt(pg, item.l - 4, y);
        var met = cellAt(pg, cs.r + 4, y), smp = find(pg, /^抽[樣样檢检][數数]$/)[0], sC = smp ? column(pg, smp) : null;
        var clsCols = ['CR', 'MA', 'MI'].map(function (k) { var t = pg.texts.filter(function (x) { return x.s === k && x.x > cs.r && x.cy > cs.t - 30 && x.cy < cs.b; })[0]; return t ? { k: k, x: t.cx } : null; }).filter(Boolean);
        used.push({ l: cat.l, r: pg.w, t: 0, b: pg.h });
        var prevName = '', grpPrev = '', lastBall = '';
        rowsOf(pg, cs, met.r).forEach(function (c) {
          var txt = textIn(pg, c), my = (c.t + c.b) / 2;
          var parts = [], x = item.l + 3;
          while (x < item.r - 2) { var ic = cellAt(pg, x, my); parts.push({ s: tight(textIn(pg, ic, '')), c: ic }); if (ic.r <= x) break; x = ic.r + 3; }
          var ball = '', names = [], guessed = false;
          parts.forEach(function (p) { var s = p.s; if (/^([①-⑳㉑-㊿]|\d{1,2})$/.test(s)) ball = circled(s); else if (s) names.push(s); });
          if (!txt) { prevName = names.join(' ') || prevName; return; }
          // a number drawn as a picture: the cell has ink but no text, so it is the one after the last number
          if (ball) lastBall = ball;
          else if (lastBall && parts.length > 1 && !parts[0].s && parts[0].c.r - parts[0].c.l < 60) {
            if (inked(pg, parts[0].c)) { ball = lastBall = circled(String(lastBall.charCodeAt(0) - 0x245f + 1)); guessed = true; }
            else if (!pg.looked) d.unread.push({ page: pi, box: parts[0].c, kind: 'no' });
          }
          if (!names.length) names = [prevName]; prevName = names.join(' ');
          var grp = tight(textIn(pg, cellAt(pg, (cat.l + item.l) / 2, my), '')) || grpPrev; grpPrev = grp;
          var mc = cellAt(pg, (met.l + met.r) / 2, my), method = mc.l < met.l - 4 ? '' : tight(textIn(pg, mc, '')), samp = '';
          if (sC) { var sc = cellAt(pg, sC.x, my); samp = textIn(pg, sc, ' '); if (/^(參\s*照|参\s*照|抽樣計畫|抽样计划)$/.test(samp) || (!samp && /外[觀观]/.test(grp))) samp = '參照抽樣計畫'; }
          var cls = ''; clsCols.forEach(function (k) { var cc = cellAt(pg, k.x, my); if (inCell(pg, cc).some(function (t) { return /[▲△●✓√]/.test(t.s); })) cls = cls || k.k; });
          var base = { no: ball, group: grp, cls: cls, method: method, samp: samp, mm: mm, flags: guessed ? ['no-guess'] : [] };
          if (!gapRows.length && !pg.looked && /GAP.*STEP|附表/i.test(names.join('') + txt)) { var gb = gapBox(pg, cat.l); if (gb) d.unread.push({ page: pi, box: gb, kind: 'gap' }); }
          if (gapRows.length && /GAP.*STEP|附表/i.test(names.join('') + txt)) {
            gapRows.forEach(function (g) { add(Object.assign({}, base, { no: (ball || '') + g.no, name: g.name, spec: g.spec, p: g.p, applies: forNames, xy: g.xy })); });
            return;
          }
          emit(txt.replace(/\s+(?=反面)/g, ';'), names.join(' '), base, forNames, add, d.products);
        });
      }
      /* below the table: 實配 | 組裝檢測 | 實際組裝3PCS檢測確認 | ▲ */
      if (hd) find(pg, /^[組组][裝装][檢检][測测]$/).forEach(function (t) {
        var c = cellAt(pg, t.cx, t.cy), sc = cellAt(pg, c.r + 4, t.cy), tx = tight(textIn(pg, sc, '')), gc = tight(textIn(pg, cellAt(pg, c.l - 4, t.cy), '')), k = '';
        clsCols.forEach(function (x) { if (inCell(pg, cellAt(pg, x.x, t.cy)).some(function (m) { return /[▲△●✓√]/.test(m.s); })) k = k || x.k; });
        if (tx) add({ no: '', group: gc || t.s, name: tight(t.s) + ':' + tx, spec: tx, cls: k, method: '', samp: (/\d+\s*PCS/i.exec(tx) || [''])[0], applies: forNames, p: { kind: 'qual', flags: [] } });
      });
      /* table B (packing): 項目 | 檢驗內容 | 抽檢數 | 檢驗方式 */
      var hb = !hd && find(pg, /^(檢驗內容|检验内容)$/)[0];
      if (hb) {
        var cb = column(pg, hb), nm = cellAt(pg, cb.l - 4, hb.cy), qt = cellAt(pg, cb.r + 4, hb.cy), mt = cellAt(pg, qt.r + 4, hb.cy);
        used.push({ l: 0, r: pg.w, t: cb.t - 2, b: pg.h });
        rowsOf(pg, cb).forEach(function (c) {
          var my = (c.t + c.b) / 2, name = tight(textIn(pg, cellAt(pg, (nm.l + nm.r) / 2, my), '')); if (!name || !textIn(pg, c)) return;
          if (/版本/.test(name)) return;
          cellLines(pg, c).forEach(function (l) {
            add({ no: '', group: /包裝|包装|條碼|条码|標籤|标签/.test(name) ? '包裝檢驗' : name, name: name + ':' + l.s.replace(/^\d+[、.．]\s*/, ''), spec: l.s, cls: '', applies: forNames, p: { kind: 'qual', flags: [] },
              method: tight(textIn(pg, cellAt(pg, (mt.l + mt.r) / 2, l.y - 6), '')), samp: textIn(pg, cellAt(pg, (qt.l + qt.r) / 2, my), '') });
          });
        });
      }
      /* what is written next to the pictures: a requirement becomes an item (nothing in the SIP may be left out), the rest stays a note */
      if (gapRows.box) used.push(gapRows.box);
      (gapRows.notes || []).forEach(function (s) { d.notes.push({ page: no, s: s }); });
      blocksOf(pg.texts.filter(function (t) { return !t.rot && t.cy > pg.h * 0.13 && t.cy < pg.h * 0.97 && !used.some(function (u) { return t.cx > u.l && t.cx < u.r && t.cy > u.t && t.cy < u.b; }) && !(t.x > pg.w * 0.43 && t.x < pg.w * 0.53 && t.cy > pg.h * 0.78); }))
        .forEach(function (l) {
          var s = tight(l.s); if (!/[\u3400-\u9fff]{3,}|\d.*[±~]/.test(s)) return;
          if (RULE.test(s)) later.push({ page: no, pi: pi, s: s, applies: forNames, xy: [[(l.x + l.r) / 2, l.y - l.size / 2]], drawn: !!l.drawn }); else d.notes.push({ page: no, s: s });
        });
      /* a dimension written along the drawing (turned text): only its value is compared with the table */
      pg.texts.forEach(function (t) {
        if (!t.rot || t.cy < pg.h * 0.13 || t.cy > pg.h * 0.97 || used.some(function (u) { return t.cx > u.l && t.cx < u.r && t.cy > u.t && t.cy < u.b; })) return;
        if (/\d\s*±\s*\d|[≤≥]\s*\d/.test(norm(t.s))) later.push({ page: no, pi: pi, s: tight(t.s), applies: forNames, xy: [[t.cx, t.cy]], drawn: !!t.drawn });
      });
      /* The picture of the page. Every item of the page points to it; an item with a balloon number points to its balloon,
       * when the drawing carries the number as text. Then both sides are compared: the table is where the numbers come from,
       * so a balloon without a line of the table, or a line whose balloon is not found, is said. */
      var top = 0, foot = pg.h * 0.955;
      pg.hl.forEach(function (l) { if (l[2] - l[1] < pg.w * 0.4) return; if (l[0] < pg.h * 0.2 && l[0] > top) top = l[0]; if (l[0] > pg.h * 0.9 && l[0] < foot) foot = l[0]; });
      top = hd ? cs.t : top || pg.h * 0.13;
      var box = hd ? { l: 0, r: used[0].l, t: top, b: foot } : hb ? { l: 0, r: pg.w, t: top, b: used[0].t } : { l: 0, r: pg.w, t: top, b: foot };
      if (box.r - box.l > 80 && box.b - box.t > 80) {
        d.figs.push({ pi: pi, page: no, box: box });
        var balls = {}, any = false, nos = {};
        pg.texts.forEach(function (t) {
          var s = t.s.trim(), g = gapRows.box;
          if (!BALL.test(s) || t.cx < box.l || t.cx > box.r || t.cy < box.t || t.cy > box.b || (g && t.cx > g.l && t.cx < g.r && t.cy > g.t && t.cy < g.b)) return;
          if (pg.scan && !/^[①-⑳]$/.test(s)) return;   // read from a picture, a bare digit is a dimension as likely as a balloon
          (balls[circled(s)] = balls[circled(s)] || []).push([t.cx, t.cy]); any = true;
        });
        d.items.slice(first).forEach(function (i) {
          var m = /^[①-⑳]|^\d{1,2}/.exec(i.no || ''); if (!m) return;
          nos[m[0]] = 1; if (i.xy) return;
          if (balls[m[0]]) i.xy = balls[m[0]]; else if (any) i.flags.push('no-balloon');
        });
        var extra = Object.keys(balls).filter(function (k) { return !nos[k]; });
        if (Object.keys(nos).length) { if (!any) noBalls.push(no); else if (extra.length) d.warnings.push({ k: 'balloonNoRow', page: no + ' ' + extra.join(' ') }); }
      }
    });
    function bare(s) { return simp(norm(s)).replace(/^\d{1,2}[.、]/, '').replace(/[\s:：;；,，。.、()（）/]/g, '').toLowerCase(); }
    var has = d.items.map(function (i) { return bare(i.name) + '|' + bare(i.spec); });
    later.forEach(function (n) {
      var b = bare(n.s), v = /\d+(\.\d+)?±\d+(\.\d+)?|[≤≥]\d+(\.\d+)?/.exec(norm(n.s).replace(/\s/g, ''));
      // the same value in a line of the table ("21±0.1" is not "1±0.1")
      var inTable = v && d.items.some(function (i) { var sp = norm(i.spec).replace(/\s/g, ''), k = sp.indexOf(v[0]); for (; k >= 0; k = sp.indexOf(v[0], k + 1)) if (!/[\d.]/.test(sp.charAt(k - 1))) return true; return false; });
      // a bare dimension is the same when its value is; a sentence when the table has its words
      if (v && n.s.length < 20 ? inTable : has.some(function (h) { return h.indexOf(b) >= 0; })) return;
      has.push(b); n.s = n.s.replace(/^\d{1,2}[.、]\s*(?!\d)/, '');
      d.items.push({ no: '', page: n.page, pi: n.pi, xy: n.xy, group: '圖面註記', name: n.s, spec: n.s, unit: '', cls: '', method: '', kind: 'qual', samp: '', flags: ['no-class', 'no-method', 'from-picture'].concat(n.drawn ? ['drawn-text'] : [], /[≤≥±]$/.test(n.s) ? ['see-picture'] : [], v && !inTable ? ['fig-differs'] : [], pages[n.pi] && pages[n.pi].scan ? ['scan-read'] : []), applies: n.applies });
    });
    // the notes of a picture stand after the lines of their own page, so the pages run in order (7-1 ... 7-1, 7-2 ...)
    d.items.forEach(function (i, n) { i.seq = n; });
    d.items.sort(function (a, b) { return a.pi - b.pi || a.seq - b.seq; });
    d.items.forEach(function (i) { delete i.seq; });
    if (noBalls.length) d.warnings.push({ k: 'balloonPicture', page: noBalls.join(', ') });
    /* where an item is in the picture of its page, 0..1 from the top left corner of the picture */
    var boxOf = {}; d.figs.forEach(function (f) { boxOf[f.pi] = f.box; });
    d.items.forEach(function (i) {
      var bx = boxOf[i.pi];
      i.at = bx && i.xy ? i.xy.map(function (p) { return [r3((p[0] - bx.l) / (bx.r - bx.l)), r3((p[1] - bx.t) / (bx.b - bx.t))]; }).filter(function (p) { return p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1; }) : [];
      delete i.xy;
    });
    PROC_OF.forEach(function (p) { if (p[1].test(title)) d.processes.push(p[0]); });
    if (!d.processes.length) d.processes = ['FAI', 'IPQC', 'FQC', 'OQC'];
    d.docNo = d.docNo.replace(/\s+/g, ''); d.rev = d.rev.replace(/\s+/g, ''); d.model = d.model.replace(/\s+/g, ' ');
    if (pages.some(function (pg) { return pg.scan; })) d.warnings.unshift({ k: 'scanned' });
    if (!d.rev) d.warnings.push({ k: 'noRev' });
    if (!d.products.length) d.warnings.push({ k: 'noPart' });
    return d;
  }
  function r3(x) { return Math.round(x * 1000) / 1000; }
  function circled(s) { var n = +s; return n >= 1 && n <= 20 ? String.fromCharCode(0x245f + n) : s; }

  function emit(txt, name, base, forNames, add, prods) {
    // numbered sentences in one cell: "1.外露螺丝无异； 2.不可浮头"
    var parts = /^\d[.、][^\d]/.test(txt) ? txt.split(/\s*[；;]?\s*(?=\d[.、][^\d])/).filter(function (x) { return x.trim(); }) : [txt];
    parts.forEach(function (one) {
      one = one.replace(/^\d[.、]\s*(?!\d)/, '').replace(/[；;]\s*$/, '');
      parseSpec(one).forEach(function (p) {
        var flags = p.flags, applies = forNames, full;
        if (/如[图圖]/.test(one)) flags.push('see-picture');
        // "支架：2.3kg±5%；底盘：0.7kg±5%": the label names the product
        if (forNames.length > 1) {
          var lb = p.label, who = /^(支架|立柱|column)$/i.test(lb) ? /column/i : /^(底[盤盘]|底座|base)$/i.test(lb) ? /base/i : null;
          var guess = null;
          if (who) guess = forNames.filter(function (n) { return who.test(n); });
          // by its name it looks like a dimension of the column only: said, not decided (2026-12-20: everything is brought in, the plant takes out what it does not need)
          else if (/VESA|方板|[鐵铁]卡勾|四角螺[絲丝]/i.test(name + one) && forNames.some(function (n) { return /column|支架|riser/i.test(n); })) flags.push('applies-guess');
          if (guess && guess.length) applies = guess;
        }
        if (/^(尺寸|尺 寸)$/.test(name)) {
          if (p.kind === 'quant' && !p.unit && base.mm) p.unit = 'mm';   // the page states its unit next to the tolerance table
          if (applies.length > 1 && !p.label && flags.indexOf('applies-guess') < 0) flags.push('applies-open');
          if (p.label) name = '';
        }
        if (p.kind === 'qual') full = name + ':' + p.text;
        else full = [p.single && !/單體|单体/.test(name) ? '單體' : '', name, p.label && p.label !== name ? p.label : '', p.times ? '(' + p.times + '處)' : '', p.where ? '(' + p.where + ')' : ''].filter(Boolean).join(' ');
        add(Object.assign({}, base, { name: full, spec: one, p: p, applies: applies }));
      });
    });
  }

  /* Some pages have no line at the left edge of the table, only the ends of the row lines. */
  function leftBorder(pg, item) {
    var ends = {}, best = null;
    pg.hl.forEach(function (l) { if (l[1] < item.l - 12 && l[1] > item.l - 120 && l[2] >= item.l) { var k = Math.round(l[1]); (ends[k] = ends[k] || []).push(l[0]); } });
    Object.keys(ends).forEach(function (k) { if (ends[k].length >= 3 && (!best || ends[k].length > ends[best].length)) best = k; });
    if (!best) return;
    var t = Math.min.apply(null, ends[best]), b = Math.max.apply(null, ends[best]), x = +best;
    // the heading row has its own line above the first row line
    pg.hl.forEach(function (l) { if (l[0] < t && l[0] >= item.t - 4 && l[1] <= x && l[2] >= x) t = l[0]; });
    if (!pg.v.some(function (l) { return Math.abs(l[0] - x) < 4 && l[1] <= t + 60 && l[2] >= (t + b) / 2; })) pg.v.push([x, t, b]);
  }
  function inked(pg, c) { return pg.inkIn ? pg.inkIn(c) : (pg.ink || []).some(function (k) { return k[0] > c.l && k[0] < c.r && k[1] > c.t && k[1] < c.b; }); }
  function struck(pg, c) { return pg.struckIn ? pg.struckIn(c) : (pg.d || []).some(function (l) { return l[0] > c.l - 4 && l[2] < c.r + 4 && l[1] > c.t - 4 && l[3] < c.b + 4 && l[2] - l[0] > (c.r - c.l) * 0.7 && l[3] - l[1] > (c.b - c.t) * 0.5; }); }

  /* The GAP & STEP list next to the picture: letter | 位置 | GAP | STEP | 備註 */
  function gapTable(pg) {
    var g = pg.texts.filter(function (t) { return t.s === 'GAP'; })[0], s = pg.texts.filter(function (t) { return t.s === 'STEP'; })[0], out = [];
    out.notes = [];
    // a list with GAP alone: known by the heading "位置" before it
    var only = g && !s && /^位置$/.test(textIn(pg, cellAt(pg, column(pg, g).l - 4, g.cy), '').replace(/\s/g, ''));
    if (!g || (!s && !only) || (s && Math.abs(g.cy - s.cy) > 8)) return out;
    var cg = column(pg, g), cs = s ? column(pg, s) : cg, pos = cellAt(pg, cg.l - 4, g.cy), rem = s ? cellAt(pg, cs.r + 4, g.cy) : null, y = cg.b;
    for (var k = 0; k < 60 && y < pg.h - 4; k++) {
      var c = cellAt(pg, cg.x, y + 3), my;
      if (pg.scan && Math.abs(c.l - cg.l) > 4) {   // the cell of the value is cut up, the row is still there: its name tells
        var pc = cellAt(pg, (pos.l + pos.r) / 2, y + 3);
        if (Math.abs(pc.l - pos.l) <= 4 && Math.abs(pc.r - pos.r) <= 4 && pc.b > y + 1) c = { l: cg.l, r: cg.r, t: pc.t, b: pc.b };
      }
      my = (c.t + c.b) / 2; if (Math.abs(c.l - cg.l) > 4 || c.b <= y + 1) break;
      y = c.b; var n0 = out.length; if (c.b - c.t > 7) line(c, my);
      for (; n0 < out.length; n0++) out[n0].xy = [[(pos.l + pos.r) / 2, my]];
    }
    function line(c, my) {
      var name = tight(textIn(pg, cellAt(pg, (pos.l + pos.r) / 2, my), '')), lc = cellAt(pg, pos.l - 4, my), no = textIn(pg, { l: lc.l, r: lc.r, t: Math.max(lc.t, c.t), b: Math.min(lc.b, c.b) }, '').replace(/[^A-Za-z0-9]/g, '').slice(0, 2);   // of this row alone, where the cell of the letters has a line less
      if (pg.scan) { no = no.toUpperCase(); if (/^[A-Y]$/.test(lastNo || '') && !/^[A-Z]$/.test(no)) no = ''; }   // "8" where B stands
      // the letter of the row written after its name: "Riser&Base(A)"
      var after = /[(（]\s*([A-Z])\s*[)）]?$/.exec(name);
      if (after && after.index > 0 && !/^[A-Z]$/.test(no)) { no = after[1]; name = name.slice(0, after.index).trim(); }
      if (!no) no = nextNo(); lastNo = no;
      if (!name && !textIn(pg, c)) return;
      function push(kind, cell) {
        var raw = textIn(pg, cell), read = inCell(pg, cell).some(function (t) { return t.ocr; }), n = out.length;
        if (!raw && (!inked(pg, cell) || struck(pg, cell))) return;
        parseSpec(raw).forEach(function (p) {
          if (p.kind === 'qual') {
            if (p.value === 0 && p.unit === 'mm') { p = { kind: 'quant', nominal: 0, usl: 0, lsl: 0, unit: 'mm', label: '', flags: ['no-tolerance'] }; }
            else return;
          }
          if (!p.unit) { p.unit = 'mm'; }
          if (read) p.flags.push('ocr-check');
          out.push({ no: no, name: (kind ? kind + ' ' : '') + name + (p.label ? ' ' + p.label : ''), spec: raw, p: p });
        });
        if (out.length > n) return;
        if (!read && /[\u3400-\u9fff]{4}/.test(raw)) out.push({ no: no, name: name + ':' + label(norm(raw)), spec: raw, p: { kind: 'qual', label: '', unit: '', flags: [] } });
        // something stands there that nobody could read: the line stays, without limits, until the user fills it in
        else if (read || (!raw && inked(pg, cell))) out.push({ no: no, name: (kind ? kind + ' ' : '') + name, spec: raw, p: { kind: 'quant', nominal: null, usl: null, lsl: null, unit: 'mm', label: '', flags: ['ocr-low'] } });
      }
      if (c.r > cg.r + 4) {
        if (!rem) return push('', c);
        // on a scan a sentence that runs on over the line into the remarks was read as two pieces: one value again
        var oc = cellAt(pg, (rem.l + rem.r) / 2, my), tail = pg.scan && Math.abs(oc.l - c.r) < 2 && inCell(pg, oc).filter(function (t) { return t.x - oc.l <= 2.5; })[0];
        if (tail && inCell(pg, c).some(function (t) { return c.r - (t.x + t.w) <= 2.5 && Math.abs(t.cy - tail.cy) < 4; })) return push('', { l: c.l, r: oc.r, t: c.t, b: c.b });
        return push('', c);
      }   // one value across GAP and STEP
      push('GAP', c); if (!s) return;
      push('STEP', cellAt(pg, cs.x, my));
      var rc = cellAt(pg, (rem.l + rem.r) / 2, my), rt = tight(textIn(pg, rc, '')); if (/[<＜≤]\s*\d/.test(rt)) push('', rc);
      else if (RULE.test(rt)) out.push({ no: no, name: name + ':' + rt, spec: rt, p: { kind: 'qual', label: '', unit: '', flags: [] } });
      else if (/[\u3400-\u9fff]{3}/.test(rt)) out.notes.push(name + '：' + rt);   // a remark that asks for nothing stays a note
    }
    var lastNo; function nextNo() { return /^[A-Y]$/.test(lastNo || '') ? String.fromCharCode(lastNo.charCodeAt(0) + 1) : ''; }
    // a first letter nobody could read is the one before the next
    for (k = out.length - 2; k >= 0; k--) if (!out[k].no && /^[B-Z]$/.test(out[k + 1].no)) out[k].no = out[k + 1].name.replace(/^(GAP|STEP) /, '') === out[k].name.replace(/^(GAP|STEP) /, '') ? out[k + 1].no : String.fromCharCode(out[k + 1].no.charCodeAt(0) - 1);
      else if (!out[k].no) out[k].no = out[k + 1].no;
    out.box = { l: 0, r: rem ? rem.r : cg.r, t: cg.t - 40, b: y };
    return out;
  }
  /* The same list when its headings and numbers are drawn as pictures: found by its names ("VESA&後殼"), which are text. */
  function gapBox(pg, right) {
    var cols = [];
    pg.texts.forEach(function (t) {
      if (t.cx > right || !/[\u3400-\u9fffA-Z]\s*[&＆]\s*[\u3400-\u9fffA-Z]/.test(t.s)) return;
      var c = column(pg, t), o = cols.filter(function (k) { return Math.abs(k.l - c.l) < 4 && Math.abs(k.r - c.r) < 4; })[0];
      if (o) { o.n++; o.t = Math.min(o.t, c.t); o.b = Math.max(o.b, c.b); } else cols.push({ l: c.l, r: c.r, t: c.t, b: c.b, n: 1 });
    });
    var p = cols.sort(function (a, b) { return b.n - a.n; })[0]; if (!p || p.n < 3) return null;
    var my = p.t + 4, no = cellAt(pg, p.l - 4, my), x = p.r, r = p.r;
    for (var k = 0; k < 3; k++) { var c = cellAt(pg, x + 4, my); if (c.r >= right || c.r <= x) break; r = x = c.r; }
    var t = cellAt(pg, (p.l + p.r) / 2, p.t - 4).t, b = p.b;
    for (k = 0; k < 20; k++) { var d = cellAt(pg, (p.l + p.r) / 2, b + 4); if (Math.abs(d.l - p.l) > 4 || Math.abs(d.r - p.r) > 4 || d.b <= b) break; b = d.b; }
    return r > p.r ? { l: no.l, r: r, t: t, b: b } : null;
  }
  /* What recognition read inside a box. Text of the file itself is never replaced.
   * texts: [{ s, x, y, w, h }] in page units; ink(cell) -> is anything drawn there */
  function fill(pg, u, texts, ink) {
    pg.looked = true; pg.ink = pg.ink || [];
    if (u.kind === 'no') { if (ink(u.box)) pg.ink.push([(u.box.l + u.box.r) / 2, (u.box.t + u.box.b) / 2]); return; }
    var own = pg.texts.slice(), kept = [];
    // recognition works in overlapping tiles: of two readings of the same spot the longer one is the whole text
    texts.slice().sort(function (a, b) { return b.w - a.w; }).filter(function (t) {
      if (kept.some(function (k) { return Math.min(k.x + k.w, t.x + t.w) - Math.max(k.x, t.x) > t.w * 0.5 && Math.min(k.y + k.h, t.y + t.h) - Math.max(k.y, t.y) > t.h * 0.5; })) return false;
      kept.push(t); return true;
    }).forEach(function (t) {
      var cx = t.x + t.w / 2, cy = t.y + t.h / 2, c = cellAt(pg, cx, cy), s = t.s.replace(/\s+/g, '');
      if (own.some(function (o) { return o.cx > c.l && o.cx < c.r && o.cy > c.t && o.cy < c.b; })) return;
      if (/^GAP$/i.test(s)) s = 'GAP'; else if (/^STEP$/i.test(s)) s = 'STEP';
      pg.texts.push({ s: s, x: t.x, y: t.y + t.h * 0.8, w: t.w, size: t.h * 0.75, rot: false, dir: 0, cx: cx, cy: cy, ocr: true });
    });
    for (var y = u.box.t + 3; y < u.box.b; y = cellAt(pg, u.box.l + 3, y).b + 3) for (var x = u.box.l + 3, g = 0; x < u.box.r && g < 12; g++) {
      var c = cellAt(pg, x, y); if (c.r <= x) break; x = c.r + 3;
      if (!inCell(pg, c).length && ink(c)) pg.ink.push([(c.l + c.r) / 2, (c.t + c.b) / 2]);
    }
  }

  var api = { readPage: readPage, parse: parse, fill: fill, parseSpec: parseSpec, isSip: isSip, norm: norm };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.QcSip = api;
})(typeof window !== 'undefined' ? window : this);
