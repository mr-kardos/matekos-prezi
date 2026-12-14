// Checks a presentation that comes from outside (a file, a template file, a draft, the clipboard) before the app
// uses it. Teachers share .mprezi / .mpsab files, so a file may have been made by anybody: values that end up in the
// page's HTML (colours, ids, numbers, media keys) must be what the app itself writes, never markup.
// Nothing a real file contains is changed: every colour the app (or the PowerPoint import) writes passes, and a
// value that does not is replaced by what a missing value means.
import { uid } from './model.js';

/** A colour or another short CSS keyword: #hex, rgb(…), a colour name, 'none', 'forwards'… – no quotes, <, >, ;, url( */
export const safeCss = v => typeof v === 'string' && v.length <= 64 && /^[#\w\s(),.%+-]*$/.test(v) && !/url\s*\(/i.test(v);
/** Keys whose string values are colours (anywhere in the document, TipTap content included). */
const COLOR_KEY = /colou?r|^fill$|^stroke$|^bg|shade|highlight|^c$/i;
/** Object properties that must be numbers. */
const NUM_KEYS = ['x', 'y', 'w', 'h', 'rot', 'size', 'strokeWidth', 'radius', 'fillOpacity', 'strokeOpacity', 'opacity', 'letterSpacing', 'lineHeight', 'spaceBefore', 'spaceAfter',
  'cropL', 'cropT', 'cropR', 'cropB', 'line'];
const ANIM_NUM = ['dur', 'delay'];
export const safeId = v => typeof v === 'string' && /^[\w.:-]{1,64}$/.test(v);
const DATA_URL = /^data:[\w.+-]+\/[\w.+-]+;base64,[A-Za-z0-9+/=\s]*$/;

/** Media values (pictures, videos) must be base64 data URLs; keys plain names. Returns the cleaned map. */
export function cleanMedia(media) {
  const out = {};
  for (const [k, v] of Object.entries(media || {})) if (safeId(k) && typeof v === 'string' && DATA_URL.test(v.slice(0, 200)) && DATA_URL.test(v)) out[k] = v;
  return out;
}

/** Walks any JSON value: colour-like keys with unsafe values are dropped, numbers that are not numbers fixed. */
function cleanValues(x, report) {
  if (Array.isArray(x)) { x.forEach(v => cleanValues(v, report)); return; }
  if (!x || typeof x !== 'object') return;
  for (const k of Object.keys(x)) {
    const v = x[k];
    if (typeof v === 'string' && COLOR_KEY.test(k) && !safeCss(v)) { delete x[k]; report.n++; }
    else if (v && typeof v === 'object') cleanValues(v, report);
  }
}
function cleanNumbers(o, report, keys = NUM_KEYS) {
  for (const k of keys) if (k in o && o[k] != null && typeof o[k] !== 'number') {
    const n = Number(o[k]);
    if (Number.isFinite(n) && typeof o[k] === 'string' && /^\s*-?[\d.]+(e-?\d+)?\s*$/i.test(o[k])) o[k] = n; else { delete o[k]; report.n++; }
  } else if (typeof o[k] === 'number' && !Number.isFinite(o[k])) { delete o[k]; report.n++; }
}

/**
 * Cleans a presentation (the manifest, after JSON.parse) in place and returns it. Unsafe object ids get new ids (their
 * animations follow), unsafe layout keys get new keys (slides follow), unsafe media keys are dropped.
 * `report.n` counts the values that had to be changed (0 for every file the app wrote itself).
 */
export function cleanDoc(d, report = { n: 0 }) {
  if (!d || typeof d !== 'object') return d;
  const ids = new Map();
  const fixId = o => {
    if (safeId(o.id)) return;
    const n = uid(); if (o.id != null) ids.set(o.id, n); o.id = n; report.n++;
  };
  const media = k => k == null || safeId(k);
  const cleanList = list => {
    if (!Array.isArray(list)) return [];
    return list.filter(o => o && typeof o === 'object').map(o => {
      fixId(o); cleanNumbers(o, report);
      for (const k of ['media', 'poster']) if (!media(o[k])) { delete o[k]; report.n++; }
      if (o.font != null && !safeCss(o.font)) { delete o.font; report.n++; }
      if (o.type === 'group') o.children = cleanList(o.children);
      return o;
    });
  };
  // layouts: their keys are written into the page
  if (d.templates && typeof d.templates === 'object') {
    const keys = new Map(), t = {};
    for (const [k, L] of Object.entries(d.templates)) {
      if (!L || typeof L !== 'object') continue;
      const k2 = safeId(k) ? k : (report.n++, 'l' + uid().slice(1));
      keys.set(k, k2); t[k2] = L;
      L.objects = cleanList(L.objects);
      if (!media(L.background)) { L.background = null; report.n++; }
    }
    d.templates = t;
    for (const s of Array.isArray(d.slides) ? d.slides : []) if (s && keys.has(s.template)) s.template = keys.get(s.template);
  }
  if (d.master && typeof d.master === 'object') {
    d.master.objects = cleanList(d.master.objects);
    if (!media(d.master.background)) { d.master.background = null; report.n++; }
  }
  if (Array.isArray(d.slides)) {
    d.slides = d.slides.filter(s => s && typeof s === 'object');
    for (const s of d.slides) {
      fixId(s);
      s.objects = cleanList(s.objects);
      s.anims = (Array.isArray(s.anims) ? s.anims : []).filter(a => a && typeof a === 'object');
      for (const a of s.anims) { fixId(a); if (ids.has(a.target)) a.target = ids.get(a.target); cleanNumbers(a, report, ANIM_NUM); }
    }
  }
  // comments keep their ids (objects and text marks point to them): the comment list escapes them
  if (d.comments != null && !Array.isArray(d.comments)) d.comments = [];
  if (Array.isArray(d.comments)) d.comments = d.comments.filter(c => c && typeof c === 'object');
  if (Array.isArray(d.colors)) { const n = d.colors.length; d.colors = d.colors.filter(c => safeCss(c) && /^#[0-9a-f]{3,8}$|^rgba?\(/i.test(c)); report.n += n - d.colors.length; }
  if (d.styles && typeof d.styles === 'object') for (const st of Object.values(d.styles)) if (st && typeof st === 'object') {
    cleanNumbers(st, report);
    if (st.font != null && !safeCss(st.font)) { delete st.font; report.n++; }
  }
  if ('paraGap' in d && !(typeof d.paraGap === 'number' && d.paraGap >= 0 && d.paraGap <= 5)) { delete d.paraGap; report.n++; }
  if (d.customTpl?.data) cleanDoc(d.customTpl.data, report);
  cleanValues(d, report);
  return d;
}
