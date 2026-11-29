// The brand board: a one-page visual summary of a kit, like a designer's brand sheet.
// Uses the organization's logo exactly as supplied. Without a logo it sets the name in the heading
// font and labels it "type only", because Clubkit doesn't design or redraw logos.
import { contrastRatio } from './kit-template.js';
import { motifArt, renderPost } from './post-render.js';

const HEX = /^#[0-9a-fA-F]{6}$/;
const ROLE_LABEL = { dominant: '60% · main', secondary: '30% · secondary', accent: '10% · accent', neutral: 'text & paper' };

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v; else if (k === 'style') el.style.cssText = v; else el.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
// Prefer the kit's own colors. min is 4.5 for small text, 3 for large display type and shapes.
// Only fall back to near-black or white if no kit color is readable enough.
function best(bg, options, min = 4.5) {
  const kitPick = options.filter(Boolean).filter((c) => c !== bg).sort((a, b) => contrastRatio(bg, b) - contrastRatio(bg, a))[0];
  if (kitPick && contrastRatio(bg, kitPick) >= min) return kitPick;
  return contrastRatio(bg, '#111111') >= contrastRatio(bg, '#FFFFFF') ? '#111111' : '#FFFFFF';
}
// Two kit colors that stand out on bg, for motif shapes (non-text, 3:1 is enough).
const shapeColors = (bg, all) => { const s = all.filter((c) => c !== bg).sort((a, b) => contrastRatio(bg, b) - contrastRatio(bg, a)); return [s[0] || '#888888', s[1] || s[0] || '#888888']; };
const lum = (hex) => contrastRatio(hex, '#000000');

export function initials(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (words.length > 1) return words.slice(0, 3).map((w) => w[0]).join('');
  return (words[0] || '').slice(0, 2);
}

