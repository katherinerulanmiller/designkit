import {agentRoles, readScan, reviewProgress, scanMilestone, reviewSummary, stepDescription} from './review-progress.js';
import { typeActions } from './type-inspector.js';
import { detailPicker } from './pick-detail.js';
import { personalBoard } from './personal-board.js';
import { createComparisonView } from './compare-view.js';
import { declaredFontNames, designTokens, renderedFontNames } from './design-tokens.js';
import { PUBLIC_WEBSITE_EXAMPLES } from './website-examples.js';
import { renderPost } from './post-render.js';
import { renderBrandBoard } from './brand-board.js';
import { SAMPLE_KIT } from './sample-kit.js';
import { renderKit, renderPostsSection, contrastRatio } from './kit-template.js';
import { normalizeHex, extractColors, thumbnail, readAsDataUrl } from './colors.js';

const TRAITS = ['Warm', 'Playful', 'Bold', 'Calm', 'Earnest', 'Scholarly', 'Scrappy', 'Polished', 'Rebellious', 'Welcoming'];
const STYLES = ['Hand-made', 'Minimal', 'Retro', 'Editorial', 'Bold and graphic', 'Soft and organic', 'Techy', 'Collage'];
const CONTENT_TYPES = ['Events', 'Member or team spotlights', 'Reels', 'Educational content', 'Behind-the-scenes', 'Impact updates', 'Fundraising', 'Products or services'];
const ROLES = [
  ['any', 'Place it where it fits'],
  ['dominant', 'Main color (about 60%)'],
  ['secondary', 'Secondary (about 30%)'],
  ['accent', 'Accent (about 10%)'],
  ['neutral', 'Text or background neutral'],
];
const clone = (o) => JSON.parse(JSON.stringify(o));
const STATE_KEY = 'clubkit.state.v3';
const LOGO_KEY = 'clubkit.logo.v1';
const MAX_COLORS = 4;
// One look: a white card per question on a bright-to-pastel gradient that changes each question.
// accent: used for the selected answer, letter keys, OK button and progress (white text on it is at least 5:1).
const THEMES = [
  { from: '#FF8A4C', to: '#FFD6E6', accent: '#C2410C' }, // tangerine → pink
  { from: '#FFD84D', to: '#FFE3CF', accent: '#8A5A00' }, // lemon → peach
  { from: '#3FD69A', to: '#D6ECFF', accent: '#047857' }, // mint → sky
  { from: '#5CC8F5', to: '#E6DEFF', accent: '#0369A1' }, // sky → lilac
  { from: '#7B61FF', to: '#FFD9E8', accent: '#5B3DF5' }, // violet → rose
  { from: '#FF6FAE', to: '#FFE6D2', accent: '#BE185D' }, // pink → peach
];
const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const hasPieces = (s) => s.startingPoint === 'full' || s.startingPoint === 'some';
const filled = (v) => (Array.isArray(v) ? v.length > 0 : Boolean(String(v ?? '').trim()));

// One question per screen. required: must be answered to continue. answered: decides OK vs Skip.
// auto: single-choice questions that move on as soon as you pick.
const STEPS = [
  { id: 'start', label: 'Starting point', required: (s) => s.startingPoint, auto: true },
  { id: 'logo', label: 'Logo', when: hasPieces, preview: true, answered: (s) => s.logoChoice },
  { id: 'colors', label: 'Colors', preview: true, answered: (s) => s.colorChoice },
  { id: 'fonts', label: 'Fonts', preview: true, answered: (s) => s.fontChoice },
  { id: 'materials', label: 'Current look', when: hasPieces, answered: (s) => filled(s.brandNotes) || posts.length },
  { id: 'direction', label: 'Direction', when: hasPieces, answered: (s) => s.direction, auto: true },
  { id: 'orgName', label: 'Name', required: (s) => filled(s.orgName) },
  { id: 'orgType', label: 'Type', required: (s) => s.orgType, auto: true },
  { id: 'mission', label: 'What you do', required: (s) => filled(s.mission) },
  { id: 'audience', label: 'Audience', required: (s) => filled(s.audience) },
  { id: 'personality', label: 'Personality', answered: (s) => filled(s.personalityTraits) || filled(s.personalityNotes) },
  { id: 'style', label: 'Style', answered: (s) => filled(s.styleChoices) || filled(s.styleNotes) },
  { id: 'avoid', label: 'Things to avoid', answered: (s) => filled(s.avoid) },
  { id: 'references', label: 'What makes you recognizable', required: (s) => filled(s.references) },
  { id: 'contentTypes', label: 'What you post', required: (s) => filled(s.contentTypes) },
  { id: 'mostOften', label: 'Posted most often', when: (s) => s.contentTypes.length > 1, answered: (s) => filled(s.mostOften) },
  { id: 'facts', label: 'Real facts', answered: (s) => filled(s.facts) },
  { id: 'review', label: 'Review' },
];

const QUICK_STEPS = [
  { id: 'sources', label: 'Sources' },
  { id: 'findings', label: 'Findings' },
  { id: 'essentials', label: 'Basics', required: (s) => filled(s.orgName) && filled(s.mission) && filled(s.contentTypes) },
  STEPS.at(-1),
];

const DEFAULT_STATE = {
  intake: 'quick', step: 'sources',
  startingPoint: '', logoChoice: '', colorChoice: '', colors: [], preferredColors: '',
  fontChoice: '', fonts: { heading: '', body: '' }, brandNotes: '', direction: '',
  orgName: '', orgType: '', mission: '', audience: '',
  personalityTraits: [], personalityNotes: '', styleChoices: [], styleNotes: '', avoid: '',
  references: '', contentTypes: [], mostOften: [], facts: '',
};

const $ = (id) => document.getElementById(id);
const form = $('guide-form');
const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'style') n.style.cssText = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  kids.flat().forEach((c) => c != null && c !== false && n.append(c.nodeType ? c : document.createTextNode(String(c))));
  return n;
};

// ---------- state ----------
let posts = [];                   // [{ thumb, name, colors }] kept in memory only
let state = loadState();
let logo = loadLogo();            // { dataUrl, name } kept in the browser only
let logoColors = [];              // proposals found in the logo

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STATE_KEY) || 'null');
    if (saved) return {
      ...clone(DEFAULT_STATE), ...saved,
      intake: saved.intake || 'quick',
      step: saved.intake ? saved.step : 'sources',
      fonts: { ...DEFAULT_STATE.fonts, ...(saved.fonts || {}) },
    };
    // Carry over answers from earlier versions of the form.
    const old = JSON.parse(localStorage.getItem('clubkit.state.v2') || localStorage.getItem('clubkit.brief.v1') || 'null');
    if (old) {
      const s = { ...clone(DEFAULT_STATE), ...old, fonts: { ...DEFAULT_STATE.fonts, ...(old.fonts || {}) } };
      s.brandNotes = [old.brandGuideNotes, old.currentPostsNotes, old.brandNotes].filter(Boolean).join('\n');
      s.intake = 'quick';
      s.step = 'sources';
      return s;
    }
  } catch { /* storage unavailable or corrupted */ }
  return clone(DEFAULT_STATE);
}
function save() {
  try { localStorage.setItem(STATE_KEY, JSON.stringify(state)); } catch { /* ignore */ }
}
function loadLogo() {
  try { return JSON.parse(localStorage.getItem(LOGO_KEY) || 'null'); } catch { return null; }
}
function saveLogo() {
  try {
    if (logo) localStorage.setItem(LOGO_KEY, JSON.stringify(logo)); else localStorage.removeItem(LOGO_KEY);
    return true;
  } catch { return false; }
}

const getPath = (path) => path.split('.').reduce((o, k) => (o ? o[k] : undefined), state);
const setPath = (path, value) => {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, k) => o[k], state)[last] = value;
};

// ---------- moving between questions ----------
const visibleSteps = () => state.intake === 'quick' ? QUICK_STEPS : STEPS.filter((s) => !s.when || s.when(state));
const current = () => visibleSteps().find((s) => s.id === state.step) || STEPS[0];

function goTo(id) {
  const ids = visibleSteps().map((s) => s.id);
  state.step = ids.includes(id) ? id : ids[0];
  $('step-msg').textContent = '';
  render();
  const sec = form.querySelector(`.step[data-step="${state.step}"]`);
  if (!reduceMotion) { sec.classList.remove('enter'); void sec.offsetWidth; sec.classList.add('enter'); }
  // Text questions: put the cursor in the box. Choice questions: focus the question so letter keys work.
  const input = sec.querySelector('.big-input');
  if (input) input.focus({ preventScroll: true });
  else { const q = sec.querySelector('.q'); q.setAttribute('tabindex', '-1'); q.focus({ preventScroll: true }); }
  window.scrollTo({ top: 0 });
}
function next() {
  const step = current();
  if (step.id === 'sources') { goTo('essentials'); return; }
  if (step.required && !step.required(state)) {
    $('step-msg').textContent = 'Please answer this one to continue.';
    return;
  }
  const ids = visibleSteps().map((s) => s.id);
  goTo(ids[Math.min(ids.length - 1, ids.indexOf(state.step) + 1)]);
}
function prev() {
  const ids = visibleSteps().map((s) => s.id);
  if (state.step === 'essentials' && !scoutAttempted) { goTo('sources'); return; }
  goTo(ids[Math.max(0, ids.indexOf(state.step) - 1)]);
}
$('btn-prev').addEventListener('click', prev);
$('btn-next').addEventListener('click', next);
function switchIntake(intake) {
  state.intake = intake;
  restoreInputs();
  goTo(intake === 'quick' ? 'sources' : 'start');
}
$('open-guided-intake').addEventListener('click', () => switchIntake('guided'));
$('quick-guided-intake').addEventListener('click', () => switchIntake('guided'));
$('return-quick-intake').addEventListener('click', () => switchIntake('quick'));
$('materials-quick-intake').addEventListener('click', () => switchIntake('quick'));

