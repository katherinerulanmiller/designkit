// Draws one Instagram post template (1080 x 1350) from an Art Director spec and a brand kit.
// Everything is measured in "post units" (1u = 1/1080 of the post width), so a post looks the
// same at any size. Text is only inserted as plain text. Colors are checked for contrast here,
// whatever the agent chose.
import { contrastRatio } from './kit-template.js';

const HEX = /^#[0-9a-fA-F]{6}$/;
const LAYOUTS = ['type-poster', 'photo-top', 'photo-full', 'split', 'quote', 'list'];
const SHAPES = ['circle', 'arch', 'wave', 'stripes', 'dots', 'grid', 'triangle', 'zigzag'];

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}

// Text with [placeholders] marked so it's obvious what to replace.
function withPlaceholders(text) {
  const out = [];
  String(text || '').split(/(\[[^\]]+\])/).forEach((part) => {
    if (!part) return;
    out.push(/^\[.*\]$/.test(part) ? h('span', { class: 'ph' }, part) : document.createTextNode(part));
  });
  return out;
}

// Large motif artwork as SVG, sized to the area it fills. Fixed vocabulary, validated colors.
export function motifArt(shape, w, h2, c1, c2) {
  let body = '';
  const cell = 120;
  if (shape === 'circle') {
    const r = Math.min(w, h2) * 0.42;
    body = `<circle cx="${w * 0.42}" cy="${h2 * 0.5}" r="${r}" fill="${c1}"/><circle cx="${w * 0.68}" cy="${h2 * 0.58}" r="${r * 0.62}" fill="${c2}"/>`;
  } else if (shape === 'arch') {
    const n = w <= 600 ? 2 : Math.max(2, Math.round(w / 260)); const aw = w / n;
    for (let i = 0; i < n; i++) { const x = i * aw + aw * 0.08; const ww = aw * 0.84; const top = h2 <= 300 ? h2 * 0.15 : h2 * 0.08; body += `<path d="M${x} ${h2}V${top + ww / 2}a${ww / 2} ${ww / 2} 0 0 1 ${ww} 0V${h2}z" fill="${i % 2 ? c2 : c1}"/>`; }
  } else if (shape === 'wave') {
    const rows = Math.max(3, Math.round(h2 / 70));
    for (let r = 0; r < rows; r++) { const y = (r + 0.5) * (h2 / rows); let d = `M0 ${y}`; for (let x = 0; x < w; x += 120) d += ` q30 -30 60 0 t60 0`; body += `<path d="${d}" fill="none" stroke="${r % 3 === 1 ? c2 : c1}" stroke-width="14" stroke-linecap="round"/>`; }
  } else if (shape === 'stripes') {
    const n = Math.max(4, Math.round(h2 / 60));
    for (let i = 0; i < n; i += 2) body += `<rect x="0" y="${i * (h2 / n)}" width="${w}" height="${h2 / n}" fill="${(i / 2) % 3 === 1 ? c2 : c1}"/>`;
  } else if (shape === 'dots') {
    for (let x = cell / 2; x < w; x += cell / 1.6) for (let y = cell / 2; y < h2; y += cell / 1.6) body += `<circle cx="${x}" cy="${y}" r="16" fill="${(Math.round(x + y) % 5 === 0) ? c2 : c1}"/>`;
  } else if (shape === 'grid') {
    for (let x = 0; x <= w; x += cell) body += `<line x1="${x}" y1="0" x2="${x}" y2="${h2}" stroke="${c1}" stroke-width="6"/>`;
    for (let y = 0; y <= h2; y += cell) body += `<line x1="0" y1="${y}" x2="${w}" y2="${y}" stroke="${c1}" stroke-width="6"/>`;
    body += `<rect x="${cell}" y="${cell}" width="${cell}" height="${cell}" fill="${c2}"/>`;
  } else if (shape === 'triangle') {
    const n = Math.max(3, Math.round(w / 200)); const tw = w / n;
    for (let i = 0; i < n; i++) body += `<path d="M${i * tw} ${h2}L${i * tw + tw / 2} ${h2 * 0.2}L${(i + 1) * tw} ${h2}z" fill="${i % 2 ? c2 : c1}"/>`;
  } else if (shape === 'zigzag') {
    const rows = Math.max(2, Math.round(h2 / 90));
    for (let r = 0; r < rows; r++) { const y = (r + 0.5) * (h2 / rows); let pts = ''; for (let x = 0, up = true; x <= w; x += 60, up = !up) pts += `${x},${y + (up ? -24 : 24)} `; body += `<polyline points="${pts}" fill="none" stroke="${r % 2 ? c2 : c1}" stroke-width="12" stroke-linejoin="round"/>`; }
  }
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h2}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${body}</svg>`;
  return document.importNode(new DOMParser().parseFromString(xml, 'image/svg+xml').documentElement, true);
}

const mix = (a, b, t) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * t + parseInt(b.slice(i, i + 2), 16) * (1 - t)).toString(16).padStart(2, '0')).join('');

// Choose a readable text color: the agent's pick if it reaches 4.5:1, otherwise the best kit color,
// otherwise black or white. Returns { hex, adjusted }.
function readable(bg, preferred, candidates) {
  if (preferred && contrastRatio(bg, preferred) >= 4.5) return { hex: preferred, adjusted: false };
  const best = [...candidates, '#111111', '#FFFFFF'].filter(Boolean).reduce((a, b) => (contrastRatio(bg, b) > contrastRatio(bg, a) ? b : a));
  return { hex: best, adjusted: true };
}

// spec: one Art Director template. kit: brand kit. opts: { logo, orgName }
// Returns { el, notes } where notes lists any automatic readability fixes.
export function renderPost(spec, kit, opts = {}) {
  const notes = [];
  const colors = Object.fromEntries((kit?.palette?.colors || []).map((c) => [c.role, HEX.test(c.hex) ? c.hex : '#888888']));
  const role = (r, fallback) => colors[r] || fallback;
  const layout = LAYOUTS.includes(spec.layout) ? spec.layout : 'type-poster';
  const bg = role(spec.background, role('dominant', '#222222'));
  const kitColors = ['neutral', 'dominant', 'secondary', 'accent'].map((r) => colors[r]).filter((c) => c && c !== bg);
  const fg = readable(bg, colors[spec.text], kitColors);
  if (fg.adjusted) notes.push(`Text color changed for readability (the ${spec.text} color was too faint on the ${spec.background} background).`);
  const acc = role('accent', '#D33F3F');
  const sec = role('secondary', '#DDDDDD');
  const accText = readable(acc, null, kitColors).hex;
  // Photo placeholder: the background tinted slightly toward the text color, so it reads as an empty frame.
  const photoBg = mix(fg.hex, bg, 0.14);
  const photoFg = readable(photoBg, fg.hex, kitColors).hex;
  const headFont = /^[A-Za-z0-9 \-]{1,40}$/.test(kit?.typography?.heading?.family || '') ? kit.typography.heading.family : 'Georgia';
  const bodyFont = /^[A-Za-z0-9 \-]{1,40}$/.test(kit?.typography?.body?.family || '') ? kit.typography.body.family : 'Arial';

  // Motif: only if it's one of the kit's motifs.
  const motif = (kit?.motifs || []).find((m) => m.name.toLowerCase() === String(spec.motif || '').toLowerCase());
  const shape = motif && SHAPES.includes(motif.shape) ? motif.shape : null;
  const motifColorA = acc === bg ? sec : acc;
  const motifColorB = sec === bg ? role('neutral', '#FFFFFF') : sec;

  const post = h('div', {
    class: `post l-${layout} size-${spec.headlineSize || 'l'}`,
    role: 'img',
    'aria-label': `${spec.name || 'Post'} template: ${[spec.eyebrow, spec.headline, spec.subline].filter(Boolean).join('. ')}`,
    style: `--bg:${bg};--fg:${fg.hex};--acc:${acc};--acc-fg:${accText};--photo-bg:${photoBg};--photo-fg:${photoFg};--hf:'${headFont}', Georgia, serif;--bf:'${bodyFont}', system-ui, sans-serif`,
  });
  const canvas = h('div', { class: 'post-canvas' });
  post.append(canvas);

  // Motif layer
  let placement = spec.motifPlacement;
  // A band across the middle only fits layouts with open space there; elsewhere use the top edge.
  if (placement === 'band' && !['type-poster', 'quote'].includes(layout)) placement = 'edge';
  if (shape && placement && placement !== 'none' && layout !== 'photo-full') {
    const size = { small: 280, medium: 400, large: 520 }[spec.motifScale] || 400;
    const dims = { corner: [size, size], edge: [1080, 150], band: [1080, 240], behind: [1080, 1350] }[placement] || [size, size];
    if (placement === 'edge') post.classList.add('has-edge');
    if (placement === 'corner') post.classList.add('has-corner');
    const layer = h('div', { class: `p-motif m-${placement} s-${spec.motifScale || 'medium'}` });
    layer.append(motifArt(shape, dims[0], dims[1], motifColorA, motifColorB));
    canvas.append(layer);
  }

  const photo = (cls = '') => h('div', { class: `p-photo f-${spec.photo || 'rounded'} ${cls}` },
    h('span', { class: 'p-photo-label' }, h('strong', {}, 'Photo'), spec.photoNeeded && spec.photoNeeded !== 'none' ? ` · ${spec.photoNeeded}` : ''));

  const eyebrow = spec.eyebrow && (spec.accent === 'badge'
    ? h('p', { class: 'p-eyebrow is-badge' }, withPlaceholders(spec.eyebrow))
    : h('p', { class: 'p-eyebrow' }, withPlaceholders(spec.eyebrow)));
  const headline = h('p', { class: 'p-headline' }, withPlaceholders(spec.headline));
  const underline = spec.accent === 'underline' ? h('span', { class: 'p-underline' }) : null;
  const subline = spec.subline ? h('p', { class: 'p-subline' }, withPlaceholders(spec.subline)) : null;
  const foot = h('div', { class: 'p-foot' },
    opts.logo ? h('span', { class: 'p-logo' }, h('img', { src: opts.logo, alt: '' })) : h('span', { class: 'p-wordmark' }, opts.orgName || kit?.identity?.name || ''));
  if (spec.accent === 'corner-block') canvas.append(h('span', { class: 'p-corner' }));

  const text = (...kids) => h('div', { class: 'p-text' }, ...kids);

  if (layout === 'type-poster') {
    canvas.append(h('div', { class: 'p-top' }, eyebrow), text(headline, underline, subline), foot);
  } else if (layout === 'photo-top') {
    canvas.append(photo(), text(eyebrow, headline, underline, subline), foot);
  } else if (layout === 'photo-full') {
    canvas.append(photo('is-full'), h('div', { class: 'p-scrim' }), h('div', { class: 'p-top' }, eyebrow), text(headline, underline, subline), foot);
  } else if (layout === 'split') {
    canvas.append(h('div', { class: 'p-split' }, h('div', { class: 'p-split-text' }, eyebrow, h('div', { class: 'p-grow' }), headline, underline, subline, foot), photo('is-side')));
  } else if (layout === 'quote') {
    canvas.append(h('div', { class: 'p-top' }, eyebrow), text(h('span', { class: 'p-quote-mark', 'aria-hidden': 'true' }, '“'), headline, underline, subline), foot);
  } else if (layout === 'list') {
    const points = (spec.points || []).slice(0, 4);
    canvas.append(text(eyebrow, headline, underline),
      h('ol', { class: 'p-points' }, points.map((p, i) => h('li', {}, h('span', { class: 'p-num' }, String(i + 1)), h('span', {}, withPlaceholders(p))))),
      foot);
  }
  return { el: post, notes };
}
