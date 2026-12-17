// Visual formula editor: the user builds the formula directly on the rendered picture
// (MathLive: cursor and dashed placeholders shown in the formula), with buttons for every
// notation used in the Hungarian (emelt szintű) érettségi. The TeX code stays available.
import { MathfieldElement } from 'mathlive';
import { renderInto, primesTeX, nextRowTeX, hunTexError } from './math.js';

/* ---- fonts of the editing view, embedded (works offline and in the browser version) ---- */
const FONT_FILES = import.meta.glob('../node_modules/mathlive/fonts/*.woff2', { query: '?inline', import: 'default', eager: true });
MathfieldElement.fontsDirectory = null;
MathfieldElement.soundsDirectory = null;
for (const [path, url] of Object.entries(FONT_FILES)) {
  const m = /KaTeX_([A-Za-z]+\d?)-([A-Za-z]+)\.woff2$/.exec(path);
  if (!m) continue;
  const family = 'KaTeX_' + m[1], v = m[2];
  try { const ff = new FontFace(family, `url(${url})`, { weight: /Bold/.test(v) ? '700' : '400', style: /Italic/.test(v) ? 'italic' : 'normal' }); document.fonts.add(ff); ff.load().catch(() => {}); } catch (e) { /* ignore */ }
}

const MACROS = {
  arctg: '\\operatorname{arc\\,tg}', arcctg: '\\operatorname{arc\\,ctg}',
  R: '\\mathbb{R}', N: '\\mathbb{N}', Z: '\\mathbb{Z}', Q: '\\mathbb{Q}',
  angle: '\\sphericalangle', measuredangle: '\\sphericalangle'         // an angle: ∢, as in the final formula
};

const GREEK = {
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ',
    pi: 'π', varpi: 'ϖ', rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
    Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω'
  };

