// Shared layout engine for exports. Turns one Art Director template + a brand kit into a flat list
// of shapes and text boxes in post units (a post is 1080 x 1350). PowerPoint and Google Slides
// both draw from this list, so the exports match each other and the on-screen post.
import { contrastRatio, mix, readable } from './color.js';

export const W = 1080;
export const H = 1350;
const M = 88; // margin
const HEX = /^#[0-9a-fA-F]{6}$/;
const SHAPES = ['circle', 'arch', 'wave', 'stripes', 'dots', 'grid', 'triangle', 'zigzag'];

// Rough text height so boxes don't overlap: average glyph width ~0.58 em (0.62 for monospace).
function textHeight(text, size, width, mono, lineHeight = 1.05) {
  const perLine = Math.max(1, Math.floor(width / (size * (mono ? 0.62 : 0.56))));
  const words = String(text || '').split(/\s+/);
  let lines = 1; let len = 0;
  for (const w of words) { if (len + w.length > perLine && len > 0) { lines += 1; len = w.length + 1; } else len += w.length + 1; }
  return Math.ceil(lines * size * lineHeight + size * 0.25);
}

// Motif drawn from native shapes inside a box (x, y, w, h).
export function motifShapes(shape, x, y, w, h, c1, c2) {
  const out = [];
  const s = (o) => out.push({ type: 'shape', ...o });
  if (shape === 'circle') {
    const r = Math.min(w, h) * 0.42;
    s({ shape: 'ellipse', x: x + w * 0.42 - r, y: y + h * 0.5 - r, w: r * 2, h: r * 2, fill: c1 });
    const r2 = r * 0.62;
    s({ shape: 'ellipse', x: x + w * 0.68 - r2, y: y + h * 0.58 - r2, w: r2 * 2, h: r2 * 2, fill: c2 });
  } else if (shape === 'arch') {
    const n = w <= 600 ? 2 : Math.max(2, Math.round(w / 260)); const aw = w / n;
    for (let i = 0; i < n; i++) s({ shape: 'arch', x: x + i * aw + aw * 0.08, y: y + h * 0.1, w: aw * 0.84, h: h * 0.9, fill: i % 2 ? c2 : c1 });
  } else if (shape === 'wave') {
    const rows = 3; const rh = h / rows;
    for (let r = 0; r < rows; r++) s({ shape: 'wave', x, y: y + r * rh + rh * 0.2, w, h: rh * 0.6, fill: r % 2 ? c2 : c1 });
  } else if (shape === 'stripes') {
    const n = 4; const sh = h / (n * 2 - 1);
    for (let i = 0; i < n; i++) s({ shape: 'rect', x, y: y + i * sh * 2, w, h: sh, fill: i % 2 ? c2 : c1 });
  } else if (shape === 'dots') {
    const cols = Math.max(3, Math.round(w / 90)); const rows = Math.max(2, Math.round(h / 90));
    const gx = w / cols; const gy = h / rows; const d = Math.min(gx, gy) * 0.36;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) s({ shape: 'ellipse', x: x + i * gx + gx / 2 - d / 2, y: y + j * gy + gy / 2 - d / 2, w: d, h: d, fill: (i + j) % 4 === 0 ? c2 : c1 });
  } else if (shape === 'grid') {
    const n = 4; const t = 6;
    for (let i = 0; i <= n; i++) {
      s({ shape: 'rect', x: x + (w / n) * i - t / 2, y, w: t, h, fill: c1 });
      s({ shape: 'rect', x, y: y + (h / n) * i - t / 2, w, h: t, fill: c1 });
    }
    s({ shape: 'rect', x: x + w / n, y: y + h / n, w: w / n, h: h / n, fill: c2 });
  } else if (shape === 'triangle' || shape === 'zigzag') {
    const n = shape === 'zigzag' ? Math.max(4, Math.round(w / 90)) : Math.max(2, Math.round(w / 220));
    const tw = w / n; const th = shape === 'zigzag' ? Math.min(h, tw * 0.8) : h * 0.85;
    for (let i = 0; i < n; i++) s({ shape: 'triangle', x: x + i * tw, y: y + h - th, w: tw, h: th, fill: i % 2 ? c2 : c1 });
  }
  return out;
}