// Keyboard: Enter continues (Shift+Enter for a new line), letters pick answers.
document.addEventListener('keydown', (e) => {
  if ($('view-brief').hidden || e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target;
  const typing = t.matches?.('input[type=text], input[type=url], textarea, select');
  if (t.closest?.('#scout-findings, #site-scout-findings, #scout-url')) return;
  if (state.step === 'essentials' && typing) return;
  if (e.key === 'Enter') {
    if (t.tagName === 'TEXTAREA' && e.shiftKey) return;
    if (t.tagName === 'BUTTON' || t.tagName === 'A' || t.tagName === 'SUMMARY' || t.type === 'file') return;
    if (state.step === 'review') return;
    if (t.closest?.('.color-row')) return;
    e.preventDefault();
    next();
    return;
  }
  if (typing || e.key.length !== 1 || !/[a-z]/i.test(e.key)) return;
  const sec = form.querySelector(`.step[data-step="${state.step}"]`);
  const options = [...sec.querySelectorAll('.choices > .choice input')];
  const input = options[e.key.toLowerCase().charCodeAt(0) - 97];
  if (input) { e.preventDefault(); input.click(); }
});

// ---------- inputs ----------
let autoTimer = null;
form.addEventListener('input', (e) => {
  const path = e.target.dataset.bind;
  if (path) {
    setPath(path, e.target.value);
    if (path === 'brandNotes' && state.intake === 'quick' && filled(state.brandNotes) && !hasPieces(state)) {
      state.startingPoint = 'some';
    }
    $('step-msg').textContent = '';
    render();
  }
});
form.addEventListener('change', (e) => {
  const t = e.target;
  if (t.type === 'radio') {
    state[t.name] = t.value;
    $('step-msg').textContent = '';
    render();
    return;
  }
  const group = t.closest('.choices.multi');
  if (group) {
    const max = Number(group.dataset.max);
    if (t.checked && group.querySelectorAll('input:checked').length > max) {
      t.checked = false;
      $(group.dataset.hint).textContent = `Pick up to ${max}. Untick one to choose another.`;
      return;
    }
    if (group.dataset.hint) $(group.dataset.hint).textContent = '';
    state[t.name] = [...group.querySelectorAll('input:checked')].map((i) => i.value);
    if (t.name === 'contentTypes') state.mostOften = state.mostOften.filter((m) => state.contentTypes.includes(m));
    $('step-msg').textContent = '';
    render();
  }
});

// Single-choice questions move on by themselves, like Typeform, even when you re-pick the same answer.
form.addEventListener('click', (e) => {
  const t = e.target;
  if (t.type !== 'radio' || !current().auto || t.closest('.step')?.dataset.step !== state.step) return;
  clearTimeout(autoTimer);
  autoTimer = setTimeout(() => { if (state[t.name] === t.value) next(); }, reduceMotion ? 0 : 350);
});

// Letter badges (A, B, C…) on every answer row.
function addKeys(container) {
  [...container.querySelectorAll(':scope > .choice')].forEach((label, i) => {
    label.querySelector('.key')?.remove();
    label.insertBefore(el('span', { class: 'key', 'aria-hidden': 'true' }, String.fromCharCode(65 + i)), label.firstChild.nextSibling);
  });
}
function buildMulti(container, options, key, max) {
  container.replaceChildren(...options.map((opt) => {
    const input = el('input', { type: 'checkbox', name: key, value: opt });
    input.checked = state[key].includes(opt);
    return el('label', { class: 'choice' }, input, el('span', { class: 'choice-title' }, opt));
  }));
  container.dataset.max = String(max);
  addKeys(container);
}

function restoreInputs() {
  form.querySelectorAll('[data-bind]').forEach((i) => { i.value = getPath(i.dataset.bind) ?? ''; });
  form.querySelectorAll('input[type=radio]').forEach((r) => { r.checked = state[r.name] === r.value; });
  form.querySelectorAll('.choices:not(.multi)').forEach(addKeys);
  buildMulti($('traits'), TRAITS, 'personalityTraits', 3);
  buildMulti($('styles'), STYLES, 'styleChoices', 3);
  buildMulti($('content-types'), CONTENT_TYPES, 'contentTypes', 99);
  buildMulti($('quick-content-types'), CONTENT_TYPES, 'contentTypes', 99);
}

// ---------- colors ----------
function addColor(hex, role = 'any') {
  const n = normalizeHex(hex);
  if (!n) return;
  if (state.colors.some((c) => normalizeHex(c.hex) === n)) { $('color-msg').textContent = `${n} is already in your colors.`; return; }
  if (state.colors.length >= MAX_COLORS) { $('color-msg').textContent = `You can add up to ${MAX_COLORS} colors.`; return; }
  state.colors.push({ hex: n, role });
  state.colorChoice = 'have';
  form.querySelectorAll('input[name=colorChoice]').forEach((r) => { r.checked = r.value === 'have'; });
  $('color-msg').textContent = '';
  render();
}
$('add-color').addEventListener('click', () => {
  if (state.colors.length >= MAX_COLORS) { $('color-msg').textContent = `You can add up to ${MAX_COLORS} colors.`; return; }
  state.colors.push({ hex: '', role: 'any' });
  render();
  $('color-rows').querySelector('.color-row:last-child input[type=text]')?.focus();
});

function renderColorRows() {
  const box = $('color-rows');
  const key = JSON.stringify(state.colors);
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    box.replaceChildren(...state.colors.map((c, i) => {
      const valid = normalizeHex(c.hex);
      const picker = el('input', { type: 'color', value: valid || '#888888', 'aria-label': `Color ${i + 1} picker` });
      const text = el('input', { type: 'text', value: c.hex, placeholder: '#1F3D2B', 'aria-label': `Color ${i + 1} hex code`, 'aria-invalid': c.hex && !valid ? 'true' : null });
      // While typing, update state without rebuilding the row, so the cursor stays put.
      const quiet = () => { box.dataset.key = JSON.stringify(state.colors); render(); };
      picker.addEventListener('input', () => { state.colors[i].hex = picker.value.toUpperCase(); text.value = state.colors[i].hex; text.removeAttribute('aria-invalid'); quiet(); });
      text.addEventListener('input', () => {
        state.colors[i].hex = text.value.trim();
        const v = normalizeHex(text.value);
        if (v) { picker.value = v; text.removeAttribute('aria-invalid'); } else if (text.value.trim()) text.setAttribute('aria-invalid', 'true');
        quiet();
      });
      const role = el('select', { 'aria-label': `Color ${i + 1} role` },
        ROLES.map(([v, label]) => { const o = el('option', { value: v }, label); o.selected = c.role === v; return o; }));
      role.addEventListener('change', () => { state.colors[i].role = role.value; quiet(); });
      const remove = el('button', { type: 'button', class: 'link', 'aria-label': `Remove color ${i + 1}` }, 'Remove');
      remove.addEventListener('click', () => { state.colors.splice(i, 1); render(); $('add-color').focus(); });
      return el('div', { class: 'color-row' }, picker, text, role, remove);
    }));
  }

  const roles = state.colors.map((c) => c.role).filter((r) => r !== 'any');
  const dupes = roles.filter((r, i) => roles.indexOf(r) !== i);
  const invalid = state.colors.filter((c) => c.hex && !normalizeHex(c.hex)).length;
  const msgs = [];
  if (invalid) msgs.push('Use a 6-digit hex code like #1F3D2B.');
  if (dupes.length) msgs.push(`Only one color can be the ${ROLES.find(([v]) => v === dupes[0])[1].toLowerCase()}.`);
  if (msgs.length) $('color-msg').textContent = msgs.join(' ');
  else if (!/already|up to/.test($('color-msg').textContent)) $('color-msg').textContent = '';
}

// Proposed colors found in images, each with an Add button so the person confirms it.
function renderFound(boxId, colors, source) {
  const box = $(boxId);
  if (!colors.length) { box.replaceChildren(); return; }
  const added = new Set(state.colors.map((c) => normalizeHex(c.hex)));
  box.replaceChildren(
    el('p', { class: 'found-title' }, `Colors found in ${source}. Add the ones that are really your brand colors.`),
    el('p', { class: 'hint' }, 'Counted from the image’s pixels in your browser. White and transparent areas are skipped.'),
    el('div', { class: 'found' }, colors.map((c) => added.has(c.hex)
      ? el('span', { class: 'chip is-added' }, el('span', { class: 'chip-dot', style: `background:${c.hex}` }), `${c.hex} added`)
      : el('button', { type: 'button', class: 'chip', onclick: () => addColor(c.hex) },
        el('span', { class: 'chip-dot', style: `background:${c.hex}` }), `Add ${c.hex}`, el('span', { class: 'chip-share' }, `${c.share}%`))))
  );
}

// ---------- logo ----------
$('logo-file').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  $('logo-msg').textContent = '';
  if (!/^image\/(png|jpeg|svg\+xml|webp)$/.test(file.type)) { $('logo-msg').textContent = 'Choose a PNG, JPG, SVG or WebP file.'; return; }
  if (file.size > 5 * 1024 * 1024) { $('logo-msg').textContent = 'That file is over 5 MB. Choose a smaller version of your logo.'; return; }
  try {
    logo = { dataUrl: await readAsDataUrl(file), name: file.name };
    logoColors = [];
    if (!saveLogo()) $('logo-msg').textContent = 'Your logo is shown, but it’s too large to remember after you close this page.';
    render(); // show the logo right away; colors follow when ready
    logoColors = await extractColors(logo.dataUrl).catch(() => {
      $('logo-msg').textContent = 'We couldn’t read colors from this file. You can add your colors by hand.';
      return [];
    });
  } catch (err) {
    $('logo-msg').textContent = err.message;
  }
  e.target.value = '';
  render();
});

function renderLogo() {
  const box = $('logo-preview');
  if (!logo) { box.replaceChildren(); return; }
  box.replaceChildren(
    el('div', { class: 'logo-plate' }, el('img', { src: logo.dataUrl, alt: 'Your logo, as uploaded' })),
    el('div', {}, el('p', { class: 'logo-name' }, logo.name), el('button', { type: 'button', class: 'link', onclick: () => { logo = null; logoColors = []; saveLogo(); render(); } }, 'Remove logo'))
  );
}

// ---------- previous posts ----------
$('post-files').addEventListener('change', async (e) => {
  const files = [...(e.target.files || [])].slice(0, 4 - posts.length);
  for (const file of files) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 10 * 1024 * 1024) continue;
    try {
      const full = await readAsDataUrl(file);
      posts.push({ name: file.name, thumb: await thumbnail(full), colors: await extractColors(full).catch(() => []) });
    } catch { /* skip unreadable file */ }
  }
  e.target.value = '';
  resetScoutFindings();
  render();
});
let screenshotListVersion = 0;
let scoutAttempted = false;
function resetScoutFindings() {
  screenshotListVersion += 1;
  $('scout-findings').replaceChildren();
  $('scout-status').textContent = '';
}

function scoutFindingRow({ source, observation, kind, asset }, status) {
  const label = kind ? `${kind} · ${source}` : source;
  const field = el('textarea', { rows: '2', maxlength: '600', 'aria-label': label });
  field.value = observation;
  const row = el('div', {}, el('p', {}, label), field);
  let role;
  if (kind === 'Logo candidate') {
    if (asset) row.append(el('a', { href: asset, target: '_blank', rel: 'noopener noreferrer' }, 'View original graphic'));
    role = el('select', { 'aria-label': 'Logo variation' }, ...[
      '', 'Main logo', 'Wordmark', 'Submark', 'Icon',
    ].map((name) => el('option', { value: name }, name || 'Choose logo variation')));
    row.append(role);
  }
  row.append(el('button', { type: 'button', class: 'link', onclick: () => {
    if (!field.value.trim()) return;
    if (role && !role.value) { status.textContent = 'Choose the logo variation before keeping it.'; return; }
    const note = `${role?.value ? role.value + ' · ' : ''}${label}: ${field.value.trim()}`;
    const notes = [state.brandNotes, note].filter(Boolean).join('\n');
    if (notes.length > 2000) { status.textContent = 'Your brand notes are full. Shorten them before adding this observation.'; return; }
    if (state.intake === 'quick') {
      if (!hasPieces(state)) state.startingPoint = 'some';
      if (kind === 'Page title' && !state.orgName.trim()) state.orgName = field.value.trim();
      if ((kind === 'About text' || kind === 'Page description') && !state.mission.trim()) state.mission = field.value.trim();
      restoreInputs();
    }
    state.brandNotes = notes;
    form.querySelectorAll('[data-bind="brandNotes"]').forEach((input) => { input.value = notes; });
    row.remove();
    render();
  } }, 'Keep'), el('button', { type: 'button', class: 'link', onclick: () => row.remove() }, 'Not ours'));
  return row;
}

function isInstagramLink(value) {
  try { return /(^|\.)instagram\.com\.?$/i.test(new URL(value).hostname); }
  catch { return false; }
}
$('scout-url').addEventListener('input', () => {
  const instagram = isInstagramLink($('scout-url').value);
  $('scout-ownership').hidden = instagram;
  $('scout-owns-site').checked = false;
  $('source-scout-status').textContent = instagram ? 'For Instagram, upload a screenshot of your grid or posts below.' : '';
});

