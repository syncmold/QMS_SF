/* A SIP page that is only a picture - a scan, or a print whose letters became outlines - made into the same page
 * object lib/sip.js reads from a PDF with text: ruling lines from the pixels, words from recognition (lib/ocr.js).
 *
 *   QcScan.page(canvas, K, onProgress) -> Promise<page>   K: pixels per page unit; the page of a PDF is 1684 units wide
 *   QcScan.head(list)                  -> does the top of the page read like a SIP      list: QcOcr.read of the top strip
 *   QcScan.skew(img) / lines(img, K) / texts(list, K) / fix(page): the steps, on their own for the tests
 *
 * The recognition model knows simplified and common traditional characters. Where the form is written in traditional
 * characters it leaves letters out (檢, 準, 規, 範, 項, 邊 ...). Headings are therefore found by their place in the form,
 * numbers are kept as read, and every line of such a page is marked for a person to compare with the paper.
 */
(function (root) {
  'use strict';

  /* ---------- pixels ---------- */
  /* How light the paper is (0-255): the most common light value. A scan is rarely pure white. */
  function paperOf(img) {
    var d = img.data, n = img.width * img.height, hist = new Uint32Array(64), step = Math.max(1, Math.floor(n / 400000)) * 4, best = 63;
    for (var k = 0; k < n * 4; k += step) hist[(d[k] * 3 + d[k + 1] * 6 + d[k + 2]) / 40 | 0]++;
    for (var i = 32; i < 64; i++) if (hist[i] > hist[best]) best = i;
    return Math.min(255, best * 4 + 4);
  }
  /* Pixels darker than the paper by `by`: 65 is ink (letters, shapes); 28 also takes the hairlines of a table, which a
   * scanner makes light grey. */
  function darkOf(img, by) {
    var d = img.data, n = img.width * img.height, out = new Uint8Array(n), limit = (paperOf(img) - (by || 65)) * 10;
    for (var i = 0, k = 0; i < n; i++, k += 4) if (d[k] * 3 + d[k + 1] * 6 + d[k + 2] < limit) out[i] = 1;
    return out;
  }
  /* Hairlines. A scanner spreads a thin line over two rows of pixels, each only a little darker than the paper, so two
   * neighbours are weighed together: h for level lines (a pixel and the one below it), v for upright ones (the one beside it). */
  function softOf(img, T) {
    var d = img.data, W = img.width, n = W * img.height, paper = paperOf(img) * 10, less = new Int16Array(n), h = new Uint8Array(n), v = new Uint8Array(n);
    T = T || 300;
    for (var i = 0, k = 0; i < n; i++, k += 4) { var x = paper - (d[k] * 3 + d[k + 1] * 6 + d[k + 2]); less[i] = x > 0 ? x : 0; }
    for (i = 0; i < n; i++) { if (less[i] + (i + W < n ? less[i + W] : 0) >= T) h[i] = 1; if (less[i] + (i + 1 < n ? less[i + 1] : 0) >= T) v[i] = 1; }
    return { h: h, v: v };
  }
  /* Runs of dark pixels along rows (or columns): [line, from, to]. A few light pixels inside (gap, 1 if not given) do not
   * end a run: noise breaks a scanned hairline into pieces. */
  function runs(dark, W, H, across, min, gap) {
    var out = [], N = across ? H : W, M = across ? W : H, a = across ? W : 1, b = across ? 1 : W;
    for (var n = 0; n < N; n++) {
      var s = -1, last = -1, base = n * a;
      for (var m = 0; m <= M; m++) {
        var on = m < M && dark[base + m * b];
        if (on) { if (s < 0) s = m; last = m; }
        else if (s >= 0 && (m - last > (gap || 1) || m === M)) { if (last - s + 1 >= min) out.push([n, s, last]); s = -1; }   // also a run that reaches the edge
      }
    }
    return out;
  }
  /* How far the picture is turned, in degrees (clockwise positive): the turn at which the long strokes fall on the fewest rows. */
  function skew(img) {
    var W = img.width, H = img.height, R = runs(softOf(img).h, W, H, true, 60), pad = Math.ceil(W * 0.04) + 2, bins = new Float64Array(H + 2 * pad);
    if (R.length < 20) return 0;
    function score(t) {
      bins.fill(0);
      for (var i = 0; i < R.length; i++) { var r = R[i]; bins[Math.round(r[0] - (r[1] + r[2]) / 2 * t) + pad] += r[2] - r[1]; }
      var s = 0; for (i = 0; i < bins.length; i++) s += bins[i] * bins[i];
      return s;
    }
    function best(from, to, step) { var b = from, bs = -1; for (var a = from; a <= to + 1e-9; a += step) { var s = score(Math.tan(a * Math.PI / 180)); if (s > bs) { bs = s; b = a; } } return [b, bs]; }
    var c = best(-2, 2, 0.1), f = best(c[0] - 0.1, c[0] + 0.1, 0.02);
    return f[1] > score(0) * 1.15 ? Math.round(f[0] * 100) / 100 : 0;
  }
  /* Thin straight strokes: runs of neighbouring rows are one stroke; what is thicker than a line (a row of letters, a photo,
   * a filled shape) is none. How thick is measured across the stroke at many places and the middle value counts: a letter
   * that touches a line does not make the line thick, and the ragged edge of a row of letters is not thin. */
  function strokes(dark, W, H, across, min, thick, gap) {
    var R = runs(dark, W, H, across, min, gap), open = [], done = [], k = 0;
    while (k < R.length) {
      var n = R[k][0], row = []; while (k < R.length && R[k][0] === n) row.push(R[k++]);
      var keep = [];
      open.forEach(function (g) { if (g.last >= n - 1) keep.push(g); else done.push(g); });
      open = keep;
      row.forEach(function (r) {
        // of about the same length: a letter that touches a line is not part of the line, and must not make it look thick
        var g = open.filter(function (o) { return o.last >= n - 1 && Math.min(o.b, r[2]) - Math.max(o.a, r[1]) >= Math.max(o.b - o.a, r[2] - r[1]) * 0.6; })[0];
        if (g) { g.last = n; g.a = Math.min(g.a, r[1]); g.b = Math.max(g.b, r[2]); }
        else open.push({ first: n, last: n, a: r[1], b: r[2] });
      });
    }
    var step = across ? W : 1, along = across ? 1 : W, N = across ? H : W;
    return done.concat(open).filter(function (g) {
      if (g.last - g.first >= thick) return false;
      var t = [], len = g.b - g.a, cnt = Math.min(31, Math.max(5, Math.round(len / 6)));
      for (var s = 0; s < cnt; s++) {
        var m = Math.round(g.a + len * (s + 0.5) / cnt), n0 = -1, n;
        for (n = g.first; n <= g.last && n0 < 0; n++) if (dark[n * step + m * along]) n0 = n;   // a light pixel of a broken line: no measure here
        if (n0 < 0) continue;
        var up = n0, dn = n0;
        while (up > 0 && n0 - up <= thick && dark[(up - 1) * step + m * along]) up--;
        while (dn < N - 1 && dn - n0 <= thick && dark[(dn + 1) * step + m * along]) dn++;
        t.push(dn - up + 1);
      }
      if (t.length < 3) return false;
      t.sort(function (p, q) { return p - q; });
      g.th = t[t.length >> 1];
      return g.th <= thick;
    }).map(function (g) { return [(g.first + g.last) / 2, g.a, g.b, g.th]; });   // [where, from, to, how thick]
  }
  /* Pieces of one line - side by side, or end to end - become one; the longest piece says where the line is. */
  function joined(L, gap, wide) {
    var out = [], by = {};
    L.slice().sort(function (a, b) { return (b[2] - b[1]) - (a[2] - a[1]); }).forEach(function (l) {
      var k = Math.round(l[0] / 8), p = null;
      for (var n = k - 1; n <= k + 1 && !p; n++) p = (by[n] || []).filter(function (o) { return Math.abs(o[0] - l[0]) < wide && l[1] <= o[2] + gap && l[2] >= o[1] - gap; })[0];
      if (p) { p[1] = Math.min(p[1], l[1]); p[2] = Math.max(p[2], l[2]); p[3] = Math.max(p[3] || 1, l[3] || 1, Math.abs(p[0] - l[0]) + ((p[3] || 1) + (l[3] || 1)) / 2); }
      else { p = l.slice(); out.push(p); (by[k] = by[k] || []).push(p); }
    });
    return out;
  }
  /* Ruling lines of a picture, in page units. A long stroke is a line. A short one is a line when both its ends stand on
   * lines already found - the side of a small cell does, the stroke of a letter does not. */
  function lines(img, K) {
    var W = img.width, H = img.height, dark = darkOf(img), faint = darkOf(img, 28), soft = softOf(img), weak = softOf(img, 220), thick = Math.round(7 * K);
    // A line of a table ends on other lines. Only a long one is taken on its own: on a blurred page the top strokes of a
    // few letters side by side run together into a "line" of 60 units and more.
    var strong = 120 * K, tol = 1.6 * K, wide = 2 * K + 0.5, h = [], v = [];
    /* Strokes are looked for twice. Strictly, for lines of any length. And leniently - fainter, and through the small gaps
     * that noise makes in a scanned hairline - for long lines only: looked at that leniently, a letter joins up with the
     * line next to it. A blurred line is several pixels wide and comes as several strokes side by side: within 2 page
     * units they are one line. */
    function found(across, min) {
      var m = across ? 'h' : 'v';
      var far = joined(strokes(weak[m], W, H, across, min, thick, 3), 4 * K, wide).filter(function (l) { return l[2] - l[1] >= strong; });
      return joined(strokes(soft[m], W, H, across, min, thick).concat(far), 4, wide);
    }
    var hc = found(true, Math.round(14 * K)), vc = found(false, Math.round(8 * K));
    hc = hc.filter(function (l) { if (l[2] - l[1] >= strong) { h.push(l); return false; } return true; });
    vc = vc.filter(function (l) { if (l[2] - l[1] >= strong) { v.push(l); return false; } return true; });
    /* Does a stroke end on a line? It has to reach the middle of the line: a divider goes through the whole thickness of
     * the line it meets, the stroke of a letter in a tight row stops short of it. dir: -1 for the stroke's first end. */
    function on(list, pos, at, dir) {
      return list.some(function (o) { var e = (at - o[0]) * dir, half = (o[3] || 2) / 2; return e >= -1.5 && e <= half + tol && o[1] - tol <= pos && o[2] + tol >= pos; });
    }
    for (var round = 0, more = true; more && round < 8; round++) {
      more = false;
      vc = vc.filter(function (l) { if (on(h, l[0], l[1], -1) && on(h, l[0], l[2], 1)) { v.push(l); more = true; return false; } return true; });
      hc = hc.filter(function (l) { if (on(v, l[0], l[1], -1) && on(v, l[0], l[2], 1)) { h.push(l); more = true; return false; } return true; });
    }
    function unit(l) { return [l[0] / K, l[1] / K, (l[2] + 1) / K]; }
    /* ink in a cell, m page units in from its lines. soft: the light grey of a scanned hairline counts too (a balloon's circle). */
    function count(c, m, soft) {
      var x0 = Math.max(0, Math.round((c.l + m) * K)), x1 = Math.min(W, Math.round((c.r - m) * K)), y0 = Math.max(0, Math.round((c.t + m) * K)), y1 = Math.min(H, Math.round((c.b - m) * K)), n = 0, bx = null, px = soft ? faint : dark;
      for (var y = y0; y < y1; y++) for (var x = x0, i = y * W + x0; x < x1; x++, i++) if (px[i]) { n++; if (!bx) bx = { x0: x, x1: x, y0: y, y1: y }; else { if (x < bx.x0) bx.x0 = x; if (x > bx.x1) bx.x1 = x; bx.y1 = y; } }
      return { n: n, box: bx };
    }
    /* A number in a circle: ink all the way round its box, none in the corners, and ink in the middle.
     * (A D has ink in two corners, an O is empty inside, a C or a G is open on one side.) */
    function ring(b, soft) {
      var px = soft ? faint : dark;
      var w = b.x1 - b.x0 + 1, hh = b.y1 - b.y0 + 1; if (w < 6 * K || w / hh < 0.8 || w / hh > 1.25) return false;
      var cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, N = 64, band = Math.max(3, Math.round(w * 0.14)), hit = 0, x, y;
      function at(ax, ay) { ax = Math.round(ax); ay = Math.round(ay); return ax >= 0 && ay >= 0 && ax < W && ay < H && !!px[ay * W + ax]; }
      for (var a = 0; a < N; a++) {
        var ok = false, co = Math.cos(a * 2 * Math.PI / N), si = Math.sin(a * 2 * Math.PI / N);
        for (var d = 0; d <= band && !ok; d++) ok = at(cx + (w / 2 - d) * co, cy + (hh / 2 - d) * si);
        if (ok) hit++;
      }
      if (hit < N - 2) return false;
      var k = Math.max(2, Math.round(w * 0.12)), corner = 0, inner = 0;
      for (y = 0; y < k; y++) for (x = 0; x < k; x++) corner += px[(b.y0 + y) * W + b.x0 + x] + px[(b.y0 + y) * W + b.x1 - x] + px[(b.y1 - y) * W + b.x0 + x] + px[(b.y1 - y) * W + b.x1 - x];
      if (corner > 2) return false;
      for (y = b.y0; y <= b.y1; y++) for (x = b.x0; x <= b.x1; x++) { var ex = (x - cx) / (w * 0.29), ey = (y - cy) / (hh * 0.29); if (ex * ex + ey * ey <= 1 && px[y * W + x]) inner++; }
      return inner >= w * hh * 0.02;
    }
    /* the shapes in a cell, one under the other: rows of ink between rows without */
    function blobs(c, m) {
      var x0 = Math.max(0, Math.round((c.l + m) * K)), x1 = Math.min(W, Math.round((c.r - m) * K)), y0 = Math.max(0, Math.round((c.t + m) * K)), y1 = Math.min(H, Math.round((c.b - m) * K)), out = [], cur = null;
      for (var y = y0; y < y1; y++) {
        var n = 0, a = -1, b = -1;
        for (var x = x0, i = y * W + x0; x < x1; x++, i++) if (dark[i]) { n++; if (a < 0) a = x; b = x; }
        if (!n) { cur = null; continue; }
        if (!cur) out.push(cur = { x0: a, x1: b, y0: y, y1: y, n: 0 });
        cur.n += n; cur.y1 = y; if (a < cur.x0) cur.x0 = a; if (b > cur.x1) cur.x1 = b;
      }
      return out;
    }
    /* A cell that is struck out: one stroke from corner to corner and little else. */
    function struck(c) {
      var x0 = Math.round((c.l + 2) * K), x1 = Math.round((c.r - 2) * K), y0 = Math.round((c.t + 2) * K), y1 = Math.round((c.b - 2) * K), n = Math.max(x1 - x0, y1 - y0), r = Math.round(1.5 * K);
      if (x1 - x0 < 8 * K || y1 - y0 < 4 * K || count(c, 2).n > n * 5 * K) return false;
      return [0, 1].some(function (down) {
        for (var i = 0, hit = 0; i <= n; i++) {
          var x = Math.round(x0 + (x1 - x0) * i / n), y = Math.round(down ? y0 + (y1 - y0) * i / n : y1 - (y1 - y0) * i / n), on = false;
          for (var q = -r; q <= r && !on; q++) if (y + q >= 0 && y + q < H && dark[(y + q) * W + x]) on = true;
          if (on) hit++;
        }
        return hit >= n * 0.8;
      });
    }
    return { v: v.map(unit), hl: h.map(unit), ink: function (c) { return count(c, 2).n > 10 * K; }, count: count, ring: ring, blobs: blobs, struck: struck };
  }

  /* ---------- words ---------- */
  function overlap(a, b) { return Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > Math.min(a.w, b.w) * 0.5 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > Math.min(a.h, b.h) * 0.5; }
  /* What recognition gets wrong the same way every time: 土 for ±, a space after the dot of a part number, a number glued to the word before it. */
  function clean(s) {
    return String(s).replace(/([\d°])\s*[土士]\s*(?=\d)/g, '$1±').replace(/([A-Z0-9])\.\s+(?=[A-Z0-9])/g, '$1.').replace(/([A-Za-z]{3,})(\d+(?:\.\d+)?\s*±)/g, '$1 $2')
      .replace(/^gap$/i, 'GAP').replace(/^step$/i, 'STEP').replace(/^(MA|MI|CR)[.,:·']+$/, '$1').replace(/\^(?=°)/g, '').replace(/(\d)\^(?=±)/g, '$1°').replace(/(\d|°)\s*\^\s*(?=[+\-]?\d)/g, '$1∼')   // "^" is a "~" or a "°" read badly; "∼" marks the guess
      .replace(/土(?=\s*\d)/g, '±').replace(/(^|[^A-Za-z0-9])O(?=\s*mm)/g, '$10')                                    // "土38", "Omm"
      .replace(/^([A-Z])[lI](?=\.\d+$)/, function (m, a) { return a + '1'; })                                       // "Al.0"
      .replace(/([\dA-Za-z°])\s*[:：](?=\s*[\u3400-\u9fff\/]{1,8}[:：])/g, '$1；').trim();                        // "…kgf：上拉：…": the first colon is a semicolon
  }
  function word(s, x, y, w, h, rot) {
    return rot ? { s: s, x: x + w * 0.8, y: y + h, w: h, size: w * 0.8, rot: true, dir: 1, cx: x + w / 2, cy: y + h / 2, ocr: true }
      : { s: s, x: x, y: y + h * 0.8, w: w, size: h * 0.75, rot: false, dir: 0, cx: x + w / 2, cy: y + h / 2, ocr: true };
  }
  /* What recognition read, as texts of a page. Tiles overlap: of two readings of the same place the whole and longer one stays. */
  function texts(list, K) {
    var kept = [];
    list.filter(function (t) { return t.s && t.score >= 0.5; }).sort(function (a, b) { return (a.cut ? 1 : 0) - (b.cut ? 1 : 0) || Math.max(b.w, b.h) - Math.max(a.w, a.h); }).forEach(function (t) {
      if (!kept.some(function (k) { return !k.rot === !t.rot && overlap(k, t); })) kept.push(t);
    });
    // a short word standing upright reads as nonsense in the pass for turned text; the same place read level wins
    kept = kept.filter(function (t) { return !t.rot || !kept.some(function (k) { return !k.rot && overlap(k, t) && k.score >= t.score - 0.05; }); });
    return kept.map(function (t) { return word(clean(t.s), t.x / K, t.y / K, t.w / K, t.h / K, t.rot); });
  }

  /* ---------- the form ---------- */
  function cellAt(pg, x, y) {
    var c = { l: 0, r: pg.w, t: 0, b: pg.h };
    pg.v.forEach(function (l) { if (l[1] <= y + 1 && l[2] >= y - 1) { if (l[0] < x && l[0] > c.l) c.l = l[0]; if (l[0] > x && l[0] < c.r) c.r = l[0]; } });
    pg.hl.forEach(function (l) { if (l[1] <= x + 1 && l[2] >= x - 1) { if (l[0] < y && l[0] > c.t) c.t = l[0]; if (l[0] > y && l[0] < c.b) c.b = l[0]; } });
    return c;
  }
  function inCell(pg, c) { return pg.texts.filter(function (t) { return t.cx > c.l && t.cx < c.r && t.cy > c.t - 1 && t.cy < c.b + 1; }); }
  function said(pg, c) { return inCell(pg, c).sort(function (a, b) { return Math.round((a.cy - b.cy) / 6) || a.x - b.x; }).map(function (t) { return t.s; }).join(''); }
  function had1(t, c) { return !(t.s.length === 1 && t.cx > c.l && t.cx < c.r && t.cy > c.t - 1 && t.cy < c.b + 1); }
  function put(pg, c, s) {
    pg.texts = pg.texts.filter(function (t) { return !(t.cx > c.l && t.cx < c.r && t.cy > c.t - 1 && t.cy < c.b + 1); });
    var h = Math.min(12, c.b - c.t - 2), w = Math.min(c.r - c.l - 4, s.length * h);
    pg.texts.push(word(s, (c.l + c.r - w) / 2, (c.t + c.b - h) / 2, w, h, false));
  }
  var PAIRS = '檢检驗验標标準准項项頂项類类別别樣样數数內内編编號号頁页碼码機机種种質质規规範范貨货進进製制庫库組组裝装測测實实稱称', FOLD = {};
  for (var fi = 0; fi < PAIRS.length; fi += 2) FOLD[PAIRS[fi]] = PAIRS[fi + 1];
  function fold(s) { return String(s).replace(/\s/g, '').replace(/[㐀-鿿]/g, function (c) { return FOLD[c] || c; }); }
  /* o is v with letters left out */
  function within(o, v) { var k = 0; for (var i = 0; i < v.length && k < o.length; i++) if (v[i] === o[k]) k++; return o.length > 0 && k === o.length; }
  var GROUPS = ['外觀', '功能', '整機', '標注尺寸檢測', '實配', '包裝檢驗', '尺寸'];
  var KIND = /首件|成品|出[貨货]|[進进]料|[製制]程|入[庫库]|巡[檢检]|包[裝装]/, TOP = ['文件編號', '版本', '頁碼', '機種', '料號', '品名', '主要材質'];
  function titled(s) { return KIND.test(s) && !/[檢检][驗验][規规][範范]/.test(s) ? s.replace(/[规規范範检檢验驗書书\s]+$/, '') + '檢驗規範' : s; }
  /* Headings the recognition cannot spell are written out by their place in the form (the Suzhou form):
   * the title, the labels of the head, 類別 | 檢驗項目 | 檢驗標準 | 檢驗方法/工具 | 抽樣數 and 項目 | 檢驗內容 | 抽檢數 | 檢驗方式. */
  function fix(pg) {
    pg.texts.forEach(function (t) { if (!t.rot && t.cy < pg.h * 0.14) t.s = titled(t.s); if (/^[組组][裝装装][檢检]?[測测]$/.test(t.s)) t.s = '組裝檢測'; });
    var seen = {};
    pg.texts.slice().forEach(function (t) {
      if (t.rot || t.cy > pg.h * 0.16) return;
      var c = cellAt(pg, t.cx, t.cy), key = [c.l, c.t].join(); if (seen[key] || c.r - c.l > 150) return; seen[key] = 1;
      var s = fold(said(pg, c)); if (!s || s.length > 5) return;
      var hit = TOP.filter(function (v) { var f = fold(v); return s === f || (within(s, f) && s.length * 2 >= f.length); });
      if (!hit.length && /^.?码$/.test(s)) hit = ['頁碼'];   // no other label of the head ends in 碼
      if (hit.length === 1 && fold(hit[0]) !== s || (hit.length === 1 && inCell(pg, c).length > 1)) put(pg, c, hit[0]);
    });
    var anchor = pg.texts.filter(function (t) { return !t.rot && /^抽[样检]?数$|^[样检]数$/.test(fold(t.s)); })[0];
    if (!anchor) {
      var ma = pg.texts.filter(function (t) { return t.s === 'MA' && pg.texts.some(function (o) { return o.s === 'MI' && Math.abs(o.cy - t.cy) < 6 && o.cx > t.cx; }); })[0];
      if (ma) { var mc = cellAt(pg, ma.cx, ma.cy), ac = cellAt(pg, mc.l - 3, ma.cy); anchor = { cx: (ac.l + ac.r) / 2, cy: (ac.t + ac.b) / 2 }; }
    }
    if (!anchor) return pg;
    var a = cellAt(pg, anchor.cx, anchor.cy), my = (a.t + a.b) / 2, left = [], x = a.l - 3;
    while (x > 0 && left.length < 6) { var c = cellAt(pg, x, my); left.push(c); if (c.l <= 0) break; x = c.l - 3; }
    if (!left.length) return pg;
    if (left[0].r - left[0].l > pg.w * 0.35) {            // the packing page: 項目 | 檢驗內容 | 抽檢數 | 檢驗方式
      put(pg, left[0], '檢驗內容'); put(pg, a, '抽檢數');
      if (left[1]) put(pg, left[1], '項目');
      var way = cellAt(pg, a.r + 3, my); if (way.r > a.r + 6) put(pg, way, '檢驗方式');
      pg.head = { l: left[left.length - 1].l, t: a.t, kind: 'B' };
    } else if (left.length >= 3) {
      put(pg, a, '抽樣數'); put(pg, left[1], '檢驗標準'); put(pg, left[2], '檢驗項目');
      if (left[3]) put(pg, left[3], '類別');
      pg.head = { l: (left[3] || left[2]).l, t: a.t, b: a.b, r: a.r, item: left[2], spec: left[1], kind: 'A' };
      /* the headings of the groups stand upright, letter under letter: recognition gets some of the letters */
      var gs = {};
      pg.texts.slice().forEach(function (t) {
        if (t.rot || t.cy < a.b || t.cx < pg.head.l || t.cx > left[1].l) return;
        var c = cellAt(pg, t.cx, t.cy), key = [c.l, c.t].join(); if (gs[key] || c.r - c.l > 70) return; gs[key] = 1;
        var s = fold(said(pg, c)), hit = GROUPS.filter(function (v) { var f = fold(v); return s !== f && within(s, f) && s.length * 2 >= f.length; });
        if (hit.length === 1) put(pg, c, hit[0]);
      });
    }
    return pg;
  }
  /* Is this the head of a SIP: its title names a report, or it carries the labels of the form. */
  function head(list) {
    var s = list.map(function (t) { return fold(t.s); });
    return list.some(function (t) { return titled(t.s) !== t.s || /[檢检][驗验][規规][範范]|[檢检][驗验][標标][準准][書书]/.test(t.s); }) || (s.some(function (x) { return /^文件编号/.test(x); }) && s.some(function (x) { return /^(料号|机种|版本?)$/.test(x); }));
  }

  /* ---------- a page ---------- */
  function turned(src, deg) {
    var c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    var g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.translate(c.width / 2, c.height / 2); g.rotate(deg * Math.PI / 180); g.drawImage(src, -c.width / 2, -c.height / 2);
    return c;
  }
  function page(canvas, K, onProgress) {
    var g = canvas.getContext('2d', { willReadFrequently: true }), img = g.getImageData(0, 0, canvas.width, canvas.height), a = skew(img);
    if (Math.abs(a) >= 0.05) { canvas = turned(canvas, -a); img = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height); }
    var L = lines(img, K), pg;
    return QcOcr.read(canvas, onProgress, { join: true }).then(function (list) {
      pg = { w: canvas.width / K, h: canvas.height / K, rotation: 0, scan: true, looked: true, skew: a, K: K, canvas: canvas, texts: texts(list, K), v: L.v, hl: L.hl, d: [], inkIn: L.ink, struckIn: L.struck };
      /* a short upright stroke inside a line of text, with no line above or below it in the same place, is the side of a 0 or a 1 */
      pg.v = pg.v.filter(function (l) {
        if (l[2] - l[1] >= 30 || pg.v.some(function (o) { return o !== l && Math.abs(o[0] - l[0]) <= 1.5; })) return true;
        return !pg.texts.some(function (t) { return !t.rot && l[1] < t.cy - 1 && l[2] > t.cy + 1 && l[0] > t.x + 3 && l[0] < t.x + t.w - 3; });
      });
      /* a line of text across a ruling line is two cells read as one: each side is read again */
      return pg.texts.filter(function (t) { return !t.rot; }).reduce(function (p, t) {
        var x0 = t.x, x1 = t.x + t.w, top = t.cy - t.size * 0.65, h = t.size * 1.3;
        var cuts = pg.v.filter(function (l) { return l[1] < t.cy - 1 && l[2] > t.cy + 1 && l[0] > x0 + 3 && l[0] < x1 - 3; }).map(function (l) { return l[0]; }).sort(function (m, n) { return m - n; });
        if (!cuts.length) return p;
        var parts = [x0].concat(cuts, [x1]), got = [];
        return p.then(function () {
          return parts.slice(0, -1).reduce(function (q, from, i) {
            var l = from + (i ? 1.5 : 0), r = parts[i + 1] - (i < parts.length - 2 ? 1.5 : 0); if (r - l < 3) return q;
            return q.then(function () { return QcOcr.box(canvas, { x: l * K, y: top * K, w: (r - l) * K, h: h * K }); }).then(function (o) { if (o.s && o.score >= 0.5) got.push(word(clean(o.s), l, top, r - l, h, false)); });
          }, Promise.resolve());
        }).then(function () { if (got.length) { pg.texts.splice(pg.texts.indexOf(t), 1); got.forEach(function (w) { pg.texts.push(w); }); } });
      }, Promise.resolve());
    }).then(function () {
      fix(pg);
      if (!pg.head || pg.head.kind !== 'A') return;
      /* small cells of the table where recognition found nothing but something is drawn: a class mark, a letter, a balloon number */
      var cells = {}, marks = [], x, y;
      for (y = pg.head.t + 3; y < pg.h - 3; y += 5) for (x = pg.head.l + 3; x < pg.w - 3; x += 5) {
        var c = cellAt(pg, x, y); if (c.r - c.l >= 70 || c.r - c.l <= 6 || c.b - c.t <= 6) continue;
        var m = cellAt(pg, (c.l + c.r) / 2, (c.t + c.b) / 2);   // a point beside the end of a line sees a cell that is not there
        if (m.l === c.l && m.r === c.r && m.t === c.t && m.b === c.b) cells[[c.l, c.t, c.r, c.b].join()] = c;
      }
      return Object.keys(cells).map(function (k) { return cells[k]; }).reduce(function (p, c) {
        // under MA / MI a triangle or dot, filled or hollow, is the class mark, whatever letter recognition made of it
        if (c.l >= pg.head.r - 2) {
          if (c.t >= pg.head.b - 2 && L.blobs(c, 1.5).some(function (o) { var w = o.x1 - o.x0 + 1, h = o.y1 - o.y0 + 1; return w >= 2.5 * K && h >= 2.5 * K && w < 16 * K && o.n / (w * h) > 0.12 && w / h > 0.6 && w / h < 1.7; })) put(pg, c, '▲');
          return p;
        }
        var had = inCell(pg, c); if (had.some(function (t) { return t.s.length > 1; })) return p;
        if (c.b - c.t > 45) return p;
        /* the narrow cell before the name of an item: a letter (A, B, C ...) or a balloon number in a circle */
        var sp = pg.head.spec, n, b, w, h;
        if (c.r - c.l < 45 && c.t >= pg.head.b - 2 && c.l >= pg.head.item.l - 2 && c.r <= pg.head.item.r + 2 && Math.abs(cellAt(pg, (sp.l + sp.r) / 2, (c.t + c.b) / 2).l - sp.l) < 4) {
          n = L.count(c, 2, true); b = n.box; if (!b || n.n < 8 * K) return p;
          w = b.x1 - b.x0 + 1; h = b.y1 - b.y0 + 1; if (w < 2.5 * K || h < 2.5 * K) return p;
          var round = L.ring(b, true), one = { c: c, ball: round, v: null }, cut = round ? Math.round(w * 0.2) : 0, padX = round ? 0 : Math.round(h * 0.6), padY = round ? 0 : Math.round(h * 0.2);
          marks.push(one);
          var x0 = Math.max(Math.round(c.l * K) + 3, b.x0 + cut - padX), x1 = Math.min(Math.round(c.r * K) - 3, b.x1 - cut + padX), y0 = Math.max(Math.round(c.t * K) + 3, b.y0 + cut - padY), y1 = Math.min(Math.round(c.b * K) - 3, b.y1 - cut + padY);
          return p.then(function () { return QcOcr.box(canvas, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }); }).then(function (o) {
            var s = clean(o.s || '').replace(/[.,:;'`\s]/g, '');
            if (round) { s = s.replace(/[oO]/g, '0').replace(/[lI|]/g, '1'); if (/^\d{1,2}$/.test(s) && +s > 0) one.v = +s; }
            else if (/^[A-Za-z]$/.test(s)) one.v = s.toUpperCase().charCodeAt(0) - 64;
          });
        }
        if (had.length) return p;
        n = L.count(c, 1.5); b = n.box; if (!b || n.n < 8 * K) return p;
        w = b.x1 - b.x0 + 1; h = b.y1 - b.y0 + 1; if (w < 2.5 * K || h < 2.5 * K) return p;
        var pad = 2 * K;
        return p.then(function () { return QcOcr.box(canvas, { x: b.x0 - pad, y: b.y0 - pad, w: w + 2 * pad, h: h + 2 * pad }); }).then(function (o) {
          var s = clean(o.s || ''); if (s && s.length <= 4 && o.score >= 0.5) pg.texts.push(word(s, b.x0 / K, b.y0 / K, w / K, h / K, false));
        });
      }, Promise.resolve()).then(function () {
        /* Letters and balloon numbers count up down the table, so a mark that was read badly is known from its neighbours:
         * a reading that does not count up is dropped, and a gap is filled when the numbers around it leave one way to fill it. */
        [true, false].forEach(function (ball) {
          var seq = marks.filter(function (m) { return m.ball === ball; }).sort(function (m, n) { return m.c.t - n.c.t; }), last = 0, i, k;
          // each mark is one number more than the mark before it, or more: the readings that fit each other in most numbers stay
          var got = seq.map(function (m, n) { return m.v != null && m.v >= 1 ? { n: n, o: m.v - n } : null; }).filter(Boolean), best = [], len = [], from = [], a, b, e = -1;
          for (a = 0; a < got.length; a++) { len[a] = 1; from[a] = -1; for (b = 0; b < a; b++) if (got[b].o <= got[a].o && len[b] + 1 > len[a]) { len[a] = len[b] + 1; from[a] = b; } if (e < 0 || len[a] > len[e]) e = a; }
          for (; e >= 0; e = from[e]) best[got[e].n] = true;
          seq.forEach(function (m, n) { if (best[n]) last = m.v; else m.v = null; });
          if (!last && !ball) return;   // not one letter was read: whatever is drawn there, it is no A, B, C
          for (i = 0; i < seq.length; i++) {
            if (seq[i].v != null) continue;
            for (k = i; k < seq.length && seq[k].v == null; k++);
            var before = i ? seq[i - 1].v : 0, after = k < seq.length ? seq[k].v : null, room = k - i, q;
            if (after == null) for (q = i; q < k; q++) seq[q].v = before + 1 + (q - i);                                   // the end of the list counts on
            else if (!i) { if (after - room >= 1) for (q = i; q < k; q++) seq[q].v = after - (k - q); }                    // the start counts back from the first reading
            else if (after - before - 1 === room) for (q = i; q < k; q++) seq[q].v = before + 1 + (q - i);                 // the gap fits exactly
            i = k;                                                                                                       // otherwise: left without a number
          }
          seq.forEach(function (m) { if (m.v >= 1 && m.v <= (ball ? 20 : 26)) put(pg, m.c, String.fromCharCode((ball ? 0x245f : 64) + m.v)); else pg.texts = pg.texts.filter(function (t) { return had1(t, m.c); }); });
        });
      });
    }).then(function () { return pg; });
  }

  /* ---------- a page with text of its own: what is written on it without being text ---------- */
  /* A file can hold writing as a drawing: letters turned into outlines, a value pasted in as a picture ("8kgf" behind
   * "螺絲強度≥"). On the picture of the page that is ink where no text stands. Lines and text are rubbed out; what is left
   * in the cells of the form is boxed line by line, in page units, for recognition to read. The drawing side of the page
   * and the photographs are left alone: their cells are big, or hold a shape too tall to be a line of writing.
   * In narrow cells only a single sign is boxed (the letter of a row), marked narrow. A row line that the file draws in
   * a way its lines are not read from is added to pg.hl, and the strokes of the letters boxed are taken out of pg.v and
   * pg.hl (the file gives them as lines). skip: boxes of the page that are read as a whole elsewhere. */
  function untexted(pg, img, K, skip) {
    var W = img.width, H = img.height, dark = darkOf(img), w = Math.ceil(W / K), h = Math.ceil(H / K), g = new Uint8Array(w * h), x, y, i;
    function rub(x0, y0, x1, y1) {
      x0 = Math.max(0, Math.floor(x0 * K)); y0 = Math.max(0, Math.floor(y0 * K)); x1 = Math.min(W - 1, Math.ceil(x1 * K)); y1 = Math.min(H - 1, Math.ceil(y1 * K));
      if (x1 < x0 || y1 < y0) return;   // off the page
      for (var yy = y0; yy <= y1; yy++) dark.fill(0, yy * W + x0, yy * W + x1 + 1);
    }
    // The lines of the form. An outlined letter is made of lines too (the stem of a P, the bar of a T): those are short and
    // do not run from one line of the form to another. They stay ink, and cells are told by the lines of the form alone.
    var isV = pg.v.map(function (l) { return l[2] - l[1] >= 30; }), isH = pg.hl.map(function (l) { return l[2] - l[1] >= 30; });
    function meets(lines, is, at, pos) { return lines.some(function (l, k) { return is[k] && Math.abs(l[0] - at) <= 2.5 && l[1] <= pos + 2 && l[2] >= pos - 2; }); }
    for (var pass = 0; pass < 3; pass++) {
      pg.v.forEach(function (l, k) { if (!isV[k] && meets(pg.hl, isH, l[1], l[0]) && meets(pg.hl, isH, l[2], l[0])) isV[k] = true; });
      pg.hl.forEach(function (l, k) { if (!isH[k] && meets(pg.v, isV, l[1], l[0]) && meets(pg.v, isV, l[2], l[0])) isH[k] = true; });
    }
    var form = { w: pg.w, h: pg.h, v: pg.v.filter(function (l, k) { return isV[k]; }), hl: pg.hl.filter(function (l, k) { return isH[k]; }) }, more = [];
    form.v.forEach(function (l) { rub(l[0] - 1.5, l[1] - 1.5, l[0] + 1.5, l[2] + 1.5); });
    form.hl.forEach(function (l) { rub(l[1] - 1.5, l[0] - 1.5, l[2] + 1.5, l[0] + 1.5); });
    // a row line that the file does not list (drawn another way), looked for before the text is rubbed out: in a low row
    // the boxes of the text above and below lie over it. Long, at most 3 high, from one upright line of the form to another.
    var g0 = new Uint8Array(w * h);
    for (y = 0; y < H; y++) for (x = 0, i = y * W; x < W; x++, i++) if (dark[i]) g0[Math.floor(y / K) * w + Math.floor(x / K)] = 1;
    function cover(yy, a, b) { var n = 0; if (yy < 0 || yy >= h) return 0; for (var q = a; q <= b; q++) n += g0[yy * w + q]; return n / (b - a + 1); }
    function endsV(x, yy) { return form.v.some(function (l) { return Math.abs(l[0] - x) < 4 && l[1] <= yy + 2 && l[2] >= yy - 2; }); }
    for (y = 1; y < h - 4; y++) for (x = 0; x < w; x++) {
      if (!g0[y * w + x]) continue;
      var a0 = x; while (x < w && g0[y * w + x]) x++;
      var b0 = x - 1, thick = 1; if (b0 - a0 < 40 || cover(y - 1, a0, b0) >= 0.85) continue;
      while (thick < 5 && cover(y + thick, a0, b0) >= 0.85) thick++;
      var ly = y + thick / 2, lc = cellAt(form, (a0 + b0) / 2, ly);
      if (thick > 3 || lc.b - lc.t > 110 || ly - lc.t < 6 || lc.b - ly < 6 || !endsV(a0, ly) || !endsV(b0 + 1, ly)) continue;
      if (more.some(function (l) { return Math.abs(l[0] - ly) < 3 && l[1] <= b0 && l[2] >= a0; })) continue;
      more.push([ly, a0 - 2, b0 + 3]); rub(a0 - 2, y - 1, b0 + 3, y + thick + 1);
    }
    more.forEach(function (l) { form.hl.push(l); });
    pg.texts.forEach(function (t) {
      if (t.rot) rub(t.cx - t.size * 0.75, t.cy - t.w / 2 - 1, t.cx + t.size * 0.75, t.cy + t.w / 2 + 1);
      else rub(t.x - 1, t.cy - t.size * 0.75, t.x + t.w + 1, t.cy + t.size * 0.75);
    });
    for (y = 0; y < H; y++) for (x = 0, i = y * W; x < W; x++, i++) if (dark[i]) g[Math.floor(y / K) * w + Math.floor(x / K)] = 1;
    // runs of ink along each row, small gaps closed (the letters of a word); runs that touch from row to row are one shape
    var runs = [], rowAt = [], par = [];
    function top(a) { while (par[a] !== a) a = par[a] = par[par[a]]; return a; }
    for (y = 0; y < h; y++) {
      rowAt[y] = runs.length;
      for (x = 0; x < w; x++) {
        if (!g[y * w + x]) continue;
        var x0 = x, x1 = x, n = 0;
        for (; x < w; x++) { if (g[y * w + x]) { x1 = x; n++; } else if (x - x1 > 5) break; }
        par.push(runs.length); runs.push({ y: y, x0: x0, x1: x1, n: n });
      }
    }
    rowAt[h] = runs.length;
    for (y = 1; y < h; y++) for (i = rowAt[y]; i < rowAt[y + 1]; i++) for (var j = rowAt[y - 1]; j < rowAt[y]; j++) if (runs[j].x0 <= runs[i].x1 + 1 && runs[j].x1 >= runs[i].x0 - 1) par[top(i)] = top(j);
    var shapes = {}, list = [];
    function grow(s, r) { if (r.x0 < s.l) s.l = r.x0; if (r.x1 + 1 > s.r) s.r = r.x1 + 1; if (r.y < s.t) s.t = r.y; if (r.y + 1 > s.b) s.b = r.y + 1; s.n += r.n; return s; }
    function blank() { return { l: w, r: 0, t: h, b: 0, n: 0 }; }
    runs.forEach(function (r, k) { var id = top(k); r.id = id; grow(shapes[id] = shapes[id] || blank(), r).id = id; });
    Object.keys(shapes).forEach(function (k) { list.push(shapes[k]); });
    // lines of writing set so close that they touch: cut where there is next to no ink
    list.slice().forEach(function (s) {
      var sh = s.b - s.t, rows = [], cut = [], sum = 0, k;
      if (sh < 24 || sh > 80 || s.r - s.l < sh) return;
      for (k = 0; k < sh; k++) rows[k] = 0;
      runs.forEach(function (r) { if (r.id === s.id) rows[r.y - s.t] += r.n; });
      for (k = 0; k < sh; k++) sum += rows[k];
      for (k = 6; k < sh - 6; k++) if (rows[k] <= sum / sh * 0.2 && (!cut.length || k - cut[cut.length - 1] > 6)) cut.push(k);
      if (!cut.length) return;
      var parts = [blank()]; cut.forEach(function () { parts.push(blank()); });
      runs.forEach(function (r) {
        if (r.id !== s.id || cut.indexOf(r.y - s.t) >= 0) return;
        grow(parts[cut.filter(function (c) { return r.y - s.t > c; }).length], r);
      });
      [].splice.apply(list, [list.indexOf(s), 1].concat(parts.filter(function (p) { return p.n; })));
    });
    // a row line of a table that is not among the lines of the file (drawn another way): long, thin, from one upright line to another
    list = list.filter(function (s) {
      if (s.b - s.t > 3 || s.r - s.l < 40 || s.n < (s.r - s.l) * 0.85) return true;
      var yy = (s.t + s.b) / 2, c = cellAt(form, (s.l + s.r) / 2, yy);
      function ends(x) { return form.v.some(function (l) { return Math.abs(l[0] - x) < 4 && l[1] <= yy + 2 && l[2] >= yy - 2; }); }
      if (c.b - c.t > 110 || yy - c.t < 6 || c.b - yy < 6 || !ends(s.l) || !ends(s.r)) return true;
      more.push([yy, s.l - 2, s.r + 2]); return false;
    });
    more.forEach(function (l) { if (form.hl.indexOf(l) < 0) form.hl.push(l); });
    // and an upright one, from one level line to another
    var moreV = [];
    list = list.filter(function (s) {
      if (s.r - s.l > 3 || s.b - s.t < 40 || s.n < (s.b - s.t) * 0.85) return true;
      var xx = (s.l + s.r) / 2;
      function ends(y) { return form.hl.some(function (l) { return Math.abs(l[0] - y) < 4 && l[1] <= xx + 2 && l[2] >= xx - 2; }); }
      if (!ends(s.t) || !ends(s.b)) return true;
      moreV.push([xx, s.t - 2, s.b + 2]); return false;
    });
    form.v = form.v.concat(moreV);
    // a cell of the form has a line along each of its four sides; between the lines of a drawing there is no such box
    function side(lines, at, a, b) { return lines.some(function (l) { return Math.abs(l[0] - at) < 1.5 && l[1] <= a + 3 && l[2] >= b - 3; }); }
    function boxed(c) { return side(form.v, c.l, c.t, c.b) && side(form.v, c.r, c.t, c.b) && side(form.hl, c.t, c.l, c.r) && side(form.hl, c.b, c.l, c.r); }
    var picture = {}, isBox = {};
    list.forEach(function (s) {
      s.c = cellAt(form, (s.l + s.r) / 2, (s.t + s.b) / 2); s.key = [s.c.l, s.c.t, s.c.r, s.c.b].join();
      if (s.b - s.t > 40 && s.r - s.l > 6) picture[s.key] = true;
      if (isBox[s.key] == null) isBox[s.key] = boxed(s.c);
    });
    list = list.filter(function (s) {
      var sh = s.b - s.t, sw = s.r - s.l, cx = (s.l + s.r) / 2, cy = (s.t + s.b) / 2;
      if (picture[s.key] || !isBox[s.key] || s.c.b - s.c.t > 110 || s.n < 14) return false;
      if ((skip || []).some(function (b) { return cx > b.l && cx < b.r && cy > b.t && cy < b.b; })) return false;   // a list that is read as a whole
      // the stroke through a cell that has no value
      if (pg.d.some(function (b) { return s.l >= b[0] - 3 && s.r <= b[2] + 3 && s.t >= b[1] - 3 && s.b <= b[3] + 3 && sw > (b[2] - b[0]) * 0.7 && sh > (b[3] - b[1]) * 0.7; })) return false;
      s.narrow = s.c.r - s.c.l < 45;
      if (s.narrow) return sh >= 8 && sh <= 24 && sw >= 4 && sw <= 20;
      // tall and thin ("(", "1", the "0" of a thin face): writing only when it stands beside other writing
      s.thin = sw < Math.max(4, sh * 0.45);
      return sh >= 5 && sh <= 34;
    }).sort(function (a, b) { return a.key < b.key ? -1 : a.key > b.key ? 1 : Math.round((a.t + a.b - b.t - b.b) / 12) || a.l - b.l; });
    // the words of one line, unless text of the file stands between them
    var out = [];
    list.forEach(function (s) {
      var p = out[out.length - 1], sh = s.b - s.t;
      if (p && !s.narrow && p.key === s.key && Math.min(p.b, s.b) - Math.max(p.t, s.t) > Math.min(sh, p.b - p.t) * 0.5 && s.l - p.r <= Math.max(sh, p.b - p.t) * 1.5 && s.l >= p.r - 1 &&
        !pg.texts.some(function (t) { return !t.rot && t.cx > p.r && t.cx < s.l && t.cy > Math.min(p.t, s.t) && t.cy < Math.max(p.b, s.b); })) { p.r = s.r; p.t = Math.min(p.t, s.t); p.b = Math.max(p.b, s.b); p.n += s.n; if (!s.thin) p.solid = true; }
      else out.push({ l: s.l, r: s.r, t: s.t, b: s.b, n: s.n, key: s.key, c: s.c, narrow: s.narrow, solid: !s.thin });
    });
    out = out.filter(function (b) { return b.solid; });
    // in the page itself: the strokes of the letters found are no lines, the row lines found are
    function within(x, y) { return out.some(function (b) { return x > b.l - 2 && x < b.r + 2 && y > b.t - 2 && y < b.b + 2; }); }
    pg.v = pg.v.filter(function (l, k) { return isV[k] || !within(l[0], (l[1] + l[2]) / 2); }).concat(moreV);
    pg.hl = pg.hl.filter(function (l, k) { return isH[k] || !within((l[1] + l[2]) / 2, l[0]); }).concat(more);
    return out.map(function (s) {
      // it goes on a line that the file has as text ("螺絲強度≥" then a drawn "8kgf")
      var beside = pg.texts.some(function (t) { return !t.rot && !t.drawn && t.cx > s.c.l && t.cx < s.c.r && Math.abs(t.cy - (s.t + s.b) / 2) < Math.max(4, (s.b - s.t) * 0.6); });
      return { l: s.l, r: s.r, t: s.t, b: s.b, narrow: !!s.narrow, beside: beside };
    });
  }
  /* One such box as recognition read it: a text of the page, marked as read from a drawing. Nothing when it is not writing.
   * Alone in a cell, one sign or a small number is a mark of the drawing (a balloon, a datum), not a sentence. */
  function drawn(box, read) {
    var s = clean(read.s || '');
    if (!s || read.score < 0.8 || /^[\s\-_.,:;'"`|~·()\[\]\/\\—–]*$/.test(s)) return null;
    if (box.narrow) { if (!/^[A-Z]$/.test(s) || read.score < 0.9) return null; }
    else if (!box.beside && (s.length < 2 || /^\d{1,2}$/.test(s))) return null;
    // in the number of a part an O between digits or dots is a zero
    s = s.replace(/[0-9A-Za-z.\-]*\d[0-9A-Za-z.\-]*/g, function (m) { return (m.match(/[\dO]/g) || []).length >= 5 && (m.match(/\d/g) || []).length >= 3 ? m.replace(/([\d.])(O+)(?=[\d.])/g, function (x, a, o) { return a + o.replace(/O/g, '0'); }) : m; });
    var t = word(s, box.l, box.t, box.r - box.l, box.b - box.t, false); t.drawn = true;
    return t;
  }

  var api = { page: page, head: head, skew: skew, lines: lines, texts: texts, fix: fix, untexted: untexted, drawn: drawn };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.QcScan = api;
})(typeof window !== 'undefined' ? window : this);
