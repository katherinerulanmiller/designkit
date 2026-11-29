// Reusable display template: takes a kit object (see sample-kit.js for the shape)
// and draws it. The same function will render sample data, API results and edited kits.
//
// Safety: API text is only ever inserted with textContent (never innerHTML), and
// colors/fonts are validated before use. A model can't smuggle HTML or CSS into the page.

import { renderPost } from './post-render.js';
import { renderBrandBoard } from './brand-board.js';

const HEX = /^#[0-9a-fA-F]{6}$/;
const safeHex = (v, fallback = '#888888') => (typeof v === 'string' && HEX.test(v) ? v : fallback);
const safeFont = (v, fallback) => (typeof v === 'string' && /^[A-Za-z0-9 \-]{1,40}$/.test(v) ? v : fallback);

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c == null) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

// ---------- contrast (WCAG formula) ----------
function luminance(hex) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
function grade(ratio) {
  if (ratio >= 7) return { label: 'Great for any text', cls: 'great' };
  if (ratio >= 4.5) return { label: 'Good for body text', cls: 'good' };
  if (ratio >= 3) return { label: 'Large text only', cls: 'large' };
  return { label: 'Shapes only, no text', cls: 'shapes' };
}
function bestText(bg, candidates) {
  return candidates.reduce((best, c) => (contrastRatio(bg, c) > contrastRatio(bg, best) ? c : best));
}

// ---------- fonts ----------
function loadFonts(families) {
  families.forEach((family, i) => {
    const id = `kit-font-${family.replace(/\s+/g, '-')}`;
    if (document.getElementById(id)) return;
    const name = encodeURIComponent(family).replace(/%20/g, '+');
    const link = h('link', { id, rel: 'stylesheet', href: `https://fonts.googleapis.com/css2?family=${name}:wght@400;700&display=swap` });
    // Some fonts only have one weight; retry with the plain family if the weighted request fails.
    link.onerror = () => { link.onerror = null; link.href = `https://fonts.googleapis.com/css2?family=${name}&display=swap`; };
    document.head.append(link);
  });
}

// ---------- motif drawings (fixed vocabulary, colors validated) ----------
function motifSvg(shape, c1, c2, bg) {
  const parts = {
    circle: `<circle cx="42" cy="60" r="28" fill="${c1}"/><circle cx="78" cy="60" r="28" fill="${c2}" fill-opacity=".9"/>`,
    arch: `<path d="M14 108V58a22 22 0 0 1 44 0v50z" fill="${c1}"/><path d="M62 108V58a22 22 0 0 1 44 0v50z" fill="${c2}"/>`,
    wave: `<path d="M0 40q15-18 30 0t30 0 30 0 30 0" fill="none" stroke="${c1}" stroke-width="9"/><path d="M0 76q15-18 30 0t30 0 30 0 30 0" fill="none" stroke="${c2}" stroke-width="9"/>`,
    stripes: [16, 38, 60, 82].map((y, i) => `<rect x="0" y="${y}" width="120" height="12" fill="${i % 2 ? c2 : c1}"/>`).join(''),
    dots: [20, 50, 80, 110].flatMap((x, i) => [24, 54, 84].map((y, j) => `<circle cx="${x - 5}" cy="${y + (i % 2) * 8}" r="7" fill="${(i + j) % 3 === 0 ? c2 : c1}"/>`)).join(''),
    grid: `<g stroke="${c1}" stroke-width="5">${[30, 60, 90].map((p) => `<line x1="${p}" y1="10" x2="${p}" y2="110"/><line x1="10" y1="${p}" x2="110" y2="${p}"/>`).join('')}</g><rect x="64" y="64" width="24" height="24" fill="${c2}"/>`,
    triangle: `<path d="M10 100 40 30l30 70z" fill="${c1}"/><path d="M50 100 80 40l30 60z" fill="${c2}"/>`,
    zigzag: `<polyline points="0,40 20,20 40,40 60,20 80,40 100,20 120,40" fill="none" stroke="${c1}" stroke-width="8"/><polyline points="0,84 20,64 40,84 60,64 80,84 100,64 120,84" fill="none" stroke="${c2}" stroke-width="8"/>`,
  };
  const body = parts[shape] || parts.circle;
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" role="img" aria-hidden="true"><rect width="120" height="120" fill="${bg}"/>${body}</svg>`;
  return document.importNode(new DOMParser().parseFromString(xml, 'image/svg+xml').documentElement, true);
}

