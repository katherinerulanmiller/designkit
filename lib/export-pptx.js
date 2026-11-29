// PowerPoint export: one slide per post template, sized 1080 x 1350 (4:5, 7.5 x 9.375 in).
// Every shape and text box is native and editable in PowerPoint, Keynote, Google Slides or Canva.
import PptxGenJS from 'pptxgenjs';
import { layoutPost, motifShapes, W, H } from './post-layout.js';
import { boardColors, pickOn, contrastRatio } from './color.js';

const PX_PER_IN = 144;                 // 1080 px -> 7.5 in
const inch = (px) => px / PX_PER_IN;
const pt = (px) => px / 2;             // the slide is 540 pt wide, so 1 post unit = 0.5 pt
const hex = (c) => String(c).replace('#', '');

const SHAPE = {
  rect: 'rect', roundRect: 'roundRect', ellipse: 'ellipse', triangle: 'triangle', arch: 'round2SameRect', wave: 'wave',
};

// kit: brand kit; posts: Art Director templates; opts: { orgName, logoDataUrl, title, isSample }
export async function buildPptx(kit, posts, opts = {}) {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'POST_4x5', width: inch(W), height: inch(H) });
  pptx.layout = 'POST_4x5';
  pptx.title = opts.title || `${kit.identity.name} post templates`;
  pptx.company = 'Made with Clubkit';
  const fonts = { heading: kit.typography.heading.family, body: kit.typography.body.family };
  const logo = typeof opts.logoDataUrl === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(opts.logoDataUrl) ? opts.logoDataUrl : null;
  const notes = [];
  addBoardSlide(pptx, kit, fonts, logo, opts);

  for (const spec of posts) {
    const L = layoutPost(spec, kit, { orgName: opts.orgName || kit.identity.name, hasLogo: Boolean(logo) });
    notes.push(...L.notes.map((n) => `${spec.name}: ${n}`));
    const slide = pptx.addSlide();
    slide.background = { color: hex(L.background) };
    for (const e of L.elements) {
      if (e.type === 'shape') {
        if (e.logo && logo) {
          slide.addShape('roundRect', { x: inch(e.x), y: inch(e.y), w: inch(e.w), h: inch(e.h), fill: { color: 'FFFFFF' }, line: { type: 'none' }, rectRadius: 0.08 });
          slide.addImage({ data: logo, x: inch(e.x + 12), y: inch(e.y + 8), w: inch(e.w - 24), h: inch(e.h - 16), sizing: { type: 'contain', w: inch(e.w - 24), h: inch(e.h - 16) } });
          continue;
        }
        const base = {
          x: inch(e.x), y: inch(e.y), w: inch(e.w), h: inch(e.h),
          fill: { color: hex(e.fill), transparency: e.alpha != null ? Math.round((1 - e.alpha) * 100) : 0 },
          line: { type: 'none' },
        };
        if (e.shape === 'roundRect') base.rectRadius = Math.min(0.2, inch(Math.min(28, e.h / 2)));
        if (e.label) {
          slide.addText(e.label.text, {
            ...base, shape: SHAPE[e.shape] || 'rect',
            fontFace: fonts[e.label.font || 'body'], fontSize: pt(e.label.size), bold: Boolean(e.label.bold),
            color: hex(e.label.color), align: e.label.align || 'center', valign: 'middle', margin: 4,
          });
        } else slide.addShape(SHAPE[e.shape] || 'rect', base);
      } else if (e.type === 'text') {
        slide.addText(e.text, {
          x: inch(e.x), y: inch(e.y), w: inch(e.w), h: inch(e.h),
          fontFace: fonts[e.font] || fonts.body, fontSize: pt(e.size), bold: Boolean(e.bold), color: hex(e.color),
          align: e.align || 'left', valign: e.valign || 'top', margin: 0,
          lineSpacingMultiple: e.lineSpacing || 1.1, charSpacing: e.letterSpacing ? pt(e.letterSpacing) : undefined,
          fit: 'none',
        });
      }
    }
    slide.addNotes([
      `${spec.name} (${spec.contentType}): ${spec.purpose}`,
      spec.photoNeeded && spec.photoNeeded !== 'none' ? `Photo needed: ${spec.photoNeeded}` : '',
      `Why: ${spec.why}`,
      'Replace text in [brackets] with real details before posting.',
      opts.isSample ? 'SAMPLE: made from Clubkit sample data, not an AI result.' : '',
    ].filter(Boolean).join('\n'));
  }
  const buffer = await pptx.write({ outputType: 'nodebuffer' });
  return { buffer, notes };
}

