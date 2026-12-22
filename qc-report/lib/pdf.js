/* A PDF made of page images (JPEG), one image per A4 page.
   The pages are pictures of the print layout, so the PDF looks exactly like it and needs no fonts. */
(function (root) {
  'use strict';
  var A4 = [595.28, 841.89], MARGIN = 22.68;   // pt; 8 mm, same as @page in entry.html

  /* pages: [{ jpeg: Uint8Array, w: px, h: px, landscape: bool, scale: pt per px }] */
  function build(pages) {
    var enc = new TextEncoder(), parts = [], len = 0, offs = [];
    function put(x) { var b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; }
    function obj(n, body, stream) {
      offs[n] = len; put(n + ' 0 obj\n' + body);
      if (stream) { put('\nstream\n'); put(stream); put('\nendstream'); }
      put('\nendobj\n');
    }
    put('%PDF-1.4\n'); put(new Uint8Array([37, 226, 227, 207, 211, 10]));   // binary marker line
    var kids = pages.map(function (p, i) { return (3 + i * 3) + ' 0 R'; });
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + pages.length + ' >>');
    pages.forEach(function (p, i) {
      var n = 3 + i * 3, W = p.landscape ? A4[1] : A4[0], H = p.landscape ? A4[0] : A4[1];
      var dw = p.w * p.scale, dh = p.h * p.scale, k = Math.min(1, (W - 2 * MARGIN) / dw, (H - 2 * MARGIN) / dh);
      dw *= k; dh *= k;
      var draw = enc.encode('q ' + f(dw) + ' 0 0 ' + f(dh) + ' ' + f(MARGIN) + ' ' + f(H - MARGIN - dh) + ' cm /Im0 Do Q');
      obj(n, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + f(W) + ' ' + f(H) + '] /Resources << /XObject << /Im0 ' + (n + 2) + ' 0 R >> >> /Contents ' + (n + 1) + ' 0 R >>');
      obj(n + 1, '<< /Length ' + draw.length + ' >>', draw);
      obj(n + 2, '<< /Type /XObject /Subtype /Image /Width ' + p.w + ' /Height ' + p.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + p.jpeg.length + ' >>', p.jpeg);
    });
    var count = 3 + pages.length * 3, xref = len, rows = ['xref', '0 ' + count, '0000000000 65535 f '];
    for (var i = 1; i < count; i++) rows.push(('0000000000' + offs[i]).slice(-10) + ' 00000 n ');
    put(rows.join('\n') + '\ntrailer\n<< /Size ' + count + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    var out = new Uint8Array(len), at = 0;
    parts.forEach(function (b) { out.set(b, at); at += b.length; });
    return out;
  }
  function f(x) { return (Math.round(x * 100) / 100).toString(); }
  function jpegOf(dataUrl) {
    var s = atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), b = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return b;
  }

  var api = { build: build, jpegOf: jpegOf, A4: A4, MARGIN: MARGIN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.QcPdf = api;
})(this);