// ---------- main renderer ----------
export function renderKit(kit, root, options = {}) {
  root.replaceChildren();

  const colors = kit?.palette?.colors || [];
  const pick = (role, fallback) => safeHex((colors.find((c) => c.role === role) || {}).hex, fallback);
  const dom = pick('dominant', '#222222');
  const sec = pick('secondary', '#DDDDDD');
  const acc = pick('accent', '#D33F3F');
  const neu = pick('neutral', '#FFFFFF');
  const headFont = safeFont(kit?.typography?.heading?.family, 'Georgia');
  const bodyFont = safeFont(kit?.typography?.body?.family, 'Arial');
  loadFonts([headFont, bodyFont]);

  // Provenance: what the organization provided vs. what was suggested. Only for live kits.
  const provided = options.provided;
  const providedHexes = new Set((provided?.colors || []).map((c) => String(c.hex).toUpperCase()));
  const sameFont = (a, b) => a && b && a.trim().toLowerCase() === b.trim().toLowerCase();
  const tag = (isProvided) => (provided ? h('span', { class: `tag ${isProvided ? 'tag-provided' : 'tag-suggested'}` }, isProvided ? 'Provided by you' : 'Suggested') : null);
  const logoSrc = typeof provided?.logo === 'string' && provided.logo.startsWith('data:image/') ? provided.logo : null;

  root.style.setProperty('--k-dom', dom);
  root.style.setProperty('--k-sec', sec);
  root.style.setProperty('--k-acc', acc);
  root.style.setProperty('--k-neu', neu);
  root.style.setProperty('--k-head', `'${headFont}', Georgia, serif`);
  root.style.setProperty('--k-body', `'${bodyFont}', system-ui, sans-serif`);

  // Source label: always say where the data came from.
  const meta = kit?.meta || {};
  const isSample = meta.source !== 'api';
  const isOfficialApi = !isSample && meta.provider === 'Hopscotch Labs';
  const bannerText = isSample ? 'Sample kit' : isOfficialApi ? 'Live kit from Hopscotch Labs' : 'Kit from a test server';
  root.append(h('div', { class: `source-banner ${isSample ? 'is-sample' : isOfficialApi ? 'is-api' : 'is-test'}`, role: 'status' }, bannerText));

  root.append(h('div', { class: 'bb-actions' },
    h('button', { type: 'button', class: 'secondary small', id: 'btn-print-board' }, 'Save brand board as PDF')));
  root.append(renderBrandBoard(kit, { logo: options.provided?.logo || null, posts: options.posts ?? kit?.posts ?? [], sample: isSample }));

  if (options.warnings?.length) {
    root.append(h('div', { class: 'k-warnings' },
      h('h3', {}, 'Check before using'),
      h('ul', {}, options.warnings.map((w) => h('li', {}, w)))));
  }
  root.append(renderPostsSection(kit, options.posts ?? kit?.posts ?? null, options));

  const details = h('details', { class: 'k-section' }, h('summary', {}, 'Design details'));
  if (!isSample && options.review) {
    const verdict = !options.review.final ? 'Not reviewed' :
      options.review.final.verdict === 'pass' ? 'Passed review' : 'Some issues remain';
    root.append(h('details', { class: 'k-section' }, h('summary', {}, `Agent review · ${verdict}`),
      renderReviewSection(options.review, options.timeline || [])));
  }
  root.append(details);
  root.append(renderAgentMap());
  if (!isSample && (meta.model || meta.responseId || meta.requestId)) {
    details.append(h('p', { class: 'k-ids' },
      [meta.model, meta.responseId && `Response ID: ${meta.responseId}`, meta.requestId && `Request ID: ${meta.requestId}`].filter(Boolean).join(' · ')));
  }

  // Identity
  details.append(
    h('header', { class: 'k-identity' },
      logoSrc && h('div', { class: 'k-logo' }, h('img', { src: logoSrc, alt: 'Your logo, as supplied' }), h('span', { class: 'tag tag-provided' }, 'Your logo, as supplied')),
      h('h2', { class: 'k-name' }, kit?.identity?.name || 'Untitled organization'),
      kit?.identity?.descriptor && h('p', { class: 'k-descriptor' }, kit.identity.descriptor),
      h('p', { class: 'k-concept' }, kit?.identity?.concept || ''),
      h('p', { class: 'k-why' }, h('strong', {}, 'Why this fits: '), kit?.identity?.whyItFits || '')
    )
  );

  // Palette: 60/30/10 bar, swatches, contrast checks
  const bar = h('div', { class: 'k-bar', role: 'img', 'aria-label': 'Color balance: about 60 percent dominant, 30 percent secondary, 10 percent accent' },
    h('div', { style: `flex:60;background:${dom};color:${bestText(dom, [neu, sec, acc])}` }, '60% dominant'),
    h('div', { style: `flex:30;background:${sec};color:${bestText(sec, [dom, neu])}` }, '30% secondary'),
    h('div', { style: `flex:10;background:${acc};color:${bestText(acc, [dom, neu])}` }, '10%')
  );
  const swatches = colors.map((c) => {
    const hex = safeHex(c.hex);
    return h('li', { class: 'k-swatch' },
      h('div', { class: 'k-chip', style: `background:${hex};color:${bestText(hex, ['#000000', '#FFFFFF'])}` }, hex.toUpperCase()),
      h('div', {},
        h('h4', {}, `${c.name || c.role} `, h('span', { class: 'k-role' }, `(${c.role})`)),
        tag(providedHexes.has(hex.toUpperCase())),
        h('p', {}, c.usage),
        h('p', { class: 'k-muted' }, c.why))
    );
  });

  const textColors = [['neutral', neu], ['dominant', dom], ['secondary', sec], ['accent', acc]];
  const bgs = [['dominant', dom], ['secondary', sec], ['neutral', neu]];
  const checks = [];
  for (const [bn, bhex] of bgs) {
    for (const [tn, thex] of textColors) {
      if (bn === tn) continue;
      const r = contrastRatio(bhex, thex);
      const g = grade(r);
      checks.push(h('li', { class: `k-check ${g.cls}` },
        h('span', { class: 'k-sample', style: `background:${bhex};color:${thex}` }, 'Aa'),
        h('span', {}, `${tn} text on ${bn}: `, h('strong', {}, `${(Math.floor(r * 10) / 10).toFixed(1)}:1`), ` ${g.label}`)));
    }
  }

  details.append(
    h('section', { class: 'k-section' },
      h('h3', {}, 'Colors'),
      h('p', { class: 'k-muted' }, kit?.palette?.balanceNote || ''),
      bar,
      h('ul', { class: 'k-swatches' }, swatches),
      h('h4', { class: 'k-sub' }, 'Contrast checks (calculated in your browser)'),
      h('ul', { class: 'k-checks' }, checks)
    )
  );

  // Typography
  const t = kit?.typography || {};
  details.append(
    h('section', { class: 'k-section' },
      h('h3', {}, 'Fonts'),
      h('div', { class: 'k-fonts' },
        h('div', { class: 'k-font' },
          h('p', { class: 'k-font-name' }, `Headings: ${headFont} `, tag(sameFont(headFont, provided?.fonts?.heading))),
          h('p', { class: 'k-font-head' }, kit?.identity?.name || 'Headline example'),
          h('p', { class: 'k-muted' }, t.heading?.why)),
        h('div', { class: 'k-font' },
          h('p', { class: 'k-font-name' }, `Body: ${bodyFont} `, tag(sameFont(bodyFont, provided?.fonts?.body))),
          h('p', { class: 'k-font-body' }, 'Short, clear sentences keep captions readable on a phone screen.'),
          h('p', { class: 'k-muted' }, t.body?.why))
      ),
      h('table', { class: 'k-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Level'), h('th', {}, 'Size'), h('th', {}, 'Use'))),
        h('tbody', {}, (t.hierarchy || []).map((r) => h('tr', {}, h('td', {}, r.level), h('td', {}, r.size), h('td', {}, r.usage))))
      )
    )
  );

  // Motifs
  details.append(
    h('section', { class: 'k-section' },
      h('h3', {}, 'Graphic motifs'),
      h('ul', { class: 'k-motifs' }, (kit?.motifs || []).map((m) =>
        h('li', { class: 'k-motif' },
          motifSvg(m.shape, dom, acc, sec),
          h('h4', {}, m.name),
          h('p', {}, m.usage),
          h('p', { class: 'k-muted' }, `Inspired by: ${m.inspiredBy}`)))
      )
    )
  );

  // Guidelines
  const byCat = {};
  (kit?.guidelines || []).forEach((g) => { (byCat[g.category] ||= []).push(g.rule); });
  details.append(
    h('section', { class: 'k-section' },
      h('h3', {}, 'Design guidelines'),
      h('dl', { class: 'k-guides' }, Object.entries(byCat).flatMap(([cat, rules]) => [h('dt', {}, cat), ...rules.map((r) => h('dd', {}, r))])),
      (kit?.avoid || []).length > 0 && h('div', { class: 'k-avoid' }, h('h4', {}, 'Avoid'), h('ul', {}, kit.avoid.map((a) => h('li', {}, a))))
    )
  );
}