const hosting = document.documentElement.dataset.hosting;
const savedSheet = new URLSearchParams(location.search).get('sheet');
const publishedGallery = hosting === 'pages' || hosting === 'live' || savedSheet !== null;
const board = personalBoard(el);
const visualComparison = createComparisonView($('visual-comparison'), el);
let activeWebsiteScan = null;
let revealWebsiteEvidence = null;
const websiteEvidence = new Map();
let referenceOrigin = 'brief';
const researchExamples = $('research-examples');
async function loadGallery() {
  const response = await fetch('gallery/catalog.json');
  if (!response.ok) throw new Error('Gallery unavailable');
  const catalog = await response.json();
  const link = ({slug, name}) => el('a', {href:'?sheet=' + encodeURIComponent(slug),
    'aria-current':slug === savedSheet ? 'page' : null}, name);
  const tiles = catalog.map(({slug, name, palette}) => {
    const colors = (palette || []).filter(hex => /^#[a-f0-9]{6}$/i.test(hex));
    return el('a', {class:'library-sheet', href:'?sheet=' + encodeURIComponent(slug), 'aria-label':name},
      el('div', {class:'library-preview', style:'--tint:' + (colors[0] || '#888888')},
        el('img', {src:'gallery/previews/' + encodeURIComponent(slug) + '.jpg', alt:'', width:640, height:436, loading:'lazy'}),
        colors.length > 0 && el('span', {class:'library-colors', 'aria-hidden':'true'}, ...colors.map(color =>
          el('span', {class:'library-chip', style:'--swatch:' + color}, el('i'), el('code', {}, color))))),
      el('div', {class:'library-meta'}, el('strong', {}, name)));
  });
  const toggle = $('gallery-toggle');
  function showSheets(all) {
    tiles.forEach((tile, index) => { tile.hidden = !all && index >= 3; });
    toggle.setAttribute('aria-expanded', String(all));
    toggle.textContent = all ? 'Show fewer' : 'View all ' + tiles.length;
  }
  showSheets(false);
  researchExamples.replaceChildren(...tiles);
  toggle.hidden = tiles.length <= 3;
  toggle.onclick = () => showSheets(toggle.getAttribute('aria-expanded') !== 'true');
  if (savedSheet === null) return;
  const entry = catalog.find(item => item.slug === savedSheet);
  if (!entry) {
    $('research-status').textContent = 'Choose an available saved sheet below.';
    return;
  }
  $('opening-title').textContent = entry.name;
  document.title = entry.name + ' · DesignKit';
  const preview = $('opening-image');
  preview.onload = () => { preview.hidden = false; };
  preview.src = 'gallery/previews/' + encodeURIComponent(entry.slug) + '.jpg';
  $('opening-palette').replaceChildren(...(entry.palette || []).filter(color => /^#[a-f0-9]{6}$/i.test(color))
    .map(color => el('i', {style:'background-color:' + color})));
  if (entry.showcase) {
    const nav = $('showcase-sheets');
    nav.replaceChildren(...catalog.filter(item => item.showcase).map(link));
    nav.hidden = false;
  }
  await openWebsiteScan('gallery/' + entry.slug + '.json', null, true);
}
if (publishedGallery) {
  $('research-form').hidden = savedSheet !== null;
  if (savedSheet !== null) $('research-status').textContent = 'Opening saved sheet…';
  document.querySelector('.workspace-nav').hidden = true;
  $('reference-back').textContent = 'All sheets';
} else {
  $('other-sites').hidden = false;
  PUBLIC_WEBSITE_EXAMPLES.forEach(([name], index) => {
    $('other-sites').querySelector('div').append(el('button', {type:'button', onclick: () =>
      openWebsiteScan('/api/scout/references/' + index, null, true)}, name === 'Apple' ? 'Apple · screenshots' : name));
  });
}
function showLoadError(status, message) {
  status.replaceChildren(message + ' ', el('button', {type:'button', class:'link', onclick:() => location.reload()}, 'Try again'));
}
loadGallery().catch(() => {
  showLoadError($(savedSheet === null ? 'gallery-status' : 'research-status'), 'The sheet library could not load.');
}).finally(() => {
  delete document.documentElement.dataset.openingSheet;
});
$('research-form').addEventListener('submit', event => {
  event.preventDefault();
  const url = $('research-url').value.trim();
  const field = $('research-url');
  if (url && !/^[a-z][a-z0-9+.-]*:/i.test(url)) field.value = 'https://' + url;
  if (!field.reportValidity()) return;
  const website = field.value.trim();
  if (hosting === 'pages') {
    location.assign('https://designkit-sable.vercel.app/#' + new URLSearchParams({scan:website}));
    return;
  }
  const request = {url:website};
  if (hosting === 'live' && $('review-scan').checked) request.review = true;
  openWebsiteScan('/api/scout/research', request, true);
});
const viewportSelect = $('reference-viewport');
const exampleSelect = $('website-example');
exampleSelect.replaceChildren(...PUBLIC_WEBSITE_EXAMPLES.map(([title, url], index) =>
  el('option', { value: index }, `${title} · ${new URL(url).hostname}`)));

$('scan-website-example').addEventListener('click', () =>
  openWebsiteScan('/api/scout/references/' + exampleSelect.value));

function paintEvidence(page, panel, evidence) {
  panel.hidden = false;
  const heading = el('h2', { tabindex: '-1' }, evidence.label);
  const caption = el('p', {}, evidence.value);
  const source = el('p', { class: 'hint' },
    `${page.label} · ${page.device || 'Desktop'}${page.viewport ? ' · ' + page.viewport.width + ' px' : ''}`);
  panel.replaceChildren(heading, caption, source);
  if (page.screenshot && page.size && evidence.box) {
    const [pageWidth, pageHeight] = page.size;
    const [x, y, width, height] = evidence.box;
    panel.append(el('p', { class: 'hint' }, `Measured position: x ${x}, y ${y} · ${width} × ${height} px`));
    if (x + width <= 0 || x >= pageWidth) {
      panel.append(el('p', { class: 'hint' }, 'The measured element is outside the horizontal capture.'));
      heading.focus();
      return;
    }
    if (pageWidth > 0 && pageHeight > 0 && width > 0 && height > 0) {
      const marker = el('span', { class: 'reference-marker', 'aria-hidden': 'true',
        style: `left:${100 * x / pageWidth}%;top:${100 * y / pageHeight}%;width:${100 * width / pageWidth}%;height:${100 * height / pageHeight}%` });
      const image = el('img', { src: page.screenshot, alt: 'Website capture with the measured area outlined' });
      const frame = el('div', { class: 'reference-evidence-capture', tabindex: '0', 'aria-label': 'Evidence screenshot' },
        el('div', { class: 'reference-evidence-image' }, image, marker));
      image.addEventListener('load', () => { frame.scrollTop = Math.max(0, image.clientHeight * y / pageHeight - 30); });
      panel.append(frame);
    }
  }
  heading.focus();
}

for (const [id, device] of [['local-shot', 'Desktop'], ['mobile-shot', 'Mobile']]) {
  const shotInput = $(id);
  let shotVersion = 0;
  shotInput.addEventListener('change', async () => {
    const file = shotInput.files[0], version = ++shotVersion;
    const output = $(id + '-result');
    output.replaceChildren();
    const tile = shotInput.closest('.upload-tile');
    tile.querySelector('.upload-action span').textContent = file ? 'Replace screenshot' : 'Add screenshot';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) {
      output.textContent = 'Choose a PNG, JPEG or WebP under 12 MB.';
      return;
    }
    output.textContent = 'Sampling colors…';
    try {
      const src = await readAsDataUrl(file);
      const palette = await extractColors(src, 6, { includeWhite: true });
      if (version !== shotVersion) return;
      output.replaceChildren(el('img', { class: 'local-shot-preview', src, alt: device + ' screenshot provided by you' }),
        el('p', {class:'hint'}, file.name + ' · Provided by you'),
        el('div', { class: 'overview-palette' }, ...palette.map(c =>
          el('div', {class:'overview-swatch'}, el('i', {style:'background-color:'+c.hex}), el('span', {}, c.hex)))),
        el('p', {class:'hint'}, palette.length ? 'Approximate colors. Fonts and CSS require a website scan.' : 'No opaque colors found.'));
    } catch {
      if (version === shotVersion) output.textContent = 'This image could not be opened. Try a PNG or JPEG.';
    }
  });
}

function markBackdrop(color) {
  return /^rgb\(\d+, \d+, \d+\)$/.test(color) ? 'background-color:' + color : null;
}

function assetName(page) {
  return [new URL(page.source).hostname, page.label, page.device || 'Desktop'].join('-').toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
}

function imageDownload(src, name, label) {
  const mime = /^data:image\/(png|jpeg|svg\+xml|webp|gif|x-icon|vnd\.microsoft\.icon);base64,/i.exec(src || '')?.[1];
  if (!mime) return null;
  const ext = { jpeg: 'jpg', 'svg+xml': 'svg', 'x-icon': 'ico', 'vnd.microsoft.icon': 'ico' }[mime] || mime;
  return el('a', { href: src, download: name + '.' + ext }, label || 'Download ' + ext.toUpperCase());
}

function markLabel(logo) {
  if (/icon/i.test(logo.label)) return 'Site icon';
  if (logo.label === 'Social preview image') return 'Social preview';
  return logo.asset ? 'Logo candidate' : 'Page mark';
}

function sheetPalette(page, example, showEvidence) {
  const {colors} = page.reference;
  const tokens = designTokens(page, example);
  const swatches = colors.map(color => {
    const proof = color.evidence?.[0];
    const ink = /^#[0-9a-f]{6}$/i.test(color.hex) ? color.hex : 'transparent';
    const use = color.uses?.[0] || proof?.label || '';
    const swatch = el(proof ? 'button' : 'div', {class:'sheet-swatch',
      ...(proof ? {type:'button', 'aria-label':color.hex + ' · ' + use, onclick:() => showEvidence(proof.id)} : {})},
      el('i', {'aria-hidden':'true', style:'background:' + ink}), el('span', {}, color.hex), el('small', {}, use));
    return el('div', {class:'swatch-with-save'}, swatch,
      !example && ink !== 'transparent' ? board.saveButton(page, {kind:'Color', key:ink.toUpperCase(), title:ink, detail:color.uses?.join(' · ') || use}) : null);
  });
  return el('section', {class:'sheet-palette'},
    el('div', {class:'section-head'}, el('h2', {}, 'Color palette'),
      tokens && el('a', {class:'token-download', href:'data:text/css;charset=utf-8,' + encodeURIComponent(tokens),
        download:assetName(page) + '.css'}, 'Download CSS')),
    swatches.length ? el('div', {class:'swatch-strip'}, ...swatches.slice(0,4)) : el('p', {class:'hint'}, 'No opaque colors were measured.'),
    swatches.length > 4 ? el('div', {class:'swatch-list'}, ...swatches.slice(4)) : null);
}

function sheetMark(logo, page, index, featured, example) {
  const label = markLabel(logo);
  return el('figure', {class:featured ? 'sheet-mark featured-mark' : 'sheet-mark'},
    el('div', {class:'mark-stage'}, el('div', {class:'mark-mount', style:markBackdrop(logo.backdrop)},
      el('img', {src:logo.image, alt:logo.label || label}))),
    el('figcaption', {}, el('span', {}, label),
      el('div', {}, !example ? board.saveButton(page, {kind:'Logo', key:[logo.asset || '',logo.label,index], title:logo.label || label,
          detail:label, image:logo.image, backdrop:markBackdrop(logo.backdrop)}) : null,
        imageDownload(logo.image, assetName(page) + '-mark-' + (index + 1)),
        logo.asset && !example ? el('a', {href:logo.asset, target:'_blank', rel:'noopener noreferrer'}, 'Source') : null)));
}

function sheetType(page, siblings, showEvidence, example, inspectHeading) {
  const groups = new Map();
  for (const font of page.reference.fonts) {
    const rendered = renderedFontNames(font);
    const names = rendered.length ? rendered : declaredFontNames(font);
    const source = rendered.length ? 'Rendered' : names.length ? 'CSS stack' : 'Unverified';
    const key = JSON.stringify([source, names]);
    if (!groups.has(key)) groups.set(key, {source, names, fonts:[]});
    groups.get(key).fonts.push(font);
  }
  const cards = [...groups.values()].sort((a,b) => Number(b.source === 'Rendered') - Number(a.source === 'Rendered')).map(group => {
    const isStack = group.source === 'CSS stack';
    const title = (isStack ? group.names[0] : group.names.join(', ')) || 'Name unavailable';
    const sample = group.fonts.find(font => font.specimen);
    const rows = group.fonts.map(font => {
      const proof = font.evidence;
      const metrics = proof?.value.split(' · ').slice(1).join(' · ');
      const name = [font.role, metrics].filter(Boolean).join(' · ');
      const actions = !example && typeActions(page, font, {
        kind:'Font', key:[group.source,group.names,font.role,proof?.value], title,
        detail:[group.source,name,proof?.sampleText].filter(Boolean).join(' · '),
      }, el, board);
      const inspect = actions ? actions.open : () => showEvidence(proof.id);
      return el('li', {}, proof ? el('button', {class:'type-evidence', type:'button', 'data-role':font.role,
        'aria-label':'Inspect ' + name, 'aria-haspopup':actions ? 'dialog' : null, onclick:inspect}, name) : name,
        actions ? actions.save() : null,
        imageDownload(font.specimen, assetName(page) + '-' + font.role.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-specimen', 'Specimen PNG'));
    });
    return el('div', {class:'sheet-face'},
      el('div', {class:'face-head'}, el('div', {}, el('small', {}, isStack ? 'Declared in CSS' : group.source), el('h3', {}, title)),
        sample && el('img', {src:sample.specimen, alt:sample.role + ' type specimen'})),
      isStack && group.names.length > 1 ? el('details', {class:'stack-names'}, el('summary',{},'Font stack'), group.names.join(', ')) : null,
      el('ul', {}, ...rows));
  });
  const headingSizes = siblings.flatMap(p => {
    const proof = p.reference.fonts.find(f => f.role === 'Heading')?.evidence;
    const size = proof?.value?.match(/·\s*([\d.]+)px/)?.[1];
    if (!size) return [];
    return [el('button', {type:'button', class:'type-evidence', onclick:() => inspectHeading(p)},
      (p.device || 'Desktop') + ' ' + Number(Number(size).toFixed(1)) + ' px')];
  });
  return el('section', {class:'type-section'}, el('h2', {}, 'Typography'),
    cards.length ? el('div', {class:'type-grid'}, ...cards) : el('p', {class:'hint'}, 'No fonts were observed.'),
    headingSizes.length > 1 ? el('div', {class:'heading-sizes'}, el('span', {}, 'Heading size'), ...headingSizes) : null);
}

function sheetCaptures(siblings, selected, choose, warnings) {
  const captures = siblings.filter(p => p.preview || p.screenshot).map(p => {
    const device = p.device || 'Desktop';
    const dimensions = p.viewport ? p.viewport.width + ' × ' + p.viewport.height : '';
    const viewWarnings = warnings.filter(w => w.startsWith(p.label + ' · ' + device + ':'));
    const missingImages = viewWarnings.some(w => w.includes('some visible images did not load'));
    const missingPoster = viewWarnings.some(w => w.includes('the video poster did not load'));
    const missingAnimation = viewWarnings.some(w => w.includes('animated artwork'));
    return el('figure', {class:'site-capture', 'data-device':device},
      el('div', {class:'capture-caption'}, el('h3', {}, device), el('small', {}, dimensions),
        imageDownload(p.screenshot || p.preview, assetName(p) + '-screenshot', p.screenshot ? 'Download screenshot' : 'Download viewport')),
      missingImages && el('p', {class:'hint'}, 'Some images from the original page did not load.'),
      p.captureSource?.kind === 'homepage-video-still' && el('p', {class:'hint'}, 'Still from the homepage video.'),
      p.captureSource?.kind === 'matched-publisher-poster' && el('p', {class:'hint'}, 'Live page with a saved copy of its video still.'),
      missingPoster && el('p', {class:'hint'}, 'The original video preview could not load.'),
      missingAnimation && el('p', {class:'hint'}, 'Animated artwork may be missing from this screenshot.'),
      el('button', {type:'button', class:'capture-choice', 'aria-label':device + ' capture',
        'aria-pressed':String(p === selected), onclick:() => choose(p)},
        el('img', {src:p.preview || p.screenshot, alt:device + ' capture of ' + new URL(p.source).hostname})));
  });
  return el('section', {class:'sheet-captures'}, el('h2', {}, 'Screenshots'),
    captures.length ? el('div', {class:'capture-pair'}, ...captures) : el('p', {class:'hint'}, 'No screenshot was available.'));
}

function renderWebsiteReference(pages, { example, warnings = [], unavailableViews = [], canCompare = false, scanId, date } = {}) {
  pages = pages.filter(page => page.reference);
  const home = ['Desktop', 'Mobile'].map(device => pages.find(page => page.label === 'Home' && page.device === device));
  const available = Boolean(scanId && canCompare && home.every(page => page?.preview && page.viewport));
  visualComparison.reset(scanId, available ? home.map(page => ({ ...page, preview: page.comparisonPreview || page.preview })) : null, example);
  websiteEvidence.clear();
  const tabs = [];
  const evidenceButton = (item, callback, label) => item && el('button', {
    type: 'button', class: 'link reference-evidence-link', onclick: () => callback(item.id),
  }, label || item.label);
  const renderImage = (src, alt, className) => src ? el('img', { src, alt, class: className }) : null;
  const figureSection = (label, children, empty) => el('section', { class: 'reference-section' },
    el('h2', {}, label), children.length ? el('div', { class: 'reference-items' }, children) : el('p', { class: 'hint' }, empty));
  const sheets = pages.map((page, index) => {
    const { reference, source, label, screenshot, preview } = page;
    const evidencePanel = el('section', { class: 'reference-section reference-selected-evidence', hidden: '' });
    const clickEvidence = id => revealWebsiteEvidence?.(id);
    const siblings = pages.filter(p => p.source === source && p.label === label);
    const marks = reference.logos.map((logo, i) => ({logo, i})).filter(item => item.logo.image);
    const primary = marks.find(({logo}) => !/icon/i.test(logo.label) && logo.label !== 'Social preview image') || marks[0];
    const otherMarks = marks.filter(item => item !== primary);
    const colorUses = reference.colors.flatMap(color => (color.evidence || []).map(item =>
      evidenceButton(item, clickEvidence, color.hex + ' · ' + item.label)));
    const layout = (reference.layout || []).map(item => el('figure', {},
      el('figcaption', {}, evidenceButton(item, clickEvidence, item.label), el('small', {}, item.value))));
    const evidence = [
      ...reference.colors.flatMap(color => color.evidence || []),
      ...reference.fonts.map(font => font.evidence).filter(Boolean),
      ...(reference.layout || []),
      ...(reference.controls || []),
    ];
    for (const item of evidence) websiteEvidence.set(item.id, { index, item, page, panel: evidencePanel });
    tabs.push(el('option', { value: index }, `${label} · ${page.device || 'Desktop'}${page.viewport ? ' · ' + page.viewport.width + ' px' : ''}`));
    return el('article', { class: 'website-sheet', hidden: index > 0 ? '' : null },
      ...unavailableViews.filter(view => view.label === label).map(view =>
        el('p', {class:'capture-message'}, view.device + ' view unavailable — ' + view.reason + '.')),
      el('div', {class:'identity-spread'},
        el('section', {class:'sheet-identity'}, el('h2', {}, 'Logo'),
          primary ? sheetMark(primary.logo, page, primary.i, true, example) : el('p', {class:'hint'}, 'No logo image was captured.')),
        sheetPalette(page, Boolean(example), clickEvidence)),
      sheetType(page, siblings, clickEvidence, example, target => {
        const index = pages.indexOf(target);
        selectViewport(index);
        sheets[index].querySelector('.type-evidence[data-role="Heading"]')?.click();
      }),
      otherMarks.length > 0 ? el('section', {class:'other-marks'}, el('h2', {}, 'Other marks and images'),
        el('div', {class:'marks-grid'}, ...otherMarks.map(({logo,i}) => sheetMark(logo,page,i,false,example)))) : null,
      sheetCaptures(siblings, page, picked => selectViewport(pages.indexOf(picked), true), warnings),
      available && label === 'Home' ? el('div', { class: 'compare-launch' },
        el('button', { class: 'compare-open', type: 'button', 'aria-haspopup': 'dialog', onclick: () => visualComparison.open() },
          'Compare desktop and mobile'),
        el('small', {}, 'Sends both screenshots to Hopscotch for review.')) : null,
      evidencePanel,
      warnings.length ? el('details', {class:'scan-notes'}, el('summary',{},'Capture notes'), ...warnings.map(w => el('p', {}, w))) : null,
      el('details', {class:'measurement-details'}, el('summary', {}, 'Layout and evidence'),
      colorUses.length > 0 ? el('section', {class:'reference-section'}, el('h2', {}, 'Color uses'), el('div',{class:'color-evidence-list'}, ...colorUses)) : null,
      figureSection('Layout', layout, 'No semantic sections were detected.'),
      reference.controls?.length ? el('details', { class: 'reference-section measured-controls' },
        el('summary', {}, 'Components'), ...reference.controls.map(item =>
          evidenceButton(item, clickEvidence, (item.text || item.kind) + ' · ' + item.value))) : null,
      el('section', { class: 'reference-section' },
        el('div', { class: 'reference-capture-head' }, el('h2', {}, 'Capture'),
          imageDownload(screenshot || preview, assetName(page) + '-screenshot', 'Download image')),
        (preview || screenshot) ? el('div', { class: 'reference-capture', tabindex: '0', 'aria-label': `Scrollable ${label.toLowerCase()} screenshot` },
          renderImage(screenshot || preview, `Screenshot of ${source}`)) : el('p', { class: 'hint' }, 'A screenshot was unavailable for this page.'))));
  });
  const exportPages = pages.filter(page => page.reference).map(({ source, label, device, viewport, preview, captureSource, reference }) =>
    ({ source, label, device, viewport, preview, captureSource, reference: {
      ...reference, fonts: reference.fonts.map(font => ({ ...font, rendered: renderedFontNames(font) })),
    } }));
  const exportButton = $('figma-download'), exportStatus = $('figma-status');
  const kit = { format: 'designkit/1', example: Boolean(example), pages: exportPages };
  exportButton.hidden = !exportPages.length;
  exportButton.disabled = false;
  exportStatus.textContent = '';
  for (const menu of document.querySelectorAll('#figma-menu, #figma-menu details')) menu.open = false;
  $('figma-menu').hidden = !exportPages.length;
  $('google-figma-example').hidden = !exportPages.some(p => !example && ['google.com','www.google.com'].includes(new URL(p.source).hostname));

  function downloadKit(blob, suffix) {
    const href = URL.createObjectURL(blob);
    const download = el('a', { href, download: new URL(exportPages[0].source).hostname + suffix });
    document.body.append(download);
    download.click();
    download.remove();
    setTimeout(() => URL.revokeObjectURL(href), 60000);
  }
  $('figma-data').onclick = () => downloadKit(new Blob([JSON.stringify(kit)], {type:'application/json'}), '.designkit.json');
  async function exportFigma() {
    exportButton.disabled = true;
    exportStatus.textContent = 'Preparing file…';
    try {
      const {createFigmaFile} = await import('./figma-writer.js');
      const {bytes, missing} = await createFigmaFile(kit);
      if (exportButton.onclick !== exportFigma) return;
      downloadKit(new Blob([bytes], {type:'application/octet-stream'}), '.fig');
      exportStatus.textContent = missing
        ? 'File ready. ' + missing + (missing === 1 ? ' image was' : ' images were') + ' unavailable. Drag the file into Figma Drafts.'
        : 'Drag the downloaded file into Figma Drafts.';
    } catch (error) {
      if (exportButton.onclick === exportFigma) exportStatus.textContent = 'The file could not be created. Try the download again.';
      console.error('Figma export failed', error);
    } finally {
      if (exportButton.onclick === exportFigma) exportButton.disabled = false;
    }
  }
  exportButton.onclick = exportFigma;
  $('website-reference').replaceChildren(...sheets);
  viewportSelect.replaceChildren(...tabs);
  const devices = $('sheet-devices');
  const simple = pages.length > 0 && pages.every(page => page.source === pages[0].source && page.label === pages[0].label)
    && new Set(pages.map(page => page.device || 'Desktop')).size === pages.length;
  viewportSelect.parentElement.hidden = simple || pages.length < 2;
  devices.replaceChildren(...(simple ? pages.map((page,i) => el('button', {type:'button', onclick:() => selectViewport(i)}, page.device || 'Desktop')) : []));
  const selectViewport = (index, focusCapture = false) => {
    const selected = pages[index];
    if (!selected) return;
    const hostname = new URL(selected.source).hostname;
    const pick = !example && detailPicker(selected, el, board);
    $('pick-detail').hidden = !pick;
    $('pick-detail').onclick = pick || null;
    $('sheet-kind').hidden = !example;
    $('sheet-kind').textContent = example ? 'Fictional brand sheet' : 'Brand sheet';
    $('sheet-title').textContent = selected.reference.title || hostname;
    const sourceItems = [];
    if (!example) sourceItems.push(el('a', {href:selected.source, target:'_blank', rel:'noopener noreferrer'}, hostname.replace(/^www\./, '')));
    if (!example && date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const day = new Date(date + 'T00:00:00Z');
      if (Number.isFinite(day.getTime())) sourceItems.push(el('time', {datetime:date},
        'Captured ' + day.toLocaleDateString('en-US', {month:'short', day:'numeric', year:'numeric', timeZone:'UTC'})));
    }
    $('sheet-source').replaceChildren(...sourceItems);
    viewportSelect.value = String(index);
    [...devices.children].forEach((button,i) => button.setAttribute('aria-pressed', String(index === i)));
    sheets.forEach((sheet, i) => { sheet.hidden = i !== index; });
    if (focusCapture) sheets[index]?.querySelector('.capture-choice[aria-pressed="true"]')?.focus();
  };
  selectViewport(0);
  if (location.hash === '#heading') {
    sheets[0]?.querySelector('.type-evidence[data-role="Heading"]')?.click();
  }
  if (['#pick','#cutout'].includes(location.hash) && !$('pick-detail').hidden) {
    $('pick-detail').click();
    history.replaceState(null,'',location.pathname+location.search);
  }
  viewportSelect.onchange = () => selectViewport(Number(viewportSelect.value));
  revealWebsiteEvidence = id => {
    const target = websiteEvidence.get(id);
    if (!target) return;
    selectViewport(target.index);
    paintEvidence(target.page, target.panel, target.item);
  };
  $('tab-website-sheet').hidden = sheets.length === 0;
  return sheets.length > 0;
}

$('reference-back').addEventListener('click', () => {
  if (savedSheet !== null) { location.assign(location.pathname); return; }
  setView(referenceOrigin);
  if (referenceOrigin === 'brief') goTo('sources');
});
$('reference-use').addEventListener('click', () => { setView('brief'); goTo('findings'); });

$('scout-website').addEventListener('click', () => {
  const url = $('scout-url');
  if (isInstagramLink(url.value)) {
    $('source-scout-status').textContent = 'For Instagram, upload a screenshot of your grid or posts below.';
    return;
  }
  if (!$('scout-owns-site').checked || !url.value || !url.checkValidity()) {
    $('source-scout-status').textContent = 'Enter a valid website URL and confirm it belongs to your organization.';
    return;
  }
  openWebsiteScan('/api/scout/website', { confirmed: true, url: url.value });
});

async function openWebsiteScan(endpoint, data, research = false) {
  const button = $('scout-website');
  const exampleButton = $('scan-website-example');
  if (button.disabled) return;
  const researchButtons = [$('research-submit'), ...$('other-sites').querySelectorAll('button')];
  researchButtons.forEach(control => { control.disabled = true; });
  const status = research ? $('research-status') : $('site-scout-status');
  const progress = research && savedSheet === null ? $('scan-progress') : null;
  if (progress) {
    progress.removeAttribute('aria-valuenow');
    progress.removeAttribute('aria-valuetext');
    progress.hidden = false;
  }
  button.disabled = true;
  exampleButton.disabled = true;
  if (!research) {
    $('site-scout-findings').replaceChildren();
    $('site-scout-pages').replaceChildren();
    scoutAttempted = true;
    goTo('findings');
  }
  status.textContent = savedSheet !== null ? 'Opening saved sheet…' : 'Measuring desktop and mobile…';
  try {
    const response = await fetch(endpoint, data ? {
      method: 'POST', headers: { 'Content-Type':'application/json', ...(data.review ? {Accept:'application/x-ndjson'} : {}) }, body: JSON.stringify(data),
    } : undefined);
    const body = await readScan(response, agents => {
      const message = reviewProgress(agents);
      if (progress) {
        progress.setAttribute('aria-valuenow', String(scanMilestone(agents)));
        progress.setAttribute('aria-valuetext', message);
      }
      if (status.textContent !== message) status.textContent = message;
    });
    if (!response.ok) throw Object.assign(new Error(body.error?.message || 'The website could not be inspected.'), {code:body.error?.code});
    status.textContent = research || body.example || body.publicReference ? 'Reference sheet ready.' : [body.findings.length ? 'Review and keep the website findings you want to use.' :
      'No website branding was found.', ...body.warnings].join(' ');
    if (!research) {
      $('site-scout-pages').replaceChildren(...body.pages.filter((page) => page.screenshot).map((page) =>
        el('a', { href: page.screenshot, download: `clubkit-${page.label.toLowerCase()}.jpg` }, `Download ${page.label} screenshot`)));
      $('site-scout-findings').replaceChildren(...(body.example || body.publicReference ? [] : body.findings).map((finding) =>
        scoutFindingRow({ ...finding, source: `Found on ${finding.source}` }, status)));
    }
    referenceOrigin = research ? 'research' : 'brief';
    activeWebsiteScan = body.scanId || null;
    $('ask-website').hidden = !activeWebsiteScan;
    $('ask-website').setAttribute('aria-expanded', 'false');
    $('sheet-question-form').reset();
    $('sheet-question-form').hidden = true;
    $('sheet-question-submit').disabled = false;
    $('analyze-website').hidden = !activeWebsiteScan;
    $('analyze-website').disabled = false;
    $('reference-use').hidden = Boolean(publishedGallery || body.example || body.publicReference);
    const showNotes = publishedGallery && Boolean(body.analysis || data?.review);
    $('show-design-notes').hidden = !showNotes;
    setReviewOpen(showNotes && (savedSheet === null || location.hash === '#notes'));
    $('website-run').hidden = true;
    $('review-messages').replaceChildren();
    $('reference-claims').replaceChildren();
    $('earlier-review').hidden = true;
    $('earlier-review').open = false;
    renderWithheld();
    const available = renderWebsiteReference(body.pages, body);
    if (publishedGallery && body.analysis) {
      const {decisions, agents, notes} = body.analysis;
      $('reference-analysis-status').textContent = Array.isArray(decisions) ?
        reviewSummary(decisions, savedSheet !== null) : 'Saved notes';
      renderAgentRun(agents, decisions, notes);
      const earlier = savedSheet !== null && body.earlierReview;
      if (earlier) {
        const detail = $('earlier-review');
        detail.replaceChildren(el('summary', {}, 'Earlier review · ' + earlier.rejected.length + ' rejected'),
          ...earlier.rejected.map(item => el('p', {}, el('strong', {}, 'Rejected · ' + item.title), ' — ', item.explanation)),
          el('a', {href:earlier.image, target:'_blank', rel:'noopener'}, 'View the earlier review'));
        detail.hidden = false;
      }
      $('reference-claims').replaceChildren(...claimCards(body.analysis.claims));
    } else if (showNotes) {
      $('reference-analysis-status').textContent='AI notes are unavailable for this scan.';
    }
    if (research && !available) status.textContent = 'No design evidence was available for this website.';
    const atSource = research ? !$('view-research').hidden :
      state.intake === 'quick' && state.step === 'findings' && !$('view-brief').hidden;
    if (available && progress) {
      progress.setAttribute('aria-valuenow', '4');
      progress.setAttribute('aria-valuetext', 'Sheet ready');
    }
    if (available && atSource) {
      const showSheet = () => {
        delete document.documentElement.dataset.openingSheet;
        setView('reference');
        if (research) status.textContent = '';
      };
      if (savedSheet !== null && document.startViewTransition && !document.activeViewTransition &&
          !document.hidden && !document.querySelector('dialog[open]') && matchMedia('(prefers-reduced-motion:no-preference)').matches) {
        await document.startViewTransition(showSheet).updateCallbackDone;
      } else showSheet();
    }
  } catch (error) {
    if (research && savedSheet !== null) showLoadError(status, 'This saved sheet could not be opened.');
    else status.textContent = (error.message || 'The website could not be inspected.') + (research ? '' : ' Continue to enter the basics, or go back to upload screenshots.');
    if (research && savedSheet === null) {
      $('local-shot-option').open = true;
      if (error.code === 'SPOTIFY_SCREENSHOTS') {
        status.append(' ', el('a', {href:'https://developer.spotify.com/documentation/design', target:'_blank',
          rel:'noopener noreferrer'}, 'Spotify’s official design guidelines'));
      }
    }
  } finally {
    if (progress) progress.hidden = true;
    button.disabled = false;
    exampleButton.disabled = false;
    researchButtons.forEach(control => { control.disabled = false; });
  }
}

$('ask-website').addEventListener('click', () => {
  const form = $('sheet-question-form');
  form.hidden = !form.hidden;
  $('ask-website').setAttribute('aria-expanded', String(!form.hidden));
  if (!form.hidden) $('sheet-question-input').focus();
});
for (const suggestion of document.querySelectorAll('.question-suggestions button')) {
  suggestion.addEventListener('click', () => {
    $('sheet-question-input').value = suggestion.textContent;
    $('sheet-question-input').focus();
  });
}
$('sheet-question-form').addEventListener('submit', event => {
  event.preventDefault();
  const question = $('sheet-question-input').value.trim();
  if (question) runWebsiteAnalysis(question);
});
function setReviewOpen(open) {
  $('reference-analysis').hidden = !open;
  $('show-design-notes').setAttribute('aria-expanded',String(open));
}
$('show-design-notes').addEventListener('click', () => setReviewOpen($('reference-analysis').hidden));
$('analyze-website').addEventListener('click', () => runWebsiteAnalysis());

function renderWithheld(decisions = []) {
  const list = $('website-withheld');
  const withheld = decisions.filter(item => ['rejected', 'unreviewed'].includes(item.verdict));
  list.hidden = withheld.length === 0;
  list.replaceChildren(...withheld.map(item =>
    el('li', {}, `${item.verdict === 'rejected' ? 'Rejected' : 'Unreviewed'} · ${item.title}`)));
}

function renderAgentRun(agents, decisions, notes = [], usage = '') {
  const rows = (agents || []).map(step => el('li', {}, stepDescription(step, decisions),
    Number.isFinite(step.ms) ? el('small',{}, (step.ms / 1000).toFixed(1)+' s') : null));
  $('reference-timeline').replaceChildren(...rows);
  $('reference-timeline').hidden = !rows.length;
  $('review-messages').replaceChildren(...notes.map(note => el('p',{class:'hint'},note)));
  $('website-usage').textContent = usage;
  renderWithheld(decisions);
  $('website-run').hidden = !(rows.length || notes.length || usage || !$('website-withheld').hidden);
  $('website-run').open = false;
}

function claimCards(claims) {
  const groups = new Map();
  for (const claim of claims) {
    const agent = agentRoles[claim.agent] || claim.agent || 'Observations';
    if (!groups.has(agent)) groups.set(agent,[]);
    const targets = claim.evidenceIds.map(id => websiteEvidence.get(id)).filter(Boolean);
    const citations = targets.map(({page,item}) => {
      const view = [page.label === 'Home' ? '' : page.label, page.device].filter(Boolean).join(' · ');
      const full = [view,item.label].filter(Boolean).join(' · ');
      const unique = targets.filter(t=>t.page===page).length===1;
      return el('button',{type:'button',class:'link',title:full,'aria-label':'Show evidence: '+full,
        onclick:()=>revealWebsiteEvidence?.(item.id)}, unique && view ? view : full);
    });
    groups.get(agent).push(el('article',{class:'reference-claim'},el('h4',{},claim.title),
      el('p',{},claim.explanation),citations.length ? el('div',{class:'note-sources'},el('small',{},'Evidence'),...citations) : null));
  }
  return [...groups].map(([agent,rows]) => el('section',{class:'agent-findings'},el('h3',{},agent),...rows));
}

async function runWebsiteAnalysis(question = '') {
  const scanId = activeWebsiteScan;
  const button = $('analyze-website');
  const status = $('reference-analysis-status');
  const timeline = $('reference-timeline');
  const claims = $('reference-claims');
  if (button.disabled || !scanId) return;
  button.disabled = true;
  $('sheet-question-submit').disabled = true;
  $('website-usage').textContent = '';
  renderWithheld();
  $('website-run').hidden = false;
  $('website-run').open = true;
  $('review-messages').replaceChildren();
  setReviewOpen(true);
  claims.replaceChildren();
  renderPipeline([], timeline);
  status.textContent = 'Reading the measured evidence…';
  status.focus();
  try {
    const start = await fetch('/api/scout/analysis', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(question ? { scanId, question } : { scanId }),
    });
    const queued = await start.json();
    if (!start.ok) throw new Error(queued.error?.message || 'Could not start the analysis.');
    const deadline = Date.now() + 180_000;
    while (activeWebsiteScan === scanId && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      if (activeWebsiteScan !== scanId) return;
      const response = await fetch('/api/jobs/' + encodeURIComponent(queued.jobId));
      if (!response.ok) throw new Error('The analysis status is unavailable.');
      const job = await response.json();
      if (activeWebsiteScan !== scanId) return;
      if (!job.done) {
        renderPipeline(job.timeline, timeline);
        if (!question && job.timeline?.length) status.textContent = reviewProgress(job.timeline);
        continue;
      }
      if (job.error) throw new Error(job.error.message);
      status.textContent = question ? 'Your question: ' + question :
        reviewSummary(job.result.decisions || [], false);
      $('website-run').open = false;
      if (question) {
        const form = $('sheet-question-form');
        const focusResult = form.contains(document.activeElement);
        form.hidden = true;
        $('ask-website').setAttribute('aria-expanded', 'false');
        if (focusResult) status.focus();
      }
      const usage = job.result.usage;
      let usageText = '';
      if (usage) {
        const parts = [queued.reused ? 'Reused run' : 'Hopscotch', usage.calls + (usage.calls === 1 ? ' call' : ' calls'),
          (usage.ms / 1000).toFixed(1) + ' s'];
        if (usage.inputTokens !== null && usage.outputTokens !== null) parts.push(usage.inputTokens + ' tokens in', usage.outputTokens + ' out');
        usageText = parts.join(' · ');
      }
      renderAgentRun(job.timeline, job.result.decisions, job.result.notes, usageText);
      if (question && !job.result.claims.length) status.textContent = 'No supported answer for this question.';
      claims.replaceChildren(...claimCards(job.result.claims));
      return;
    }
    if (activeWebsiteScan === scanId) status.textContent = 'The analysis is still running. The measured sheet is ready.';
  } catch (error) {
    if (activeWebsiteScan === scanId) status.textContent = error.message;
  } finally {
    if (activeWebsiteScan === scanId) {
      button.disabled = false;
      $('sheet-question-submit').disabled = false;
    }
  }
}

$('scout-posts').addEventListener('click', async () => {
  const button = $('scout-posts');
  const status = $('scout-status');
  const version = screenshotListVersion;
  button.disabled = true;
  $('scout-findings').replaceChildren();
  scoutAttempted = true;
  status.textContent = 'Analyzing screenshots…';
  goTo('findings');
  try {
    const response = await fetch('/api/scout/screenshots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmed: true, images: posts.map((post) => post.thumb) }),
    });
    const body = await response.json();
    if (version !== screenshotListVersion) return;
    if (!response.ok) throw new Error([body.error?.message, body.error?.hint].filter(Boolean).join(' '));
    status.textContent = body.findings.length ? 'Review the observations you want to use.' : 'No clear style observations found.';
    $('scout-findings').replaceChildren(...body.findings.map(({ screenshot, observation }) =>
      scoutFindingRow({ source: `Seen in screenshot ${screenshot}`, observation }, status)));
  } catch (error) {
    if (version === screenshotListVersion) status.textContent = error.message || 'Screenshot analysis failed.';
  } finally {
    button.disabled = false;
  }
});

function renderPosts() {
  $('scout-posts').hidden = posts.length === 0;
  $('post-thumbs').replaceChildren(...posts.map((p, i) => el('figure', { class: 'thumb' },
    el('img', { src: p.thumb, alt: `Previous post: ${p.name}` }),
    el('button', { type: 'button', class: 'link', onclick: () => { posts.splice(i, 1); resetScoutFindings(); render(); } }, 'Remove'))));
  const merged = [];
  posts.flatMap((p) => p.colors).forEach((c) => { if (!merged.some((m) => m.hex === c.hex)) merged.push(c); });
  renderFound('posts-found', merged.sort((a, b) => b.share - a.share).slice(0, 6), 'your posts');
}

// ---------- brief sent to the server ----------
const validColors = () => state.colors.map((c) => ({ hex: normalizeHex(c.hex), role: c.role })).filter((c) => c.hex);
function collectBrief() {
  return {
    orgName: state.orgName.trim(), orgType: state.orgType, mission: state.mission.trim(), audience: state.audience.trim(),
    personalityTraits: state.personalityTraits, personalityNotes: state.personalityNotes.trim(),
    styleChoices: state.styleChoices, styleNotes: state.styleNotes.trim(),
    avoid: state.avoid.trim(), references: state.references.trim(),
    contentTypes: state.contentTypes, mostOften: state.contentTypes.length > 1 ? state.mostOften : state.contentTypes, facts: state.facts.trim(),
    preferredColors: state.colorChoice === 'have' ? '' : state.preferredColors.trim(),
    existing: {
      startingPoint: state.startingPoint,
      direction: hasPieces(state) ? state.direction : '',
      hasLogo: Boolean(logo) && hasPieces(state) && state.logoChoice === 'have',
      colorChoice: state.colorChoice,
      colors: state.colorChoice === 'have' ? validColors() : [],
      fontChoice: state.fontChoice,
      fonts: state.fontChoice === 'have' ? { heading: state.fonts.heading.trim(), body: state.fonts.body.trim() } : { heading: '', body: '' },
      brandNotes: hasPieces(state) ? state.brandNotes.trim() : '',
    },
  };
}
const isLocked = () => state.direction !== 'explore' || !hasPieces(state);
const missing = () => visibleSteps().filter((s) => s.required && !s.required(state));

// ---------- live preview ----------
function loadPreviewFont(family) {
  if (!family || !/^[A-Za-z0-9 \-]{1,40}$/.test(family)) return;
  const id = `pv-font-${family.replace(/\s+/g, '-')}`;
  if (document.getElementById(id)) return;
  document.head.append(el('link', { id, rel: 'stylesheet', href: `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}&display=swap` }));
}
const bestText = (bg) => (contrastRatio(bg, '#FFFFFF') >= contrastRatio(bg, '#111111') ? '#FFFFFF' : '#111111');

function renderPreview() {
  const colors = state.colorChoice === 'have' ? validColors() : [];
  const byRole = (r) => colors.find((c) => c.role === r)?.hex;
  const bg = byRole('dominant') || colors.find((c) => c.role === 'any')?.hex || colors[0]?.hex || '#E3E7ED';
  const accent = byRole('accent') || colors.find((c) => c.hex !== bg)?.hex || null;
  const heading = state.fontChoice === 'have' ? state.fonts.heading.trim() : '';
  const body = state.fontChoice === 'have' ? state.fonts.body.trim() : '';
  loadPreviewFont(heading);
  loadPreviewFont(body);
  const fg = bestText(bg);

  $('pv-tile').style.cssText = `background:${bg};color:${fg}`;
  $('pv-tile').replaceChildren(...[
    logo && hasPieces(state) ? el('div', { class: 'pv-logo' }, el('img', { src: logo.dataUrl, alt: 'Your logo' })) : null,
    accent ? el('span', { class: 'pv-accent', style: `background:${accent}` }) : null,
    el('p', { class: 'pv-name', style: heading ? `font-family:'${heading}', Georgia, serif` : '' }, state.orgName.trim() || 'Your organization'),
    el('p', { class: 'pv-body', style: body ? `font-family:'${body}', system-ui, sans-serif` : '' }, state.mission.trim().split(/(?<=\.)\s/)[0]?.slice(0, 90) || 'Your colors and fonts appear here as you add them.')
  ].filter(Boolean)); // skip empty parts instead of printing "null"

  const swatches = colors.map((c) => el('div', { class: 'pv-swatch' },
    el('span', { class: 'pv-chip', style: `background:${c.hex}` }),
    el('span', {}, el('strong', {}, c.hex), el('br'), ROLES.find(([v]) => v === c.role)[1]),
    el('span', { class: 'tag tag-provided' }, 'Provided by you')));
  const remaining = Math.max(0, MAX_COLORS - colors.length);
  if (remaining && state.colorChoice) swatches.push(el('p', { class: 'hint' }, colors.length ? `${remaining} more will be suggested.` : 'All four colors will be suggested.'));
  $('pv-swatches').replaceChildren(...swatches);

  const START = { full: 'We have a brand identity', some: 'We have some pieces', scratch: 'Starting from scratch' };
  const DIR = { keep: 'Keep current look', refine: 'Refine it', explore: 'Explore a new direction' };
  /* compact preview: no extra list */
  const rows = [
    ['Starting point', START[state.startingPoint] || 'Not chosen yet'],
    hasPieces(state) && ['Logo', logo ? 'Yours, shown as supplied' : state.logoChoice === 'none' ? 'None yet' : 'Not added'],
    ['Fonts', heading || body ? [heading && `Headings: ${heading}`, body && `Body: ${body}`].filter(Boolean).join(', ') + (heading && body ? '' : '. The other will be suggested.') : state.fontChoice ? 'Will be suggested' : 'Not chosen yet'],
    hasPieces(state) && ['Direction', DIR[state.direction] || 'Not chosen yet'],
    (colors.length || heading || body) && ['Your choices', isLocked() ? 'Kept exactly in the kit' : 'Used as a starting point'],
  ].filter(Boolean);
  void rows;
}

// ---------- review ----------
function renderReview() {
  const b = collectBrief();
  const START = { full: 'We already have a brand identity', some: 'We have some pieces', scratch: 'We’re starting from scratch' };
  const colorText = b.existing.colors.length
    ? b.existing.colors.map((c) => `${c.hex} (${ROLES.find(([v]) => v === c.role)[1].toLowerCase()})`).join(', ')
    : { suggest: 'Suggest some', undecided: 'Undecided' }[state.colorChoice] || 'Skipped';
  const fontText = b.existing.fonts.heading || b.existing.fonts.body
    ? [b.existing.fonts.heading && `Headings: ${b.existing.fonts.heading}`, b.existing.fonts.body && `Body: ${b.existing.fonts.body}`].filter(Boolean).join(', ')
    : { suggest: 'Suggest some', undecided: 'Undecided' }[state.fontChoice] || 'Skipped';
  const rows = (state.intake === 'quick' ? [
    ['essentials', 'Name', b.orgName || 'Not answered'],
    ['essentials', 'What you do', b.mission || 'Not answered'],
    ['essentials', 'What you post', b.contentTypes.join(', ') || 'Not answered'],
    b.facts && ['essentials', 'Real facts', b.facts],
    b.existing.brandNotes && ['essentials', 'Confirmed brand notes', b.existing.brandNotes],
  ] : [
    ['start', 'Starting point', START[b.existing.startingPoint] || 'Not answered'],
    hasPieces(state) && ['logo', 'Logo', b.existing.hasLogo ? `${logo.name}, used as supplied` : 'None'],
    ['colors', 'Colors', colorText],
    ['fonts', 'Fonts', fontText],
    hasPieces(state) && ['direction', 'Direction', { keep: 'Keep it', refine: 'Refine it', explore: 'Explore something new' }[b.existing.direction] || 'Not answered'],
    ['orgName', 'Name', b.orgName || 'Not answered'],
    ['orgType', 'Type', b.orgType || 'Not answered'],
    ['mission', 'What you do', b.mission || 'Not answered'],
    ['audience', 'Audience', b.audience || 'Not answered'],
    ['personality', 'Personality', [b.personalityTraits.join(', '), b.personalityNotes].filter(Boolean).join('. ') || 'Skipped'],
    ['references', 'What makes you recognizable', b.references || 'Not answered'],
    ['contentTypes', 'What you post', b.contentTypes.join(', ') || 'Not answered'],
    ['facts', 'Real facts', b.facts || 'None'],
  ]).filter(Boolean);
  $('review-list').replaceChildren(...rows.flatMap(([step, k, v]) => [
    el('dt', {}, k),
    el('dd', {}, el('span', {}, v), el('button', { type: 'button', class: 'link', onclick: () => goTo(step), 'aria-label': `Edit ${k}` }, 'Edit')),
  ]));
  const need = missing();
  $('review-needed').replaceChildren(...(need.length ? [
    el('p', { class: 'needed-title' }, 'Still needed before you can generate:'),
    el('ul', { class: 'needed' }, need.map((s) => el('li', {}, el('button', { type: 'button', class: 'link', onclick: () => goTo(s.id) }, s.label)))),
  ] : []));
  $('brief-json').textContent = JSON.stringify(b, null, 2);
}

// ---------- main render ----------
function render() {
  const steps = visibleSteps();
  if (!steps.some((s) => s.id === state.step)) state.step = steps[0].id;
  const step = current();
  form.querySelectorAll('.step').forEach((sec) => { sec.hidden = sec.dataset.step !== state.step; });
  form.querySelectorAll('.reveal').forEach((r) => {
    const [key, vals] = r.dataset.show.split('=');
    r.hidden = !vals.split('|').includes(state[key]);
  });

  const i = steps.findIndex((s) => s.id === state.step);
  // Each question gets its own color; neighbors never match.
  const t = THEMES[i % THEMES.length];
  const bs = document.body.style;
  bs.setProperty('--q-from', t.from); bs.setProperty('--q-to', t.to); bs.setProperty('--q-accent', t.accent);
  const sec = form.querySelector(`.step[data-step="${state.step}"]`);
  let count = sec.querySelector('.q-count');
  if (!count) { count = el('p', { class: 'q-count' }); sec.prepend(count); }
  count.textContent = step.id === 'review' ? 'Last step' : `Question ${i + 1}`;
  $('progress-fill').style.width = `${Math.round((i / (steps.length - 1)) * 100)}%`;
  $('btn-prev').hidden = i === 0;
  const isReview = state.step === 'review';
  $('btn-next').hidden = isReview;
  $('enter-hint').hidden = isReview;
  const answered = step.required ? step.required(state) : step.answered ? step.answered(state) : true;
  $('btn-next').textContent = step.id === 'sources' ? 'Continue without a source' : step.id === 'findings' ? 'Continue' : !step.required && !answered ? 'Skip' : steps[i + 1]?.id === 'review' ? 'Review' : 'OK';
  $('btn-next').classList.toggle('is-skip', !step.required && !answered);
  $('pv').hidden = !step.preview;

  // "most often" options depend on chosen content types
  const mo = $('most-often');
  const moKey = state.contentTypes.join('|');
  if (mo.dataset.key !== moKey) { mo.dataset.key = moKey; buildMulti(mo, state.contentTypes, 'mostOften', 3); }

  renderLogo();
  renderFound('logo-found', logoColors, 'your logo');
  renderColorRows();
  renderFound('colors-found', [...logoColors, ...posts.flatMap((p) => p.colors)].filter((c, n, a) => a.findIndex((x) => x.hex === c.hex) === n).slice(0, 8), 'your logo and posts');
  renderPosts();
  renderPreview();
  renderReview();
  updateGenerate();
  save();
}

// ---------- views ----------
let kitBeforeExample = null;
function setView(name) {
  document.querySelector('.workspace-nav').open = false;
  if (name !== 'kit' && kitBeforeExample) {
    $('kit-root').replaceChildren(kitBeforeExample.content);
    $('exchange').hidden = kitBeforeExample.exchangeHidden;
    onScreen = kitBeforeExample.screen;
    kitBeforeExample = null;
  }
  ['research', 'brief', 'reference', 'kit', 'feed'].forEach((v) => { $(`view-${v}`).hidden = v !== name; });
  document.querySelector('.progress').hidden = name !== 'brief';
  document.body.classList.toggle('on-home', name === 'research');
  document.body.classList.toggle('on-sheet', name === 'reference');
  document.body.classList.toggle('in-flow', name === 'brief');
  document.body.classList.toggle('in-extractor', name === 'research' || name === 'reference');
  document.querySelectorAll('.topbar [data-view]').forEach((b) => {
    if (b.dataset.view === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  renderContentPanel();
  if (name === 'feed') renderFeed();
  window.scrollTo({ top: 0 });
}
document.querySelectorAll('.topbar [data-view]').forEach(b => b.addEventListener('click', () => {
  if (savedSheet !== null && b.dataset.view === 'research') { location.assign(location.pathname); return; }
  setView(b.dataset.view);
}));
$('btn-back').addEventListener('click', () => setView('brief'));

let onScreen = null; // the kit on screen: { kit, brief, provided, posts }
function showKit(kit, warnings = [], provided = null, review = null, timeline = null, extra = {}) {
  if (kit !== SAMPLE_KIT) kitBeforeExample = null;
  $('kit-empty').hidden = true;
  onScreen = { kit, brief: extra.brief || null, provided, posts: extra.posts ?? null };
  renderKit(kit, $('kit-root'), { warnings, provided, review, timeline, posts: extra.posts, postWarnings: extra.postWarnings, postNote: extra.postNote });
  $('exchange').hidden = kit?.meta?.source !== 'api';
  $('exchange').open = false;
  setView('kit');
}
const exampleButtons = ['btn-example', 'btn-sample', 'btn-sample-2'].map($);
function showExample() {
  if (onScreen && onScreen.kit !== SAMPLE_KIT) {
    const content = document.createDocumentFragment();
    content.append(...$('kit-root').childNodes);
    kitBeforeExample = { content, screen: onScreen, exchangeHidden: $('exchange').hidden };
  }
  showKit(SAMPLE_KIT, [], null, null, null, { posts: SAMPLE_KIT.posts });
}
exampleButtons.forEach((button) => button.addEventListener('click', showExample));

$('exchange').addEventListener('toggle', async () => {
  if (!$('exchange').open) return;
  $('exchange-json').textContent = 'Loading…';
  try {
    const r = await fetch('/api/last-exchange');
    $('exchange-json').textContent = r.ok ? JSON.stringify(await r.json(), null, 2) : 'No exchange has been saved yet.';
  } catch { $('exchange-json').textContent = 'Could not load it. Is the server still running?'; }
});

// ---------- live generation ----------
let serverStatus = null;
let generating = false;

async function loadStatus() {
  try { serverStatus = await (await fetch('/api/status')).json(); }
  catch { serverStatus = { verified: false, reason: 'Could not reach the Clubkit server. Is npm start running?' }; }
  updateGenerate();
}

function updateGenerate() {
  if (generating) return;
  const btn = $('btn-generate');
  const note = $('gen-note');
  const ready = Boolean(serverStatus?.verified);
  const complete = missing().length === 0;
  btn.disabled = !(ready && complete);
  if (!serverStatus) note.textContent = 'Checking the live connection…';
  else if (!ready) note.textContent = `Live generation is off. ${serverStatus.reason}`;
  else if (!complete) note.textContent = 'Answer the items above to generate.';
  else note.textContent = serverStatus.critic?.ready
    ? `Ready. A Designer (${serverStatus.model}) drafts your kit and a Critic (${serverStatus.critic.model}) reviews it. Your logo and images are not sent.`
    : `Ready, but without a review: ${serverStatus.critic?.reason || 'the Critic is not set up.'}`;
}

function showError(err) {
  const box = $('gen-error');
  box.replaceChildren(el('p', { style: 'font-weight:600' }, err.message || 'Something went wrong.'));
  if (err.hint) box.append(el('p', {}, err.hint));
  const lines = [err.code && `Code: ${err.code}`, err.details && `Details: ${err.details}`, err.requestId && `Request ID: ${err.requestId}`, err.responseId && `Response ID: ${err.responseId}`].filter(Boolean);
  if (lines.length) box.append(el('details', {}, el('summary', {}, 'Details'), el('pre', {}, lines.join('\n'))));
  box.hidden = false;
}

// Live view of the agents working: Designer → Critic → (Designer revises → Critic re-checks).
function renderPipeline(timeline = [], box = $('pipeline')) {
  box.hidden = timeline.length === 0;
  const icon = { running: 'Working', done: 'Done', failed: 'Stopped' };
  box.replaceChildren(...timeline.map((t) => el('li', { class: `pipe-step is-${t.status}` },
    el('span', { class: 'pipe-agent' }, t.agent),
    el('span', { class: 'pipe-label' }, t.label),
    el('span', { class: 'pipe-status' }, t.status === 'running' ? 'Working…' : `${icon[t.status]}${t.ms ? ` · ${Math.round(t.ms / 1000)} s` : ''}${t.note ? ` · ${t.note}` : ''}`))));
}

async function generate() {
  if (generating) return;
  generating = true;
  const btn = $('btn-generate');
  btn.disabled = true;
  btn.textContent = 'Generating…';
  form.setAttribute('aria-busy', 'true');
  $('gen-error').hidden = true;
  renderPipeline([]);
  const started = Date.now();
  const brief = collectBrief();
  const tick = setInterval(() => {
    $('gen-note').textContent = `Your agents are working… ${Math.round((Date.now() - started) / 1000)} s. A full run with a review can take 1 to 3 minutes.`;
  }, 1000);
  const finish = () => {
    clearInterval(tick);
    generating = false;
    btn.textContent = 'Generate brand kit';
    form.removeAttribute('aria-busy');
    updateGenerate();
  };

  try {
    const r = await fetch('/api/generate-kit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ brief }) });
    let body = null;
    try { body = await r.json(); } catch { /* not JSON */ }
    if (!r.ok || !body?.jobId) { showError(body?.error || { message: `The server answered with status ${r.status}.`, hint: 'Check the terminal running npm start.' }); finish(); return; }

    // Ask for progress every second, for up to 6 minutes.
    while (Date.now() - started < 360_000) {
      await new Promise((res) => setTimeout(res, 1000));
      let job;
      try { job = await (await fetch(`/api/jobs/${body.jobId}`)).json(); } catch { continue; }
      renderPipeline(job.timeline);
      if (!job.done) continue;
      if (job.error) showError({ ...job.error, message: job.error.agent ? `${job.error.agent}: ${job.error.message}` : job.error.message });
      else if (job.result?.kit?.meta?.source !== 'api') showError({ message: 'The response was not marked as a live result, so it was not shown.' });
      else showKit(job.result.kit, job.result.warnings || [], { colors: brief.existing.colors, fonts: brief.existing.fonts, logo: brief.existing.hasLogo ? logo?.dataUrl : null }, job.result.review, job.result.timeline,
        { brief, posts: job.result.posts, postWarnings: job.result.postWarnings, postNote: job.result.postNote });
      finish();
      return;
    }
    showError({ message: 'The run took longer than 6 minutes, so Clubkit stopped waiting.', hint: 'Check the terminal running npm start, then try again.' });
  } catch {
    showError({ message: 'Could not reach the Clubkit server.', hint: 'Make sure npm start is still running.' });
  }
  finish();
}
$('btn-generate').addEventListener('click', generate);

// ---------- Creative Manager requests ----------
const contentPrompt = $('content-prompt');
const contentButton = $('btn-run-content');
let displayedContent = null;
let displayedDraft = null;

$('btn-open-content').addEventListener('click', () => {
  $('content-request').scrollIntoView();
  contentPrompt.focus({ preventScroll: true });
});
contentPrompt.addEventListener('input', () => {
  if (onScreen?.brief) onScreen.requestText = contentPrompt.value;
});

function renderContentPanel() {
  const screen = onScreen;
  const enabled = screen?.kit.meta?.source === 'api' && Boolean(screen.brief);
  $('btn-open-content').hidden = !enabled;
  $('content-request').hidden = !enabled;
  if (!enabled) return;
  if (contentPrompt.value !== (screen.requestText ?? '')) contentPrompt.value = screen.requestText ?? '';
  const draft = screen.contentDraft;
  contentButton.disabled = Boolean(draft?.running) || redesigning;
  contentPrompt.readOnly = Boolean(draft?.running);
  const status = $('content-status');
  if (status.textContent !== (draft?.status ?? '')) status.textContent = draft?.status ?? '';
  renderPipeline(draft?.timeline, $('content-timeline'));
  if (displayedContent === screen && displayedDraft === draft && draft?.renderedResult === draft?.result && draft?.renderedApproval === draft?.approved) return;
  displayedContent = screen;
  displayedDraft = draft;
  const box = $('content-results');
  box.replaceChildren();
  if (!draft?.result) return;
  draft.renderedResult = draft.result;
  draft.renderedApproval = draft.approved;
  const { plan, contentReview, postWarnings, postNote, posts, graphics, feed } = draft.result;
  if (plan?.assignments?.length) box.append(el('details', {},
    el('summary', {}, 'Creative Manager’s assignments'),
    plan.summary && el('p', {}, plan.summary),
    el('ul', {}, plan.assignments.map(({ role, task }) => el('li', {}, el('strong', {}, role), ' · ', task))),
    graphics?.selected?.length ? el('p', {}, 'Kit graphics · ', graphics.selected.map(({ name }) => name).join(', ')) : null,
    feed?.pattern && el('p', {}, 'Suggested grid pattern · ', feedPatternLabel(feed.pattern))));
  if (contentReview) box.append(el('p', {}, contentReview.summary));
  if (contentReview?.issues?.length) box.append(el('ul', {},
    contentReview.issues.map(({ problem, fix }) => el('li', {}, [problem, fix].filter(Boolean).join(' ')))));
  if (postNote) box.append(el('p', { class: 'hint' }, postNote));
  if (postWarnings?.length) box.append(el('ul', { class: 'k-warnings' }, postWarnings.map((note) => el('li', {}, note))));
  if (!posts?.length || draft.approved) return;

  const cards = posts.map((spec) => el('figure', { class: 'k-post-card' },
    renderPost(spec, screen.kit, { logo: screen.provided?.logo, orgName: screen.kit.identity.name }).el,
    el('figcaption', {}, spec.name)));
  box.append(el('div', { class: 'k-posts' }, cards));
  if (contentReview?.verdict === 'pass') box.append(el('button', { type: 'button', class: 'primary', onclick: () => {
    if (onScreen !== screen || redesigning || screen.contentDraft !== draft) return;
    screen.posts = posts;
    screen.feed = posts.length === 9 ? { pattern: feed?.pattern, postOrder: feed?.postOrder ? [...feed.postOrder] : posts.map((_, index) => index + 1) } : null;
    $('brand-board').replaceWith(renderBrandBoard(screen.kit, { logo: screen.provided?.logo, posts }));
    $('k-posts-section').replaceWith(renderPostsSection(screen.kit, posts, { provided: screen.provided, postWarnings }));
    draft.approved = true;
    draft.status = screen.feed ? 'Approved. Open Instagram plan for the grid and posting order.' : 'Approved. Your new templates are ready to export.';
    renderContentPanel();
  } }, 'Approve and use these templates'));
}

$('content-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const screen = onScreen;
  const request = contentPrompt.value.trim();
  if (!screen?.brief || !request || screen.contentDraft?.running || redesigning) return;
  screen.requestText = contentPrompt.value;
  const draft = { running: true, status: 'Creative Manager is preparing your team…', timeline: [] };
  screen.contentDraft = draft;
  renderContentPanel();
  try {
    const response = await fetch('/api/content-jobs', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ brief: screen.brief, kit: screen.kit, request }),
    });
    const body = await response.json();
    if (!response.ok || !body.jobId) throw new Error(body.error?.message || 'Could not start the request.');
    const deadline = Date.now() + 360_000;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      let job;
      try {
        const poll = await fetch(`/api/jobs/${encodeURIComponent(body.jobId)}`);
        if (!poll.ok) throw new Error('Could not read the draft.');
        job = await poll.json();
      } catch { continue; }
      draft.timeline = job.timeline || [];
      if (job.done) {
        if (job.error || !job.result) throw new Error(job.error?.message || 'No draft was returned.');
        draft.result = job.result;
        draft.status = job.result.contentReview?.verdict === 'pass'
          ? 'Draft ready. Review it before using the templates.'
          : 'The Critic requested changes. Update your request and try again.';
        return;
      }
      draft.status = 'Your specialists are working…';
      if (onScreen === screen) renderContentPanel();
    }
    throw new Error('The request took too long. Try a shorter request.');
  } catch (error) {
    draft.status = error.message;
  } finally {
    draft.running = false;
    if (onScreen === screen) renderContentPanel();
  }
});

