/* ANSI/ASQ Z1.4 single sampling, normal inspection (Table I + Table II-A).
 * Works in the browser (window.QcZ14) and in Node (module.exports).
 *
 * Table II-A is encoded by its diagonals: with code-letter index i (A=0 … R=15)
 * and AQL column index j (0.010 = 0 …), every cell with the same i + j has the
 * same content. d = i + j:
 *   d < 14 → ↓   d = 14 → Ac 0   d = 15 → ↑   d = 16 → ↓
 *   d = 17 → 1   18 → 2   19 → 3   20 → 5   21 → 7   22 → 10   23 → 14   24 → 21   d > 24 → ↑
 * An arrow sends you to the first plan below (↓) or above (↑), with that row's sample size.
 */
(function (root) {
  'use strict';
  var LETTERS = ['A','B','C','D','E','F','G','H','J','K','L','M','N','P','Q','R'];
  var SIZES   = [2,3,5,8,13,20,32,50,80,125,200,315,500,800,1250,2000];
  var AQLS    = [0.010,0.015,0.025,0.040,0.065,0.10,0.15,0.25,0.40,0.65,1.0,1.5,2.5,4.0,6.5,10];
  var LOT_MAX = [8,15,25,50,90,150,280,500,1200,3200,10000,35000,150000,500000,Infinity];
  var LEVELS = {
    'S-1': 'AAAAABBBBBCCCDD',
    'S-2': 'AAAABBBBCCCDDEE',
    'S-3': 'AABBCCDDEEFFGGH',
    'S-4': 'AABCCDEEFGGHJJK',
    'I':   'AABCCDEFGHJKLMN',
    'II':  'ABCDEFGHJKLMNPQ',
    'III': 'BCDEFGHJKLMNPQR'
  };
  var DIAG_AC = { 14: 0, 17: 1, 18: 2, 19: 3, 20: 5, 21: 7, 22: 10, 23: 14, 24: 21 };

  function codeLetter(lotSize, level) {
    var row = LEVELS[level];
    if (!row) throw new Error('Unknown inspection level: ' + level);
    if (!(lotSize >= 2)) return null;
    for (var k = 0; k < LOT_MAX.length; k++) if (lotSize <= LOT_MAX[k]) return row[k];
    return row[row.length - 1];
  }

  function aqlIndex(aql) {
    for (var j = 0; j < AQLS.length; j++) if (Math.abs(AQLS[j] - aql) < 1e-9) return j;
    return -1;
  }

  /* Plan for one AQL starting from a code letter: follows arrows. */
  function planFor(letter, aql) {
    var i = LETTERS.indexOf(letter), j = aqlIndex(aql);
    if (i < 0) throw new Error('Unknown code letter: ' + letter);
    if (j < 0) throw new Error('AQL not in table: ' + aql);
    for (var guard = 0; guard < 40; guard++) {
      var d = i + j;
      if (DIAG_AC.hasOwnProperty(d)) {
        var ac = DIAG_AC[d];
        return { letter: LETTERS[i], n: SIZES[i], ac: ac, re: ac + 1 };
      }
      var down = d < 14 || d === 16;
      i += down ? 1 : -1;
      if (i < 0) i = 0;
      if (i >= LETTERS.length) { i = LETTERS.length - 1; return { letter: 'R', n: 2000, ac: 0, re: 1 }; }
    }
    throw new Error('Sampling table loop');
  }

  /* Full plan for a lot: one plan per defect class; overall sample = largest n,
   * capped at the lot size (then 100 % inspection). */
  function plan(lotSize, level, aqls) {
    var letter = codeLetter(lotSize, level);
    if (!letter) return null;
    var out = { lotSize: lotSize, level: level, letter: letter, classes: {}, n: 0, fullInspection: false };
    Object.keys(aqls || {}).forEach(function (cls) {
      var a = aqls[cls];
      if (a == null || a === '' || Number(a) === 0) return;
      var p = planFor(letter, Number(a));
      out.classes[cls] = { aql: Number(a), letter: p.letter, n: p.n, ac: p.ac, re: p.re };
      if (p.n > out.n) out.n = p.n;
    });
    if (!out.n) out.n = SIZES[LETTERS.indexOf(letter)];
    if (out.n >= lotSize) { out.n = lotSize; out.fullInspection = true; }
    // AQL 0 = zero acceptance (Ac 0 / Re 1) on the overall sample, the usual rule for CR
    Object.keys(aqls || {}).forEach(function (cls) {
      if (aqls[cls] !== '' && aqls[cls] != null && Number(aqls[cls]) === 0) out.classes[cls] = { aql: 0, letter: letter, n: out.n, ac: 0, re: 1 };
    });
    return out;
  }

  /* Lot decision: reject when any class reaches its Re. */
  function decide(p, defects) {
    if (!p) return null;
    var rejected = Object.keys(p.classes).some(function (cls) {
      return (defects[cls] || 0) >= p.classes[cls].re;
    });
    return rejected ? 'reject' : 'accept';
  }

  var api = { LETTERS: LETTERS, SIZES: SIZES, AQLS: AQLS, LEVELS: Object.keys(LEVELS),
              codeLetter: codeLetter, planFor: planFor, plan: plan, decide: decide };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QcZ14 = api;
})(typeof window !== 'undefined' ? window : this);
