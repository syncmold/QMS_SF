/* Read an inspection specification (SIP) PDF that has a text layer.
 *
 *   readPage(pdfjs, page)  -> { w, h, rotation, texts, v, hl, d, im }   text positions, ruling lines, pictures; always upright
 *   split(pages)           -> [{ no, pages }]   one file can hold several SIPs, each with its own document number
 *   parse(pages, file)     -> { docNo, rev, model, products, items, notes, sampling, unread, ... }
 *   fill(page, box, texts, ink)   adds what text recognition read in a box of "unread"; then parse() again
 *
 * Cells come from the ruling lines of the PDF, so merged cells (one ▲ for a whole block) work.
 * One cell can hold several specs ("上推/下推：1.2~2.8kgf"): parseSpec() splits them.
 * Nothing is guessed silently: whatever the page does not say gets a flag for the review screen.
 */
(function (root) {
  'use strict';
  var STD = root.QcStandard || (typeof require !== 'undefined' ? require('./standard.js') : null), TPL = root.QcTemplates || (typeof require !== 'undefined' ? require('./templates.js') : null);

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
      // the font of many SIPs calls the blank inside "整 機" a DEL (U+007F): what nobody can see goes here, where the text comes in
      var texts = res[0].items.filter(function (x) { return TPL.visible(x.str).trim(); }).map(function (x) {
        var m = mul(vp.transform, x.transform), size = Math.hypot(m[2], m[3]), rot = Math.abs(m[1]) > Math.abs(m[0]);
        var w = x.width * 2;
        return { s: TPL.visible(x.str).trim(), x: m[4], y: m[5], w: w, size: size, rot: rot, dir: rot ? (m[1] > 0 ? 1 : 3) : m[0] < 0 ? 2 : 0, cx: m[4] + (rot ? -size * 0.35 : w / 2), cy: m[5] - (rot ? w / 2 : size * 0.35) };
      }).filter(function (x) { return x.w > 0.5; });
      var O = P.OPS, ctm = vp.transform, st = [], V = [], H = [], D = [], M = [], ops = res[1];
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
        else if (f === O.paintImageXObject || f === O.paintInlineImageXObject) {   // a picture fills the unit square
          var ix = [ctm[4], ctm[4] + ctm[0], ctm[4] + ctm[2], ctm[4] + ctm[0] + ctm[2]], iy = [ctm[5], ctm[5] + ctm[1], ctm[5] + ctm[3], ctm[5] + ctm[1] + ctm[3]];
          M.push({ l: Math.min.apply(null, ix), r: Math.max.apply(null, ix), t: Math.min.apply(null, iy), b: Math.max.apply(null, iy) });
        }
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
      return { w: vp.width, h: vp.height, rotation: rotation, texts: texts, v: join(V), hl: join(H), d: D, im: M };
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
    '([≤≦<≥≧>])\\s*(' + N + ')\\s*' + U,                                                                                          // 13 op 14 val 15 u
    '±\\s*(\\d+(?:\\.\\d+)?)\\s*°?\\s*~\\s*±\\s*(\\d+(?:\\.\\d+)?)\\s*' + U,                                                          // 16 lo 17 hi 18 u: to both sides
    '(?<![A-Za-z])([LAB])\\s*:?\\s*±\\s*(\\d+(?:\\.\\d+)?)(?![\\d.~])'                                                        // 19 axis of a colour 20 tol
  ].join('|'), 'gi');
  /* "3~5次", "目视5~7秒": how to look or how often to try, not what is measured. "≤4秒", "5±1秒" stay limits. */
  function howOften(m, before, after) { return m[10] != null && /^\d{1,2}$/.test(m[11]) && (/^\s*(?:[次圈]|回(?![弹彈位程轉转復复正縮缩到]))/.test(after) || (/^\s*秒/.test(after) && /目[視视]|[觀观]看|[測测][試试]前|[預预]/.test(before))); }
  var LIMIT = new RegExp('[±≤≦<≥≧>]\\s*\\d|\\d\\s*°?\\s*[±~]|' + SPEC.source, 'i');
  /* Signs of a limit in what is left of a sentence after its limits were taken out. "3~5次" is none, nor what stands in brackets. */
  var LEFT = /[±~≤≥<>]\s*\d+(?![\d.]*\s*[次回圈秒])|\d\s*[≤≥<>]|\d\s*[±~](?!\s*[\d.]+\s*[次回圈秒])|\d\s*(?:mm|kgf|kg|°)|\d\.(?:\s|$)/i;
  function leftOver(ps) { return LEFT.test(ps.map(function (p) { return p.kind === 'quant' ? p.label : norm(p.text); }).join(' ; ').replace(/\([^()]*\)/g, '')); }
  function norm(s) {
    return String(s || '').replace(/[：]/g, ':').replace(/[；]/g, ';').replace(/[，]/g, ',').replace(/[～〜∼]/g, '~').replace(/[＜]/g, '<').replace(/[＞]/g, '>')
      .replace(/[－–—−]/g, '-').replace(/[（]/g, '(').replace(/[）]/g, ')').replace(/[＋]/g, '+').replace(/\+\s*\/\s*-/g, '±').replace(/[％]/g, '%').replace(/[＝]/g, '=').replace(/[˚º]/g, '°').replace(/\+\s*~/g, '~')
      // "1. 3kgf" is one number where nothing else can be meant: not the "2)" of "20±1. 2)宽度", not the "2." of a list
      .replace(/((?:^|[^\d.])[-+]?0\.)\s+(?=\d)/g, '$1').replace(/(~\s*[-+]?\d+\.)\s+(?=\d{1,2}\s*(?:mm|kgf|kg|°))/gi, '$1').replace(/(±\s*\d+\.|(?:^|[^\d°)\sA-Za-z])\s*-\d+\.)\s+(?=\d\s*(?:mm|kgf|kg|°))/gi, '$1').replace(/\s+/g, ' ').trim();
  }
  function unit(u) { u = String(u || '').toLowerCase(); return /^m+$/.test(u) ? 'mm' : u === '度' ? '°' : u === 'n' ? 'N' : u; }
  function r6(x) { return Math.round(x * 1e6) / 1e6; }
  function label(s) { return s.replace(/^.*?:\s*(?=[△ΔE]*CMC)/i, '').replace(/^[\s,;:.、]+|[\s,;:、]+$/g, '').replace(/^\(([^()]*)\)$/, '$1').replace(/规格/g, '規格').replace(/^(正面|反面|單體|单体)規格$/, '$1').trim(); }
  /* What stands in brackets behind a value. After a comma only words: "50±1，(寬30±1)" has a second value. And not the name of
   * the value that follows: "-5±1，(后仰)15±1", or "(前倾)-5±1(后仰)15±1" where each bracket stands before its value. */
  function note(s, comma, lead) {
    var m = /^\s*(,?)\s*(\([^()]*\))/.exec(s); if (!m || (m[1] && (!comma || LIMIT.test(m[2])))) return null;
    return comma && (m[1] || lead) && /^\s*[^\s,;:。、)\/]/.test(s.slice(m[0].length)) && LIMIT.test(s.slice(m[0].length)) ? null : [m[0], m[2]];
  }
  /* within: a cell measured with a gauge, so that "0.3以内" is a limit. of: the name of the check, it can say that L, A, B are colours. */
  function parseSpec(raw, within, of) {
    var s = norm(raw), out = [], pre = '', m, last = 0, hit = false;
    var single = /^(单体规格|單體規格)\s*:\s*/.exec(s); if (single) { s = s.slice(single[0].length); }
    // not "0.3~0.5以内", and not where it says a place: "距边缘5mm以内", "上下30mm以内不测"
    if (within) s = s.replace(/(?<![\d.~±≤≥<>+\/-]\s*)(\d+(?:\.\d+)?)\s*(mm|kgf|°)?\s*以[內内](?=\s*(?:$|[,;。(]))/gi, function (all, v, u, at) { return /(?:距|[離离]|上下|左右|前[后後]|[边邊][缘緣]|[范範][围圍]|周[围圍]|端)[^\d,;:]{0,4}$/.test(s.slice(0, at)) ? all : '≤' + v + (u || ''); });
    // "2-50.5±0.1": the same dimension at two places. "0.2≤GAP≤0.5": a name between its two limits
    s = s.replace(/(^|[^\d.~±A-Za-z\-])([2-9])-(?=\d+(?:\.\d+)?\s*(?:mm|kgf|°)?\s*±)/gi, '$1$2*')
      .replace(/([-+]?\d+(?:\.\d+)?)\s*(?:mm|kgf|°)?\s*[≤≦<]\s*([A-Za-z\u3400-\u9fff]{1,12})\s*[≤≦<]\s*(?=[-+]?\d)/g, '$2:$1~');
    var lead = /^\s*\(/.test(s);   // the names stand in brackets before their values
    SPEC.lastIndex = 0;
    while ((m = SPEC.exec(s))) {
      if (!m[12] && howOften(m, s.slice(last, m.index), s.slice(SPEC.lastIndex))) continue;
      if (m[19] && !(within && /色|[△ΔE]\s*E/.test((of || '') + s))) continue;   // "總長L±0.5" is no colour: its nominal is not known here, so it stays text
      if (m[16] != null && +m[16] >= +m[17]) continue;   // "±90.5~±3°" cannot be a range: a misprint stays the text it is
      if (m[16] != null) {   // "±90.5°~±93°" is 90.5~93 to one side and -93~-90.5 to the other
        var near = Math.min(+m[16], +m[17]), far = Math.max(+m[16], +m[17]), both = label(s.slice(last, m.index)), more = note(s.slice(SPEC.lastIndex), within, lead);
        last = SPEC.lastIndex + (more ? more[0].length : 0); SPEC.lastIndex = last; hit = true;
        [['＋', near, far], ['−', -far, -near]].forEach(function (x) { out.push({ label: both, kind: 'quant', nominal: null, usl: x[2], lsl: x[1], unit: unit(m[18]), flags: [], where: [x[0], more && label(more[1])].filter(Boolean).join('，') }); });
        continue;
      }
      var it = { label: label(s.slice(last, m.index)), colon: /:\s*$/.test(s.slice(last, m.index)), kind: 'quant', nominal: null, usl: null, lsl: null, unit: '', flags: [] };
      if (m[2] != null) {
        var n = +m[2], tol = +m[4]; if (m[5] === '%') tol = r6(Math.abs(n) * tol / 100);
        it.nominal = n; it.usl = r6(n + tol); it.lsl = r6(n - tol); it.unit = unit(m[5] === '%' ? m[3] : m[5] || m[3]);
        if (m[1]) it.times = +m[1];
      } else if (m[6] != null) { it.nominal = +m[6]; it.usl = r6(+m[6] + +m[7]); it.lsl = r6(+m[6] - +m[8]); it.unit = unit(m[9]); }
      else if (m[10] != null) { var a = +m[10], b = +m[11]; it.lsl = Math.min(a, b); it.usl = Math.max(a, b); it.unit = unit(m[12]); if (within && a > b && b > 0) it.flags.push('split-guess'); }   // "7~1.3": a figure of the first number may be missing
      else if (m[19]) { it.axis = label(s.slice(last, m.index)) || (out.length && out[out.length - 1].axis) || ''; it.label = (it.axis + ' ' + m[19]).trim(); it.nominal = 0; it.usl = +m[20]; it.lsl = -m[20]; }   // colour "L:±1.0 A±0.5": how far from the sample
      else { var v = +m[14]; if (/[≤≦<]/.test(m[13])) { it.usl = v; it.lsl = v >= 0 ? 0 : null; } else it.lsl = v; it.unit = unit(m[15]); }
      // "左/右高低差：+90°~+92°/-90°~-92°": the second pair of limits belongs to the second name
      if (/^[△ΔE]*E$/.test(it.label) && out.length && out[out.length - 1].axis) it.label = out[out.length - 1].axis + ' ' + it.label;
      var prev = out[out.length - 1], sides = prev && /^\/?$/.test(it.label) && s.slice(last, m.index).trim() === '/' && /^(.*?)([\u3400-\u9fff])\/([\u3400-\u9fff])([\u3400-\u9fff]+)$/.exec(prev.label);
      // "整機前倾/後仰角度", "下壓/上升力": no single letter that changes, so what stands before the slash and what stands behind it
      if (sides && sides[1] && !/[左右上下前后後内內外正反]/.test(sides[2])) { var ab = prev.label.split('/'); prev.label = ab[0]; it.label = ab[1]; }
      else if (sides) { var what = sides[4].replace(/規格$/, ''); prev.label = sides[1] + sides[2] + what; it.label = sides[1] + sides[3] + what; }
      // "-26°~-30°/26°~30°" without names for the sides: the sign tells them apart
      else if (prev && prev.usl != null && prev.lsl != null && it.usl != null && it.lsl != null && s.slice(last, m.index).trim() === '/' && prev.usl === -it.lsl && prev.lsl === -it.usl && !prev.where) { it.label = prev.label; prev.where = prev.usl <= 0 ? '−' : '＋'; it.where = it.usl <= 0 ? '−' : '＋'; }
      // "前倾/后仰:-5±1/15±1": two names, two limits. Other pairs with a slash: not sure which is whose
      else if (prev && s.slice(last, m.index).trim() === '/' && /^\/?$/.test(it.label)) {
        var twin = out[out.length - 2]; if (prev.twin && twin) { ['nominal', 'usl', 'lsl', 'unit'].forEach(function (k) { prev[k] = it[k]; }); prev.twin = false; last = SPEC.lastIndex; continue; }
        if (within) { prev.flags.push('split-guess'); it.flags.push('split-guess'); }
      }
      last = SPEC.lastIndex; hit = true;
      var turn = it.unit === 'kgf' || it.unit === 'kg' || it.unit === 'N' ? /^\s*[.·・*x\-]?\s*(c?m)(?![A-Za-z])/.exec(s.slice(last)) : null; if (turn) { it.unit += '.' + turn[1]; last += turn[0].length; SPEC.lastIndex = last; }   // a torque
      var tail = note(s.slice(last), within, lead); if (tail) { it.where = [it.where, label(tail[1])].filter(Boolean).join('，'); last += tail[0].length; SPEC.lastIndex = last; }
      var st = /^\s*([A-Z])\s*[狀状][態态]?/.exec(s.slice(last)); if (st) { it.label = st[1] + '狀態'; last += st[0].length; SPEC.lastIndex = last; }
      // "上推/下推：1.2~2.8" is two readings with the same limits
      var lb = it.label.split(/[:]/).pop(), two = /^(.{0,2}?)([\u3400-\u9fff]{1,2})\/([\u3400-\u9fff]{1,2})$/.exec(lb), names = [it.label];
      if (two) { var end = two[3].slice(-1); names = [two[2].length < two[3].length ? two[2] + end : two[2], two[3]]; }
      names.forEach(function (x) { var c = Object.assign({}, it, { label: x, flags: it.flags.slice() }); if (two) c.twin = true; out.push(c); });
    }
    if (!hit) {
      m = new RegExp('^(?:(.*?):)?\\s*(' + N + ')\\s*(mm+|kgf|kg|g|°)$', 'i').exec(s);
      out.push({ label: '', kind: 'qual', text: String(raw).replace(/\s+/g, ' ').trim(), flags: m ? ['no-tolerance'] : [], value: m ? +m[2] : undefined, unit: m ? unit(m[3]) : '' });
    } else {
      var rest = label(s.slice(last)); if (rest && (/[\u3400-\u9fff]/.test(rest) || (within && LEFT.test(rest)))) out.push({ label: '', kind: 'qual', text: rest, flags: [], unit: '' });
    }
    if (within) out.forEach(function (o) { o.label = o.label.replace(/^\/\s*/, ''); });
    if (single) out.forEach(function (o) { o.single = true; });
    return out;
  }

  /* ---------- parse ---------- */
  var REC_OF = [['FAI', /首/], ['IPQC', /巡/], ['FQC', /入[庫库]|成品/], ['OQC', /出[貨货]/]];   // the record columns of table C
  var PROC_OF = [['IQC', /進料|进料/], ['FAI', /首件/], ['IPQC', /首件|製程|制程|巡檢|巡检/], ['FQC', /成品|入庫|入库/], ['OQC', /出貨|出货/]];
  function isSip(pages) {
    return pages.some(function (pg) { return find(pg, /檢驗標準|检验标准|檢驗內容|检验内容/).length && find(pg, /檢驗規範|检验规范|檢驗標準書|检验标准书/).length; });
  }
  function valueRight(pg, re) {
    // labels are often spread over the cell: "料" "號"
    var seen = null;
    function look(re) { pg.texts.some(function (t) {
      if (t.cy > (pg.head || pg.h * 0.14)) return false;
      var c = cellAt(pg, t.cx, t.cy), s = textIn(pg, c, '').replace(/\s/g, '');
      if (!re.test(s)) return false;
      seen = cellAt(pg, c.r + 4, t.cy); return true;
    }); }
    look(re); if (!seen) look(new RegExp(re.source.replace(/^\^/, '')));   // a missing line joins the label with the cell before it
    return seen ? textIn(pg, seen, '\n') : '';
  }
  var PART = /\d.*(?:column|riser|base|stand|vesa|支架|立柱|底[盤盘座])$/i;   // a whole name: model and part
  function products(s, whole) {
    var out = [];
    // "XX Column / XX Base" over two lines beside two lines of numbers: each number has its own name
    var lines = s.split(/\n/).filter(function (l) { return l.trim(); }), names = String(whole || '').split(/\n/).map(function (x) { return x.trim(); }).filter(Boolean);
    lines.forEach(function (l, k) {
      l = l.trim();
      // the colon can be missing: its glyph is not always in the font of the PDF
      // "171209003120 (Column)/171212002690(Base)": each number with its own name behind it
      var each = l.split(/[\/、,，]/).map(function (x) { return /^\s*([A-Z0-9][A-Z0-9-]{5,})\s*[(（]\s*([A-Za-z][A-Za-z ]*)\s*[)）]\s*$/.exec(x); });
      if (each.length && each.every(Boolean)) { each.forEach(function (e) { out.push({ name: e[2].trim(), nos: [e[1]] }); }); return; }
      var m = /^([A-Z][a-z]+(?: [A-Z][a-z]+)*)[^A-Za-z0-9]*\s*([A-Z0-9].*)$/.exec(l) || /^([^\d:：]+)[:：]\s*(.+)$/.exec(l), nos = (m ? m[2] : l).split(/[\/、,，\s]+/).filter(function (x) { return /\d/.test(x) && x.length >= 4; });
      if (nos.length) out.push({ name: m ? m[1].trim() : names.length > 1 && names.length === lines.length && names.every(function (x) { return PART.test(x) && x.indexOf('/') < 0; }) ? names[k] : whole || '', nos: nos });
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
  /* The cells side by side at height y, from l to r. */
  function across(pg, l, r, y) {
    var out = [], x = l + 3;
    for (var g = 0; g < 80 && x < r - 2; g++) { var c = cellAt(pg, x, y); out.push(c); if (c.r <= x) break; x = c.r + 3; }
    return out;
  }
  function same(a, b) { return Math.abs(a.l - b.l) < 4 && Math.abs(a.r - b.r) < 4 && Math.abs(a.t - b.t) < 4 && Math.abs(a.b - b.b) < 4; }
  /* Every cell that touches the strip from l to r, top to bottom: also one that is wider than the strip, or half of it. */
  function strip(pg, l, r, t, b) {
    var out = [];
    for (var g = 0, y = t; g < 400 && y < b - 4; g++) {
      var next = b;
      across(pg, l, r, y + 3).forEach(function (c) { if (c.b - c.t > 7 && c.r - c.l > 7 && c.b <= b + 4 && !out.some(function (o) { return same(o, c); })) out.push(c); if (c.b > y + 3) next = Math.min(next, c.b); });
      if (next <= y + 1) break; y = next;
    }
    return out;
  }
  /* Table C (中山, 重慶): 類別 | 檢驗項目 | 檢查工具 | 檢驗內容 | 首/末件 | 巡檢記錄 | CR | MAJ | MIN. The heading of the requirement is the same
   * as that of the packing list (table B), but here a tool and the classes stand beside it. Each column is known by its own
   * heading, so their order is free. */
  function headsC(pg) {
    var h = find(pg, /^(檢驗內容|检验内容)$/)[0]; if (!h || find(pg, /^(檢驗標準|检验标准)$/).length) return null;
    var c = column(pg, h), o = { t: c.t, b: c.b, spec: c, cls: [], rec: [] };
    across(pg, 0, pg.w, c.b - 4).forEach(function (k) {
      var s = textIn(pg, k, '').replace(/\s/g, ''), m; k.x = (k.l + k.r) / 2; if (!s || same(k, c)) return;
      if (/^[類类][別别]$/.test(s)) o.cat = k;
      else if (/^[檢检][驗验查][項项]目$/.test(s)) o.item = k;
      else if (/^([檢检][驗验查]|量[測测])工具$|^量具$/.test(s)) o.tool = k;
      else if ((m = /^(CR|MA|MI)[JN]?$/i.exec(s))) o.cls.push({ k: m[1].toUpperCase(), x: k.x });
      else if (/[頻频]率|抽[樣样檢检]/.test(s)) o.freq = k;
      else if (k.l >= c.r - 4) o.rec.push({ s: s, x: k.x });
      o.r = Math.max(o.r || c.r, k.r);
    });
    if (!o.item || !o.tool || !o.cls.length) return null;
    o.l = (o.cat || o.item).l;
    // the table ends where the frame of the document begins: number, revision, signatures
    // (two of its labels side by side: one of the words alone can stand in a requirement)
    var foot = pg.texts.filter(function (t) { return t.cy > o.b && /^(文件[編编][號号]|版本|修改[內内]容|生效日期|[擬拟]制|[審审]核|批准|核准|制定([(（].*)?)$/.test(t.s.replace(/\s/g, '')); });
    foot = foot.filter(function (t) { return foot.some(function (u) { return u.s !== t.s && Math.abs(u.cy - t.cy) < 8; }); });
    o.end = foot.reduce(function (y, t) { return t.cx > o.l && t.cx < o.r ? Math.min(y, cellAt(pg, t.cx, t.cy).t) : y; }, pg.h - 4);
    // the number and the newest revision of the document, where they stand down here instead of in the head
    o.foot = function (re, val) { var t = foot.filter(function (x) { return re.test(x.s.replace(/\s/g, '')); })[0], c = t && cellAt(pg, t.cx, t.cy); return t ? pg.texts.filter(function (x) { return x.cy > c.b - 2 && x.cx > c.l && x.cx < c.r && val.test(x.s.trim()); }).map(function (x) { return x.s.trim(); }).sort(function (a, b) { return a < b ? -1 : a > b ? 1 : a.length - b.length; }).pop() || '' : ''; };   // the newest line can stand on top
    return o;
  }
  /* Tools that are no gauge: what they check is right or wrong, a number in the text is how to look. */
  var SENSES = /^([/、,，+\s]|目[視视]|手感|手[觸触]|[聽听][覺觉]|菲林卡)+$/;
  var NUMB = /^\s*(?:[(（]?\s*\d{1,2}\s*[)）]\s*[.、．]?|\d{1,2}\s*[.、．](?!\s*\d)|[A-Za-z]\s*[.、．]|[一二三四五六七八九十]{1,2}\s*[、．.])\s*/, CIRC = /^\s*[①-⑳]/, BULLET = /^\s*[◇◆•●]\s*/;
  var NAMED = /^(?:[(（][^()（）]{1,8}[)）])?\s*[^:：;；()（）]{1,14}[:：]\s*[-+±≤≦<＜≥≧>＞]?\s*\d/;   // "GAP:0.0", "(45°)Step： -0.3"
  var DEMAND = /不可|不能|不得|不允|是否|必[須须]|需|[無无](?![線线孔])/;
  var STATE = /(?:均[匀勻]|平整|光滑|[順顺][暢畅]|清晰|一致|完整|牢固|正[確确])(?![度性])|[參参依]照|符合|良好|合格|到位/;   // it asks for something, so it is no name of a place either
  var BARE = /^\s*(?:[-+±≤≦<＜≥≧>＞]?\s*\d|(?:GAP|STEP)(?![A-Za-z]))/i;   // a value that does not say what it belongs to
  function measured(s, of) { return parseSpec(s, true, of).some(function (p) { return p.kind === 'quant'; }); }
  var PLACE = /^([^:：]*?(?:[\u3400-\u9fff]{2}|[A-F]面)[^:：]*?)\s*[:：]?\s*(?:GAP|STEP)(?![A-Za-z])/i, GS = /^\s*(?:GAP|STEP)(?![A-Za-z])/i;
  /* How a line is numbered. Lines of one style stand side by side; another style stands under or over it. */
  function styleOf(s) { return CIRC.test(s) ? '①' : BULLET.test(s) ? s.trim().charAt(0) : !NUMB.test(s) ? '' : /^\s*[一二三四五六七八九十]/.test(s) ? '一' : /^\s*[A-Za-z]/.test(s) ? 'A' : /^\s*[(（]/.test(s) ? '(1)' : /^\s*\d+\s*[)）]/.test(s) ? '1)' : '1.'; }
  /* Words that say where, not what: a line with one of them and a line without can be of two places. */
  var WHERE = /[\u3400-\u9fff][与與和][\u3400-\u9fff]|整[机機]|[单單][机機體体]|支架|立柱|底[盘盤座]|[左右上下前后後内內外][侧側端]|[A-F]面/;
  var PARTLY = new RegExp(WHERE.source.replace('整[机機]|', ''));   // the same without "整機": a line that names no place is of the whole anyway
  function called(s) { return /^[^\d±≤≦<＜≥≧>＞]*/.exec(s)[0].replace(/\s*[-+]\s*$/, ''); }   // what stands before the first value
  function asks(s) { return DEMAND.test(s) || STATE.test(s); }
  function glue(a, b) { return a + (/^[，。；：、（）,.;:()]/.test(b) || (/[\u3400-\u9fff，。；：、（）]$/.test(a) && /^[\u3400-\u9fff]/.test(b)) ? '' : ' ') + b; }
  /* The sentences of a cell. A line that runs over is put together again. A line that only names a place ("1.四方蓋與後殼")
   * stands above its values (GAP, Step): each of them gets it as `head`, or two rows of the list would both be called "Step".
   * of: the name of the check. guess: where a line belongs was not sure, a person compares it with the paper. */
  function sentences(ls, words, of) {
    var out = [], plain = false, boxed = false, BOX = /^[(（][^()（）]{1,12}[)）]\s*[:：]?$/;
    function val(s) { return !words && measured(s, of); }
    // does a line that begins here close the bracket that is open? Not over the beginning of another point of the list
    function closes(k) { for (var j = k; j < ls.length && j < k + 5; j++) { var x = ls[j].s.trim(); if (j > k && styleOf(x)) return false; if (/^[^(（]*[)）]/.test(x)) return true; } return false; }
    ls.forEach(function (l, k) {
      var s = l.s.trim(), p = out[out.length - 1], m = val(s), kind = styleOf(s), own = !!kind || /^[注註]\s*[:：]/.test(s), guess = false; if (m && NAMED.test(s)) own = true;
      // what stands in a bracket that is still open is no value of its own
      if (p && !NUMB.test(s) && /[(（][^)）]*$/.test(p.s) && closes(k)) { p.s = glue(p.s, s); p.m = val(p.s); return; }
      var n = ls[k + 1] && ls[k + 1].s.trim(), below = !m && !!n && val(n), name = !m && s.length < 24 && !DEMAND.test(s) && !/^[(（)），,。；;、]/.test(s);
      if (p && p.m && m && !kind) {
        // "GAP:0~0.5；Step:" and its value on the next line: the last name goes with what is below it
        var end = /^(.*[;；,，。、])\s*([^;；,，。、]{1,20}[:：])$/.exec(p.s), q;
        if (end && val(end[1])) { p.s = end[1]; p = { s: end[2], kind: '', m: false, top: false }; out.push(p); }
        else if (/[:：]$/.test(p.s)) { p.s = glue(p.s, s); return; }
        // "…；整机后仰" / "角度:19~23": words behind the last value that go on below, as it seems
        else if (!/[。；;]$/.test(p.s) && (q = parseSpec(p.s, true, of).pop()).kind === 'qual' && q.text.length < 12 && !asks(q.text)) { p.s = glue(p.s, s); p.guess = true; return; }
      }
      // "(45°)Step -0.3~0.7": the bracket names this value, it is no remark on the one above
      var box = /^[(（][^()（）]{1,12}[)）]/.exec(s); if (m && box && val(s.slice(box[0].length))) own = true;
      if (below && BOX.test(s) && !asks(s) && (!p || boxed)) own = boxed = true;
      // "上升力" between two values without names belongs to the one below it. Above a list of its own ("◇", "①") it does so when
      // it ends with a colon or the cell began that way; else it can as well be the end of the line above
      if (!own && name && p && below && (p.m || asks(p.s))) { if (BARE.test(n) || /[:：]$/.test(s) || plain) own = true; else guess = !STATE.test(s); }
      if (p && !own && !/[。；;]$/.test(p.s) && !(m && !/^[(（]/.test(s) && (p.m || (p.s.length < 24 && !DEMAND.test(p.s))))) { p.s = glue(p.s, s); p.m = val(p.s); p.guess = p.guess || guess; return; }
      if (name && !kind && below && !STATE.test(s) && (!p || plain)) plain = true;
      out.push({ s: s, kind: kind, m: m, guess: guess, top: !kind && (!p || plain) });
    });
    // head: the place, said by a line numbered like `by` over values numbered like `over`. gs: it holds for GAP and Step alone
    var head = '', by = '', over = '', gs = false, tell = '', deep = 0, muddled = false, stray = false, clash = false, under = '', done = [];
    function colons(s) { return (called(s).replace(/[:：]\s*$/, '').match(/[:：]/g) || []).length; }
    function num(s) { var m = /^\s*[(（]?\s*(\d{1,2})/.exec(s); return CIRC.test(s) ? s.trim().charCodeAt(0) : m ? +m[1] : 0; }
    out.forEach(function (e, k) {
      var n = out[k + 1], last = out[k - 1], raw = e.s, bare = e.s.replace(NUMB, '').replace(BULLET, '').trim(), says = called(bare);
      // "1.左蓋：" over "1.前傾", "2.後仰": the same style on two levels cannot be told apart for sure
      if (!e.m && n && n.m && e.kind && e.kind === n.kind && !asks(bare) && num(n.s) <= num(raw)) muddled = true;
      if (head && (!e.m || (e.kind && e.kind === by) || (e.kind !== over && !(by === '1.' && e.kind === '①') && !(!e.kind && GS.test(bare)))   // another point of the list
        || (gs && !GS.test(bare)) || PLACE.test(says) || colons(bare) > deep || (tell && says.indexOf(tell) > 0))) head = '';   // or it says its own place
      e.s = bare;
      if (!e.m && n && n.m && (!e.kind || n.kind !== e.kind) && (!/\d|A|一/.test(n.kind) || e.kind || e.top) && !asks(e.s) && e.s.length < 24) {
        head = e.s.replace(/^[注註]\s*[:：]\s*/, '').replace(/[:：]\s*$/, ''); by = e.kind; over = n.kind; gs = false; stray = clash = false; under = n.s.replace(NUMB, '').replace(BULLET, ''); deep = colons(under);
        tell = head.slice(-2); if (n.s.indexOf(tell) >= 0 || !/^[\u3400-\u9fff]{2}$/.test(tell)) tell = '';   // "Tilt推力" over "前", "后": then "Pivot推力" is another one
        return;
      }
      // a line without a number under a numbered one that has its own name: said to belong there by nothing but its place
      clash = !!head && (clash || (e.m && WHERE.test(says) && !WHERE.test(called(under))));   // it names a place itself, though it stands under another one
      stray = !head && e.m && !e.kind && !!last && last.m && !WHERE.test(says) && (!!last.kind || stray || PARTLY.test(called(last.s))) && !(GS.test(bare) && !last.kind && !PARTLY.test(called(last.s)));
      done.push({ s: e.s, head: head, guess: e.guess || muddled || (stray && !BARE.test(bare)) || clash });
      // "1.四方蓋與後殼GAP:0~0.6mm", and "Step:-0.5~0.5mm" on the next line: the same place
      var pl = !head && e.m && n && n.m && !n.kind && GS.test(n.s) && PLACE.exec(e.s); if (pl) { head = pl[1].replace(/[(（:：\s]+$/, ''); by = e.kind; over = ''; gs = true; tell = ''; deep = 1; under = n.s; }
    });
    return done;
  }
  /* A name on several lines ("整" / "机" / "规" / "格") is one word; a line with a value of its own ("配重:4.5kg") stays apart. */
  var TOOL = /[視视規规計计尺儀仪卡]$/;   // where the name of a tool ends: what follows on the next line is another one, or its make
  function nameIn(pg, c, tool) {
    return cellLines(pg, c).reduce(function (a, l) { var s = tight(l.s); return a + (a && ((tool && TOOL.test(a)) || (/^[^(（]*[:：]/.test(s) && !/[(（][^)）]*$/.test(a)) || !/[\u3400-\u9fff（(\/]$/.test(a) || /^[A-Za-z0-9]/.test(s)) ? ' ' : '') + s; }, '');
  }
  /* One cell over several rows where each row has its own tool, level with it: the line between them was left out. */
  function ownTool(pg, x, spec, my) {
    var ls = cellLines(pg, x).map(function (l) { return { s: tight(l.s), y: l.t[0].cy, h: l.t[0].size }; }); if (ls.length < 2 || !ls.every(function (l) { return TOOL.test(l.s); })) return '';
    if (ls.some(function (l, k) { return k && l.y - ls[k - 1].y < 1.8 * l.h; })) return '';   // lines of one block, not each beside its row
    var rows = strip(pg, spec.l, spec.r, x.t, x.b); if (rows.length !== ls.length) return '';
    var level = ls.every(function (l, k) { var r = rows[k], mid = (r.t + r.b) / 2; return Math.abs(l.y - mid) < Math.min(l.y - r.t, r.b - l.y); });
    return level ? ls.filter(function (l, k) { return my > rows[k].t && my < rows[k].b; }).map(function (l) { return l.s; })[0] || '' : '';
  }
  /* Is there a picture in the cell? */
  function pictured(pg, c) {
    return (pg.im || []).some(function (m) {
      var w = Math.min(m.r, c.r) - Math.max(m.l, c.l), h = Math.min(m.b, c.b) - Math.max(m.t, c.t);
      return w > 0 && h > 0 && w * h > 3000 && w * h > (m.r - m.l) * (m.b - m.t) * 0.6;
    });
  }
  /* The header of a page: on the forms with 參照圖面 it can be taller than elsewhere and goes on to that line at least,
   * on the forms with 類別／檢驗項目／檢查工具 down to the table: the part number can stand below 參照圖面. */
  function headOf(pg, C) {
    var ref = find(pg, /^[參参]照[圖图]面$/).map(function (t) { return cellAt(pg, t.cx, t.cy); }).filter(function (c) { return c.b < pg.h * 0.25 && c.b - c.t < pg.h * 0.06; })[0];   // not a caption over a drawing
    return Math.max(ref ? Math.max(pg.h * 0.13, ref.b) : 0, C ? Math.max(pg.h * 0.14, C.t < pg.h * 0.25 ? C.t : 0) : 0);
  }
  var FIRST = /第0*1[頁页]|^\d+-0*1$|^0*1(?:(?:\/|of)\d+)?$/i;   // "第1页共3页", "3-1", "1/3", "1 OF 3"
  function pageNo(pg) { return valueRight(pg, /^[頁页][碼码]$/).replace(/\s/g, ''); }
  /* One file can hold several SIPs one after the other, each with its own document number and its own first page. */
  function split(pages) {
    var out = [];
    pages.forEach(function (pg) {
      pg.drawnIn = []; pg.head = headOf(pg, headsC(pg));
      var no = valueRight(pg, /^文件[編编][號号]$/).replace(/\s+/g, ''), n = pageNo(pg), cur = out[out.length - 1];
      var old = no && out.filter(function (o) { return o.no === no; })[0];
      if (old) old.pages.push(pg);
      else if (!cur || (no && cur.no && FIRST.test(n))) out.push({ no: no, pages: [pg] });
      else { cur.pages.push(pg); cur.no = cur.no || no; }
    });
    // an enclosure with a number of its own but nothing to inspect stays with the SIP before it
    return out.reduce(function (l, o) {
      if (l.length && !o.pages.some(function (pg) { return find(pg, /檢驗標準|检验标准|檢驗內容|检验内容/).length; })) l[l.length - 1].pages = l[l.length - 1].pages.concat(o.pages); else l.push(o);
      return l;
    }, []);
  }
  function parse(pages, file) {
    var d = { type: 'SIP', file: file || '', docNo: '', rev: '', model: '', name: '', products: [], items: [], notes: [], warnings: [], sampling: null, processes: [], unread: [], figs: [] };
    var seen = {}, kept = {}, title = '', pageNos = {}, groups = {}, later = [], noBalls = [], noPart = {}, tabC = {}, otherNo = [], again = [], firsts = 0;
    pages.forEach(function (pg, pi) {
      if (!pg.texts.length && !pg.scan && !pg.hl.length && !(pg.im || []).length) return;   // an empty sheet
      pg.texts.forEach(function (t) { if (pg.scan || t.drawn) t.s = mend(t.s); }); pg.drawnIn = [];
      // the headings of the gap list with their unit: "GAP(mm)"
      pg.texts.forEach(function (t) { var h = /^(GAP|STEP)\s*[(（]\s*mm\s*[)）]?$/.exec(t.s.trim()); if (h) t.s = h[1]; });
      var C = headsC(pg); pg.head = headOf(pg, C); tabC[pi] = !!C;
      var ttl = (find(pg, /檢驗規範|检验规范|檢驗標準書|检验标准书/)[0] || {}).s || '';
      title += ' ' + ttl;
      var docNo = valueRight(pg, /^文件[編编][號号]$/) || (C && C.foot(/^文件[編编][號号]$/, /[A-Z]{2}.*\d/)) || ''; if (!d.docNo) d.docNo = docNo;
      if (!d.rev) d.rev = (C && !valueRight(pg, /^文件[編编][號号]$/) && C.foot(/^版本$/, /^[A-Z]\d+(\.\d+)?$/)) || revOf(pg);
      // a page of another document that did not say it is a first page: its limits stand under the wrong number
      if (docNo && docNo.replace(/\s/g, '') !== d.docNo.replace(/\s/g, '')) otherNo.push(pg.n || pi + 1);
      // counted from the first page once more under the same number or none: another SIP can have been joined to this one
      else if (!pg.scan && FIRST.test(pageNo(pg)) && (find(pg, /^(檢驗標準|检验标准|檢驗內容|检验内容)$/).length) && firsts++) again.push(pg.n || pi + 1);
      if (!d.model) d.model = valueRight(pg, /^[機机][種种]$/);
      if (!d.name) d.name = valueRight(pg, /^(品名|名[稱称])$/);
      var rev = revOf(pg); if (rev && rev !== d.rev && !(C && C.foot(/^版本$/, /^[A-Z]\d/))) d.warnings.push({ k: 'revDiffers', page: pg.n || pi + 1, v: rev });
      var no = valueRight(pg, /^[頁页][碼码]$/).replace(/\s/g, '').replace(/^第(\d+)[頁页][,，]?共(\d+)[頁页]$/, '$2-$1') || String(pi + 1); pageNos[pi] = no;   // "第2页 共3页" as Suzhou writes it: 3-2
      var ref = C && !d.kind && /(半)?成品/.exec(valueRight(pg, /^[參参]照[圖图]面$/)); if (ref) d.kind = ref[1] ? 'SFG' : 'FG';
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
        if (o.reps && o.reps.length) it.reps = o.reps;   // the reports its ▲ stand for
        if (o.own != null) it.own = o.own;   // it has a picture of its own, see figs
        if (!it.cls) it.flags.push('no-class');
        if (!it.method) it.flags.push('no-method');
        if (pg.scan) it.flags.push('scan-read');   // read from a picture: a person compares it with the paper
        else if (wasDrawnIn(it.spec) || wasDrawnIn(it.name)) it.flags.push('drawn-text');   // part of it was a drawing in the file
        // a lost ~ leaves "1.22.8" or "-90°-92°": numbers that cannot be trusted
        if (pg.scan && (/\d\.\d+\.\d/.test(it.spec) || /\d°?\s*-\s*\d/.test(it.spec) || /\d°\s*[+\-]?\d/.test(it.spec) || /∼/.test(it.spec)) && it.flags.indexOf('ocr-check') < 0) it.flags.push('ocr-check');
        var key = [it.no || '', it.group, it.name, it.spec, it.usl, it.lsl, it.applies.join(), it.own || ''].join('|').replace(/\s/g, ''); key = simp(key);
        function also(was) { if (was && was.reps) { if (it.reps) was.reps = was.reps.concat(it.reps); else delete was.reps; } }   // said twice, kept once: for the reports of both
        // two lines of one page with the same dimension are two places to measure
        if (seen[key] != null && (seen[key] !== pi || it.kind !== 'quant')) return also(kept[key]); if (seen[key] == null) { seen[key] = pi; kept[key] = it; }   // the appearance block repeats on every page
        // on a scan the repeat is not read letter for letter the same: a sentence of another page that differs by a letter or two is that sentence
        // (only where the page's part number was read: a page for another part says the same things, and they are its own)
        var near = pg.scan && partRead && !it.no && it.kind === 'qual' && d.items.filter(function (o) { return o.pi !== pi && !noPart[o.pi] && !o.no && o.kind === 'qual' && o.applies.join() === it.applies.join() && simp(o.group) === simp(it.group) && alike(simp(o.name + o.spec), simp(it.name + it.spec)); })[0];
        if (near) return also(near);
        d.items.push(it);
      }
      var sampText = textIn(pg, { l: 0, r: pg.w, t: pg.h * 0.7, b: pg.h }, ' '), planIn = !find(pg, /^(檢驗標準|检验标准)$/).length && planCell(pg); if (planIn) sampText = planIn;
      var sm = /(Z1\.4|GB\/?T ?2828(?:\.1)?|MIL-STD-105)(?:\s*[A-Z](?=\s))?\s*(S-[1-4]|III|II|I)?/.exec(sampText);
      if (!d.sampling && sm) {
        var aql = function (c) { var m = new RegExp(c + '[JN]?\\s*[:=]?\\s*(\\d+(?:\\.\\d+)?)').exec(sampText); return m ? +m[1] : null; };
        d.sampling = { plan: sm[1], level: sm[2] || '', MA: aql('MA'), MI: aql('MI'), CR: aql('CR') };
        // two levels, one for what is measured and one for the appearance: a report has room for one, so neither is taken
        // not the "GI" of "QTGI-GS01": a level stands by itself
        var LEVEL = /(^|[^A-Za-z0-9-])((?:S-[1-4]|G-?I{1,3})(?![A-Za-z0-9-])(?:[,\s]*AQL\s*[=:：]?\s*\d+(?:\.\d+)?)?)/g, levels = [], said = [], lm;
        while (planIn && (lm = LEVEL.exec(planIn))) {
          var lv = lm[2].replace(/[,\s]*AQL.*$/, '').replace(/^G-?/, 'G-'); if (levels.indexOf(lv) < 0) levels.push(lv);
          said.push((/[^.。；;，,()（）:：]{1,10}依照\s*$/.exec(planIn.slice(0, lm.index + lm[1].length)) || [''])[0].trim() + lm[2]);
        }
        // the general level without its G: "Z1.4 II", "一般水准II", "正常II单次抽样"
        var plain = planIn && (/^I+$/.exec(sm[2] || '') || (/(?:水[準准平]\s*[:：]?|正常|依照|按照?)\s*(I{1,3})(?![A-Za-z0-9])/.exec(planIn) || []).slice(1)); if (plain && plain[0] && levels.indexOf('G-' + plain[0]) < 0) { levels.push('G-' + plain[0]); said.unshift(plain[0]); }
        if (levels.length > 1) { d.sampling.level = ''; d.warnings.push({ k: 'sampTwo', page: no, s: said.join('；') }); }
        else if (levels.length) d.sampling.level = levels[0].replace(/^G-?/, '');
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
      if (C) {
        var catC = '', took = [C.spec], boxC = [], hasFig = 0;
        used.push({ l: C.l, r: pg.w, t: 0, b: pg.h });
        strip(pg, C.spec.l, C.spec.r, C.b, C.end).forEach(function (c) {
          var my = (c.t + c.b) / 2, ls = cellLines(pg, c), pic = pictured(pg, c); if (!ls.length && !pic) return;
          function at(k) { var x = k && cellAt(pg, k.x, my); if (!x || same(x, c)) return ''; took.push(x); return (k === C.tool && ownTool(pg, x, C.spec, my)) || nameIn(pg, x, k === C.tool); }   // '' where the sentence itself runs over that column
          var ball = '', names = [], gc = C.cat && cellAt(pg, C.cat.x, my);
          if (gc && same(gc, c) && !ls.some(function (l) { return DEMAND.test(l.s) || measured(l.s); })) return;   // a line across the whole table that asks for nothing: a note, see below
          var grp = gc && same(gc, c) ? '圖面註記' : at(C.cat), method = at(C.tool), over = same(cellAt(pg, C.tool.x, my), c);
          across(pg, C.item.l, C.item.r, my).forEach(function (p) {
            if (same(p, c)) return; took.push(p); var s = tight(textIn(pg, p, ''));
            if (gc && same(p, gc)) return;   // one cell over 類別 and 檢驗項目: the category is the name
            if (/^\d{1,2}$/.test(s)) ball = circled(s); else if (s) names.push(s);
          });
          took.push(c); grp = grp || catC; if (!gc || !same(gc, c)) catC = grp; var name = names.join(' ');
          // the sentence runs over the tool column: what stands before it is the tool, or the word "tool", not the name of a check
          if (over && SENSES.test(name)) { method = name; name = ''; } else if (over && /工具$/.test(name)) name = '';
          name = name || grp;
          var marks = C.cls.filter(function (k) { return inCell(pg, cellAt(pg, k.x, my)).some(function (t) { return /[▲△●✓√]/.test(t.s); }); }), cls = marks.length === 1 ? marks[0].k : '';   // two marks: a person chooses
          // which record the item is written in: said as the paper says it, and the item starts in those reports only
          var recs = C.rec.filter(function (k) { return inCell(pg, cellAt(pg, k.x, my)).some(function (t) { return /[▲△●✓√]/.test(t.s); }); }).map(function (k) { return k.s; }), samp = at(C.freq) || recs.join('、');
          var reps = REC_OF.filter(function (p) { return recs.some(function (s) { return p[1].test(s); }); }).map(function (p) { return p[0]; });
          var base = { no: ball, group: grp || name, cls: cls, method: method, samp: samp, reps: reps, mm: mm, flags: marks.length > 1 ? ['cls-two'] : [], words: !!method && SENSES.test(method), c: true };
          // "(色差值仅供参考)" stands behind the last value of the cell and speaks of others
          var ONLY = /[(（]([^()（）]{2,8}?)[僅仅]供[參参]考[)）]/g, refs = [], said = sentences(ls, base.words, name), bare = said.map(function (e) { return e.s.replace(ONLY, ''); }).join('\n');
          if (!base.words) said.forEach(function (e) { e.s = e.s.replace(ONLY, function (all, what) { if (bare.indexOf(what) < 0) return all; if (!refs.some(function (r) { return r.what === what; })) refs.push({ what: what, s: '(' + all.slice(1, -1) + ')' }); return ''; }); });
          var put = function (o) { refs.forEach(function (r) { if (o.name.indexOf(r.what) >= 0) { o.name += ' ' + r.s; o.spec += r.s; r.put = true; } }); add(o); };
          said.forEach(function (e) { if (e.s.trim()) emit(e.s, [name, e.head].filter(Boolean).join(' '), Object.assign({}, base, { head: e.head, flags: base.flags.concat(e.guess ? ['split-guess'] : []) }), forNames, put, d.products); });
          refs.forEach(function (r) { if (!r.put) d.notes.push({ page: no, s: r.s }); });
          if (pic) {   // a table of allowed defects that is a picture: nobody can read it here, but it can be opened from the report
            boxC.push({ pi: pi, page: no, own: pi + '.' + (++hasFig), box: { l: c.l, r: c.r, t: c.t, b: c.b } });
            add(Object.assign({}, base, { name: name + ':圖片內容（見附圖）', spec: '', own: pi + '.' + hasFig, flags: base.flags.concat('see-picture'), p: { kind: 'qual', flags: [] }, applies: forNames }));
          }
        });
        // what stands in the table and went into no item is shown, so that nothing is lost without a word
        blocksOf(pg.texts.filter(function (t) { return t.cx > C.l && t.cx < C.r && t.cy > C.b && t.cy < C.end && !/^[▲△●✓√]$/.test(t.s.trim()) && !took.some(function (k) { return t.cx > k.l && t.cx < k.r && t.cy > k.t - 1 && t.cy < k.b + 1; }); }))
          .forEach(function (l) { d.notes.push({ page: no, s: tight(l.s) }); });
        d.figs = d.figs.concat(boxC);
        // two values under one name: which place each belongs to is not said, or was not understood
        var mine = d.items.slice(first).filter(function (i) { return i.kind === 'quant'; });
        mine.forEach(function (i) { if (mine.some(function (x) { return x !== i && x.name === i.name && x.group === i.group && x.no === i.no; })) i.flags.push('same-name'); });
        C.rec.forEach(function (k) { REC_OF.forEach(function (p) { if (p[1].test(k.s) && d.processes.indexOf(p[0]) < 0) d.processes.push(p[0]); }); });
      }
      /* below the table: 實配 | 組裝檢測 | 實際組裝3PCS檢測確認 | ▲ */
      if (hd) find(pg, /^[組组][裝装][檢检][測测]$/).forEach(function (t) {
        var c = cellAt(pg, t.cx, t.cy), sc = cellAt(pg, c.r + 4, t.cy), tx = tight(textIn(pg, sc, '')), gc = tight(textIn(pg, cellAt(pg, c.l - 4, t.cy), '')), k = '';
        clsCols.forEach(function (x) { if (inCell(pg, cellAt(pg, x.x, t.cy)).some(function (m) { return /[▲△●✓√]/.test(m.s); })) k = k || x.k; });
        if (tx) add({ no: '', group: gc || t.s, name: tight(t.s) + ':' + tx, spec: tx, cls: k, method: '', samp: (/\d+\s*PCS/i.exec(tx) || [''])[0], applies: forNames, p: { kind: 'qual', flags: [] } });
      });
      /* table B (packing): 項目 | 檢驗內容 | 抽檢數 | 檢驗方式 */
      var hb = !hd && !C && find(pg, /^(檢驗內容|检验内容)$/)[0];
      if (hb) {
        var cb = column(pg, hb), nm = cellAt(pg, cb.l - 4, hb.cy), qt = cellAt(pg, cb.r + 4, hb.cy), mt = cellAt(pg, qt.r + 4, hb.cy);
        used.push({ l: 0, r: pg.w, t: cb.t - 2, b: pg.h });
        var rowsB = rowsOf(pg, cb), under = rowsB.length ? rowsB[rowsB.length - 1].b : cb.b;
        // a demand written across the sheet under the list ("must meet RoHS 2.0"): shown, not lost
        blocksOf(pg.texts.filter(function (t) { return t.cy > under && t.cy < pg.h * 0.97; })).forEach(function (l) { if (/符合|要求/.test(l.s)) d.notes.push({ page: no, s: tight(l.s) }); });
        rowsB.forEach(function (c) {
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
      blocksOf(pg.texts.filter(function (t) { return !t.rot && t.cy > (pg.head || pg.h * 0.13) && t.cy < pg.h * 0.97 && !used.some(function (u) { return t.cx > u.l && t.cx < u.r && t.cy > u.t && t.cy < u.b; }) && !(t.x > pg.w * 0.43 && t.x < pg.w * 0.53 && t.cy > pg.h * 0.78); }))
        .forEach(function (l) {
          var s = tight(l.s); if (!/[\u3400-\u9fff]{3,}|\d.*[±~]/.test(s)) return;
          if (RULE.test(s) && (!/^[\u3400-\u9fff]{1,5}[圖图]$/.test(s) || DEMAND.test(s) || /[參参依]照/.test(s))) later.push({ page: no, pi: pi, s: s, applies: forNames, xy: [[(l.x + l.r) / 2, l.y - l.size / 2]], drawn: !!l.drawn }); else d.notes.push({ page: no, s: s });
        });
      /* a dimension written along the drawing (turned text): only its value is compared with the table */
      pg.texts.forEach(function (t) {
        if (!t.rot || t.cy < (pg.head || pg.h * 0.13) || t.cy > pg.h * 0.97 || used.some(function (u) { return t.cx > u.l && t.cx < u.r && t.cy > u.t && t.cy < u.b; })) return;
        if (/\d\s*±\s*\d|[≤≥]\s*\d/.test(norm(t.s))) later.push({ page: no, pi: pi, s: tight(t.s), applies: forNames, xy: [[t.cx, t.cy]], drawn: !!t.drawn });
      });
      /* The picture of the page. Every item of the page points to it; an item with a balloon number points to its balloon,
       * when the drawing carries the number as text. Then both sides are compared: the table is where the numbers come from,
       * so a balloon without a line of the table, or a line whose balloon is not found, is said. */
      var top = 0, foot = pg.h * 0.955;
      pg.hl.forEach(function (l) { if (l[2] - l[1] < pg.w * 0.4) return; if (l[0] < pg.h * 0.2 && l[0] > top) top = l[0]; if (l[0] > pg.h * 0.9 && l[0] < foot) foot = l[0]; });
      top = hd ? cs.t : C ? C.t : top || pg.h * 0.13;
      var box = hd || C ? { l: 0, r: used[0].l, t: top, b: foot } : hb ? { l: 0, r: pg.w, t: top, b: used[0].t } : { l: 0, r: pg.w, t: top, b: foot };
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
    // the row of the table that says the same as a value beside a picture: limits, unit and direction. A row answers for one such value
    var taken = [], WAY = /前倾|后仰|顺旋|逆旋|gap|step/g, PUSH = /前后|左右|上下/g;
    function words(s) { return simp(norm(s)).toLowerCase().replace(/([前左上])[\/、和](?=[后右下])/g, '$1'); }
    function rowOf(p, s, push) {
      var ways = (words(s).match(WAY) || []).concat(push ? words(s).match(PUSH) || [''] : []); if (ways.indexOf('') >= 0) return null;
      return d.items.filter(function (i) {
        var t = words(i.name + ' ' + i.spec);
        return i.kind === 'quant' && i.usl === p.usl && i.lsl === p.lsl && i.unit === p.unit && taken.indexOf(i) < 0 && ways.every(function (w) { return t.indexOf(w) >= 0; });
      })[0];
    }
    // first the values that name the same push as their row, then the rest: "前后推" must not lose its row to "上下推" with the same limits
    later.forEach(function (n) {
      n.q = tabC[n.pi] ? parseSpec(n.s, true).filter(function (p) { return p.kind === 'quant'; }) : [];
      n.rows = n.q.map(function (p) { return rowOf(p, n.s, true); }); if (n.rows.length && n.rows.every(Boolean) && !later.some(function (o) { return o !== n && o.rows && o.s === n.s; })) taken = taken.concat(n.rows); else n.rows = null;
    });
    later.forEach(function (n) {
      // table C: compared by its limits, "14.0°±1.0°" on the drawing and "15.0°±1.0°" in the table are two values
      var q = n.q, rows = n.rows || q.map(function (p) { return rowOf(p, n.s); }), told = q.length > 0 && rows.every(Boolean);
      if (q.length && has.indexOf(bare(n.s)) >= 0) return;   // the same words beside two pictures
      if (told) { taken = taken.concat(n.rows ? [] : rows); has.push(bare(n.s)); }
      var b = bare(n.s), v = /\d+(\.\d+)?±\d+(\.\d+)?|[≤≥]\d+(\.\d+)?/.exec(norm(n.s).replace(/\s/g, ''));
      // the same value in a line of the table ("21±0.1" is not "1±0.1")
      var inTable = v && d.items.some(function (i) { var sp = norm(i.spec).replace(/\s/g, ''), k = sp.indexOf(v[0]); for (; k >= 0; k = sp.indexOf(v[0], k + 1)) if (!/[\d.]/.test(sp.charAt(k - 1))) return true; return false; });
      // a bare dimension is the same when its value is; a sentence when the table has its words
      if (q.length ? told && n.s.length < 24 : v && n.s.length < 20 ? inTable : has.some(function (h) { return h.indexOf(b) >= 0; })) return;
      has.push(b); n.s = n.s.replace(/^\d{1,2}[.、]\s*(?!\d)/, '');
      d.items.push({ no: '', page: n.page, pi: n.pi, xy: n.xy, group: '圖面註記', name: n.s, spec: n.s, unit: '', cls: '', method: '', kind: 'qual', samp: '', flags: ['no-class', 'no-method', 'from-picture'].concat(n.drawn ? ['drawn-text'] : [], /[≤≥±]$/.test(n.s) ? ['see-picture'] : [], (q.length ? !told : v && !inTable) ? ['fig-differs'] : [], pages[n.pi] && pages[n.pi].scan ? ['scan-read'] : []), applies: n.applies });
    });
    // the notes of a picture stand after the lines of their own page, so the pages run in order (7-1 ... 7-1, 7-2 ...)
    d.items.forEach(function (i, n) { i.seq = n; });
    d.items.sort(function (a, b) { return a.pi - b.pi || a.seq - b.seq; });
    d.items.forEach(function (i) { delete i.seq; });
    if (again.length) d.warnings.push({ k: 'firstAgain', page: again.join(', ') });
    if (otherNo.length) d.warnings.push({ k: 'docDiffers', page: otherNo.join(', ') });
    if (noBalls.length) d.warnings.push({ k: 'balloonPicture', page: noBalls.join(', ') });
    /* where an item is in the picture of its page, 0..1 from the top left corner of the picture */
    var boxOf = {}; d.figs.forEach(function (f) { if (!f.own) boxOf[f.pi] = f.box; });
    d.items.forEach(function (i) {
      var bx = boxOf[i.pi];
      i.at = bx && i.xy && !i.own ? i.xy.map(function (p) { return [r3((p[0] - bx.l) / (bx.r - bx.l)), r3((p[1] - bx.t) / (bx.b - bx.t))]; }).filter(function (p) { return p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1; }) : [];
      delete i.xy;
    });
    // the columns of the table say which records it is written for
    var forms = d.processes.length > 0; PROC_OF.forEach(function (p) { if (p[1].test(title) && d.processes.indexOf(p[0]) < 0) d.processes.push(p[0]); });
    // with ▲ in them, only those reports are ticked (2026-12-30); a heading alone, or a title, is a hint and no more
    d.marked = REC_OF.map(function (p) { return p[0]; }).filter(function (p) { return d.items.some(function (i) { return (i.reps || []).indexOf(p) >= 0; }); });
    if (d.marked.length) { if (d.marked.length < 4) d.warnings.push({ k: 'markedReports', procs: d.marked.slice() }); }
    else if (forms && d.processes.length < 4) d.warnings.push({ k: 'someReports', procs: d.processes.slice() });
    // "Column/Base/Vesa" with one part number: the others stand in a picture or nowhere
    var kinds = (d.model.match(/column|riser|base|vesa|支架|底[盤盘座]/gi) || []).length, count = d.products.reduce(function (n, p) { return n + p.nos.length; }, 0);
    if (forms && count && kinds > count) d.warnings.push({ k: 'partsFewer', n: kinds });
    if (!d.processes.length) d.processes = ['FAI', 'IPQC', 'FQC', 'OQC'];
    d.docNo = d.docNo.replace(/\s+/g, ''); d.rev = d.rev.replace(/\s+/g, ''); d.model = d.model.replace(/\s+/g, ' ');
    if (pages.some(function (pg) { return pg.scan; })) d.warnings.unshift({ k: 'scanned' });
    if (!d.rev) d.warnings.push({ k: 'noRev' });
    if (!d.products.length) d.warnings.push({ k: 'noPart' });
    return d;
  }
  function r3(x) { return Math.round(x * 1000) / 1000; }
  function circled(s) { var n = +s; return n >= 1 && n <= 20 ? String.fromCharCode(0x245f + n) : s; }

  /* The sampling plan written in a cell of a packing list, in one line. */
  function planCell(pg) {
    var t = pg.texts.filter(function (t) { return t.cy > (pg.head || pg.h * 0.14) && /Z1\.4|2828|STD-105/.test(t.s); })[0]; if (!t) return '';
    return textIn(pg, cellAt(pg, t.cx, t.cy), '').replace(/[＝]/g, '=').replace(/[Ⅰ]/g, 'I').replace(/[Ⅱ]/g, 'II').replace(/[Ⅲ]/g, 'III').replace(/，/g, ',').replace(/\s+/g, ' ');
  }
  function emit(txt, name, base, forNames, add, prods) {
    // numbered sentences in one cell: "1.外露螺丝无异； 2.不可浮头"
    var parts = /^\d[.、][^\d]/.test(txt) ? txt.split(/\s*[；;]?\s*(?=\d[.、][^\d])/).filter(function (x) { return x.trim(); }) : [txt];
    parts.forEach(function (one) {
      var spot = '', of = '', ends = false;
      one = one.replace(/^\d[.、]\s*(?!\d)/, '').replace(/[；;]\s*$/, '');
      (base.words ? [{ label: '', kind: 'qual', text: one, flags: [], unit: '' }] : parseSpec(one, base.c, base.c ? name : '')).forEach(function (p, k, all) {
        // a number of the sentence that went into no limit: the paper says more than what was read
        if (base.c && !base.words && (p.kind === 'quant' || all.length === 1) && leftOver(all) && p.flags.indexOf('split-guess') < 0) p.flags.push('split-guess');
        // "四方蓋與後殼GAP:0~0.6；Step:-0.5~0.5": the same place, until another one is named
        if (base.c && p.kind === 'quant') {
          // "四方蓋與後殼：前傾 1~5；後仰 2~6", "整機順旋 90~94；逆旋 -4~0": what the sentence begins with holds for the rest
          if (!k) { var over = /^([^:]*[\u3400-\u9fff]{2}):\s*([^:]+)$/.exec(p.label) || /^([整单單][机機])([^:]+)$/.exec(p.label); if (over && !/^[注註]/.test(over[1]) && !/^(?:GAP|STEP)$/i.test(over[2])) { of = over[1]; ends = p.colon; } }
          else if (of && p.colon === ends && p.label.indexOf(':') < 0 && !WHERE.test(p.label)) p.label = p.label ? of + ' ' + p.label : p.label;
          else if (of && (p.label.indexOf(':') >= 0 || WHERE.test(p.label))) of = '';
          else if (k && !base.head && !WHERE.test(p.label) && all[0].kind === 'quant' && WHERE.test(all[0].label) && !/^(?:GAP|STEP)$/i.test(p.label) && p.flags.indexOf('split-guess') < 0) p.flags.push('split-guess');
          var pl = PLACE.exec(p.label); if (pl) { spot = pl[1].replace(/[(（:：\s]+$/, ''); if (base.head && p.flags.indexOf('split-guess') < 0) p.flags.push('split-guess'); }
          else if (spot && /^(?:GAP|STEP)$/i.test(p.label)) p.label = spot + ' ' + p.label;
          p.label = p.label.replace(/([\u3400-\u9fff]{2})[需应應须須为為]$/, '$1');   // "高度尺寸需<0.3"
        }
        var flags = p.flags, applies = forNames, full;
        // "(90°) Gap 0.2~0.5；Step -0.3~0.2": what the line begins with holds for all of it
        var lead = base.c && k && p.kind === 'quant' && /^\s*[(（]([^()（）]{1,8})[)）]/.exec(one); if (lead && !/^\(/.test(p.label) && (/\d/.test(lead[1]) || /^(?:GAP|STEP)?$/i.test(p.label))) p.label = '(' + lead[1] + ')' + p.label;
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
          if (p.label && !/^[①-⑳]$/.test(p.label)) name = '';   // "尺寸 ①": a number alone names nothing
        }
        if (p.kind === 'qual') full = name + ':' + p.text;
        else full = [p.single && !/單體|单体/.test(name) ? '單體' : '', name, p.label && p.label !== name ? p.label : '', p.times ? '(' + p.times + '處)' : '', p.where ? '(' + p.where + ')' : ''].filter(Boolean).join(' ');
        add(Object.assign({}, base, { name: full, spec: (base.head ? base.head + ' ' : '') + one, p: p, applies: applies }));
        // "0.7~1.3kgf(檔點不可有干涉)": the second demand is judged by itself
        if (base.c && p.kind === 'quant' && /不可|不能|不得|不允|必[須须]/.test(p.where || '')) add(Object.assign({}, base, { name: name + ':' + p.where.replace(/^[注註]\s*[:：]\s*/, ''), spec: p.where, p: { kind: 'qual', flags: [], unit: '' }, applies: applies }));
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

  var api = { readPage: readPage, split: split, parse: parse, fill: fill, parseSpec: parseSpec, isSip: isSip, norm: norm };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.QcSip = api;
})(typeof window !== 'undefined' ? window : this);
