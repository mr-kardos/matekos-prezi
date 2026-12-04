// Clean-up of the TeX code of a formula before it is drawn – the same as in Matekos Doksi. No page or MathJax needed
// here, so the formula parts (prezi/parts.js) and the tests use exactly what the drawing uses.
/** TeX copied from other programs may carry invisible characters or look-alike backslashes. */
export const cleanTeX = t => primesTeX(String(t || '').replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '').replace(/[\u00A0\u2009\u202F]/g, ' ').replace(/[\uFF3C\u29F5]/g, '\\'));
/** The formula editor (MathLive) writes primes and degrees its own way: \degree, \doubleprime, \tripleprime (unknown to
 *  MathJax), \prime on the line (a large prime at the baseline) and x^{\prime}^{\prime} (a double exponent error).
 *  All of them become what TeX writes: x', x'', x''', {}^{\circ} \u2013 the same look and spacing as typed TeX. */
export function primesTeX(t) {
  return String(t || '')
    .replace(/\\degree(?![a-zA-Z])/g, '{}^{\\circ}')
    .replace(/‴/g, "'''").replace(/″/g, "''").replace(/′/g, "'")                 // prime signs typed as characters
    .replace(/\\(triple|double)prime(?![a-zA-Z])/g, (m, k) => k === 'triple' ? "'''" : "''")
    // a superscript holding only primes is the primes themselves: x^{''} -> x'' (not primes raised twice, tiny)
    .replace(/(?:\^\s*(?:\{\s*(?:(?:'|\\prime(?![a-zA-Z]))\s*)+\}|\\prime(?![a-zA-Z])))+/g, m => "'".repeat((m.match(/'|\\prime/g) || []).length))
    .replace(/([^{^\s\\]|\})\s*\\prime(?![a-zA-Z])/g, "$1'");
}
/**
 * Brackets typed as they are – ( ) [ ] \{ \} – grow with what is between them, as if written with \left … \right.
 * Pairs are found within the same group and alignment cell; a bracket that has no pair (a Hungarian interval such as
 * ]a; b[ or [a; b[) stays as it is, and so does one written with \left, \right, \big…, the optional argument of
 * \sqrt[3]{…}, and anything in \text{…}. \mathopen{} / \mathclose{} keep TeX's spacing of a plain bracket: f(x) gets
 * no space before the bracket, as with the mleftright package.
 */
/** The tokens of a formula, with the bracket pairs that grow marked (see autoFences). */
function fenceTokens(s) {
  const toks = [], n = s.length;
  const groupEnd = (i, open, close) => { let d = 0; for (let j = i; j < n; j++) { const c = s[j]; if (c === '\\') { j++; continue; } if (c === open) d++; else if (c === close && --d === 0) return j; } return -1; };
  let i = 0, prev = '';
  while (i < n) {
    const c = s[i];
    if (c === '\\') {
      const cmd = (/^\\([a-zA-Z]+|.)/.exec(s.slice(i)) || ['\\'])[0];
      if (/^\\(left|right|middle|[bB]igg?[lrm]?)$/.test(cmd)) {          // a sized bracket: stays with its own delimiter
        const dm = /^\s*(\\[a-zA-Z]+|\\.|.)/.exec(s.slice(i + cmd.length)), len = cmd.length + (dm ? dm[0].length : 0);
        toks.push({ at: i, t: s.slice(i, i + len), k: 'x' }); i += len; prev = 'x'; continue;
      }
      if (/^\\(text|textrm|textit|textbf|mbox|hbox|mathrm|operatorname)$/.test(cmd)) {   // text: never touched
        let j = i + cmd.length; if (s[j] === '*') j++; while (s[j] === ' ') j++;
        const e = s[j] === '{' ? groupEnd(j, '{', '}') : -1;
        if (e > 0) { toks.push({ at: i, t: s.slice(i, e + 1), k: 'x' }); i = e + 1; prev = 'x'; continue; }
      }
      if (cmd === '\\{' || cmd === '\\}') { toks.push({ at: i, t: cmd, k: cmd === '\\{' ? 'o' : 'c' }); i += 2; prev = cmd; continue; }
      if (cmd === '\\\\') { toks.push({ at: i, t: cmd, k: 'cell' }); i += 2; prev = cmd;
        if (/^\s*\[/.test(s.slice(i))) { const j = s.indexOf('[', i), e = groupEnd(j, '[', ']'); if (e > 0) { toks.push({ at: i, t: s.slice(i, e + 1), k: 'x' }); i = e + 1; } }   // \\[2pt]
        continue; }
      toks.push({ at: i, t: cmd, k: 'x' }); i += cmd.length; prev = cmd; continue;
    }
    if (c === '[' && /^\\sqrt$/.test(prev)) {                            // \sqrt[3]{…}: an argument, not a bracket
      const e = groupEnd(i, '[', ']'); if (e > 0) { toks.push({ at: i, t: s.slice(i, e + 1), k: 'x' }); i = e + 1; prev = 'x'; continue; }
    }
    if (c === '(' || c === '[') toks.push({ at: i, t: c, k: 'o' });
    else if (c === ')' || c === ']') toks.push({ at: i, t: c, k: 'c' });
    else if (c === '{') toks.push({ at: i, t: c, k: 'g+' });
    else if (c === '}') toks.push({ at: i, t: c, k: 'g-' });
    else if (c === '&') toks.push({ at: i, t: c, k: 'cell' });
    else toks.push({ at: i, t: c, k: 'x' });
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  // pairs: an opening and the next closing one at the same depth, with no cell boundary between them
  const stack = [];
  let depth = 0;
  for (const tk of toks) {
    if (tk.k === 'g+') { depth++; continue; }
    if (tk.k === 'g-') { while (stack.length && stack[stack.length - 1].d >= depth) stack.pop(); depth--; continue; }
    if (tk.k === 'cell') { while (stack.length && stack[stack.length - 1].d >= depth) stack.pop(); continue; }
    if (tk.k === 'o') stack.push({ tk, d: depth });
    else if (tk.k === 'c' && stack.length && stack[stack.length - 1].d === depth) {
      const o = stack.pop().tk;
      o.pair = tk; tk.paired = true;
    }
  }
  return toks;
}
export function autoFences(s) {
  return fenceTokens(s).map(t => t.pair ? '\\mathopen{}\\left' + t.t : t.paired ? '\\right' + t.t + '\\mathclose{}' : t.t).join('');
}
/** Where the growing bracket pairs of a formula are: Map(position of the opening bracket -> of the closing one). */
export function fencePairs(s) {
  const out = new Map();
  for (const t of fenceTokens(String(s || ''))) if (t.pair) out.set(t.at, t.pair.at);
  return out;
}