// ---------- Instagram plan ----------
function feedPatternLabel(pattern) {
  return ({
    'center-spotlight': 'Center spotlight', diagonal: 'Diagonal', checkerboard: 'Checkerboard',
    'row-bands': 'Row bands', frame: 'Frame', 'column-stripes': 'Column stripes',
  })[pattern] || 'Custom order';
}
$('feed-view').addEventListener('change', renderFeed);
$('feed-back-kit').addEventListener('click', () => setView('kit'));

function moveFeedPost(from, to) {
  const order = onScreen?.feed?.postOrder;
  const origin = order?.indexOf(from);
  const target = order?.indexOf(to);
  if (origin == null || origin < 0 || target < 0 || origin === target) return;
  order.splice(target, 0, order.splice(origin, 1)[0]);
  onScreen.feed.pattern = null;
  renderFeed();
  $('feed-grid').querySelector(`[data-post="${from}"]`)?.focus();
  $('feed-status').textContent = `${onScreen.posts[from - 1].name} is now post ${target + 1}.`;
}

function renderFeed() {
  const screen = onScreen;
  const feed = screen?.feed;
  $('feed-empty').hidden = Boolean(feed);
  $('feed-ready').hidden = !feed;
  if (!feed) return;
  const order = feed.postOrder;
  const visible = $('feed-view').value === 'profile' ? [...order].reverse() : order;
  $('feed-pattern').textContent = feed.pattern ? `Suggested pattern · ${feedPatternLabel(feed.pattern)}` : 'Custom order';
  $('feed-status').textContent = '';
  $('feed-grid').replaceChildren(...visible.map((id) => {
    const post = screen.posts[id - 1];
    const position = order.indexOf(id);
    return el('li', {
      'data-post': id, tabindex: '-1', draggable: 'true',
      ondragstart: (event) => { event.dataTransfer.setData('text/plain', String(id)); },
      ondragover: (event) => event.preventDefault(),
      ondrop: (event) => { event.preventDefault(); moveFeedPost(Number(event.dataTransfer.getData('text/plain')), id); },
    }, renderPost(post, screen.kit, { logo: screen.provided?.logo, orgName: screen.kit.identity.name }).el,
    el('p', {}, `${position + 1}. ${post.name}`),
    el('div', { class: 'feed-order-actions' },
      el('button', { type: 'button', class: 'link', disabled: position === 0,
        onclick: () => moveFeedPost(id, order[position - 1]) }, 'Post earlier'),
      el('button', { type: 'button', class: 'link', disabled: position === order.length - 1,
        onclick: () => moveFeedPost(id, order[position + 1]) }, 'Post later')));
  }));
}