// ---------- brand board slide (first slide) ----------
const ROLE_LABEL = { dominant: '60% · main', secondary: '30% · secondary', accent: '10% · accent', neutral: 'text & paper' };
function initials(name) {
  const w = String(name || '').trim().split(/\s+/).filter(Boolean);
  return w.length > 1 ? w.slice(0, 3).map((x) => x[0]).join('') : (w[0] || '').slice(0, 2);
}
function addBoardSlide(pptx, kit, fonts, logo, opts) {
  const { all, paper, tiles: [t1, t2, t3], by } = boardColors(kit);
  const name = kit.identity.name;
  const slide = pptx.addSlide();
  slide.background = { color: hex(paper) };
  const T = (text, o) => slide.addText(text, { margin: 0, fit: 'none', valign: 'middle', align: 'center', ...o, x: inch(o.x), y: inch(o.y), w: inch(o.w), h: inch(o.h), fontSize: pt(o.size), color: hex(o.color), fontFace: o.fontFace || fonts.body });
  const label = (text, x, y, w, on) => T(text.toUpperCase(), { x: x + 12, y, w: w - 24, h: 30, size: 18, bold: true, color: pickOn(on, all, 3), charSpacing: 1.5 });
  if (opts.isSample) T('SAMPLE BRAND BOARD', { x: 0, y: 14, w: W, h: 30, size: 20, bold: true, color: pickOn(paper, all) });

  // Hero: logo as supplied, otherwise the name in the heading font (type only).
  if (logo) slide.addImage({ data: logo, x: inch(340), y: inch(60), w: inch(400), h: inch(180), sizing: { type: 'contain', w: inch(400), h: inch(180) } });
  else {
    T(name, { x: 60, y: 60, w: W - 120, h: 170, size: 150, bold: true, fontFace: fonts.heading, color: pickOn(paper, all, 3) });
    T('Wordmark (type only, set in your heading font). Clubkit doesn’t design logos.', { x: 60, y: 232, w: W - 120, h: 30, size: 20, color: pickOn(paper, all) });
  }

  // Three tiles
  const ty = 290; const tw = W / 3; const th = 330;
  [[t1, 'Wordmark'], [t2, logo ? 'Logo' : 'Monogram'], [t3, kit.motifs[0] ? `Motif · ${kit.motifs[0].name}` : 'Motif']].forEach(([bg, title], i) => {
    slide.addShape('rect', { x: inch(i * tw), y: inch(ty), w: inch(tw), h: inch(th), fill: { color: hex(bg) }, line: { type: 'none' } });
    label(title, i * tw, ty + 20, tw, bg);
  });
  T(name, { x: 20, y: ty + 70, w: tw - 40, h: th - 100, size: 64, bold: true, fontFace: fonts.heading, color: pickOn(t1, all, 3) });
  if (logo) {
    slide.addShape('roundRect', { x: inch(tw + 50), y: inch(ty + 80), w: inch(tw - 100), h: inch(th - 130), fill: { color: 'FFFFFF' }, line: { type: 'none' }, rectRadius: 0.1 });
    slide.addImage({ data: logo, x: inch(tw + 70), y: inch(ty + 95), w: inch(tw - 140), h: inch(th - 160), sizing: { type: 'contain', w: inch(tw - 140), h: inch(th - 160) } });
  } else T(initials(name), { x: tw + 20, y: ty + 70, w: tw - 40, h: th - 100, size: 120, bold: true, fontFace: fonts.heading, color: pickOn(t2, all, 3) });
  const shape = kit.motifs[0]?.shape;
  if (shape) {
    const others = all.filter((c) => c !== t3).sort((a, b) => contrastRatio(t3, b) - contrastRatio(t3, a));
    for (const e of motifShapes(shape, 2 * tw + 70, ty + 70, tw - 140, th - 100, others[0], others[1] || others[0])) {
      const kind = { rect: 'rect', ellipse: 'ellipse', triangle: 'triangle', wave: 'wave', arch: 'round2SameRect', roundRect: 'roundRect' }[e.shape] || 'rect';
      slide.addShape(kind, { x: inch(e.x), y: inch(e.y), w: inch(e.w), h: inch(e.h), fill: { color: hex(e.fill) }, line: { type: 'none' } });
    }
  }

  // Palette
  T('COLOR PALETTE', { x: 0, y: 660, w: W, h: 30, size: 22, bold: true, color: pickOn(paper, all), charSpacing: 2 });
  ['dominant', 'secondary', 'accent', 'neutral'].filter((r) => by[r]).forEach((r, i) => {
    const c = kit.palette.colors.find((x) => x.role === r);
    const cx = 135 + i * 270; const d = 150;
    slide.addShape('ellipse', { x: inch(cx - d / 2), y: inch(710), w: inch(d), h: inch(d), fill: { color: hex(by[r]) }, line: { color: '000000', transparency: 85, width: 0.5 } });
    T(c.name || r, { x: cx - 130, y: 875, w: 260, h: 34, size: 24, bold: true, color: pickOn(paper, all) });
    T(by[r].slice(1).toLowerCase(), { x: cx - 130, y: 910, w: 260, h: 28, size: 22, color: pickOn(paper, all) });
    T(ROLE_LABEL[r], { x: cx - 130, y: 940, w: 260, h: 26, size: 19, color: pickOn(paper, all) });
  });

  // Typography band
  const by0 = 1000; const bh = 290;
  slide.addShape('rect', { x: 0, y: inch(by0), w: inch(W), h: inch(bh), fill: { color: hex(t2) }, line: { type: 'none' } });
  const bandInk = pickOn(t2, all, 3);
  T('TYPOGRAPHY', { x: 0, y: by0 + 22, w: W, h: 30, size: 22, bold: true, color: bandInk, charSpacing: 2 });
  [[fonts.heading, 'headings', 60], [fonts.body, 'body', 560]].forEach(([font, role, x]) => {
    T('Aa', { x, y: by0 + 80, w: 220, h: 150, size: 120, bold: true, fontFace: font, color: bandInk, align: 'left' });
    T(font, { x: x + 225, y: by0 + 90, w: 240, h: 34, size: 26, bold: true, color: bandInk, align: 'left' });
    T(role, { x: x + 225, y: by0 + 124, w: 240, h: 28, size: 20, color: bandInk, align: 'left' });
    T('ABCDEFGHIJKLM NOPQRSTUVWXYZ abcdefghijklm nopqrstuvwxyz 0123456789', { x: x + 225, y: by0 + 160, w: 240, h: 100, size: 18, fontFace: font, color: bandInk, align: 'left', valign: 'top' });
  });
  T(`${name} · brand board${opts.isSample ? ' · sample data' : ''} · made with Clubkit`, { x: 0, y: 1305, w: W, h: 28, size: 18, color: pickOn(paper, all) });
  slide.addNotes(`${opts.isSample ? 'SAMPLE: made from Clubkit sample data, not an AI result.\n' : ''}Brand board. The logo (if shown) is used exactly as supplied. Post templates follow on the next slides.`);
}