function renderAgentMap() {
  const agents = [
    ['Designer', 'Drafts the brand kit'],
    ['Critic', 'Checks the kit against your brief'],
    ['Art Director', 'Builds the post templates'],
  ];
  return h('details', { class: 'k-section' }, h('summary', {}, 'How the agents work'),
    h('p', { class: 'k-muted' }, 'Start with your brief or findings you kept from Brand Scout.'),
    h('ol', { class: 'agent-map' }, agents.map(([name, job]) =>
      h('li', {}, h('strong', {}, name), h('span', {}, job)))),
    h('p', { class: 'k-muted' }, 'If the Designer revises the kit, the Critic re-checks it while the Art Director builds posts. Both use the same revision.'));
}

// ---------- the Critic's report ----------
const TYPE_LABEL = {
  invented_fact: 'Invented fact', generic: 'Too generic', imitation: 'Imitation', ignored_brief: 'Ignores your brief',
  changed_provided: 'Changed your colors or fonts', readability: 'Readability', other: 'Other',
};
function issueList(issues) {
  return h('ul', { class: 'r-issues' }, issues.map((i) => h('li', { class: `r-issue sev-${i.severity}` },
    h('p', { class: 'r-issue-head' }, h('span', { class: `sev sev-${i.severity}` }, i.severity), ' ', TYPE_LABEL[i.type] || i.type),
    h('p', { class: 'r-where' }, i.where),
    h('p', {}, i.problem),
    h('p', { class: 'r-fix' }, h('strong', {}, 'Fix: '), i.fix))));
}
function renderReviewSection(review, timeline) {
  const final = review.final;
  const verdict = !final ? 'Not reviewed' : final.verdict === 'pass' ? 'Passed review' : 'Some issues remain';
  const cls = !final ? 'is-none' : final.verdict === 'pass' ? 'is-pass' : 'is-warn';
  const sec = h('section', { class: `k-section r-review ${cls}` },
    h('div', { class: 'r-top' },
      h('h3', {}, 'Agent review'),
      h('span', { class: `r-verdict ${cls}` }, verdict)),
    timeline.length > 0 && h('ol', { class: 'r-steps' }, timeline.map((t) => h('li', { class: `is-${t.status}` },
      h('strong', {}, t.agent), ` ${t.label}`, t.ms ? h('span', { class: 'r-ms' }, ` ${Math.round(t.ms / 1000)} s`) : null, t.note ? h('span', { class: 'r-ms' }, ` · ${t.note}`) : null))),
    ...review.notes.map((n) => h('p', { class: 'r-note' }, n)));

  if (review.first) {
    if (review.revised) {
      sec.append(h('h4', {}, `First draft: the Critic flagged ${review.first.issues.length} issue${review.first.issues.length === 1 ? '' : 's'}`),
        h('p', { class: 'k-muted' }, review.first.summary), issueList(review.first.issues),
        h('p', { class: 'r-note' }, 'The Designer revised the kit to address these. The kit below is the revision.'));
    }
    if (final) {
      sec.append(h('h4', {}, review.revised ? 'After revision' : 'Review'), h('p', { class: 'k-muted' }, final.summary));
      if (final.issues.length) sec.append(issueList(final.issues));
      if (final.strengths?.length) sec.append(h('p', { class: 'r-strengths' }, h('strong', {}, 'What works: '), final.strengths.join(' · ')));
    }
  }
  if (review.criticModel) sec.append(h('p', { class: 'r-model' }, `Critic: ${review.criticModel}. The Critic is an AI too and can miss things, so read the kit yourself before using it.`));
  return sec;
}

