// Hungarian spell checking with Hunspell (WebAssembly) and the Magyar Ispell 1.9 dictionary (LibreOffice;
// MPLv2 / LGPLv3+, public/spell) – the same as in Matekos Doksi, independent of the operating system.
// Prezi draws the red wavy lines on a layer over the slide (never part of the text, never exported).
let hun = null, loading = null;
const MAX_CACHE = 20000;
const cache = new Map(), ignored = new Set();
function cacheSet(w, okVal) {
  if (cache.size >= MAX_CACHE) { let drop = 2000; for (const k of cache.keys()) { cache.delete(k); if (--drop <= 0) break; } }
  cache.set(w, okVal);
}
const USER_KEY = 'matekosprezi.userdict';
let userWords = new Set();
try { userWords = new Set(JSON.parse(localStorage.getItem(USER_KEY) || '[]')); } catch (e) { /* none */ }
export function loadSpell() {
  if (!loading) loading = (async () => {
    const [{createHunspellFromStrings}, aff, dic] = await Promise.all([
      import('hunspell-wasm'),
      fetch('./spell/hu_HU.aff').then(r => r.text()),
      fetch('./spell/hu_HU.dic').then(r => r.text())
    ]);
    hun = await createHunspellFromStrings(aff, dic);
    return hun;
  })().catch(e => { console.warn('spell', e); loading = null; throw e; });
  return loading;
}
// Common Hungarian case, ordinal, multiplier and adjective suffixes attached via hyphen to variables/numbers/expressions
// (e.g. x-szel, a-val, n-edik, 5-től, 10-es, f(x)-szel, α-val, 100%-os).
const HUN_ATTACHED_SUFFIXES = new Set([
  'a', 'e', 'i', 'o', 'u', 'á', 'é', 'í', 'ó', 'ö', 'ő', 'ú', 'ü', 'ű',
  'ba', 'be', 'ban', 'ben', 'ból', 'ből', 'ra', 're', 'ról', 'ről', 'n', 'on', 'en', 'ön',
  'hoz', 'hez', 'höz', 'nál', 'nél', 'tól', 'től', 'nak', 'nek', 'ig', 'ként', 'kor', 'ul', 'ül', 'ért',
  't', 'at', 'et', 'ot', 'öt', 'k', 'ak', 'ek', 'ok', 'ök', 'ai', 'ei', 'ái', 'éi', 'ja', 'je', 'juk', 'jük',
  'val', 'vel', 'bal', 'bel', 'cal', 'cel', 'dal', 'del', 'fal', 'fel', 'gal', 'gel', 'hal', 'hel',
  'jal', 'jel', 'kal', 'kel', 'lal', 'lel', 'mal', 'mel', 'nal', 'nel', 'pal', 'pel', 'ral', 'rel',
  'sal', 'sel', 'tal', 'tel', 'zal', 'zel', 'szal', 'szel', 'csal', 'csel', 'nyal', 'nyel', 'lyal', 'lyel', 'gyal', 'gyel', 'tyal', 'tyel', 'zsal', 'zsel',
  'vá', 'vé', 'bá', 'bé', 'cá', 'cé', 'dá', 'dé', 'fá', 'fé', 'gá', 'gé', 'ká', 'ké', 'lá', 'lé', 'má', 'mé', 'ná', 'né', 'pá', 'pé', 'rá', 'ré', 'sá', 'sé', 'tá', 'té', 'zá', 'zé', 'szá', 'szé',
  'as', 'es', 'os', 'ös', 's', 'ás', 'és', 'ós', 'ős', 'asok', 'esek', 'osok', 'ösök', 'ast', 'est', 'ost', 'öst',
  'adik', 'edik', 'odik', 'ödik', 'dik', 'adika', 'edike', 'odika', 'ödike', 'adikán', 'edikén', 'adiki', 'ediki',
  'szor', 'szer', 'ször', 'szoros', 'szeres', 'szörös', 'szorosa', 'szerese', 'szöröse', 'szorosát', 'szeresét', 'szörösét',
  'féle', 'fajta', 'szög', 'szögű', 'oldalú', 'elemű', 'jegyű', 'tagú', 'fokú', 'dimenziós', 'szerű', 'szerűen', 'szerűek',
  'ed', 'ad', 'od', 'öd', 'ede', 'ada', 'oda', 'öde', 'edet', 'adat', 'odot', 'ödöt', 'edrész', 'adrész'
]);
const MATH_ABBREVS = new Set([
  'sin', 'cos', 'tg', 'ctg', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctg', 'arcctg', 'arctan', 'arccot',
  'sinh', 'cosh', 'tanh', 'sh', 'ch', 'th', 'log', 'ln', 'lg', 'exp', 'lim', 'limsup', 'liminf', 'max', 'min', 'sup', 'inf',
  'mod', 'div', 'gcd', 'lcm', 'lnko', 'lkkt', 'sgn', 'det', 'dim', 'ker', 'deg', 'rad', 'grad',
  'dx', 'dy', 'dz', 'dt', 'du', 'dv', 'mm', 'cm', 'dm', 'km', 'mg', 'kg', 'dkg', 'ml', 'dl', 'cl', 'hl', 'hz', 'khz', 'mhz', 'ghz', 'pa', 'kpa', 'mpa', 'kw', 'mw', 'kwh'
]);
const MATH_STEMS = [
  'koordinátarendszer', 'koordinátasík', 'koordinátatengely', 'koordinátá', 'értékkészlet', 'értelmezési',
  'monotonitás', 'konvexitás', 'konkavitás', 'inflexiós', 'szélsőérték', 'aszimptotá', 'aszimptota',
  'diszkrimináns', 'együttható', 'másodfokú', 'elsőfokú', 'harmadfokú', 'negyedfokú', 'polinom', 'binomiális',
  'kombinatorika', 'permutáció', 'variáció', 'kombináció', 'valószínűségszámítás', 'hipergeometrikus',
  'trigonometria', 'trigonometrikus', 'logaritmus', 'logaritmikus', 'exponenciális', 'hatványfüggvény',
  'gyökfüggvény', 'abszolútérték', 'törtegyenlet', 'egyenletrendszer', 'egyenlőtlenség', 'egyenlőtlenségrendszer',
  'számegyenes', 'intervallum', 'részhalmaz', 'komplementer', 'kardinalitás', 'bijektív', 'injektív', 'szürjektív',
  'derivált', 'integrál', 'határérték', 'differenciálható', 'differenciálegyenlet', 'skaláris', 'vektoriális',
  'szögfelező', 'oldalfelező', 'súlyvonal', 'magasságvonal', 'köréírható', 'beírható', 'középponti', 'kerületi',
  'egybevágóság', 'hasonlóság', 'szimmetria', 'szimmetrikus', 'téglatest', 'tetraéder', 'oktaéder', 'dodekaéder', 'ikozaéder',
  'testátló', 'lapátló', 'alaplap', 'oldallap', 'szinusztétel', 'koszinusztétel', 'szinusz', 'koszinusz', 'tangens', 'kotangens',
  'pitagorasz', 'thalész', 'euklidész', 'euklideszi', 'euler', 'gauss', 'fermat', 'fibonacci', 'pascal', 'descartes',
  'viète', 'viete', 'cramer', 'lagrange', 'cauchy', 'bernoulli', 'bayes', 'csebisev', 'chebyshev', 'geogebra', 'geogebrá',
  'mathtype', 'latex', 'overleaf', 'prímszám', 'prímtényezős', 'oszthatóság', 'kongruencia', 'kongruens',
  'feladatsor', 'megoldókulcs', 'részpont', 'részfeladat', 'alapfeladat', 'szorgalmi', 'zárthelyi', 'tizedesvessző'
];
const STEM_SUFFIX_RE = /^(?:[aáeéiíoóöőuúüű]?[kntmszrljvdgbpfch]{0,3}[aáeéiíoóöőuúüű]?[knltmr]{0,2})$/u;