// ---------- exports: PowerPoint and Google Slides ----------
function exportMsg(...parts) {
  const box = $('export-msg');
  if (!box) return;
  box.replaceChildren(...parts.map((p) => (typeof p === 'string' ? el('p', {}, p) : p)));
  box.hidden = parts.length === 0;
}
const exportBody = () => ({
  kit: onScreen.kit,
  posts: onScreen.feed ? onScreen.feed.postOrder.map((id) => onScreen.posts[id - 1]) : onScreen.posts || onScreen.kit.posts || [],
  logo: onScreen.provided?.logo || null,
});

async function exportPptx(btn) {
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = 'Making PowerPoint…';
  try {
    const r = await fetch('/api/export/pptx', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(exportBody()) });
    if (!r.ok) { const j = await r.json().catch(() => null); exportMsg(j?.error ? `${j.error.message} ${j.error.hint || ''}` : `The server answered with status ${r.status}.`); return; }
    const blob = await r.blob();
    const name = (r.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'post-templates.pptx';
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    exportMsg(`Downloaded ${name}. It opens in PowerPoint, Keynote or Google Slides, and you can upload it to Canva. If a font looks different, install it from Google Fonts or pick it in the app.`);
  } catch {
    exportMsg('Could not reach the Clubkit server. Make sure npm start is still running.');
  } finally { btn.disabled = false; btn.textContent = label; }
}