// spec: Art Director template; kit: brand kit; opts: { orgName, hasLogo }
// Returns { background, elements, notes } in post units.
export function layoutPost(spec, kit, opts = {}) {
  const notes = [];
  const colors = Object.fromEntries((kit?.palette?.colors || []).map((c) => [c.role, HEX.test(c.hex) ? c.hex.toUpperCase() : '#888888']));
  const role = (r, f) => colors[r] || f;
  const layout = ['type-poster', 'photo-top', 'photo-full', 'split', 'quote', 'list'].includes(spec.layout) ? spec.layout : 'type-poster';
  const bg = role(spec.background, role('dominant', '#222222'));
  const kitColors = ['neutral', 'dominant', 'secondary', 'accent'].map((r) => colors[r]).filter((c) => c && c !== bg);
  const fg = readable(bg, colors[spec.text], kitColors);
  if (fg.adjusted) notes.push(`Text color changed for readability (the ${spec.text} color was too faint on the ${spec.background} background).`);
  const acc = role('accent', '#D33F3F');
  const sec = role('secondary', '#DDDDDD');
  const accFg = readable(acc, null, kitColors).hex;
  const photoBg = mix(fg.hex, bg, 0.14);
  const photoFg = readable(photoBg, fg.hex, kitColors).hex;
  const headMono = /mono|code|courier/i.test(kit?.typography?.heading?.family || '');
  const sizes = { xl: 132, l: 104, m: 84 };
  let hs = sizes[spec.headlineSize] || 104;
  if (layout === 'split') hs = { xl: 96, l: 84, m: 70 }[spec.headlineSize] || 84;
  if (layout === 'quote') hs = spec.headlineSize === 'xl' ? 92 : 80;
  if (layout === 'list') hs = spec.headlineSize === 'm' ? 76 : 92;

  const els = [];
  const text = (o) => els.push({ type: 'text', font: 'body', bold: false, align: 'left', valign: 'top', color: fg.hex, lineSpacing: 1.1, ...o });
  const shape = (o) => els.push({ type: 'shape', ...o });
  const photoLabel = `Photo${spec.photoNeeded && spec.photoNeeded !== 'none' ? ` · ${spec.photoNeeded}` : ''}`;
  const photo = (x, y, w, h2, frame, labelAt) => {
    const kind = frame === 'arch' ? 'arch' : frame === 'circle' ? 'ellipse' : frame === 'full-bleed' ? 'rect' : 'roundRect';
    if (labelAt) {
      shape({ shape: kind, x, y, w, h: h2, fill: photoBg, photo: true });
      text({ x: x + M, y: labelAt, w: w - 2 * M, h: 40, text: photoLabel, size: 26, color: photoFg, align: 'center' });
    } else shape({ shape: kind, x, y, w, h: h2, fill: photoBg, photo: true, label: { text: photoLabel, color: photoFg, size: 26 } });
  };

  // Motif placement (same rules as the on-screen renderer).
  const motif = (kit?.motifs || []).find((m) => m.name.toLowerCase() === String(spec.motif || '').toLowerCase());
  const mShape = motif && SHAPES.includes(motif.shape) ? motif.shape : null;
  let placement = spec.motifPlacement;
  if (placement === 'band' && !['type-poster', 'quote'].includes(layout)) placement = 'edge';
  if (placement === 'behind') placement = 'corner';
  const c1 = acc === bg ? sec : acc;
  const c2 = sec === bg ? role('neutral', '#FFFFFF') : sec;
  let top = M;
  let cornerBox = null;
  if (mShape && placement && placement !== 'none' && layout !== 'photo-full') {
    const size = { small: 280, medium: 400, large: 520 }[spec.motifScale] || 400;
    if (placement === 'edge') { els.push(...motifShapes(mShape, 0, 0, W, 150, c1, c2)); top = 150 + 72; }
    else if (placement === 'band') els.push(...motifShapes(mShape, 0, H * 0.38, W, 240, c1, c2));
    else {
      const bottomCorner = ['photo-top', 'split'].includes(layout);
      cornerBox = { x: W - M - size, y: bottomCorner ? H - M - size : M, w: size, h: size };
      els.push(...motifShapes(mShape, cornerBox.x, cornerBox.y, size, size, c1, c2));
    }
  }
  if (spec.accent === 'corner-block') shape({ shape: 'rect', x: W - 150, y: 0, w: 150, h: 150, fill: acc });

  const eyebrowText = String(spec.eyebrow || '');
  const colW = layout === 'split' ? Math.round(W * 0.524) - M - 56 : W - 2 * M;
  const eyebrowW = cornerBox && cornerBox.y === M ? 380 : Math.min(700, colW);
  const drawEyebrow = (x, y) => {
    if (!eyebrowText) return 0;
    if (spec.accent === 'badge') {
      const w = Math.min(eyebrowW, eyebrowText.length * 30 * 0.7 + 60);
      shape({ shape: 'roundRect', x, y, w, h: 62, fill: acc, label: { text: eyebrowText.toUpperCase(), color: accFg, size: 30, bold: true, font: 'body', align: 'center' } });
      return 62 + 24;
    }
    text({ x, y, w: eyebrowW, h: 40, text: eyebrowText.toUpperCase(), size: 30, bold: true, letterSpacing: 2.4 });
    return 40 + 24;
  };
  const foot = (x = M, y = H - M - 40) => {
    if (opts.hasLogo) shape({ shape: 'roundRect', x, y: y - 16, w: 220, h: 72, fill: '#FFFFFF', label: { text: '[Your logo]', color: '#444444', size: 22 }, logo: true });
    else text({ x, y, w: Math.min(700, colW), h: 40, text: String(opts.orgName || kit?.identity?.name || '').toUpperCase(), size: 26, bold: true, letterSpacing: 3.6 });
  };
  const footTop = H - M - 40 - 56;
  // Stack headline / underline / subline upward from a bottom line.
  const stackUp = (x, w, bottom) => {
    let y = bottom;
    if (spec.subline) { const sh = textHeight(spec.subline, 38, w, false, 1.3); y -= sh; text({ x, y, w, h: sh, text: spec.subline, size: 38, lineSpacing: 1.3 }); y -= 28; }
    if (spec.accent === 'underline') { y -= 14; shape({ shape: 'rect', x, y, w: 140, h: 14, fill: acc }); y -= 32; }
    const hh = textHeight(spec.headline, hs, w, headMono, 0.98);
    y -= hh;
    text({ x, y, w, h: hh, text: spec.headline, size: hs, font: 'heading', bold: true, lineSpacing: 0.98, valign: 'bottom' });
    return y;
  };

  if (layout === 'type-poster') {
    drawEyebrow(M, top);
    stackUp(M, W - 2 * M, footTop);
    foot();
  } else if (layout === 'photo-top') {
    const ph = Math.round((H - top - M) * 0.54);
    if (spec.photo === 'circle') { const d = Math.round((W - 2 * M) * 0.62); photo(M, top, d, d, 'circle'); }
    else photo(M, top, W - 2 * M, ph, spec.photo === 'arch' ? 'arch' : 'rounded');
    let y = top + ph + 48;
    y += drawEyebrow(M, y);
    const hh = textHeight(spec.headline, hs, W - 2 * M, headMono, 0.98);
    text({ x: M, y, w: W - 2 * M, h: hh, text: spec.headline, size: hs, font: 'heading', bold: true, lineSpacing: 0.98 });
    y += hh;
    if (spec.accent === 'underline') { y += 32; shape({ shape: 'rect', x: M, y, w: 140, h: 14, fill: acc }); y += 14; }
    if (spec.subline) { y += 28; text({ x: M, y, w: W - 2 * M, h: textHeight(spec.subline, 38, W - 2 * M, false, 1.3), text: spec.subline, size: 38, lineSpacing: 1.3 }); }
    foot();
  } else if (layout === 'photo-full') {
    photo(0, 0, W, H, 'full-bleed', Math.round(H * 0.2));
    shape({ shape: 'rect', x: 0, y: H * 0.30, w: W, h: H * 0.08, fill: bg, alpha: 0.25 });
    shape({ shape: 'rect', x: 0, y: H * 0.38, w: W, h: H * 0.07, fill: bg, alpha: 0.55 });
    shape({ shape: 'rect', x: 0, y: H * 0.45, w: W, h: H * 0.06, fill: bg, alpha: 0.82 });
    shape({ shape: 'rect', x: 0, y: H * 0.51, w: W, h: H * 0.49, fill: bg, alpha: 1 });
    drawEyebrow(M, M);
    stackUp(M, W - 2 * M, footTop);
    foot();
  } else if (layout === 'split') {
    const tw = Math.round(W * 0.524);
    if (spec.photo === 'arch') photo(tw, 88, W - tw, H - 88, 'arch');
    else photo(tw, 0, W - tw, H, 'full-bleed');
    drawEyebrow(M, top);
    stackUp(M, tw - M - 56, footTop);
    foot();
  } else if (layout === 'quote') {
    drawEyebrow(M, top);
    const w = W - 2 * M;
    const hh = textHeight(spec.headline, hs, w, headMono, 1.08);
    const block = 200 + hh + (spec.subline ? 90 : 0);
    let y = Math.max(top + 100, Math.round((H - block) / 2));
    text({ x: M, y, w: 300, h: 200, text: '“', size: 260, font: 'heading', bold: true, color: acc, lineSpacing: 0.7 });
    y += 200;
    text({ x: M, y, w, h: hh, text: spec.headline, size: hs, font: 'heading', bold: true, lineSpacing: 1.08 });
    y += hh + 28;
    if (spec.subline) text({ x: M, y, w, h: 60, text: spec.subline, size: 38 });
    foot();
  } else if (layout === 'list') {
    let y = top;
    y += drawEyebrow(M, y);
    const hw = cornerBox && cornerBox.y === M ? 480 : W - 2 * M;
    const hh = textHeight(spec.headline, hs, hw, headMono, 0.98);
    text({ x: M, y, w: hw, h: hh, text: spec.headline, size: hs, font: 'heading', bold: true, lineSpacing: 0.98 });
    const points = (spec.points || []).slice(0, 4);
    const rowH = 136;
    let py = footTop - points.length * rowH;
    for (const [i, p] of points.entries()) {
      shape({ shape: 'rect', x: M, y: py, w: W - 2 * M, h: 3, fill: mix(fg.hex, bg, 0.22) });
      shape({ shape: 'ellipse', x: M, y: py + 26, w: 84, h: 84, fill: acc, label: { text: String(i + 1), color: accFg, size: 38, bold: true, font: 'heading', align: 'center' } });
      text({ x: M + 112, y: py + 26, w: W - 2 * M - 112, h: 84, text: p, size: 40, valign: 'middle' });
      py += rowH;
    }
    foot();
  }
  // Draw each arch as a circle on top of a rectangle: a true arch in PowerPoint, Slides and Canva.
  const out = [];
  for (const e of els) {
    if (e.type === 'shape' && e.shape === 'arch') {
      // Top is a half-ellipse: a half-circle for tall arches, flatter for wide ones, never taller than the frame.
      const ry = Math.min(e.w / 2, e.h / 2);
      out.push({ ...e, shape: 'ellipse', h: ry * 2, label: undefined });
      out.push({ ...e, shape: 'rect', y: e.y + ry, h: e.h - ry });
    } else out.push(e);
  }
  return { background: bg, elements: out, notes, contrastOk: contrastRatio(bg, fg.hex) >= 4.5 };
}