/* ---- palettes: [label, TeX template, tooltip]. #0 = selection or placeholder, #? = placeholder, #@ = what precedes the cursor ---- */
const FREQUENT = [
  ['<span class="fr"><i>a</i><b></b><i>b</i></span>', '\\frac{#@}{#?}', 'Tört'],
  ['√▢', '\\sqrt{#0}', 'Négyzetgyök'], ['ⁿ√▢', '\\sqrt[#?]{#0}', 'n-edik gyök'],
  ['x²', '#@^{2}', 'Négyzet'], ['xⁿ', '#@^{#?}', 'Hatvány'], ['xₙ', '#@_{#?}', 'Alsó index'],
  ['( )', '\\left(#0\\right)', 'Kerek zárójel'], ['[ ]', '\\left[#0\\right]', 'Szögletes zárójel'], ['{ }', '\\left\\{#0\\right\\}', 'Kapcsos zárójel'], ['|x|', '\\left|#0\\right|', 'Abszolútérték'],
  ['·', '\\cdot', 'Szorzás'], ['±', '\\pm', 'Plusz-mínusz'], ['≤', '\\le', 'Kisebb vagy egyenlő'], ['≥', '\\ge', 'Nagyobb vagy egyenlő'], ['≠', '\\ne', 'Nem egyenlő'], ['≈', '\\approx', 'Közelítőleg'],
  ['π', '\\pi', 'pí'], ['∞', '\\infty', 'Végtelen'], ['°', '\\degree', 'Fok'],
  ['tg', '\\tg', 'Tangens'], ['log<sub>a</sub>', '\\log_{#?}#0', 'Logaritmus'], ['ln', '\\ln', 'Természetes logaritmus'],
  ['<span class="big">∫</span><sub>a</sub><sup>b</sup>', '\\int_{#?}^{#?}#?\\,\\mathrm{d}x', 'Határozott integrál'], ['∑', '\\sum_{#?}^{#?}', 'Összeg'],
  ['lim', '\\lim_{#?\\to#?}', 'Határérték'], ['a⃗', '\\vec{#0}', 'Vektor'], ['f′', "#@'", 'Derivált (vessző)']
];
const CATS = [
  ['Alapok', [
    ['+', '+'], ['−', '-'], ['·', '\\cdot', 'Szorzás'], ['×', '\\times', 'Kereszt'], [':', ':', 'Osztás'], ['÷', '\\div'], ['=', '='], ['≠', '\\ne'], ['≈', '\\approx'], ['≡', '\\equiv', 'Azonosan egyenlő'],
    ['<', '<'], ['>', '>'], ['≤', '\\le'], ['≥', '\\ge'], ['≪', '\\ll'], ['≫', '\\gg'], ['±', '\\pm', 'Plusz-mínusz'], ['∓', '\\mp', 'Mínusz-plusz'], ['%', '\\%'], ['‰', '‰', 'Ezrelék'], ['!', '!', 'Faktoriális'],
    ['<span class="fr"><i>a</i><b></b><i>b</i></span>', '\\frac{#@}{#?}', 'Tört'], ['▢<span class="fr"><i>▢</i><b></b><i>▢</i></span>', '#?\\frac{#?}{#?}', 'Vegyes szám'],
    ['√▢', '\\sqrt{#0}', 'Négyzetgyök'], ['ⁿ√▢', '\\sqrt[#?]{#0}', 'n-edik gyök'], ['x²', '#@^{2}', 'Négyzet'], ['x³', '#@^{3}', 'Köb'], ['xⁿ', '#@^{#?}', 'Hatvány'], ['xₙ', '#@_{#?}', 'Alsó index'], ['xₙᵐ', '#@_{#?}^{#?}', 'Alsó és felső index'], ['10ⁿ', '10^{#?}', 'Tíz hatványa'],
    ['( )', '\\left(#0\\right)', 'Kerek zárójel'], ['[ ]', '\\left[#0\\right]', 'Szögletes zárójel'], ['{ }', '\\left\\{#0\\right\\}', 'Kapcsos zárójel'], ['|x|', '\\left|#0\\right|', 'Abszolútérték'], ['⌊x⌋', '\\lfloor #0\\rfloor', 'Alsó egészrész'], ['⌈x⌉', '\\lceil #0\\rceil', 'Felső egészrész'],
    ['x̄', '\\overline{#0}', 'Felülvonás'], ['x̲', '\\underline{#0}', 'Aláhúzás'], ['0,3̇', '\\dot{#0}', 'Szakaszos tizedes tört: pont a számjegy fölött'], ['∣', '\\mid', 'Osztója'], ['∤', '\\nmid', 'Nem osztója'], ['mod', '\\equiv#?\\pmod{#?}', 'Kongruencia (mod)']
  ]],
  ['Görög', [
    ...'alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega'.split(' ').map(n => [GREEK[n], '\\' + n, n]),
    ['ο', 'o', 'omikron'],
    ...'Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega'.split(' ').map(n => [GREEK[n], '\\' + n, n]),
    ['°', '\\degree', 'Fok']
  ]],
  ['Függvények', [
    ['sin', '\\sin'], ['cos', '\\cos'], ['tg', '\\tg'], ['ctg', '\\ctg'], ['arcsin', '\\arcsin'], ['arccos', '\\arccos'], ['arc tg', '\\arctg'], ['arc ctg', '\\arcctg'],
    ['sh', '\\sh'], ['ch', '\\ch'], ['th', '\\th'],
    ['log<sub>a</sub>', '\\log_{#?}#0'], ['lg', '\\lg'], ['ln', '\\ln'], ['log₂', '\\log_{2}'], ['exp', '\\exp'], ['e', 'e', 'Euler-szám'], ['eˣ', 'e^{#?}', 'e hatványa'],
    ['f(x)', 'f\\left(#?\\right)', 'Függvényérték'], ['f⁻¹', 'f^{-1}', 'Inverz függvény'], ['∘', '\\circ', 'Kompozíció'], ['f′', "#@'", 'Derivált'], ['f″', "#@''", 'Második derivált'],
    ['sgn', '\\operatorname{sgn}', 'Előjelfüggvény'], ['max', '\\max'], ['min', '\\min'], ['D<sub>f</sub>', 'D_{f}', 'Értelmezési tartomány'], ['R<sub>f</sub>', 'R_{f}', 'Értékkészlet'], ['↦', '\\mapsto', 'Hozzárendelés']
  ]],
  ['Analízis', [
    ['lim', '\\lim_{#?\\to#?}', 'Határérték'], ['lim<sub>n→∞</sub>', '\\lim_{n\\to\\infty}', 'Sorozat határértéke'], ['lim<sub>x→∞</sub>', '\\lim_{x\\to\\infty}'], ['→', '\\to'], ['∞', '\\infty'],
    ['f′', "#@'", 'Derivált'], ['f″', "#@''", 'Második derivált'], ['f‴', "#@'''", 'Harmadik derivált'],
    ['<span class="fr"><i>d</i><b></b><i>dx</i></span>', '\\frac{\\mathrm{d}}{\\mathrm{d}x}', 'Deriválás x szerint'], ['<span class="fr"><i>dy</i><b></b><i>dx</i></span>', '\\frac{\\mathrm{d}#?}{\\mathrm{d}#?}', 'Differenciálhányados'],
    ['∂', '\\partial', 'Parciális'], ['<span class="fr"><i>∂</i><b></b><i>∂x</i></span>', '\\frac{\\partial #?}{\\partial #?}', 'Parciális derivált'],
    ['∫', '\\int #0\\,\\mathrm{d}x', 'Határozatlan integrál'], ['<span class="big">∫</span><sub>a</sub><sup>b</sup>', '\\int_{#?}^{#?}#?\\,\\mathrm{d}x', 'Határozott integrál'],
    ['[F]<sub>a</sub><sup>b</sup>', '\\left[#0\\right]_{#?}^{#?}', 'Newton–Leibniz'], ['dx', '\\mathrm{d}x'], ['Δ', '\\Delta'],
    ['∑', '\\sum_{#?}^{#?}', 'Összeg'], ['∏', '\\prod_{#?}^{#?}', 'Szorzat'], ['(a<sub>n</sub>)', '\\left(a_{n}\\right)', 'Sorozat'], ['a<sub>n</sub>', 'a_{n}'], ['S<sub>n</sub>', 'S_{n}']
  ]],
  ['Halmazok', [
    ['ℕ', '\\mathbb{N}', 'Természetes számok'], ['ℤ', '\\mathbb{Z}', 'Egész számok'], ['ℚ', '\\mathbb{Q}', 'Racionális számok'], ['ℚ*', '\\mathbb{Q}^{*}', 'Irracionális számok'], ['ℝ', '\\mathbb{R}', 'Valós számok'], ['ℂ', '\\mathbb{C}', 'Komplex számok'],
    ['ℕ⁺', '\\mathbb{N}^{+}'], ['ℤ⁺', '\\mathbb{Z}^{+}'], ['ℤ⁻', '\\mathbb{Z}^{-}'], ['ℝ⁺', '\\mathbb{R}^{+}'], ['ℝ⁻', '\\mathbb{R}^{-}'], ['ℝ₀⁺', '\\mathbb{R}_{0}^{+}', 'Nemnegatív valós számok'], ['ℤ₀⁺', '\\mathbb{Z}_{0}^{+}', 'Nemnegatív egész számok'], ['ℝ∖{0}', '\\mathbb{R}\\setminus\\left\\{0\\right\\}'],
    ['∈', '\\in', 'Eleme'], ['∉', '\\notin', 'Nem eleme'], ['∋', '\\ni'], ['⊂', '\\subset', 'Valódi része'], ['⊆', '\\subseteq', 'Része'], ['⊄', '\\not\\subset'], ['⊃', '\\supset'], ['⊇', '\\supseteq'],
    ['∪', '\\cup', 'Unió'], ['∩', '\\cap', 'Metszet'], ['∖', '\\setminus', 'Különbség'], ['∅', '\\emptyset', 'Üres halmaz'], ['Ā', '\\overline{#0}', 'Komplementer'], ['|A|', '\\left|#0\\right|', 'Elemszám'], ['×', '\\times', 'Descartes-szorzat'],
    ['{x | …}', '\\left\\{#?\\mid #?\\right\\}', 'Halmaz megadása'], [']a;b[', '\\left]#?;#?\\right[', 'Nyílt intervallum'], ['[a;b]', '\\left[#?;#?\\right]', 'Zárt intervallum'], ['[a;b[', '\\left[#?;#?\\right[', 'Balról zárt'], [']a;b]', '\\left]#?;#?\\right]', 'Jobbról zárt']
  ]],
  ['Logika', [
    ['∧', '\\land', 'és'], ['∨', '\\lor', 'vagy'], ['¬', '\\neg', 'nem'], ['⇒', '\\Rightarrow', 'Következik'], ['⇏', '\\nRightarrow', 'Nem következik'], ['⇐', '\\Leftarrow'], ['⇔', '\\Leftrightarrow', 'Akkor és csak akkor'],
    ['∀', '\\forall', 'Minden'], ['∃', '\\exists', 'Létezik'], ['∄', '\\nexists', 'Nem létezik'], ['→', '\\to'], ['↔', '\\leftrightarrow'], ['⊕', '\\oplus', 'Kizáró vagy'], ['∴', '\\therefore', 'Tehát'], ['∎', '∎', 'Bizonyítás vége'], ['Ā', '\\overline{#0}', 'Tagadás (felülvonás)']
  ]],
  ['Geometria', [
    ['a⃗', '\\vec{#0}', 'Vektor'], ['AB⃗', '\\overrightarrow{#0}', 'Vektor (két pont)'], ['AB̅', '\\overline{#0}', 'Szakasz'], ['x̲', '\\underline{#0}', 'Aláhúzás'], ['â', '\\hat{#0}'], ['|AB|', '\\left|#0\\right|', 'Hossz'],
    ['∢', '\\sphericalangle', 'Szög'], ['°', '\\degree', 'Fok'], ['′', "'", 'Vessző (perc, derivált)'], ['″', "''", 'Két vessző'],
    ['⊥', '\\perp', 'Merőleges'], ['∥', '\\parallel', 'Párhuzamos'], ['∦', '\\nparallel', 'Nem párhuzamos'], ['△', '\\triangle', 'Háromszög'], ['≅', '\\cong', 'Egybevágó'], ['∼', '\\sim', 'Hasonló'], ['AB⌒', '\\overset{\\frown}{#0}', 'Ív'],
    ['(x;y)', '\\left(#?;#?\\right)', 'Pont / koordináták'], ['<span class="col">x<br>y</span>', '\\begin{pmatrix}#?\\\\#?\\end{pmatrix}', 'Oszlopvektor'], ['d(P;e)', 'd\\left(#?;#?\\right)', 'Távolság'], ['×', '\\times', 'Vektoriális szorzat'], ['·', '\\cdot', 'Skaláris szorzat']
  ]],
  ['Többsoros', [
    ['<span class="col">a = b<br>c = d</span>', '\\begin{aligned}#?&=#?\\\\#?&=#?\\end{aligned}', 'Egyenletek egymás alatt, az = jelek egy oszlopban (2 sor) – új sor: Shift+Enter'],
    ['<span class="col">a = b<br>c = d<br>e = f</span>', '\\begin{aligned}#?&=#?\\\\#?&=#?\\\\#?&=#?\\end{aligned}', 'Egyenletek egymás alatt, az = jelek egy oszlopban (3 sor)'],
    ['<span class="col">x = …<br>&nbsp;&nbsp;= …</span>', '\\begin{aligned}#?&=#?\\\\&=#?\\\\&=#?\\end{aligned}', 'Átalakítás lépésenként (az = jelek egymás alatt)'],
    ['{ = 2', '\\left\\{\\begin{aligned}#?&=#?\\\\#?&=#?\\end{aligned}\\right.', 'Egyenletrendszer, az = jelek egymás alatt (2 egyenlet)'],
    ['{ = 3', '\\left\\{\\begin{aligned}#?&=#?\\\\#?&=#?\\\\#?&=#?\\end{aligned}\\right.', 'Egyenletrendszer, az = jelek egymás alatt (3 egyenlet)'],
    ['{ 2 egyenlet', '\\begin{cases}#?\\\\#?\\end{cases}', 'Egyenletrendszer (2)'], ['{ 3 egyenlet', '\\begin{cases}#?\\\\#?\\\\#?\\end{cases}', 'Egyenletrendszer (3)'],
    ['<span class="col">a<br>b</span>', '\\begin{gathered}#?\\\\#?\\end{gathered}', 'Sorok középre igazítva egymás alatt'],
    ['⇔ sor', '\\begin{aligned}#?&\\iff #?\\\\&\\iff #?\\end{aligned}', 'Ekvivalens átalakítások (⇔ jelek egymás alatt)']
  ]],
  ['Mátrix', [
    ['(2×2)', '\\begin{pmatrix}#?&#?\\\\#?&#?\\end{pmatrix}', 'Mátrix 2×2'], ['(3×3)', '\\begin{pmatrix}#?&#?&#?\\\\#?&#?&#?\\\\#?&#?&#?\\end{pmatrix}', 'Mátrix 3×3'],
    ['[2×2]', '\\begin{bmatrix}#?&#?\\\\#?&#?\\end{bmatrix}', 'Mátrix szögletes zárójellel'], ['|2×2|', '\\begin{vmatrix}#?&#?\\\\#?&#?\\end{vmatrix}', 'Determináns 2×2'], ['|3×3|', '\\begin{vmatrix}#?&#?&#?\\\\#?&#?&#?\\\\#?&#?&#?\\end{vmatrix}', 'Determináns 3×3'],
    ['{ 2 egyenlet', '\\begin{cases}#?\\\\#?\\end{cases}', 'Egyenletrendszer (2)'], ['{ 3 egyenlet', '\\begin{cases}#?\\\\#?\\\\#?\\end{cases}', 'Egyenletrendszer (3)'],
    ['{ esetek', '\\begin{cases}#?, & \\text{ha } #?\\\\#?, & \\text{ha } #?\\end{cases}', 'Esetszétválasztás'], ['Aᵀ', '#@^{T}', 'Transzponált'], ['A⁻¹', '#@^{-1}', 'Inverz']
  ]],
  ['Valószínűség', [
    ['n!', '#@!', 'Faktoriális'], ['(n k)', '\\binom{#?}{#?}', 'Binomiális együttható'], ['P(A)', 'P\\left(#?\\right)', 'Valószínűség'], ['P(A|B)', 'P\\left(#?\\mid #?\\right)', 'Feltételes valószínűség'],
    ['x̄', '\\bar{#0}', 'Átlag'], ['σ', '\\sigma', 'Szórás'], ['σ²', '\\sigma^{2}', 'Szórásnégyzet'], ['M(ξ)', 'M\\left(#?\\right)', 'Várható érték'], ['D(ξ)', 'D\\left(#?\\right)', 'Szórás'], ['ξ', '\\xi'], ['∑', '\\sum_{#?}^{#?}']
  ]],
  ['Nyilak', [
    ['→', '\\to'], ['←', '\\leftarrow'], ['↔', '\\leftrightarrow'], ['⇒', '\\Rightarrow'], ['⇐', '\\Leftarrow'], ['⇔', '\\Leftrightarrow'], ['↦', '\\mapsto'], ['↑', '\\uparrow'], ['↓', '\\downarrow'], ['⟶', '\\longrightarrow'], ['⟹', '\\Longrightarrow']
  ]],
  // units: upright text after a space (5 cm), as the typed ones (WORDS)
  ['Mértékegységek', [
    ...'mm cm dm m km'.split(' ').map(u => [u, `\\text{ ${u}}`]),
    ...'mm cm dm m km'.split(' ').map(u => [u + '²', `\\text{ ${u}}^{2}`]), ['ha', '\\text{ ha}', 'hektár'],
    ...'mm cm dm m'.split(' ').map(u => [u + '³', `\\text{ ${u}}^{3}`]),
    ...'ml cl dl l hl'.split(' ').map(u => [u, `\\text{ ${u}}`]),
    ...'mg g dkg kg t'.split(' ').map(u => [u, `\\text{ ${u}}`]),
    ...'s min h'.split(' ').map(u => [u, `\\text{ ${u}}`]), ['km/h', '\\text{ km/h}'], ['m/s', '\\text{ m/s}'], ['°C', '\\degree\\text{C}', 'Celsius-fok'], ['Ft', '\\text{ Ft}', 'forint']
  ]],
  ['Egyéb', [
    ['Space', '\\ ', 'Szóköz'], ['Nagy space', '\\quad', 'Nagy szóköz (\\quad)'], ['Óriás space', '\\qquad', 'Óriás szóköz (\\qquad)'], ['<span style="border:1.5px solid currentColor;padding:0 4px">x</span>', '\\boxed{#0}', 'Bekeretezés (\\boxed)'],
    ['…', '\\ldots', 'Pontok'], ['⋯', '\\cdots', 'Középső pontok'], ['Szöveg', '\\text{#?}', 'Szöveg a képletben (\\text) – a végén a → nyíllal vissza a képletbe']
  ]]
];
/* ---- the dialog ---- */
let dlg, mf, texBox, prev, okBtn, onApply = null, onDelete = null, cats, palette, curCat = 'fav', dragging = null;
let prevLook = { font: null, bold: false };   // the font / weight the formula will really have in the text
let editSource = 'mf';                        // 'mf' (visual field) | 'tex' (raw #mdTex box)
let previewError = null, previewTex = '';
let suppressMfInput = false, mfSyncT = 0, mfSyncedTex = '';

