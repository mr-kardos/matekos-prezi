// Text pasted from other programs (Word, PowerPoint, web pages): plain paragraphs and lists, keeping only bold,
// italic, underline, super- and subscript and links. Fonts, sizes and colours are dropped – the text takes the look of
// its text box; headings become paragraphs and table rows lines (a slide's text box has neither).
// Formulas (as in Matekos Doksi): Word equations, MathType objects (read from the RTF Word puts on the clipboard
// too), MathML of web pages (MathJax, KaTeX, Wikipedia).
import { ommlToTeX, uniToTeX, oneDegree } from '../omml.js';
import { oleToTeX } from './mtef.js';

const escH = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escA = t => escH(t).replace(/"/g, '&quot;');
const mathSpan = (tex, display) => `<span data-tex="${escA(tex)}" data-display="${display ? 1 : 0}" data-wrap="1"></span>`;

/* ---------- formulas in pasted HTML (as in Matekos Doksi) ---------- */
const M_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
const XML_ENT = new Set(['lt', 'gt', 'amp', 'quot', 'apos']);
function decodeEntity(t, n) {
  if (XML_ENT.has(n)) return t;
  if (n === 'nbsp') return '\u00a0';
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${t}</body>`, 'text/html');
  const v = doc.body.textContent;
  if (!v || v === t) return t;
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
/** Word puts its equations on the clipboard as OMML in a conditional comment (and a picture for other programs). */
export function wordEquationToTeX(frag) {
  let x = frag.replace(/<(?!\/?m:)[^>]*>/g, '');                                 // Word's own HTML tags inside the equation
  x = x.replace(/<(m:[\w]+)([^>]*?)(\/?)>/g, (t, name, attrs, end) =>          // unquoted attribute values: quoted
    `<${name}${attrs.replace(/(\s[\w:-]+)=([^\s"'>/]+)/g, '$1="$2"')}${end}>`);
  x = x.replace(/&([a-zA-Z]\w+);/g, decodeEntity).replace(/&(?!(?:lt|gt|amp|quot|apos|#\d+|#x[\da-f]+);)/gi, '&amp;');
  const d = new DOMParser().parseFromString(`<r xmlns:m="${M_NS}">${x}</r>`, 'application/xml');
  if (d.getElementsByTagName('parsererror').length) return '';
  return [...d.documentElement.children].filter(c => /^m:oMath(Para)?$/.test(c.tagName)).map(ommlToTeX).filter(Boolean).join(' \\quad ');
}
/* Word's conditional comments, worked on in the parsed page (not in the text): WebKit (the Mac) gives the page the
   copied HTML written anew, where Word's "<![if !msEquation]>" became "<!--[if !msEquation]-->" – the picture / text
   Word keeps of every equation for other programs then stayed in, and each formula arrived twice. */
const MT_PROG = /ProgID="?(Equation\.[\w.]+|MathType[\w.]*)/i;
/** Does the copied HTML hold MathType / Equation Editor objects (their data is only in the clipboard's RTF)? */
export const hasMathType = html => /o:OLEObject[^>]*ProgID="?(Equation\.|MathType)/i.test(String(html || ''));
const mathEl = (d, tex, display) => { const s = d.createElement('span'); s.setAttribute('data-tex', tex); s.setAttribute('data-display', display ? '1' : '0'); return s; };
function wordComments(d, mathType) {
  const tw = d.createTreeWalker(d, 128 /* comments */), list = [];
  while (tw.nextNode()) list.push(tw.currentNode);
  const dt = c => c.data.trim();
  /** "[if !…]" right after list[i]: the index of its "[endif]" (a comment, or what WebKit made of Word's "<![endif]>") */
  const fallbackEnd = (i, re) => {
    const next = list[i + 1];
    if (!next || !next.parentNode || !re.test(dt(next))) return -1;
    return list.findIndex((x, j) => j > i + 1 && /^\[endif\]/i.test(dt(x)));
  };
  let mt = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i], t = dt(c);
    if (!c.parentNode) continue;
    let end = -1, put = null, extra = null;
    if (/^\[if gte msEquation/i.test(t)) {                        // a Word equation (OMML): the formula itself
      let tex = ''; try { tex = wordEquationToTeX(t.replace(/^\[if[^\]]*\]>/i, '').replace(/<!\[endif\]$/i, '')); } catch (e) { tex = ''; }
      if (tex) put = mathEl(d, tex, /<m:oMathPara/i.test(t));
      end = fallbackEnd(i, /^\[if !msEquation\]/i);
    } else if (/^\[if gte vml/i.test(t)) {                         // an embedded object: a MathType / Equation Editor one?
      end = fallbackEnd(i, /^\[if !vml\]/i);
      // Word writes the object's kind after its picture: <!--[if gte mso 9]><xml><o:OLEObject ProgID=…>
      const after = list[(end > 0 ? end : i) + 1];
      const own = MT_PROG.test(t), next = !own && after && /^\[if gte mso/i.test(dt(after)) && MT_PROG.test(dt(after));
      if (!own && !next) continue;
      if (next) extra = after;
      const tex = mathType ? mathType[mt] : null; mt++;
      put = mathEl(d, tex || '\\boxed{?}', false);
    } else continue;
    if (put) c.parentNode.insertBefore(put, c);
    // its picture for other programs goes (WebKit left it in: every formula arrived twice)
    if (end > 0 && list[end].parentNode) {
      const r = d.createRange(); r.setStartBefore(list[i + 1]); r.setEndAfter(list[end]); r.deleteContents();
      i = end;
    }
    if (extra) { extra.remove(); i = Math.max(i, list.indexOf(extra)); }
    c.remove();
  }
}

/* ---------- MathType objects: their data in the RTF of the clipboard ---------- */
/** RTF (Word's clipboard) -> the TeX of each MathType / Equation Editor object in it, in order (null: unreadable). */
export function rtfEquations(rtf) {
  const out = [];
  if (!rtf || typeof rtf !== 'string') return out;
  let at = 0;
  for (;;) {
    const k = rtf.indexOf('{\\object', at); if (k < 0) break;
    // the whole group of the object (escaped braces do not count)
    let depth = 0, e = k;
    for (; e < rtf.length; e++) { const ch = rtf[e]; if (ch === '\\') { e++; continue; } if (ch === '{') depth++; else if (ch === '}' && --depth === 0) break; }
    const grp = rtf.slice(k, e + 1); at = e + 1;
    const cls = /\{\\\*\\objclass\s+([^}]*)\}/.exec(grp);
    if (!cls || !/^(Equation\.|MathType)/i.test(cls[1].trim())) continue;
    const hex = /\{\\\*\\objdata\s*([0-9a-fA-F\s]+)\}/.exec(grp);
    let tex = null;
    try { if (hex) tex = oleToTeX(ole1Native(hexBytes(hex[1]))); } catch (err) { tex = null; }
    out.push(tex ? tex.replace(/\u0001/g, '').replace(/\s{2,}/g, ' ').trim() || null : null);
  }
  return out;
}
function hexBytes(h) {
  h = h.replace(/[^0-9a-fA-F]/g, '');
  const u = new Uint8Array(h.length >> 1);
  for (let i = 0; i < u.length; i++) u[i] = parseInt(h.substr(i * 2, 2), 16);
  return u;
}
/** An OLE 1.0 object (RTF \objdata): header, class / topic / item names, then the object's own data – for an
 *  equation the OLE compound file with its "Equation Native" stream. */
function ole1Native(u) {
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
  try {
    let p = 8;
    for (let k = 0; k < 3; k++) p += 4 + dv.getUint32(p, true);      // class name, topic name, item name
    const n = dv.getUint32(p, true); p += 4;
    if (n > 0 && p + n <= u.length && u[p] === 0xd0 && u[p + 1] === 0xcf) return u.subarray(p, p + n);
  } catch (e) { /* not this layout: look for the compound file itself */ }
  for (let i = 0; i + 8 <= u.length; i++) if (u[i] === 0xd0 && u[i + 1] === 0xcf && u[i + 2] === 0x11 && u[i + 3] === 0xe0 && u[i + 4] === 0xa1 && u[i + 5] === 0xb1) return u.subarray(i);
  throw new Error('nincs OLE-adat');
}
const MML_FN = /^(sin|cos|tan|tg|cot|ctg|log|ln|lg|exp|lim|max|min|sup|inf|det|arcsin|arccos|arctan|sinh|cosh|tanh|gcd|deg|dim|ker|arg)$/;
const MML_ACC = { '¯': '\\overline', '‾': '\\overline', '→': '\\vec', '^': '\\hat', 'ˆ': '\\hat', '~': '\\tilde', '˜': '\\tilde', '˙': '\\dot', '¨': '\\ddot', '⏞': '\\overbrace' };
/** MathML (web pages) -> TeX: its own TeX annotation if it has one (Wikipedia, MathJax pages), otherwise converted. */
export function mathmlToTeX(el) {
  const ann = el.querySelector('annotation[encoding="application/x-tex"], annotation[encoding="TeX"], annotation[encoding="text/x-latex"]');
  if (ann && ann.textContent.trim()) return ann.textContent.trim().replace(/^\\displaystyle\s*/, '').replace(/^\{\\displaystyle\s*([\s\S]*)\}$/, '$1').trim();
  const m = e => {
    if (!e) return '';
    const k = [...e.children], all = () => k.map(m).join(''), txt = e.textContent.trim();
    switch (e.localName) {
      case 'mi': return [...txt].length > 1 ? (MML_FN.test(txt) ? `\\${txt} ` : `\\mathrm{${txt}}`) : uniToTeX(txt);
      case 'mn': return txt;
      case 'mo': return uniToTeX(txt) + (/^[a-z]{2,}$/i.test(txt) ? ' ' : '');
      case 'mtext': return txt ? `\\text{${txt.replace(/[{}\\]/g, '').replace(/([%#&$_])/g, '\\$1').replace(/\^/g, '\\^{}')}}` : '';
      case 'mspace': return '\\,';
      case 'msup': return `{${m(k[0])}}^{${m(k[1])}}`;
      case 'msub': return `{${m(k[0])}}_{${m(k[1])}}`;
      case 'msubsup': return `{${m(k[0])}}_{${m(k[1])}}^{${m(k[2])}}`;
      case 'mfrac': return `\\frac{${m(k[0])}}{${m(k[1])}}`;
      case 'msqrt': return `\\sqrt{${all()}}`;
      case 'mroot': return `\\sqrt[${m(k[1])}]{${m(k[0])}}`;
      case 'mover': { const a = k[1] && k[1].textContent.trim(); return MML_ACC[a] ? `${MML_ACC[a]}{${m(k[0])}}` : `\\overset{${m(k[1])}}{${m(k[0])}}`; }
      case 'munder': { const b = m(k[0]).trim(); return /^\\?lim$/.test(b) ? `\\lim_{${m(k[1])}}` : `\\underset{${m(k[1])}}{${b}}`; }
      case 'munderover': return `${m(k[0])}_{${m(k[1])}}^{${m(k[2])}}`;
      case 'mfenced': { const o = e.getAttribute('open') ?? '(', c = e.getAttribute('close') ?? ')', f = s => s === '{' ? '\\{' : s === '}' ? '\\}' : s || '.'; return `\\left${f(o)} ${k.map(m).join(e.getAttribute('separators') ?? ',')} \\right${f(c)}`; }
      case 'mtable': return `\\begin{matrix}${k.map(r => [...r.children].map(m).join(' & ')).join(' \\\\ ')}\\end{matrix}`;
      case 'mtd': case 'mtr': return all();
      case 'annotation': case 'annotation-xml': return '';
      case 'semantics': return m(k[0]);
      default: return all();
    }
  };
  return oneDegree(m(el).replace(/\s{2,}/g, ' ').trim());
}

/** Plain text: a TeX environment or a $$…$$ / \[…\] spread over several lines stays together (one formula). */
export function joinPastedTeX(text) {
  const one = s => s.replace(/[ \t]*\r?\n[ \t]*/g, ' ');
  return String(text)
    .replace(/\\begin\{([a-zA-Z]+\*?)\}[\s\S]*?\\end\{\1\}/g, one)
    .replace(/\$\$[\s\S]+?\$\$/g, s => /\n\s*\n/.test(s) ? s : one(s))                 // never across an empty line
    .replace(/\\\[[\s\S]+?\\\]/g, s => /\n\s*\n/.test(s) ? s : one(s));
}
const MATH_WRAP = /^MJX-CONTAINER\b|\b(katex|MathJax|MathJax_Display|mwe-math-element)\b/i;
const BLOCK = /^(P|DIV|H[1-6]|LI|TR|BLOCKQUOTE|PRE|TABLE|SECTION|ARTICLE|HEADER|FOOTER|DT|DD)$/;
const SKIP = /^(SCRIPT|STYLE|HEAD|TITLE|META|LINK|NOSCRIPT|IMG|PICTURE|SVG|OBJECT|IFRAME|COLGROUP|COL)$/i;

/** Numbering style of a list from its first number as Word wrote it ("a)", "1)", "I.", …); null = 1. 2. 3. */
function numStyleOf(sym) {
  if (/^\d+\)$/.test(sym)) return 'decimal-paren';
  if (/^(?:i|[ivxlcdm]{2,})\.$|^[ivxlcdm]{2,}\)$/.test(sym)) return 'lower-roman';
  if (/^(?:I|[IVXLCDM]{2,})\.$|^[IVXLCDM]{2,}\)$/.test(sym)) return 'upper-roman';
  if (/^[a-z][.)]$/.test(sym)) return 'lower-alpha';
  if (/^[A-Z][.)]$/.test(sym)) return 'upper-alpha';
  return null;
}
/** Word writes list items as paragraphs ("mso-list: l0 level2 lfo1") with the symbol as text: make real lists of them. */
function wordLists(body) {
  const doc = body.ownerDocument;
  const paras = [...body.querySelectorAll('p, h1, h2, h3, h4, h5, h6')].filter(p => /mso-list\s*:/i.test(p.getAttribute('style') || '') && !p.closest('li'));
  let stack = [];                                  // the open lists of the current run: [{el, level}]
  for (const p of paras) {
    const level = +(/level(\d+)/i.exec(p.getAttribute('style'))?.[1] || 1);
    const ign = [...p.querySelectorAll('span')].find(s => /mso-list\s*:\s*ignore/i.test(s.getAttribute('style') || ''));
    const sym = ign ? ign.textContent.replace(/[\s\u00a0]+/g, '') : '';
    if (ign) ign.remove();
    const ordered = /^(\d+|[a-zA-Z]|[ivxlcdmIVXLCDM]+)[.)]$/.test(sym);
    const make = () => { const l = doc.createElement(ordered ? 'ol' : 'ul'); const ns = ordered && numStyleOf(sym); if (ns) l.setAttribute('data-num', ns); return l; };
    if (!stack.length || p.previousElementSibling !== stack[0].el) { const l = make(); p.before(l); stack = [{el: l, level}]; }
    while (stack.length > 1 && level < stack[stack.length - 1].level) stack.pop();
    let top = stack[stack.length - 1];
    if (level > top.level && top.el.lastElementChild) { const l = make(); top.el.lastElementChild.appendChild(l); top = {el: l, level}; stack.push(top); }
    const li = doc.createElement('li'); top.el.appendChild(li); li.appendChild(p);
  }
}

/** opts.mathType: the TeX of the MathType objects of the copied text, in order (see rtfEquations) – without it they
 *  arrive as a marked formula (a boxed question mark) instead of disappearing. */
export function cleanPastedHTML(html, opts = {}) {
  if (/data-pm-slice/.test(html)) return html.replace(/(font-size|line-height)\s*:[^;"']*;?/gi, '');   // copied inside the app: keep it
  const d = new DOMParser().parseFromString(html, 'text/html');
  wordComments(d, opts.mathType);
  wordLists(d.body);
  /** Blocks of `n` go to `out` (HTML strings); `buf.s` is the paragraph being collected. */
  const run = (n, st, out, buf) => {
    const flush = () => { if (buf.s.trim()) out.push('<p>' + buf.s.trim() + '</p>'); buf.s = ''; };
    for (const c of n.childNodes) {
      if (c.nodeType === 3) {
        let t = escH(c.data.replace(/[\s\u00a0]+/g, ' ')); if (!t) continue;
        if (st.sup) t = `<sup>${t}</sup>`; else if (st.sub) t = `<sub>${t}</sub>`;
        if (st.u) t = `<u>${t}</u>`; if (st.i) t = `<em>${t}</em>`; if (st.b) t = `<strong>${t}</strong>`;
        if (st.a) t = `<a href="${st.a.replace(/"/g, '&quot;')}">${t}</a>`;
        buf.s += t; continue;
      }
      if (c.nodeType !== 1) continue;
      // formulas: Word's equations (made into formula spans above), MathML of web pages
      if (c.hasAttribute('data-tex')) { const t = c.getAttribute('data-tex'); if (t.trim()) buf.s += mathSpan(t, c.getAttribute('data-display') === '1'); continue; }
      // a formula of a web page drawn by MathJax / KaTeX / Wikipedia: its MathML once, not the drawn copy beside it too
      if (MATH_WRAP.test(c.tagName + ' ' + (c.getAttribute('class') || '')) && c.querySelector('math')) {
        const mm = c.querySelector('math'); let t = ''; try { t = mathmlToTeX(mm); } catch (e) { t = ''; }
        if (t) { buf.s += mathSpan(t, mm.getAttribute('display') === 'block'); continue; }
      }
      // what may still be left of an equation's copy for other programs: Cambria Math text right after the formula
      if (/cambria math/i.test(c.getAttribute('style') || '') && /data-wrap="1"><\/span>\s*$/.test(buf.s)) continue;
      if (c.localName === 'math') { let t = ''; try { t = mathmlToTeX(c); } catch (e) { t = ''; } if (t) buf.s += mathSpan(t, c.getAttribute('display') === 'block'); else buf.s += escH(c.textContent); continue; }
      if (SKIP.test(c.tagName)) continue;
      if (c.tagName === 'BR') { flush(); continue; }
      const s2 = {...st}, cs = c.style, fw = cs && cs.fontWeight, va = cs && cs.verticalAlign;
      if (/^(B|STRONG)$/.test(c.tagName)) s2.b = !(fw === 'normal' || (fw && +fw < 600));
      if (fw === 'bold' || +fw >= 600) s2.b = true; else if (fw === 'normal' || (fw && +fw < 600)) s2.b = false;
      if (/^(I|EM)$/.test(c.tagName) || (cs && cs.fontStyle === 'italic')) s2.i = true;
      if (c.tagName === 'U' || (cs && /underline/.test(cs.textDecoration || cs.textDecorationLine || ''))) s2.u = true;
      if (c.tagName === 'SUP' || va === 'super') { s2.sup = true; s2.sub = false; }
      if (c.tagName === 'SUB' || va === 'sub') { s2.sub = true; s2.sup = false; }
      if (c.tagName === 'A' && c.getAttribute('href') && /^(https?:|mailto:)/i.test(c.getAttribute('href').trim())) s2.a = c.getAttribute('href').trim();
      if (c.tagName === 'UL' || c.tagName === 'OL') {                    // a list stays a list, with its levels
        flush();
        const items = [];
        const item = el => { const io = [], ib = {s: ''}; run(el, s2, io, ib); if (ib.s.trim()) io.push('<p>' + ib.s.trim() + '</p>'); return io; };
        for (const li of c.children) {
          if (li.tagName === 'LI') { const io = item(li); if (!io.length || !io[0].startsWith('<p>')) io.unshift('<p></p>'); items.push(io); }
          else if (li.tagName === 'UL' || li.tagName === 'OL') { const io = item({childNodes: [li]}); if (items.length) items[items.length - 1].push(...io); else items.push(['<p></p>', ...io]); }
        }
        const tag = c.tagName.toLowerCase(), ns = tag === 'ol' && c.getAttribute('data-num');
        if (items.length) out.push(`<${tag}${ns ? ` data-num="${ns}"` : ''}>${items.map(io => '<li>' + io.join('') + '</li>').join('')}</${tag}>`);
        continue;
      }
      // the cells of a table row: one line, the cells apart
      if ((c.tagName === 'TD' || c.tagName === 'TH') && c.previousElementSibling && buf.s.trim()) buf.s += ' \u2003 ';
      const block = BLOCK.test(c.tagName);
      if (block) flush();
      run(c, s2, out, buf);
      if (block) flush();
    }
  };
  const out = [], buf = {s: ''};
  run(d.body, {}, out, buf);
  if (buf.s.trim()) out.push('<p>' + buf.s.trim() + '</p>');
  return out.join('') || '<p></p>';
}