function waitForGoogle(popup) {
  return new Promise((resolve) => {
    const done = (v) => { window.removeEventListener('message', onMsg); clearInterval(timer); resolve(v); };
    const onMsg = (e) => { if (e.origin === location.origin && e.data?.clubkitGoogle) done(e.data.clubkitGoogle === 'connected'); };
    window.addEventListener('message', onMsg);
    const timer = setInterval(async () => {
      if (popup && !popup.closed) return;
      const s = await (await fetch('/api/google/status')).json().catch(() => ({}));
      done(Boolean(s.connected));
    }, 1000);
  });
}

async function exportSlides(btn) {
  const label = btn.textContent;
  btn.disabled = true;
  try {
    let s = await (await fetch('/api/google/status')).json();
    if (!s.configured) { exportMsg('Google Slides isn’t set up yet. Follow “Set up Google Slides” in the README, add the two values to .env, and restart the app.', `Redirect address to register with Google: ${s.redirectUri}`); return; }
    if (!s.connected) {
      btn.textContent = 'Waiting for Google sign-in…';
      exportMsg('A Google window opened. Sign in with your Gmail and allow access. Clubkit only gets access to files it creates.');
      const popup = window.open('/auth/google', 'clubkit-google', 'width=520,height=680');
      if (!popup) { exportMsg('Your browser blocked the sign-in window. Allow pop-ups for localhost and try again.'); return; }
      if (!(await waitForGoogle(popup))) { exportMsg('Google Slides wasn’t connected, so nothing was created.'); return; }
    }
    btn.textContent = 'Creating slides…';
    exportMsg('Creating your presentation in Google Slides…');
    const r = await fetch('/api/export/slides', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(exportBody()) });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.url) { exportMsg(j?.error ? `${j.error.message} ${j.error.hint || ''}` : `The server answered with status ${r.status}.`); return; }
    const disc = el('button', { type: 'button', class: 'link', onclick: async () => { await fetch('/api/google/disconnect', { method: 'POST' }); exportMsg('Disconnected. Clubkit no longer has access to your Google account.'); } }, 'Disconnect Google');
    exportMsg(el('p', {}, 'Done. ', el('a', { href: j.url, target: '_blank', rel: 'noopener' }, 'Open your presentation in Google Slides'), '.'), ...(j.notes || []), el('p', {}, disc));
  } catch {
    exportMsg('Could not reach the Clubkit server. Make sure npm start is still running.');
  } finally { btn.disabled = false; btn.textContent = label; }
}

