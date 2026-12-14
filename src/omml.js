// Word equations (OMML: Office Math Markup) -> TeX – the same converter as in Matekos Doksi (src/importDocx.js there).
// Used for equations pasted from Word and for the equations of newer PowerPoint files.
const kidsOf = (el, name) => el ? [...el.children].filter(c => c.tagName === name) : [];
const kid = (el, name) => el ? [...el.children].find(c => c.tagName === name) || null : null;
const val = (el, a = 'w:val') => el ? el.getAttribute(a) : null;
const onM = el => !!el && !['0', 'false', 'off', 'none'].includes(String(val(el, 'm:val') ?? 'true').toLowerCase());
/* ---------- Word equations (OMML) -> TeX ---------- */
const FN = new Set(['sin', 'cos', 'tan', 'cot', 'tg', 'ctg', 'log', 'ln', 'lg', 'exp', 'lim', 'max', 'min', 'sup', 'inf', 'det', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'sh', 'ch', 'th', 'arg', 'gcd', 'deg', 'dim', 'ker']);
const OM_UNI = { '−': '-', '·': '\\cdot ', '×': '\\times ', '÷': '\\div ', '±': '\\pm ', '∓': '\\mp ', '≤': '\\le ', '≥': '\\ge ', '≠': '\\ne ', '≈': '\\approx ', '∞': '\\infty ',
  '→': '\\to ', '⇒': '\\Rightarrow ', '⇔': '\\Leftrightarrow ', '∈': '\\in ', '∉': '\\notin ', '⊂': '\\subset ', '⊆': '\\subseteq ', '∪': '\\cup ', '∩': '\\cap ', '∅': '\\emptyset ',
  '∀': '\\forall ', '∃': '\\exists ', '∂': '\\partial ', '∇': '\\nabla ', '°': '^{\\circ}', '…': '\\ldots ', '⋯': '\\cdots ', '∙': '\\cdot ', '∠': '\\angle ', '⊥': '\\perp ', '∥': '\\parallel ',
  '{': '\\{', '}': '\\}', '%': '\\%', '#': '\\#', '&': '\\&', '\u00a0': '~', '\\': '\\backslash ', '$': '\\$', '_': '\\_' };
