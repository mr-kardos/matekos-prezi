// Clean-up of the TeX code of a formula before it is drawn – the same as in Matekos Doksi (src/math.js there). No page
// or MathJax needed here, so the formula parts (prezi/parts.js) and the tests use exactly what the drawing uses.
/** TeX copied from other programs may carry invisible characters or look-alike backslashes. */
export const cleanTeX = t => primesTeX(String(t || '').replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '').replace(/[\u00A0\u2009\u202F]/g, ' ').replace(/[\uFF3C\u29F5]/g, '\\'));
/** Normalize primes and degrees in TeX: MathLive's \doubleprime / \tripleprime / \prime become plain TeX primes,
 *  and all upper-index \circ commands ({}^{\circ}, ^{\circ}, ^\circ), ^\degree, and Unicode degree glyphs (° ˚ º)
 *  become \degree (which renders with the font's 0xB0 degree glyph, and bold in bold formulas). */
/** The constants e and i (and j) are always plain italic letters, as in Hungarian schools: \mathrm{e}, \mathrm i and
 *  MathLive's \exponentialE, \imaginaryI, \imaginaryJ become e, i, j (also in pasted TeX). */
export function uprightEI(t) {
  return String(t || '').replace(/\\mathrm\s*(?:\{\s*([ei])\s*\}|([ei])(?![a-zA-Z]))|\\(imaginaryI|imaginaryJ|exponentialE)(?![a-zA-Z])/g,
    (m, a, b, c, off, str) => (/\\[a-zA-Z]+$/.test(str.slice(0, off)) ? ' ' : '') + (a || b || {imaginaryI: 'i', imaginaryJ: 'j', exponentialE: 'e'}[c]));   // (\cdot e: not \cdote)
}
export function primesTeX(t) {
  let s = uprightEI(t)
    // MathLive's own commands for d and Δ: plain TeX (MathJax, Word and LaTeX know these); i, j, e: uprightEI
    .replace(/\\(differentialD|differencedelta)(?![a-zA-Z])/g, (m, k) => ({differentialD: '\\mathrm{d}', differencedelta: '\\Delta'})[k])
    .replace(/\\operatorname(\*?)\{\\mathrm\{([^{}]*)\}\}/g, '\\operatorname$1{$2}')       // MathLive: \operatorname{\mathrm{lnko}}
    .replace(/(?:\{\s*\}\s*)?\^\s*(?:\{\s*(?:\\circ(?![a-zA-Z])|\\degree(?![a-zA-Z])|[°∘˚º◦])\s*\}|\\circ(?![a-zA-Z])|\\degree(?![a-zA-Z])|[°∘˚º◦])/g, (m, off, str) => /[a-zA-Z]/.test(str[off + m.length] || '') ? '\\degree ' : '\\degree')
    .replace(/‴/g, "'''").replace(/″/g, "''").replace(/′/g, "'")                 // prime signs typed as characters
    .replace(/\\(triple|double)prime(?![a-zA-Z])/g, (m, k) => k === 'triple' ? "'''" : "''")
    // a superscript holding only primes is the primes themselves: x^{''} -> x'' (not primes raised twice, tiny)
    .replace(/(?:\^\s*(?:\{\s*(?:(?:'|\\prime(?![a-zA-Z]))\s*)+\}|\\prime(?![a-zA-Z])))+/g, m => "'".repeat((m.match(/'|\\prime/g) || []).length))
    .replace(/([^{^\s\\]|\})\s*\\prime(?![a-zA-Z])/g, "$1'");
  // Replace standalone Unicode degree glyphs (° ˚ º) with \degree outside text-mode commands, and normalize ˚/º -> ° inside text-mode commands
  // (\degree inside text – MathLive writes \text{ \degree C} – is a TeX error there: the ° sign itself)
  if (/[°˚º]|\\degree/.test(s)) {
    let out = '', i = 0;
    while (i < s.length) {
      if (s[i] === '\\') {
        const m = /^\\(text|textrm|textit|textbf|mbox|hbox)(?![a-zA-Z])\s*\{/.exec(s.slice(i));
        if (m) {
          let j = i + m[0].length, d = 1;
          while (j < s.length && d > 0) { if (s[j] === '\\') { j += 2; continue; } if (s[j] === '{') d++; else if (s[j] === '}') d--; j++; }
          out += s.slice(i, j).replace(/[˚º]/g, '°').replace(/\\degree(?![a-zA-Z])\s?/g, '°');
          i = j; continue;
        }
      }
      if (s[i] === '°' || s[i] === '˚' || s[i] === 'º') { out += /[a-zA-Z]/.test(s[i + 1] || '') ? '\\degree ' : '\\degree'; i++; continue; }
      out += s[i++];
    }
    s = out;
  }
  return s;
}
const OPT_ARG_CMD = /^\\(sqrt|xrightarrow|xleftarrow|xleftrightarrow|xRightarrow|xLeftarrow|xLeftrightarrow|stackrel|raisebox|makebox|framebox|parbox)$/;
const INTERVAL_OP = /^([=<>+,;:^_']|\\(?:cup|cap|setminus|times|cdot|in|notin|subset|subseteq|supset|supseteq|land|lor|Rightarrow|Leftarrow|Leftrightarrow|iff|implies|to|rightarrow|leftarrow|leftrightarrow|ne|neq|le|ge|leq|geq|approx|equiv|mid|quad|qquad|,|;|!|\s|text(?:rm|it|bf)?\b.*|mbox\b.*|hbox\b.*))$/;
const BAR_BREAK_OP = /^(;|\\(?:land|lor|Rightarrow|Leftarrow|Leftrightarrow|iff|implies))$/;
const BAR_TEXT_CMD = /^\\(?:text(?:rm|it|bf)?|mbox|hbox)\b/;
const BAR_PREFIX_OP = /^([+\-=<>*/,:;^_~]|\\(?:pm|mp|times|div|cdot|ast|star|circ|bullet|oplus|ominus|otimes|cup|cap|setminus|uplus|sqcap|sqcup|vee|wedge|land|lor|neg|lnot|le|ge|leq|geq|ne|neq|approx|equiv|sim|simeq|cong|propto|in|notin|ni|subset|subseteq|supset|supseteq|to|rightarrow|leftarrow|leftrightarrow|Rightarrow|Leftarrow|Leftrightarrow|iff|implies|mapsto|mid|parallel|perp|sum|prod|coprod|int|iint|iiint|oint|lim|limsup|liminf|sup|inf|max|min|arg|det|dim|gcd|hom|ker|lg|ln|log|Pr|sec|sin|sinh|cos|cosh|tan|tanh|cot|coth|csc|arcsin|arccos|arctan|tg|ctg|arctg|arcctg|sh|ch|th|cth|exp|deg|sgn|quad|qquad|,|;|!|:|\s|left\b.*|middle\b.*|[bB]igg?[lm]\b.*|operatorname\b.*))$/;
/**
 * Brackets and absolute-value / norm bars typed as they are – ( ) [ ] \{ \} | \| \lvert \rvert \lVert \rVert – grow
 * with what is between them, as if written with \left … \right. Pairs are found within the same group and alignment
 * cell; a bracket that has no pair (a Hungarian interval such as ]a; b[ or [a; b[), a single separator bar (such as
 * \{x | x > 0\} or P(A | B)), and anything written with \left, \right, \big…, optional [...] arguments of
 * \sqrt / \xrightarrow / \begin{...}, column specs of \begin{array}{...}, or \text{…} stay as they are.
 * \mathopen{} / \mathclose{} keep TeX's spacing of a plain delimiter: f(x) gets no space before the bracket, as with
 * the mleftright package.
 */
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
      if (cmd === '\\begin' || cmd === '\\end') {
        let j = i + cmd.length; while (s[j] === ' ') j++;
        const e = s[j] === '{' ? groupEnd(j, '{', '}') : -1;
        if (e > 0) {
          let endPos = e + 1;
          if (cmd === '\\begin') {
            const envName = s.slice(j + 1, e).trim();
            let k2 = endPos; while (s[k2] === ' ') k2++;
            if (s[k2] === '[') { const e2 = groupEnd(k2, '[', ']'); if (e2 > 0) endPos = e2 + 1; }
            if (envName === 'array' || envName === 'tabular') {
              let k3 = endPos; while (s[k3] === ' ') k3++;
              if (s[k3] === '{') { const e3 = groupEnd(k3, '{', '}'); if (e3 > 0) endPos = e3 + 1; }
            }
          }
          toks.push({ at: i, t: s.slice(i, endPos), k: 'cell' }); i = endPos; prev = 'x'; continue;
        }
      }
      if (cmd === '\\{' || cmd === '\\}') { toks.push({ at: i, t: cmd, k: cmd === '\\{' ? 'o' : 'c' }); i += 2; prev = cmd; continue; }
      if (cmd === '\\lvert' || cmd === '\\lVert') { toks.push({ at: i, t: cmd, k: 'o' }); i += cmd.length; prev = cmd; continue; }
      if (cmd === '\\rvert' || cmd === '\\rVert') { toks.push({ at: i, t: cmd, k: 'c' }); i += cmd.length; prev = cmd; continue; }
      if (cmd === '\\|' || cmd === '\\Vert') { toks.push({ at: i, t: cmd, k: 'bar', barType: '\\|' }); i += cmd.length; prev = cmd; continue; }
      if (cmd === '\\vert') { toks.push({ at: i, t: cmd, k: 'bar', barType: '|' }); i += cmd.length; prev = cmd; continue; }
      if (cmd === '\\\\') { toks.push({ at: i, t: cmd, k: 'cell' }); i += 2; prev = cmd;
        if (/^\s*\[/.test(s.slice(i))) { const j = s.indexOf('[', i), e = groupEnd(j, '[', ']'); if (e > 0) { toks.push({ at: i, t: s.slice(i, e + 1), k: 'x' }); i = e + 1; } }   // \\[2pt]
        continue; }
      toks.push({ at: i, t: cmd, k: 'x' }); i += cmd.length; prev = cmd; continue;
    }
    if (c === '[' && OPT_ARG_CMD.test(prev)) {                            // \sqrt[3]{…}, \xrightarrow[a]{b}: an argument, not a bracket
      const e = groupEnd(i, '[', ']'); if (e > 0) { toks.push({ at: i, t: s.slice(i, e + 1), k: 'x' }); i = e + 1; prev = 'x'; continue; }
    }
    if (c === '(' || c === '[') toks.push({ at: i, t: c, k: 'o' });
    else if (c === ')' || c === ']') toks.push({ at: i, t: c, k: 'c' });
    else if (c === '|') toks.push({ at: i, t: c, k: 'bar', barType: '|' });
    else if (c === '{') toks.push({ at: i, t: c, k: 'g+' });
    else if (c === '}') toks.push({ at: i, t: c, k: 'g-' });
    else if (c === '&') toks.push({ at: i, t: c, k: 'cell' });
    else toks.push({ at: i, t: c, k: 'x' });
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  const prevNonWs = idx => { for (let j = idx - 1; j >= 0; j--) if (!/^\s+$/.test(toks[j].t)) return toks[j]; return null; };
  const nextNonWs = idx => { for (let j = idx + 1; j < toks.length; j++) if (!/^\s+$/.test(toks[j].t)) return toks[j]; return null; };
  const isBoundary = tk => !tk || tk.k === 'cell' || tk.k === 'g+' || tk.k === 'g-' || INTERVAL_OP.test(tk.t);
  const canMatch = (openT, closeT) => {
    if (openT === '\\{') return closeT === '\\}';
    if (openT === '\\lvert') return closeT === '\\rvert';
    if (openT === '\\lVert') return closeT === '\\rVert';
    return closeT === ')' || closeT === ']';
  };
  // pairs: an opening and a compatible closing one at the same depth, skipping Hungarian reversed interval brackets
  const stack = [];
  let depth = 0;
  for (let idx = 0; idx < toks.length; idx++) {
    const tk = toks[idx];
    if (tk.k === 'g+') { depth++; continue; }
    if (tk.k === 'g-') { while (stack.length && stack[stack.length - 1].d >= depth) stack.pop(); depth--; continue; }
    if (tk.k === 'cell') { while (stack.length && stack[stack.length - 1].d >= depth) stack.pop(); continue; }
    if (tk.k === 'x') {
      // Never pair divisibility/separator bars across logical connectives, semicolons, or prose \text{...}
      if (BAR_BREAK_OP.test(tk.t)) {
        while (stack.length && stack[stack.length - 1].d === depth && stack[stack.length - 1].tk.k === 'bar') stack.pop();
      } else if (BAR_TEXT_CMD.test(tk.t)) {
        const hasProseSpace = /\{\s|\s\}$/.test(tk.t);
        while (stack.length && stack[stack.length - 1].d === depth && stack[stack.length - 1].tk.k === 'bar' && (!stack[stack.length - 1].startsNew || hasProseSpace)) stack.pop();
      }
      continue;
    }
    if (tk.k === 'o') {
      // Hungarian reversed closing bracket "[" (e.g. "]a; b[ \cup ]c; d[" or "[0; \pi/2[ \cup ..."):
      // preceded by an operand (not boundary/open) and followed by boundary/operator/closer
      if (tk.t === '[') {
        const p = prevNonWs(idx), nx = nextNonWs(idx);
        const afterOperand = p && !isBoundary(p) && p.k !== 'o' && !(p.k === 'c' && p.t === ']') || (p && p.k === 'g-');
        const beforeEndOrOp = !nx || isBoundary(nx) || (nx.k === 'c' && (nx.t === '\\}' || nx.t === ')'));
        if (afterOperand && beforeEndOrOp) {
          // if an unclosed "[" or reversed-open "]" at this depth opened this interval, pop it untouched
          for (let sIdx = stack.length - 1; sIdx >= 0 && stack[sIdx].d === depth; sIdx--) {
            if (stack[sIdx].revOpen || stack[sIdx].tk.t === '[') { stack.length = sIdx; break; }
            if (stack[sIdx].tk.k === 'o') break;
          }
          continue;
        }
      }
      stack.push({ tk, d: depth });
    } else if (tk.k === 'c') {
      // Hungarian reversed opening bracket "]" (e.g. "]a; b[" or "\in ]0; 1[" or "\cup ]a; b]"):
      // preceded by start/operator/opener and followed by an operand
      if (tk.t === ']') {
        const p = prevNonWs(idx), nx = nextNonWs(idx);
        const afterStartOrOp = !p || isBoundary(p) || p.k === 'o' || p.k === 'g+';
        const beforeOperand = nx && !isBoundary(nx) && nx.k !== 'c';
        if (afterStartOrOp && beforeOperand) {
          // track reversed-open "]" so its matching "]" closes this interval untouched instead of cross-matching an outer "("
          stack.push({ tk, d: depth, revOpen: true });
          continue;
        }
      }
      let matchIdx = -1, matchedRevOpen = false;
      for (let sIdx = stack.length - 1; sIdx >= 0 && stack[sIdx].d === depth; sIdx--) {
        if (tk.t === ']' && stack[sIdx].revOpen) { matchIdx = sIdx; matchedRevOpen = true; break; }
        if (stack[sIdx].tk.k === 'o' && canMatch(stack[sIdx].tk.t, tk.t)) { matchIdx = sIdx; break; }
      }
      if (matchIdx >= 0) {
        if (matchedRevOpen) {
          stack.length = matchIdx;
        } else {
          const o = stack[matchIdx].tk;
          stack.length = matchIdx;
          o.pair = tk; o.t = '\\mathopen{}\\left' + o.t; tk.t = '\\right' + tk.t + '\\mathclose{}';
        }
      }
    } else if (tk.k === 'bar') {
      const top = stack.length && stack[stack.length - 1].d === depth ? stack[stack.length - 1] : null;
      const p = prevNonWs(idx);
      const startsNew = !p || p.k === 'o' || p.k === 'g+' || p.k === 'cell' || p._barRole === 'o' || BAR_PREFIX_OP.test(p.t);
      if (top && top.tk.k === 'bar' && top.tk.barType === tk.barType && !startsNew) {
        const o = top.tk;
        stack.pop();
        tk._barRole = 'c';
        o.pair = tk; o.t = '\\mathopen{}\\left' + o.t;
        tk.t = '\\right' + tk.t + '\\mathclose{}';
      } else {
        tk._barRole = 'o';
        stack.push({ tk, d: depth, startsNew });
      }
    }
  }
  return toks;
}

export function autoFences(s) { return fenceTokens(s).map(t => t.t).join(''); }
/** Where the growing bracket and bar pairs of a formula are: Map(position of the opening one -> of the closing one). */
export function fencePairs(s) {
  const out = new Map();
  for (const t of fenceTokens(String(s || ''))) if (t.pair) out.set(t.at, t.pair.at);
  return out;
}