/** Fast structural TeX syntax check (unmatched braces, environments, or \left/\right). Returns a Hungarian error string or null. */
export function texSyntaxError(src) {
  const s = String(src || '');
  let braceDepth = 0, lrDepth = 0, textDepth = 0;
  const envs = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\') {
      const next = s[i + 1];
      if (!next) break;
      if (!/[a-zA-Z]/.test(next)) { i++; continue; }            // escaped char (\{, \}, \\, \ , …)
      const m = /^\\([a-zA-Z]+)/.exec(s.slice(i));
      const cmd = m[1];
      i += cmd.length;
      if (!textDepth) {
        if (cmd === 'begin' || cmd === 'end') {
          let j = i + 1;
          while (j < s.length && /\s/.test(s[j])) j++;
          if (s[j] === '{') {
            const close = s.indexOf('}', j + 1);
            if (close < 0) return hunTexError('Missing close brace');
            const name = s.slice(j + 1, close).trim();
            if (cmd === 'begin') envs.push(name);
            else {
              if (!envs.length) return hunTexError(`Misplaced \\end{${name}}`);
              const top = envs.pop();
              if (top !== name) return hunTexError(`Missing \\end{${top}}`);
            }
            i = close;
          }
        } else if (cmd === 'left') {
          lrDepth++;
        } else if (cmd === 'right') {
          lrDepth--;
          if (lrDepth < 0) return hunTexError('Missing \\left or extra \\right');
        } else if (/^(?:text|textrm|textit|textbf|mbox|hbox)$/.test(cmd)) {
          let j = i + 1;
          while (j < s.length && /\s/.test(s[j])) j++;
          if (s[j] === '{') { braceDepth++; textDepth = braceDepth; i = j; }
        }
      }
      continue;
    }
    if (ch === '{') {
      braceDepth++;
    } else if (ch === '}') {
      if (textDepth && braceDepth === textDepth) textDepth = 0;
      braceDepth--;
      if (braceDepth < 0) return hunTexError('Extra close brace or missing open brace');
    }
  }
  if (braceDepth > 0) return hunTexError('Missing close brace');
  if (envs.length) return hunTexError(`Missing \\end{${envs[envs.length - 1]}}`);
  if (lrDepth > 0) return hunTexError('Extra \\left or missing \\right');
  return null;
}
/* favourites: chosen palette buttons, kept by the app (for every presentation); first start: the old quick buttons */
const FAV_KEY = 'matekosprezi.mathFav';
let favMode = false;
const ALL_ITEMS = () => [...CATS.flatMap(c => c[1]), ...FREQUENT];
function favList() { try { const v = JSON.parse(localStorage.getItem(FAV_KEY)); if (Array.isArray(v)) return v; } catch (e) { /* none yet */ } return []; }
function saveFav(list) { try { localStorage.setItem(FAV_KEY, JSON.stringify(list)); } catch (e) { /* storage full / off */ } }
const favItems = () => favList().map(t => { const k = t === '^{\\circ}' ? '\\degree' : t; return ALL_ITEMS().find(it => it[1] === k); }).filter(Boolean);