// SVG mockups made of flat shapes in the kit's colors (no photos, nothing borrowed).
function toteSvg(bag, ink, accent) {
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 340" aria-hidden="true">
    <path d="M95 110 C95 40 205 40 205 110" fill="none" stroke="${bag}" stroke-width="14" stroke-linecap="round"/>
    <path d="M50 105 H250 L262 320 H38 Z" fill="${bag}"/>
    <circle cx="150" cy="215" r="58" fill="${accent}"/>
    <rect x="96" y="290" width="108" height="8" rx="4" fill="${ink}" opacity=".85"/></svg>`;
  return document.importNode(new DOMParser().parseFromString(xml, 'image/svg+xml').documentElement, true);
}

// kit: brand kit; opts: { logo, posts, sample }
export function renderBrandBoard(kit, opts = {}) {
  const colors = Object.fromEntries((kit?.palette?.colors || []).map((c) => [c.role, { ...c, hex: HEX.test(c.hex) ? c.hex.toUpperCase() : '#888888' }]));
  const hex = (r, f) => colors[r]?.hex || f;
  const dom = hex('dominant', '#333333'); const sec = hex('secondary', '#DDDDDD'); const acc = hex('accent', '#D33F3F'); const neu = hex('neutral', '#FFFFFF');
  const all = [dom, sec, acc, neu];
  // Board paper: the lightest kit color, so it reads like a printed sheet.
  const paper = [...all].sort((a, b) => lum(b) - lum(a))[0];
  const ink = best(paper, all.filter((c) => c !== paper));
  const headFont = /^[A-Za-z0-9 \-]{1,40}$/.test(kit?.typography?.heading?.family || '') ? kit.typography.heading.family : 'Georgia';
  const bodyFont = /^[A-Za-z0-9 \-]{1,40}$/.test(kit?.typography?.body?.family || '') ? kit.typography.body.family : 'Arial';
  const name = kit?.identity?.name || 'Your organization';
  const logo = typeof opts.logo === 'string' && opts.logo.startsWith('data:image/') ? opts.logo : null;
  const motifs = (kit?.motifs || []).filter((m) => m.shape);
  const label = (text, on) => h('p', { class: 'bb-label', style: `color:${best(on, all, 3)}` }, text);
  // Tile and swatch backgrounds: kit colors that differ from the paper, so nothing disappears.
  const onPaper = all.filter((c) => c !== paper);
  const [t1, t2, t3] = [onPaper[0] || dom, onPaper[1] || sec, onPaper[2] || acc];

  const board = h('section', {
    class: 'brand-board', id: 'brand-board', 'aria-label': `${name} brand board`,
    style: `--paper:${paper};--ink:${ink};--hf:'${headFont}', Georgia, serif;--bf:'${bodyFont}', system-ui, sans-serif`,
  });

  if (opts.sample) board.append(h('p', { class: 'bb-sample' }, 'Sample brand board'));

  // Hero
  const wordColor = best(paper, [sec, dom, acc, neu], 3);
  board.append(h('header', { class: 'bb-hero' },
    logo
      ? h('img', { class: 'bb-logo', src: logo, alt: `${name} logo, as supplied` })
      : h('p', { class: 'bb-wordmark', style: `color:${wordColor}` }, name),
    !logo && h('p', { class: 'bb-note' }, 'Type-only wordmark')));

  // Three identity tiles
  const tile = (title, bg, child) => h('div', { class: 'bb-tile', style: `background:${bg}` }, label(title, bg), h('div', { class: 'bb-tile-art' }, child));
  const wm = h('p', { class: 'bb-tile-word', style: `color:${best(t1, all, 3)}` }, name);
  const mark = logo
    ? h('span', { class: 'bb-logo-plate' }, h('img', { src: logo, alt: '' }))
    : h('p', { class: 'bb-monogram', style: `color:${best(t2, all, 3)}` }, initials(name));
  const firstMotif = motifs[0];
  const [m1, m2] = shapeColors(t3, all);
  const mArt = firstMotif ? motifArt(firstMotif.shape, 300, 300, m1, m2) : h('span', {});
  board.append(h('div', { class: 'bb-tiles' },
    tile('Wordmark', t1, wm),
    tile(logo ? 'Logo' : 'Monogram', t2, mark),
    tile(firstMotif ? `Motif · ${firstMotif.name}` : 'Motif', t3, mArt)));

  // Palette
  board.append(h('div', { class: 'bb-block' },
    h('p', { class: 'bb-heading' }, 'Color palette'),
    h('ul', { class: 'bb-palette' }, ['dominant', 'secondary', 'accent', 'neutral'].filter((r) => colors[r]).map((r) =>
      h('li', {},
        h('span', { class: 'bb-swatch', style: `background:${colors[r].hex}` }),
        h('span', { class: 'bb-cname' }, colors[r].name || r),
        h('span', { class: 'bb-hex' }, colors[r].hex.slice(1).toLowerCase()),
        h('span', { class: 'bb-role' }, ROLE_LABEL[r]))))));

  // Typography band
  const band = t2;
  const bandInk = best(band, all, 3);
  const spec = (font, role) => h('div', { class: 'bb-type' },
    h('p', { class: 'bb-aa', style: `font-family:'${font}', system-ui, sans-serif` }, 'Aa'),
    h('div', {},
      h('p', { class: 'bb-fname' }, `${font} · ${role}`),
      h('p', { class: 'bb-alpha', style: `font-family:'${font}', system-ui, sans-serif` }, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789')));
  board.append(h('div', { class: 'bb-band', style: `background:${band};color:${bandInk}` },
    h('p', { class: 'bb-heading' }, 'Typography'),
    h('div', { class: 'bb-types' }, spec(headFont, 'headings'), spec(bodyFont, 'body'))));

  // Motifs
  if (motifs.length) {
    board.append(h('div', { class: 'bb-block' },
      h('p', { class: 'bb-heading' }, 'Motifs'),
      h('ul', { class: 'bb-motifs' }, motifs.map((m, i) => {
        const bg = [t2, t1, t3][i % 3];
        const [c1, c2] = shapeColors(bg, all);
        return h('li', {},
          h('span', { class: 'bb-motif', style: `background:${bg}` }, motifArt(m.shape, 240, 240, c1, c2)),
          h('span', { class: 'bb-cname' }, m.name));
      }))));
  }

  // In use: flat mockups + post examples
  const inUse = h('div', { class: 'bb-inuse' });
  const toteBg = t2;
  inUse.append(h('figure', { class: 'bb-mock', style: `background:${mixPaper(paper)}` }, toteSvg(toteBg, best(toteBg, all, 3), shapeColors(toteBg, all)[0]), h('figcaption', {}, 'Tote bag')));
  const stickerBg = t3;
  const sticker = h('div', { class: 'bb-sticker', style: `background:${stickerBg};color:${best(stickerBg, all, 3)}` },
    logo ? h('img', { src: logo, alt: '' }) : h('span', { style: `font-family:var(--hf)` }, initials(name)));
  inUse.append(h('figure', { class: 'bb-mock', style: `background:${mixPaper(paper)}` }, sticker, h('figcaption', {}, 'Sticker')));
  (opts.posts || []).slice(0, 3).forEach((spec2) => {
    const { el } = renderPost(spec2, kit, { logo, orgName: name });
    inUse.append(h('figure', { class: 'bb-post' }, el, h('figcaption', {}, spec2.name)));
  });
  board.append(h('div', { class: 'bb-block' }, h('p', { class: 'bb-heading' }, 'In use'), inUse));
  return board;
}

function mixPaper(paper) {
  // A slightly darker paper for mockup backgrounds.
  const t = 0.06;
  return '#' + [1, 3, 5].map((i) => Math.round(parseInt(paper.slice(i, i + 2), 16) * (1 - t)).toString(16).padStart(2, '0')).join('');
}