/** A text of an equation (Unicode symbols) -> TeX. */
export function uniToTeX(s) { let out = ''; for (const ch of String(s || '')) out += OM_UNI[ch] ?? ch; return out; }
const NARY = { '∑': '\\sum', '∏': '\\prod', '∐': '\\coprod', '∫': '\\int', '∬': '\\iint', '∭': '\\iiint', '∮': '\\oint', '⋃': '\\bigcup', '⋂': '\\bigcap' };
const ACC = { '\u0302': '\\hat', '\u0303': '\\tilde', '\u0307': '\\dot', '\u0308': '\\ddot', '\u20d7': '\\vec', '\u0305': '\\overline', '\u0304': '\\bar', '\u2192': '\\vec', '\u20d6': '\\overleftarrow', '\u0301': '\\acute', '\u0300': '\\grave', '\u030c': '\\check', '\u0306': '\\breve' };
const FENCE = c => c === '' ? '.' : ({ '{': '\\{', '}': '\\}', '⟨': '\\langle', '⟩': '\\rangle', '〈': '\\langle', '〉': '\\rangle', '‖': '\\|', '⌊': '\\lfloor', '⌋': '\\rfloor', '⌈': '\\lceil', '⌉': '\\rceil' }[c] || c);
const prop = (el, pr, name) => val(kid(kid(el, pr), name), 'm:val');
function omText(r) {
  const ts = kidsOf(r, 'm:t');
  // Word's clipboard HTML writes the text of a run without <m:t> (directly, or in its own HTML tags)
  let s = ts.length ? ts.map(t => t.textContent).join('') : [...r.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('');
  const plain = onM(kid(kid(r, 'm:rPr'), 'm:nor')) || prop(r, 'm:rPr', 'm:sty') === 'p' && /^[A-Za-zÀ-ž]{2,}$/.test(s) && !FN.has(s);
  if (plain && /[A-Za-zÀ-ž]/.test(s)) return `\\text{${s.replace(/[{}\\]/g, '').replace(/([%#&$_])/g, '\\$1').replace(/\^/g, '\\^{}')}}`;
  let out = onM(kid(kid(r, 'm:rPr'), 'm:aln')) ? '\u0001' : '';          // an alignment point of an equation system (see m:eqArr)
  for (const ch of s) out += OM_UNI[ch] ?? ch;
  return out.replace(/\b(sin|cos|tan|tg|ctg|cot|log|ln|lg|exp|lim)\b/g, '\\$1 ');
}
function om(el) {
  if (!el) return '';
  const all = () => [...el.children].map(om).join('');
  const sub = n => om(kid(el, n));
  switch (el.tagName) {
    case 'm:r': return omText(el);
    case 'm:f': {
      const ty = prop(el, 'm:fPr', 'm:type');
      if (ty === 'lin') return `{${sub('m:num')}}/{${sub('m:den')}}`;
      if (ty === 'noBar') return `\\genfrac{}{}{0pt}{}{${sub('m:num')}}{${sub('m:den')}}`;
      return `\\frac{${sub('m:num')}}{${sub('m:den')}}`;
    }
    case 'm:sSup': return `{${sub('m:e')}}^{${sub('m:sup')}}`;
    case 'm:sSub': return `{${sub('m:e')}}_{${sub('m:sub')}}`;
    case 'm:sSubSup': return `{${sub('m:e')}}_{${sub('m:sub')}}^{${sub('m:sup')}}`;
    case 'm:sPre': return `{}_{${sub('m:sub')}}^{${sub('m:sup')}}{${sub('m:e')}}`;
    case 'm:rad': { const hide = onM(kid(kid(el, 'm:radPr'), 'm:degHide')) || !sub('m:deg').trim(); return hide ? `\\sqrt{${sub('m:e')}}` : `\\sqrt[${sub('m:deg')}]{${sub('m:e')}}`; }
    case 'm:nary': {
      const c = prop(el, 'm:naryPr', 'm:chr') || '∫', op = NARY[c] || c, lo = sub('m:sub'), up = sub('m:sup');
      return `${op}${lo.trim() ? `_{${lo}}` : ''}${up.trim() ? `^{${up}}` : ''} ${sub('m:e')}`;
    }
    case 'm:d': {
      const pr = kid(el, 'm:dPr'), b = val(kid(pr, 'm:begChr'), 'm:val'), e = val(kid(pr, 'm:endChr'), 'm:val'), sep = val(kid(pr, 'm:sepChr'), 'm:val') ?? '|';
      const es = kidsOf(el, 'm:e');
      // Word represents binomial coefficients as parenthesized noBar fractions
      if ((b == null || b === '(') && (e == null || e === ')') && es.length === 1) {
        const ch = [...es[0].children].filter(x => !x.tagName.endsWith('Pr'));
        if (ch.length === 1 && ch[0].tagName === 'm:f' && prop(ch[0], 'm:fPr', 'm:type') === 'noBar') {
          return `\\binom{${om(kid(ch[0], 'm:num'))}}{${om(kid(ch[0], 'm:den'))}}`;
        }
      }
      const items = es.map(om);
      return `\\left${FENCE(b ?? '(')} ${items.join(sep === '|' ? ' \\middle| ' : ` ${sep} `)} \\right${FENCE(e ?? ')')}`;
    }
    case 'm:func': {
      const n = om(kid(el, 'm:fName')).replace(/\\text\{(\w+)\}/, '$1').trim();
      const op = FN.has(n) ? `\\${n} ` : (/^\{?\\/.test(n) || /[_^]/.test(n)) ? n + ' ' : `\\operatorname{${n}}`;
      return op + sub('m:e');
    }
    case 'm:acc': { const c = prop(el, 'm:accPr', 'm:chr') || '\u0302'; return `${ACC[c] || '\\hat'}{${sub('m:e')}}`; }
    case 'm:bar': return prop(el, 'm:barPr', 'm:pos') === 'top' ? `\\overline{${sub('m:e')}}` : `\\underline{${sub('m:e')}}`;
    case 'm:groupChr': { const c = prop(el, 'm:groupChrPr', 'm:chr') || '⏟', top = prop(el, 'm:groupChrPr', 'm:pos') === 'top'; return c === '⏞' || top ? `\\overbrace{${sub('m:e')}}` : `\\underbrace{${sub('m:e')}}`; }
    case 'm:limLow': { const e = sub('m:e').trim(); return /^\\?lim$/.test(e.replace(/\\text\{|\}/g, '')) ? `\\lim_{${sub('m:lim')}}` : `\\underset{${sub('m:lim')}}{${e}}`; }
    case 'm:limUpp': return `\\overset{${sub('m:lim')}}{${sub('m:e')}}`;
    case 'm:m': return `\\begin{matrix}${kidsOf(el, 'm:mr').map(r => kidsOf(r, 'm:e').map(om).join(' & ')).join(' \\\\ ')}\\end{matrix}`;
    case 'm:eqArr': {
      // an equation system: Word's alignment marks (& in the rows, usually before "=") become TeX alignment points;
      // without any, the rows stay centred under each other, as in Word
      const rows = kidsOf(el, 'm:e').map(om).map(x => x.replace(/\\&|\u0001/g, '&'));
      return rows.some(r => r.includes('&')) ? `\\begin{aligned}${rows.join(' \\\\ ')}\\end{aligned}` : `\\begin{gathered}${rows.join(' \\\\ ')}\\end{gathered}`;
    }
    case 'm:borderBox': return `\\boxed{${sub('m:e')}}`;
    case 'm:box': case 'm:e': case 'm:num': case 'm:den': case 'm:sub': case 'm:sup': case 'm:deg': case 'm:lim': case 'm:fName':
    case 'm:oMath': case 'm:oMathPara': return all();
    default: return el.tagName.endsWith('Pr') ? '' : all();
  }
}
/** A degree sign is written as ^{\circ}: when it already stands in a superscript, that superscript is enough
 *  (60^{^{\circ}} -> 60^{\circ}). */
export const oneDegree = t => t.replace(/\^\{\s*(?:\{\})?\^\{\\circ\}\s*\}/g, '^{\\circ}');
const tidy = t => oneDegree(t).replace(/\u0001/g, '').replace(/(\d),(?=\d)/g, '$1{,}').replace(/\s{2,}/g, ' ').replace(/\{\s+/g, '{').replace(/\s+\}/g, '}').trim();
/** A Word equation (an m:oMath / m:oMathPara element) -> TeX – for .docx files and for equations pasted from Word. */
export function ommlToTeX(el) { return tidy(om(el)); }