function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function btn(item, i, group) {
  const [label, , title] = item;
  return `<button class="mk" data-g="${group}" data-i="${i}" title="${esc(title || item[1])}">${label}</button>`;
}
function setOkError(err) {
  if (!okBtn) return;
  okBtn.disabled = !!err;
  okBtn.title = err || '';
}
function showPreviewError(tex, why) {
  if (!prev) return;
  prev.innerHTML = ''; prev._html = null;
  const c = document.createElement('span'); c.className = 'mpending merr'; c.textContent = tex; c.title = why;
  const w = document.createElement('div'); w.className = 'mperr'; w.textContent = why;
  prev.appendChild(c); prev.appendChild(w);
}
function syncTexToField() {
  clearTimeout(mfSyncT); mfSyncT = 0;
  if (!mf || !texBox) return;
  const raw = texBox.value;
  if (mfSyncedTex === raw) return;
  mfSyncedTex = raw;
  suppressMfInput = true;
  try {
    mf.value = raw;
    markPlaceholders();
  } finally {
    suppressMfInput = false;
  }
  fitSoon();
}
function insert(tpl) {
  if (editSource === 'tex') syncTexToField();
  editSource = 'mf';
  mf.focus();
  // upright text: MathLive takes no empty box in \text{}, so the typing goes on in its text mode
  if (tpl === '\\text{#?}') { mf.executeCommand(['switchMode', 'text']); return; }
  if (typeof mf.executeCommand === 'function') mf.executeCommand(['insert', tpl, { selectionMode: 'placeholder', focus: true, format: 'latex' }]);
  if (/^\\text\{ |\\text\{[^{}#]*\}(?:\^\{\d\})?$/.test(tpl)) { afterUnit = true; try { mf.mode = 'math'; } catch (e) { /* older MathLive */ } }   // a unit: on in math
  syncFromField();
  fitSoon();
}
/** Shift+Enter: a new row – inside an equation system / aligned rows / matrix right after the current row; in a
 *  one-line formula the formula becomes the first of two rows aligned at their "=" signs. */
function newRow() {
  if (editSource === 'tex') syncTexToField();
  editSource = 'mf';
  const before = mf.value;
  // the cursor in the new row's first box: from the end, back over the boxes of the new (last) row
  const intoRow = boxes => { if (typeof mf.executeCommand !== 'function') return; mf.executeCommand('moveToMathfieldEnd'); for (let i = 0; i < boxes; i++) mf.executeCommand('moveToPreviousPlaceholder'); };
  const done = () => { mf.focus(); syncFromField(); fitSoon(); };
  const next = nextRowTeX(before);
  if (next.wrapped) {
    // inside the rows: MathLive adds one after the current row
    const inside = mf.position < mf.lastOffset;
    if (inside) {
      mf.executeCommand('addRowAfter');
      if (mf.value !== before && !(/\\displaylines/.test(mf.value) && !/\\displaylines/.test(before))) return done();
      mf.value = before;
    }
    mf.value = next.tex;
    intoRow(next.boxes); return done();
  }
  mf.value = next.tex;
  intoRow(next.boxes); done();
}
function cleanTex() {
  if (editSource === 'tex') return primesTeX(String(texBox.value || '').replace(/\\placeholder(?:\[[^\]]*\])?\{\}/g, '')).trim();
  const raw = typeof mf.getValue === 'function' ? mf.getValue('latex-without-placeholders') : mf.value;
  return primesTeX(raw || '').trim();
}
function renderPreview(raw) {
  const s = String(raw || '');
  previewTex = s;
  const t = s.replace(/\\placeholder(?:\[[^\]]*\])?\{\}/g, '\\square ');
  if (!t.trim()) {
    previewError = null;
    setOkError(null);
    prev.innerHTML = '<span class="mph">A végleges képlet itt jelenik meg – ugyanazzal a betűtípussal, mint a szövegben</span>';
    return;
  }
  const synErr = texSyntaxError(s.replace(/\\placeholder(?:\[[^\]]*\])?\{\}/g, ''));
  if (synErr) {
    previewError = synErr;
    setOkError(synErr);
    showPreviewError(s.trim(), synErr);
    return;
  }
  previewError = null;
  setOkError(null);
  renderInto(prev, t, false, () => {
    if (previewTex !== s) return;
    // a TeX error: its reason (in Hungarian) under the red TeX
    const bad = prev.querySelector(':scope > .merr');
    if (bad) {
      previewError = bad.title || hunTexError('');
      setOkError(previewError);
      if (!prev.querySelector('.mperr')) { const w = document.createElement('div'); w.className = 'mperr'; w.textContent = bad.title; prev.appendChild(w); }
    } else {
      previewError = null;
      setOkError(null);
    }
  }, prevLook.bold, false, prevLook.font);
}
function syncFromField() {
  editSource = 'mf';
  mfSyncedTex = mf.value;
  if (document.activeElement !== texBox) texBox.value = mf.value;
  renderPreview(mf.value);
}
function markPlaceholders() {
  const root = mf.shadowRoot; if (!root) return;
  for (const s of root.querySelectorAll('span')) if (s.childElementCount === 0 && s.textContent === '\u25A2' && !s.classList.contains('kv-ph')) s.classList.add('kv-ph');
}

/** Font size of the live field: the formula fills the box height with the same margin above and below –
 *  bigger letters for a plain formula, smaller ones as soon as a fraction, an integral… makes it taller. */
let fitT = 0;
function fitField() {
  const fw = dlg && dlg.querySelector('#mdFwrap'); if (!fw || dlg.hidden) return;
  const H = fw.clientHeight, margin = Math.max(8, H * 0.14), avail = H - 2 * margin;
  const cur = parseFloat(mf.style.fontSize) || H * 0.4;
  const box = mf.shadowRoot?.querySelector('.ML__latex') || mf.shadowRoot?.querySelector('.ML__content');
  const ch = box ? box.getBoundingClientRect().height : 0;
  let f = ch > 0 ? cur * avail / ch : H * 0.4;
  f = Math.max(12, Math.min(H * 0.62, f));
  if (Math.abs(f - cur) > 0.5) mf.style.fontSize = Math.round(f) + 'px';
}
const fitSoon = () => { clearTimeout(fitT); fitT = setTimeout(() => { fitField(); setTimeout(fitField, 30); }, 0); };
function build() {
  dlg = document.getElementById('mathDlg');
  if (!dlg) {                                   // a page without the dialog element: it is made here
    dlg = document.createElement('div'); dlg.className = 'mathdlg'; dlg.id = 'mathDlg'; dlg.hidden = true;
    dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-label', 'Képletszerkesztő'); document.body.appendChild(dlg);
  }
  dlg.innerHTML = `
    <div class="md-head" id="mdHead"><b>Képletszerkesztő</b><span class="phint">Építsd fel gombokkal vagy gépeléssel · Enter vagy Ctrl+M: kész · Shift+Enter: új sor · Esc: bezár · Ctrl+H: kitevő · Ctrl+L: index</span><button class="md-x" id="mdX" aria-label="Bezárás">×</button></div>
    <div class="mk-tabs" id="mkTabs"><button data-c="fav" class="on fav">★ Kedvencek</button>${CATS.map((c, i) => `<button data-c="${i}">${c[0]}</button>`).join('')}</div>
    <div class="mk-favbar" id="mkFavBar" hidden><span>Kattints a gombokra (bármelyik lapon), amelyeket a Kedvencek közé szeretnél – a pirosak lesznek ott. Újra kattintva kikerülnek.</span><button class="btn primary" id="mkFavDone">Kész</button></div>
    <div class="mk-row mk-pal" id="mkPal"></div>
    <div class="md-fwrap" id="mdFwrap"><div class="md-fscroll" id="mdFscroll"><math-field id="mdField" math-virtual-keyboard-policy="manual"></math-field></div><div class="md-fgrip" id="mdFgrip" title="Húzd a mező (és a betűk) nagyításához"></div></div>
    <details class="md-tex"><summary>TeX-kód</summary><textarea id="mdTex" spellcheck="false" rows="2"></textarea></details>
    <details class="md-prevd" open><summary>Végleges megjelenés</summary><div class="md-prev" id="mdPrev"></div></details>
    <div class="md-foot"><label class="chk md-wrapchk" title="Hosszú képlet a szövegdoboz szélén új sorban folytatódik (egyenlőségjel, +, −, zárójel és hasonlók után)"><input type="checkbox" id="mdWrap"> Sortörés a doboz szélén</label><span class="sp"></span><button class="btn" id="mdDel" hidden>Képlet törlése</button><button class="btn" id="mdCancel">Mégse</button><button class="btn primary" id="mdOk">Beszúrás</button></div>`;
  mf = dlg.querySelector('#mdField');
  texBox = dlg.querySelector('#mdTex');
  prev = dlg.querySelector('#mdPrev');
  okBtn = dlg.querySelector('#mdOk');
  palette = dlg.querySelector('#mkPal');
  cats = dlg.querySelector('#mkTabs');
  mf.macros = { ...mf.macros, ...Object.fromEntries(Object.entries(MACROS).map(([k, v]) => [k, { args: 0, def: v, captureSelection: true, expand: false }])) };
  mf.menuItems = [];
  mf.smartFence = true;
  // MathLive's own typing shortcuts are off: only the words in WORDS and the symbols handled in keydown are converted
  mf.inlineShortcuts = {};
  mf.addEventListener('input', () => {
    if (suppressMfInput) return;
    markPlaceholders(); syncFromField(); fitSoon();
  });
  mf.addEventListener('selection-change', markPlaceholders);
  mf.addEventListener('pointerdown', () => { lbuf = ''; afterUnit = false; });
  if (mf.shadowRoot) {
    new MutationObserver(markPlaceholders).observe(mf.shadowRoot, { subtree: true, childList: true, characterData: true });
    const st = document.createElement('style');
    st.textContent = '.kv-ph{color:#2f9a46!important}';
    mf.shadowRoot.appendChild(st);
  }
  mf.addEventListener('keydown', e => {
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), altGr = e.getModifierState && e.getModifierState('AltGraph');
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    // a space right after a unit would go into the unit's text (in math a space is nothing anyway)
    if (afterUnit && e.key === ' ' && !mod) { stop(); return; }
    if (!['Shift', 'Alt', 'Control', 'Meta', 'AltGraph', 'CapsLock'].includes(e.key)) afterUnit = false;
    if (e.key.length !== 1) { if (e.key === 'Backspace') lbuf = lbuf.slice(0, -1); else if (!['Shift', 'Alt', 'Control', 'Meta', 'AltGraph', 'CapsLock'].includes(e.key)) lbuf = ''; }
    else if (mod && !altGr) lbuf = '';
    if (e.key === 'Enter' && !e.shiftKey) { stop(); apply(); return; }
    if (e.key === 'Enter' && e.shiftKey) { stop(); flushWord(); newRow(); return; }
    if (e.key === 'Escape') { stop(); close(); return; }
    if (mod && !e.altKey && k === 'm') { stop(); apply(); return; }
    if (mod && !e.altKey && k === 'h')   /* (with or without Shift: ⌘+H hides the app on a Mac) */ { stop(); mf.executeCommand('moveToSuperscript'); return; }
    if (mod && !e.altKey && k === 'l') { stop(); mf.executeCommand('moveToSubscript'); return; }
    // in upright text (\text{…}): the characters as they are, no word or symbol conversions
    if (mf.mode === 'text') {
      lbuf = '';
      if (e.key === 'ArrowRight' && !e.shiftKey && !/^\\text\{/.test(after1())) { stop(); mf.executeCommand(['switchMode', 'math']); return; }   // → at the end: back to the formula
      if (e.key.length === 1 && (altGr || !mod)) { stop(); mf.executeCommand(['typedText', e.key]); }
      return;
    }
    // the character the keyboard really produced (MathLive may guess the layout wrongly: on a Hungarian
    // keyboard Shift+7 is "=", which it took for "/" and turned into a fraction)
    // digits too: on a Mac with a Hungarian layout the 0 key (left of 1) was not understood by MathLive
    // letters as well: on a Mac with a Hungarian layout MathLive guessed some keys wrongly (z / y, accented letters)
    // Prezi: Option (Mac) also types characters; letters keep the typing shortcuts (sin, tg, sqrt, alpha…: typeLetter)
    if (e.key.length === 1 && (altGr || !mod) && !/\s/u.test(e.key)) {
      stop();
      if (/\p{L}/u.test(e.key)) { typeLetter(e.key); return; }
      flushWord();
      if (e.key === '/') mf.executeCommand(['insert', '/']);                 // a slash is a slash (fraction: the palette)
      else if (e.key === '*') mf.executeCommand(['insert', '\\cdot']);
      else if (e.key === '=' && /^[<>]$/.test(before(1))) { const g = before(1) === '<' ? '\\le' : '\\ge'; mf.executeCommand('deleteBackward'); mf.executeCommand(['insert', g]); }   // <= ≤, >= ≥
      else if (e.key === '\u2206') mf.executeCommand(['insert', '\\Delta']);              // ∆ (increment) is Δ
      else if (e.key === '≈') mf.executeCommand(['insert', '\\approx']);
      else if (e.key === '^') mf.executeCommand('moveToSuperscript');
      else if (e.key === '_') mf.executeCommand('moveToSubscript');
      else mf.executeCommand(['typedText', e.key]);
    }
  }, true);
  // the live field: drag its corner to make it (and its letters) bigger
  const fw = dlg.querySelector('#mdFwrap'), grip = dlg.querySelector('#mdFgrip');
  // a click anywhere in the live field always gets back into it (also right after typing in the TeX box)
  fw.addEventListener('pointerdown', e => {
    if (e.target === grip) return;
    if (editSource === 'tex') { syncTexToField(); editSource = 'mf'; }
    if (document.activeElement === texBox) texBox.blur();
    setTimeout(() => { if (!mf.hasFocus || !mf.hasFocus()) mf.focus(); }, 0);
  });
  const setFH = h => { h = Math.max(56, Math.min(360, h)); fw.style.height = h + 'px'; fitField(); return h; };
  let savedH = 0;
  try { savedH = +localStorage.getItem('matekosprezi.mdField') || 0; } catch (_) { /* storage blocked */ }
  if (savedH) setFH(savedH);
  grip.addEventListener('pointerdown', e => {
    e.preventDefault(); grip.setPointerCapture(e.pointerId); const y0 = e.clientY, h0 = fw.getBoundingClientRect().height;
    const mv = ev => setFH(h0 + ev.clientY - y0);
    const up = ev => { grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up); try { localStorage.setItem('matekosprezi.mdField', String(setFH(h0 + ev.clientY - y0))); } catch (_) {} };
    grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
  });
  texBox.addEventListener('input', () => {
    editSource = 'tex';
    renderPreview(texBox.value);
    clearTimeout(mfSyncT);
    if (!previewError) {
      mfSyncT = setTimeout(() => {
        if (editSource === 'tex' && !previewError && dlg && !dlg.hidden) syncTexToField();
      }, 250);
    }
  });
  texBox.addEventListener('keydown', e => { if ((e.key === 'Enter' && !e.shiftKey) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'm')) { e.preventDefault(); apply(); } else if (e.key === 'Escape') close(); });
  const pick = e => {
    if (e.target.closest('#mkFavAdd')) { setFavMode(true); return; }
    const b = e.target.closest('.mk'); if (!b) return;
    const list = b.dataset.g === 'v' ? favItems() : CATS[curCat][1], it = list[+b.dataset.i]; if (!it) return;
    if (favMode) {                                              // choosing favourites: toggle, no inserting
      const f = favList(), k = f.indexOf(it[1]);
      if (k >= 0) f.splice(k, 1); else f.push(it[1]);
      saveFav(f); showCat(curCat); return;
    }
    flushWord(); insert(it[1]);
  };
  dlg.querySelector('#mkFavDone').addEventListener('click', () => { setFavMode(false); showCat('fav'); });
  for (const id of ['#mkPal']) { const el = dlg.querySelector(id); el.addEventListener('mousedown', e => e.preventDefault()); el.addEventListener('click', pick); }
  cats.addEventListener('mousedown', e => e.preventDefault());
  cats.addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) showCat(b.dataset.c === 'fav' ? 'fav' : +b.dataset.c); });
  dlg.querySelector('#mdX').addEventListener('click', close);
  // Esc closes the formula editor wherever the focus is (it is not a modal window: the text may have the focus) –
  // unless a menu / popup or a question is open: Esc closes that first
  addEventListener('keydown', e => {
    if (e.key !== 'Escape' || dlg.hidden) return;
    if (document.querySelector('.pop:not([hidden]), #cfm:not([hidden]), #helpBox:not([hidden])')) return;
    e.preventDefault(); close();
  });
  dlg.querySelector('#mdCancel').addEventListener('click', close);
  dlg.querySelector('#mdOk').addEventListener('click', apply);
  dlg.querySelector('#mdDel').addEventListener('click', () => { const d = onDelete; hide(); d && d(); });
  // drag the window by its title bar
  const head = dlg.querySelector('#mdHead');
  head.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    const r = dlg.getBoundingClientRect();
    dragging = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    head.setPointerCapture(e.pointerId);
  });
  head.addEventListener('pointermove', e => {
    if (!dragging) return;
    const w = dlg.offsetWidth;
    dlg.style.left = Math.max(0, Math.min(innerWidth - w, e.clientX - dragging.dx)) + 'px';
    dlg.style.top = Math.max(0, Math.min(innerHeight - 40, e.clientY - dragging.dy)) + 'px';
    dlg.style.transform = 'none';
  });
  head.addEventListener('pointerup', () => { dragging = null; });
  head.addEventListener('pointercancel', () => { dragging = null; });
  // resize by the four corners
  for (const c of ['nw', 'ne', 'sw', 'se']) {
    const h = document.createElement('div'); h.className = 'md-rs md-' + c; dlg.appendChild(h);
    h.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation(); h.setPointerCapture(e.pointerId);
      const r = dlg.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
      Object.assign(dlg.style, {left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', transform: 'none', maxHeight: 'none'});
      const mv = ev => {
        const dx = ev.clientX - x0, dy = ev.clientY - y0;
        let L = r.left, T = r.top, Wd = r.width, Ht = r.height;
        if (c.includes('e')) Wd = r.width + dx; if (c.includes('s')) Ht = r.height + dy;
        if (c.includes('w')) { Wd = r.width - dx; L = r.left + dx; } if (c.includes('n')) { Ht = r.height - dy; T = r.top + dy; }
        Wd = Math.max(420, Math.min(innerWidth - 8, Wd)); Ht = Math.max(320, Math.min(innerHeight - 8, Ht));
        if (c.includes('w')) L = r.left + r.width - Wd; if (c.includes('n')) T = r.top + r.height - Ht;
        Object.assign(dlg.style, {left: Math.max(0, L) + 'px', top: Math.max(0, T) + 'px', width: Wd + 'px', height: Ht + 'px'});
      };
      const up = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); };
      h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
    });
  }
  showCat('fav');
}
/** The edit button is as tall as the button before it (formula buttons differ in height). */
function matchAddHeight() {
  const add = palette.querySelector('#mkFavAdd'); if (!add) return;
  const fit = () => { const prev = add.previousElementSibling; add.style.height = prev && prev.classList.contains('mk') ? prev.offsetHeight + 'px' : ''; };
  fit(); setTimeout(fit, 150); setTimeout(fit, 600);
}
function setFavMode(on) {
  favMode = on; dlg.querySelector('#mkFavBar').hidden = !on; dlg.classList.toggle('favmode', on);
  if (on && curCat === 'fav') showCat(0); else showCat(curCat);
}
/** TeX shown on a palette button: the template with sample letters and empty boxes. */
function labelTex(tpl) {
  if (/^\\(,|q?quad|;|:|!| )$/.test(tpl) || /^\\text\{/.test(tpl)) return null;              // spacing: keep the word label (it has nothing to draw)
  return tpl.replace(/#@/g, 'x').replace(/#0/g, 'a').replace(/#\?/g, '\\square');
}
function showCat(i) {
  curCat = i;
  for (const b of cats.children) b.classList.toggle('on', b.dataset.c === String(i));
  const fav = i === 'fav', items = fav ? favItems() : CATS[i][1], favs = new Set(favList());
  palette.innerHTML = items.map((it, k) => btn(it, k, fav ? 'v' : 'c')).join('')
    + (fav && !favMode ? `<button class="mk mk-addfav" id="mkFavAdd" title="Kedvencek szerkesztése" aria-label="Kedvencek szerkesztése"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></button>` : '');
  if (favMode) palette.querySelectorAll('.mk[data-i]').forEach(b => b.classList.toggle('isfav', favs.has(items[+b.dataset.i][1])));
  if (fav) matchAddHeight();
  items.forEach((it, k) => {
    const t = labelTex(it[1]); if (!t) return;
    const b = palette.querySelector(`.mk[data-i="${k}"]`); if (!b) return; const keep = b.innerHTML;
    const span = document.createElement('span'); span.className = 'mkm';
    renderInto(span, t, true, () => {
      const err = span.querySelector('[data-mjx-error], .merr');
      if (err || !span.querySelector('svg')) { b.innerHTML = keep; return; }
      b.innerHTML = ''; b.appendChild(span); b.classList.add('typeset');
      if (curCat === 'fav') matchAddHeight();
    });
  });
}
function hide() {
  clearTimeout(mfSyncT); mfSyncT = 0;
  previewError = null; previewTex = ''; setOkError(null);
  dlg.hidden = true; onApply = onDelete = null; if (favMode) setFavMode(false);
}
function close() { const a = onApply; hide(); a && a(null); }
/* typing shortcuts: letters are inserted as typed, and a finished word of WORDS becomes its command (only names that
   stay words – function names, units… –, no Greek letters or symbols: those come from the palette) */
const WORDS = {
  sin: '\\sin', cos: '\\cos', tan: '\\tan', tg: '\\tg', cot: '\\cot', cotg: '\\operatorname{cotg}', ctg: '\\ctg', sec: '\\sec', csc: '\\csc', cosec: '\\operatorname{cosec}',
  arcsin: '\\arcsin', arccos: '\\arccos', arctan: '\\arctan', arctg: '\\arctg', arcctg: '\\arcctg', arcsec: '\\operatorname{arcsec}', arccsc: '\\operatorname{arccsc}',
  sinh: '\\sinh', cosh: '\\cosh', tanh: '\\tanh', coth: '\\coth', sech: '\\operatorname{sech}', sh: '\\sh', ch: '\\ch', th: '\\th', cth: '\\cth',
  arsinh: '\\operatorname{arsinh}', arcosh: '\\operatorname{arcosh}', arccosh: '\\operatorname{arccosh}', artanh: '\\operatorname{artanh}', arctanh: '\\operatorname{arctanh}', arcsech: '\\operatorname{arcsech}', arccsch: '\\operatorname{arccsch}',
  log: '\\log_{#?}', ln: '\\ln', lg: '\\lg', exp: '\\exp',
  lim: '\\lim_{#?\\to#?}', liminf: '\\liminf_{#?}', limsup: '\\limsup_{#?}',
  lnko: '\\operatorname{lnko}', LNKO: '\\operatorname{LNKO}', lkkt: '\\operatorname{lkkt}', LKKT: '\\operatorname{LKKT}',
  max: '\\max', min: '\\min', det: '\\det', arg: '\\arg', gcd: '\\gcd', lcm: '\\operatorname{lcm}', Re: '\\operatorname{Re}', Im: '\\operatorname{Im}', erf: '\\operatorname{erf}', erfc: '\\operatorname{erfc}',
  argmax: '\\operatorname*{arg\\,max}_{#?}', argmin: '\\operatorname*{arg\\,min}_{#?}', mod: '\\bmod{#?}',
  mm: '\\text{ mm}', cm: '\\text{ cm}', dm: '\\text{ dm}', km: '\\text{ km}', kg: '\\text{ kg}', dkg: '\\text{ dkg}', ml: '\\text{ ml}',   // units: after a space
  sint: '\\sin t', dx: '\\mathrm{d}x', dy: '\\mathrm{d}y', dt: '\\mathrm{d}t'
};
let lbuf = '';
const NAMES = Object.keys(WORDS);
/** The TeX of the last n things before the cursor ('' if there are fewer, or MathLive cannot tell). */
function after1() { try { const p = mf.position; return p < mf.lastOffset ? String(mf.getValue(p, p + 1, 'latex') || '') : ''; } catch (e) { return ''; } }
function before(n) { try { const p = mf.position; return p >= n ? String(mf.getValue(p - n, p, 'latex') || '') : ''; } catch (e) { return ''; } }
/** Insert a word's TeX; after a unit (\\text{cm}) the typing goes on in math, not in the unit's text. */
let afterUnit = false;
function put(latex) { mf.executeCommand(['insert', latex]); if (/^\\text\{/.test(latex)) { afterUnit = true; try { mf.mode = 'math'; } catch (e) { /* older MathLive */ } } }
/** Replace the typed word (the last n letters) – only if they really stand side by side before the cursor: p, then i in
 *  its index (p_i) is no "pi". */
function replaceTail(word, latex) {
  if (before(word.length) !== word) return false;
  for (let i = 0; i < word.length; i++) mf.executeCommand('deleteBackward');
  put(latex); return true;
}
function typeLetter(c) {
  mf.executeCommand(['insert', c]); lbuf += c;
  if (before(lbuf.length) !== lbuf) lbuf = c;                 // the letters before were not beside this one (an index, a click…)
  if (!NAMES.some(n => n.startsWith(lbuf))) {
    const head = lbuf.slice(0, -1);
    if (head && WORDS[head] && before(lbuf.length) === lbuf) { for (let i = 0; i < lbuf.length; i++) mf.executeCommand('deleteBackward'); put(WORDS[head]); mf.executeCommand(['insert', c]); }
    lbuf = NAMES.some(n => n.startsWith(c)) ? c : '';
  } else if (WORDS[lbuf] && !NAMES.some(n => n !== lbuf && n.startsWith(lbuf))) { replaceTail(lbuf, WORDS[lbuf]); lbuf = ''; }
}
function flushWord() { if (lbuf && WORDS[lbuf]) replaceTail(lbuf, WORDS[lbuf]); lbuf = ''; }
function apply() {
  flushWord();
  const t = cleanTex();
  const curRaw = editSource === 'tex' ? texBox.value : mf.value;
  const err = t ? (texSyntaxError(t) || (previewTex === curRaw ? previewError : null)) : null;
  if (err) {
    setOkError(err);
    const det = dlg.querySelector('.md-tex');
    if (det) det.open = true;
    if (!prev.querySelector('.mperr')) showPreviewError(t, err);
    return;
  }
  const a = onApply, w = dlg.querySelector('#mdWrap').checked;
  hide();
  a && a(t, w);
}

/**
 * Open the editor. onApply(tex) is called with the final TeX ('' = empty), or null when cancelled.
 */
export function openMathEditor({ tex = '', editing = false, top = 80, wrap = false, look = null, onApply: ok, onDelete: del }) {
  prevLook = look || { font: null, bold: false };
  if (!dlg) build();
  dlg.querySelector('#mdWrap').checked = !!wrap;
  onApply = ok; onDelete = del;
  dlg.querySelector('#mdOk').textContent = editing ? 'Frissítés' : 'Beszúrás';
  dlg.querySelector('#mdDel').hidden = !editing;
  if (!dlg.style.left) { dlg.style.top = top + 'px'; }
  dlg.hidden = false;
  clearTimeout(mfSyncT); mfSyncT = 0;
  texBox.value = tex;
  editSource = tex ? 'tex' : 'mf';
  mfSyncedTex = tex;
  suppressMfInput = true;
  try { mf.value = tex; } finally { suppressMfInput = false; }
  renderPreview(tex);
  fitSoon();
  requestAnimationFrame(() => { markPlaceholders(); mf.focus(); if (typeof mf.executeCommand === 'function') mf.executeCommand('moveToMathfieldEnd'); });
  setTimeout(() => { if (isMathEditorOpen() && document.activeElement !== mf && document.activeElement !== texBox) { mf.focus(); if (typeof mf.executeCommand === 'function') mf.executeCommand('moveToMathfieldEnd'); } fitSoon(); }, 80);
}
export function isMathEditorOpen() { return dlg && !dlg.hidden; }
/** Ctrl+M while the editor is open: finish (insert / update). */
export function applyMathEditor() { if (isMathEditorOpen()) apply(); }