/** True when `w` is a valid Hungarian math/STEM prose token (e.g. x-szel, a-val, n-edik, α-val, koordinátarendszerben). */
export function isMathProseToken(w, prevChar = '', prevPrevChar = '') {
  if (!w) return false;
  const low = w.toLowerCase();
  if (MATH_ABBREVS.has(low)) return true;
  // Suffix right after a hyphen attached to a number, closing bracket, unit/percent/degree, or formula (\ufffc)
  if ((prevChar === '-' || prevChar === '–') && prevPrevChar && /[\d)\]\}%°′″\ufffc]/.test(prevPrevChar)) {
    if (HUN_ATTACHED_SUFFIXES.has(low)) return true;
  }
  // Variable (1-2 Latin or Greek letters, e.g. x-szel, a-val, AB-vel, α-val, n-edik) + Hungarian suffix
  const hy = w.indexOf('-');
  if (hy > 0 && hy <= 2 && w.indexOf('-', hy + 1) < 0) {
    const base = w.slice(0, hy), suf = w.slice(hy + 1).toLowerCase();
    if (/^[A-Za-z\u0370-\u03FF]{1,2}$/.test(base) && HUN_ATTACHED_SUFFIXES.has(suf)) return true;
  }
  // Hyphenated math compounds like "Pitagorasz-tétel", "Thalész-kör", "Euler-egyenes"
  if (hy > 2) {
    const parts = low.split('-');
    if (parts.length === 2 && MATH_STEMS.some(st => parts[0] === st || parts[0].startsWith(st)) && (parts[1].length >= 2 && (HUN_ATTACHED_SUFFIXES.has(parts[1]) || parts[1].startsWith('tétel') || parts[1].startsWith('kör') || parts[1].startsWith('egyenes') || parts[1].startsWith('háromszög') || parts[1].startsWith('féle') || parts[1].startsWith('rendszer') || parts[1].startsWith('formula') || parts[1].startsWith('sor')))) {
      return true;
    }
  }
  // Curated Hungarian math stems + optional inflectional suffix
  for (const st of MATH_STEMS) {
    if (low === st) return true;
    if (low.startsWith(st)) {
      const rest = low.slice(st.length);
      if (rest.length <= 7 && (HUN_ATTACHED_SUFFIXES.has(rest) || STEM_SUFFIX_RE.test(rest))) return true;
    }
  }
  return false;
}

