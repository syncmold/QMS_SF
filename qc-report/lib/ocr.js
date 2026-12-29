/* Text recognition in the browser for scanned drawings (PP-OCRv4 through onnxruntime-web).
 * Nothing leaves the computer: models and runtime are static files of this site, loaded on first use (~30 MB).
 *
 *   QcOcr.read(canvas, onProgress, opts) -> [{ s, score, x, y, w, h, rot }]   rot: 0 horizontal, 1 reads bottom to top
 *     opts.rot: false = only horizontal text, 'only' = only turned text;  opts.join: a line cut by a tile edge is read once more as a whole
 *   QcOcr.box(canvas, { x, y, w, h }) -> { s, score }   one known line of text, no searching
 *
 * When recognition itself fails (a file of it did not load, it broke while reading) the promise is rejected with an error
 * that carries ocr: true. That is not the same as a picture without text, which gives an empty list.
 */
(function (root) {
  'use strict';
  var TILE = 1088, STEP = 896, ready = null, broke = 0;   // broke: how often it failed on this page

  function load(base) {
    if (ready) return ready;
    var dir = new URL((base || 'vendor/ocr/'), document.baseURI).href;
    // the runtime remembers that it failed and never starts again: the next try takes a fresh one, under another address
    ready = import(dir + 'ort.wasm.min.mjs' + (broke ? '?r=' + broke : '')).then(function (ort) {
      ort.env.wasm.wasmPaths = dir; ort.env.wasm.numThreads = 1; ort.env.wasm.proxy = true;   // keeps the page responsive
      ort.env.logLevel = 'error';
      var get = function (f) { return fetch(dir + f).then(function (r) { if (!r.ok) throw new Error(f + ' ' + r.status); return r.arrayBuffer(); }); };
      return Promise.all([get('det.onnx'), get('rec.onnx'), get('keys.txt')]).then(function (f) {
        return ort.InferenceSession.create(new Uint8Array(f[0])).then(function (det) {
          // the model carries a few constants no step uses; the runtime says so once for each, at a level the page would show
          return ort.InferenceSession.create(new Uint8Array(f[1]), { logSeverityLevel: 3 }).then(function (rec) { return { ort: ort, det: det, rec: rec, keys: [''].concat(new TextDecoder().decode(f[2]).split(/\r?\n/), [' ']) }; });
        });
      });
    }).catch(failed);
    return ready;
  }
  function failed(e) {
    if (e && e.ocr) throw e;   // told already
    ready = null; broke++;
    var x = new Error('text recognition failed: ' + ((e && (e.message || e.type)) || e)); x.ocr = true; x.cause = e; throw x;
  }
  function canvas(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function rotated(src) { var c = canvas(src.height, src.width), g = c.getContext('2d'); g.translate(src.height, 0); g.rotate(Math.PI / 2); g.drawImage(src, 0, 0); return c; }
  function tensor(ort, c) {
    var d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data, n = c.width * c.height, f = new Float32Array(n * 3);
    for (var i = 0; i < n; i++) { f[i] = d[i * 4 + 2] / 127.5 - 1; f[i + n] = d[i * 4 + 1] / 127.5 - 1; f[i + 2 * n] = d[i * 4] / 127.5 - 1; }
    return new ort.Tensor('float32', f, [1, 3, c.height, c.width]);
  }
  /* probability map -> axis-parallel boxes (the two passes cover both writing directions) */
  function boxes(p, W, H) {
    var on = new Uint8Array(W * H), x, y, i, out = [], stack = new Int32Array(W * H);
    for (i = 0; i < W * H; i++) if (p[i] > 0.3) { on[i] = 1; if (i % W < W - 1) on[i + 1] = 1; if (i + W < W * H) on[i + W] = 1; }
    for (i = 0; i < W * H; i++) {
      if (on[i] !== 1) continue;
      var sp = 0, x0 = W, x1 = 0, y0 = H, y1 = 0, sum = 0, n = 0; stack[sp++] = i; on[i] = 2;
      while (sp) {
        var k = stack[--sp]; x = k % W; y = (k - x) / W; sum += p[k]; n++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && on[k - 1] === 1) { on[k - 1] = 2; stack[sp++] = k - 1; }
        if (x < W - 1 && on[k + 1] === 1) { on[k + 1] = 2; stack[sp++] = k + 1; }
        if (y > 0 && on[k - W] === 1) { on[k - W] = 2; stack[sp++] = k - W; }
        if (y < H - 1 && on[k + W] === 1) { on[k + W] = 2; stack[sp++] = k + W; }
      }
      var w = x1 - x0 + 1, h = y1 - y0 + 1; if (w < 4 || h < 4 || sum / n < 0.5) continue;
      var d = w * h * 1.6 / (2 * (w + h));
      x0 = Math.max(0, x0 - d); y0 = Math.max(0, y0 - d); x1 = Math.min(W - 1, x1 + d); y1 = Math.min(H - 1, y1 + d);
      w = x1 - x0; h = y1 - y0;
      if (w < h * 0.75) continue;   // standing text: the other pass reads it
      out.push({ x: x0, y: y0, w: w, h: h });
    }
    return out;
  }
  /* What the model says of one line: the characters with where each stands (px of the 48 px high strip) and how sure it is. */
  function line(m, c) {
    return m.rec.run({ x: tensor(m.ort, c) }).then(function (o) {
      var t = o[m.rec.outputNames[0]], T = t.dims[1], C = t.dims[2], d = t.data, at = [], prev = 0;
      for (var i = 0; i < T; i++) {
        var bi = 0, bv = -1; for (var k = 0; k < C; k++) { var v = d[i * C + k]; if (v > bv) { bv = v; bi = k; } }
        if (bi && bi !== prev && m.keys[bi]) at.push({ s: m.keys[bi], x: (i + 0.5) * c.width / T, p: bv });
        prev = bi;
      }
      return at;
    });
  }
  var HAN = /^[\u3400-\u9fff]$/;
  /* The model passes over a character now and then, as if it were not there: a page mixes fonts, and one set in a lighter
   * font among heavy ones (the 一 and 色 of "同一料件外观颜色") leaves a hole a character wide. Each hole is read again
   * with the character on either side of it, smaller and darker; what stands between the same two characters goes in. */
  function holes(m, src, b, w, at) {
    var gaps = [], i, p = Promise.resolve();
    for (i = 1; i < at.length; i++) if (HAN.test(at[i].s) && HAN.test(at[i - 1].s)) gaps.push(at[i].x - at[i - 1].x);
    if (gaps.length < 2) return p.then(function () { return at; });
    gaps.sort(function (x, y) { return x - y; });
    var pitch = gaps[gaps.length >> 1], k = b.w / w, out = at.slice();
    /* the strip from x0 to x1 read again; l and r are the characters known at its ends (one of them is missing at an end of the line) */
    function again(x0, x1, l, r) {
      p = p.then(function () {
        x0 = Math.max(0, x0); x1 = Math.min(w, x1);
        var th = 32, side = 12, pw = Math.ceil(th * (x1 - x0) * k / b.h), c = canvas(pw + 2 * side, 48), g = c.getContext('2d', { willReadFrequently: true });
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, 48); g.imageSmoothingQuality = 'high'; g.drawImage(src, b.x + x0 * k, b.y, (x1 - x0) * k, b.h, side, (48 - th) / 2, pw, th);
        var im = g.getImageData(0, 0, c.width, 48), d = im.data, j, v;
        for (j = 0; j < d.length; j += 4) { v = (d[j] * 0.299 + d[j + 1] * 0.587 + d[j + 2] * 0.114) / 255; v = Math.round(255 * v * v * v * v); d[j] = d[j + 1] = d[j + 2] = v; }
        g.putImageData(im, 0, 0);
        return line(m, c).then(function (got) {
          var okL = !l || (got.length && got[0].s === l.s), okR = !r || (got.length && got[got.length - 1].s === r.s), mid = got.slice(l ? 1 : 0, r ? got.length - 1 : got.length);
          // between two characters: both are read again as they were, or one is and the new one is beyond doubt. At an end of the line a rule of the table can stand there, which reads as a stroke
          var sure = l && r ? (okL && okR ? 0.8 : okL || okR ? 0.95 : 2) : okL && okR ? 0.9 : 2;
          if (!mid.length || mid.length > 2 || !mid.every(function (q) { return HAN.test(q.s) && q.p >= sure && (l && r || !/[丨一丁十卜亅丿乙]/.test(q.s)); })) return;
          var from = l ? l.x : r.x - pitch * (mid.length + 1), to = r ? r.x : l.x + pitch * (mid.length + 1);
          mid.forEach(function (q, e) { q.x = from + (to - from) * (e + 1) / (mid.length + 1); });
          out.splice.apply(out, [r ? out.indexOf(r) : out.length, 0].concat(mid));
        });
      });
    }
    var first = at[0], last = at[at.length - 1];
    if (HAN.test(first.s) && first.x >= pitch * 1.25 && first.x <= pitch * 2.8) again(0, first.x + pitch * 0.5, null, first);
    at.forEach(function (r, n) { var l = at[n - 1]; if (n && HAN.test(r.s) && HAN.test(l.s) && r.x - l.x >= pitch * 1.6 && r.x - l.x <= pitch * 3.4) again(l.x - pitch * 0.5, r.x + pitch * 0.5, l, r); });
    if (HAN.test(last.s) && w - last.x >= pitch * 1.25 && w - last.x <= pitch * 2.8) again(last.x - pitch * 0.5, w, last, null);
    return p.then(function () { return out; });
  }
  function recognise(m, src, b) {
    var h = 48, w = Math.min(1600, Math.max(48, Math.ceil(h * b.w / b.h))), c = canvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high'; g.drawImage(src, b.x, b.y, b.w, b.h, 0, 0, w, h);
    return line(m, c).then(function (at) { return holes(m, src, b, w, at); }).then(function (at) {
      var sum = 0; at.forEach(function (q) { sum += q.p; });
      return { s: at.map(function (q) { return q.s; }).join('').trim(), score: at.length ? sum / at.length : 0 };
    });
  }
  function read(src, onProgress, opts) {
    var out = [], step = 0, imgs = [src, null]; opts = opts || {};
    return load().then(function (m) {
      var jobs = [];
      [0, 1].filter(function (rot) { return rot ? opts.rot !== false : opts.rot !== 'only'; }).forEach(function (rot) {
        var img = imgs[rot] = rot ? rotated(src) : src;
        for (var y = 0; y === 0 || y < img.height - (TILE - STEP); y += STEP) for (var x = 0; x === 0 || x < img.width - (TILE - STEP); x += STEP) jobs.push({ rot: rot, img: img, x: x, y: y });
      });
      return jobs.reduce(function (p, j) {
        return p.then(function () {
          var c = canvas(TILE, TILE), g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, TILE, TILE);
          g.drawImage(j.img, j.x, j.y, TILE, TILE, 0, 0, TILE, TILE);
          return m.det.run({ x: tensor(m.ort, c) }).then(function (o) {
            var t = o[m.det.outputNames[0]];
            return boxes(t.data, TILE, TILE).reduce(function (q, b) {
              // cut by the tile edge: the neighbour tile has it whole
              var cut = (b.x <= 1 && j.x > 0) || (b.y <= 1 && j.y > 0) || (b.x + b.w >= TILE - 2 && j.x + TILE < j.img.width) || (b.y + b.h >= TILE - 2 && j.y + TILE < j.img.height);
              // the search for text fades towards the edge of a tile: a box that ends just before it may go on in the next tile
              // cut across (at the top or bottom of a tile) it is half a line of text: the tile above or below has the whole line
              var half = (b.y <= 1 && j.y > 0) || (b.y + b.h >= TILE - 2 && j.y + TILE < j.img.height);
              var near = !half && (cut || (b.x <= 14 && j.x > 0) || (b.x + b.w >= TILE - 15 && j.x + TILE < j.img.width));
              return q.then(function () { return recognise(m, c, b); }).then(function (r) {
                if (!r.s || r.score < 0.45) return;
                var X = j.x + b.x, Y = j.y + b.y;
                out.push(j.rot ? { s: r.s, score: r.score, cut: cut, near: near, rot: 1, x: Y, y: src.height - X - b.w, w: b.h, h: b.w } : { s: r.s, score: r.score, cut: cut, near: near, rot: 0, x: X, y: Y, w: b.w, h: b.h });
              });
            }, Promise.resolve());
          }).then(function () { step++; if (onProgress) onProgress(step / jobs.length); });
        });
      }, Promise.resolve()).then(function () { return opts.join ? whole(m, out, imgs, src) : null; });
    }).then(function () { return out; }).catch(failed);
  }
  /* A line longer than the overlap of two tiles is cut in both: the pieces of one line are read again as one box of the whole picture. */
  function whole(m, out, imgs, src) {
    var groups = [];
    function along(t) { return t.rot ? { p: t.y, len: t.h, q: t.x, th: t.w } : { p: t.x, len: t.w, q: t.y, th: t.h }; }
    // the line is as high as its highest piece, not as high as all pieces together: pieces sit a little higher or lower
    function add(g, t, a) { var e = Math.max(g.p + g.len, a.p + a.len); g.p = Math.min(g.p, a.p); g.len = e - g.p; if (a.th > g.th) { g.q = a.q; g.th = a.th; } g.n.push(t); }
    out.filter(function (t) { return t.near; }).forEach(function (t) {
      var a = along(t);
      var g = groups.filter(function (o) { return o.rot === t.rot && Math.abs(o.q + o.th / 2 - a.q - a.th / 2) < Math.min(o.th, a.th) * 0.5 && a.p < o.p + o.len + a.th * 0.5 && o.p < a.p + a.len + a.th * 0.5; })[0];
      if (!g) return groups.push({ rot: t.rot, p: a.p, len: a.len, q: a.q, th: a.th, n: [t] });
      add(g, t, a);
    });
    /* the rest of a line that was cut: a whole reading in the next tile that begins inside the cut piece and goes on past it */
    out.filter(function (t) { return !t.near && !t.cut; }).forEach(function (t) {
      var a = along(t);
      var g = groups.filter(function (o) { return o.rot === t.rot && Math.abs(o.q + o.th / 2 - a.q - a.th / 2) < Math.min(o.th, a.th) * 0.5 && a.p < o.p + o.len - a.th * 0.5 && o.p < a.p + a.len - a.th * 0.5 && (a.p + a.len > o.p + o.len + a.th * 0.3 || a.p < o.p - a.th * 0.3); })[0];
      if (g) add(g, t, a);
    });
    // two readings of the same place (tiles overlap upwards too) are no line in two pieces
    return groups.filter(function (g) { return g.n.some(function (t) { return (t.rot ? t.h : t.w) < g.len * 0.92; }); }).reduce(function (p, g) {
      // the turned picture: X = height - y - h, Y = x
      var b = g.rot ? { x: src.height - g.p - g.len, y: g.q, w: g.len, h: g.th } : { x: g.p, y: g.q, w: g.len, h: g.th };
      return p.then(function () { return recognise(m, imgs[g.rot], b); }).then(function (r) {
        if (!r.s || r.score < 0.45) return;
        g.n.forEach(function (t) { out.splice(out.indexOf(t), 1); });
        out.push(g.rot ? { s: r.s, score: r.score, cut: false, rot: 1, x: g.q, y: g.p, w: g.th, h: g.len } : { s: r.s, score: r.score, cut: false, rot: 0, x: g.p, y: g.q, w: g.len, h: g.th });
      });
    }, Promise.resolve());
  }
  function box(src, b) { return load().then(function (m) { return recognise(m, src, b); }).catch(failed); }
  root.QcOcr = { read: read, load: load, box: box };
})(window);