// ---------- post templates ----------
export function renderPostsSection(kit, posts, options = {}) {
  const isSample = kit?.meta?.source !== 'api';
  const sec = h('section', { class: 'k-section', id: 'k-posts-section' },
    h('div', { class: 'k-posts-head' },
      h('h3', {}, 'Post templates'),
      h('div', { class: 'k-posts-actions' },
        !isSample && h('button', { type: 'button', class: 'secondary small', id: 'btn-redesign-posts' }, 'Redesign posts'),
        posts?.length ? h('button', { type: 'button', class: 'secondary small', id: 'btn-export-pptx' }, 'Download PowerPoint') : null,
        posts?.length ? h('button', { type: 'button', class: 'secondary small', id: 'btn-export-slides' }, 'Open in Google Slides') : null)),
    h('div', { id: 'export-msg', class: 'export-msg', 'aria-live': 'polite', hidden: '' }),
    posts?.length && h('p', { class: 'k-muted' }, 'Replace [placeholders] before posting.'));
  if (options.postNote) sec.append(h('p', { class: 'r-note' }, options.postNote));
  if (options.postWarnings?.length) sec.append(h('div', { class: 'k-warnings' }, h('h3', {}, 'Check before using'), h('ul', {}, options.postWarnings.map((w) => h('li', {}, w)))));
  if (!posts?.length) {
    if (!options.postNote) sec.append(h('p', { class: 'r-note' }, 'No post templates yet.'));
    return sec;
  }
  const grid = h('div', { class: 'k-posts' });
  for (const spec of posts) {
    const { el, notes } = renderPost(spec, kit, { logo: options.provided?.logo || null, orgName: kit?.identity?.name });
    grid.append(h('figure', { class: 'k-post-card' },
      el,
      h('figcaption', {},
        h('p', { class: 'k-post-name' }, spec.name),
        spec.photoNeeded && spec.photoNeeded !== 'none' ? h('p', { class: 'k-post-meta' }, `Photo: ${spec.photoNeeded}`) : null,
        notes.length > 0 && h('details', {}, h('summary', { class: 'k-post-meta' }, 'Readability notes'),
          ...notes.map((n) => h('p', { class: 'k-post-fix' }, n))))));
  }
  sec.append(grid);
  return sec;
}