export const WORD = /[\p{L}][\p{L}\p{M}]*(?:[’'-][\p{L}\p{M}]+)*/gu;
/** Is the word right? prevChar / prevPrevChar: what stands before it (a formula: \ufffc) – "x-szel", "$f(x)$-szel",
 *  "5-től" and the other Hungarian suffixes after a variable, number or formula are right (as in Matekos Doksi). */
export function wordOk(w, prevChar = '', prevPrevChar = '') {
  if (!w || w.length < 2 || ignored.has(w) || userWords.has(w) || userWords.has(w.toLowerCase())) return true;
  if (/^[\p{Lu}]+$/u.test(w) && w.length <= 4) return true;          // abbreviations (ÁFA, SI…)
  if (isMathProseToken(w, prevChar, prevPrevChar)) return true;
  let r = cache.get(w);
  if (r === undefined) {
    r = hun ? (hun.testSpelling(w) || (w.includes('-') && w.split('-').every(p => !p || isMathProseToken(p) || hun.testSpelling(p)))) : true;
    cacheSet(w, r);
  }
  return r;
}
export const spellReady = () => !!hun;
export function suggestions(word) { try { return hun ? hun.getSpellingSuggestions(word).slice(0, 7) : []; } catch (e) { return []; } }
export function addToDictionary(word) { userWords.add(word); try { localStorage.setItem(USER_KEY, JSON.stringify([...userWords])); } catch (e) { /* full */ } cache.delete(word); }
export function ignoreWord(word) { ignored.add(word); }