$('kit-root').addEventListener('click', (e) => {
  if (e.target.closest('#btn-print-board')) { window.print(); return; }
  if (!onScreen) return;
  const p = e.target.closest('#btn-export-pptx'); if (p) { exportPptx(p); return; }
  const g = e.target.closest('#btn-export-slides'); if (g) exportSlides(g);
});

// ---------- Redesign posts (Art Director only, keeps the kit) ----------
let redesigning = false;
$('kit-root').addEventListener('click', async (e) => {
  const btn = e.target.closest('#btn-redesign-posts');
  if (!btn || redesigning || onScreen?.contentDraft?.running || !onScreen?.brief) return;
  redesigning = true;
  renderContentPanel();
  exampleButtons.forEach((button) => { button.disabled = true; });
  btn.disabled = true;
  btn.textContent = 'Art Director working…';
  const section = $('k-posts-section');
  const replace = (opts) => {
    const fresh = renderPostsSection(onScreen.kit, opts.posts, { provided: onScreen.provided, postWarnings: opts.postWarnings, postNote: opts.postNote });
    $('k-posts-section').replaceWith(fresh);
  };
  try {
    const r = await fetch('/api/design-posts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ brief: onScreen.brief, kit: onScreen.kit }) });
    const body = await r.json().catch(() => null);
    if (!r.ok || !body?.jobId) { replace({ posts: onScreen.posts, postNote: body?.error ? `${body.error.message} ${body.error.hint || ''}` : `The server answered with status ${r.status}.` }); return; }
    const started = Date.now();
    while (Date.now() - started < 180_000) {
      await new Promise((res) => setTimeout(res, 1000));
      const job = await (await fetch(`/api/jobs/${body.jobId}`)).json().catch(() => null);
      if (!job?.done) { if (section.isConnected) btn.textContent = `Art Director working… ${Math.round((Date.now() - started) / 1000)} s`; continue; }
      if (job.result?.posts) { onScreen.posts = job.result.posts; onScreen.feed = null; }
      replace({ posts: job.result?.posts || onScreen.posts, postWarnings: job.result?.postWarnings, postNote: job.result?.posts ? null : (job.result?.postNote || 'The redesign did not finish. Your previous templates are still shown.') });
      return;
    }
    replace({ posts: onScreen.posts, postNote: 'The redesign took too long, so Clubkit stopped waiting. Your previous templates are still shown.' });
  } catch {
    replace({ posts: onScreen.posts, postNote: 'Could not reach the Clubkit server. Make sure npm start is still running.' });
  } finally {
    redesigning = false;
    renderContentPanel();
    exampleButtons.forEach((button) => { button.disabled = false; });
  }
});

// ---------- init ----------
setView('research');
const savedExamples = new Map([['risd-vision', 'RISD'], ['openstreetmap-vision', 'OpenStreetMap']]);
const exampleId = new URLSearchParams(location.search).get('example');
if (savedSheet === null && savedExamples.has(exampleId)) {
  const referenceAtStart = activeWebsiteScan;
  const name = savedExamples.get(exampleId);
  fetch('examples/' + exampleId + '.json').then(response => {
    if (!response.ok) throw new Error();
    return response.json();
  }).then(record => {
    if (activeWebsiteScan === referenceAtStart && !$('view-research').hidden) visualComparison.openSaved(record, name);
  }).catch(() => { $('research-status').textContent = 'The saved ' + name + ' comparison could not be opened.'; });
}
restoreInputs();
render();
if (hosting === 'live' && savedSheet === null) {
  fetch('/api/scout/research?capabilities=1').then(r => r.ok ? r.json() : {}).then(data => {
    $('review-opt-in').hidden = data.review !== true;
  }).catch(() => {});
  const incoming = new URLSearchParams(location.hash.slice(1)).get('scan');
  if (incoming && incoming.length <= 1000) {
    history.replaceState(null,'',location.pathname + location.search);
    $('research-url').value = incoming;
    $('research-form').requestSubmit();
  }
}
if (!publishedGallery) loadStatus();
if (logo) extractColors(logo.dataUrl).then((c) => { logoColors = c; render(); }).catch(() => {});
