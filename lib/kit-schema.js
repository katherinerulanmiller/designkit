// The brand-kit "contract". The same schema is (1) sent to the model as a structured-output
// request when the model supports it, and (2) used to validate every response before the UI sees it.
// It sticks to the subset that strict modes accept: every field required, no extra fields,
// no min/max/pattern keywords. Those extra rules are checked in code below instead.
import Ajv from 'ajv';
import { lockedChoices } from './brief.js';

export const ROLES = ['dominant', 'secondary', 'accent', 'neutral'];
export const SHAPES = ['circle', 'arch', 'wave', 'stripes', 'dots', 'grid', 'triangle', 'zigzag'];
export const CATEGORIES = ['contrast', 'typography', 'spacing', 'layout', 'imagery', 'motifs'];

const str = (description) => (description ? { type: 'string', description } : { type: 'string' });
const obj = (properties) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
const list = (items, description) => ({ type: 'array', items, ...(description ? { description } : {}) });

export const KIT_SCHEMA = obj({
  identity: obj({
    name: str('The organization name exactly as given in the brief'),
    descriptor: str('One plain sentence saying what the organization is'),
    concept: str('The central visual idea of this identity, in one or two sentences'),
    whyItFits: str('Why this concept fits this specific organization, citing the brief'),
  }),
  palette: obj({
    balanceNote: str('Which color fills the 60, 30 and 10 percent roles, and how flexible that is'),
    colors: list(obj({
      role: { type: 'string', enum: ROLES },
      name: str('A short evocative color name tied to the organization'),
      hex: str('#RRGGBB'),
      usage: str('Where this color goes in a post'),
      why: str('Why this color fits this organization'),
    }), 'Exactly four colors, one per role'),
  }),
  typography: obj({
    heading: obj({ family: str('Exact Google Fonts family name'), why: str() }),
    body: obj({ family: str('Exact Google Fonts family name'), why: str() }),
    hierarchy: list(obj({ level: str(), size: str('Size on a 1080 px wide post'), usage: str() }), '3 to 5 levels'),
  }),
  motifs: list(obj({
    name: str(),
    shape: { type: 'string', enum: SHAPES },
    inspiredBy: str('The specific reference from the brief this motif comes from'),
    usage: str(),
  }), '2 to 4 motifs'),
  guidelines: list(obj({ category: { type: 'string', enum: CATEGORIES }, rule: str() }), '6 to 10 practical rules'),
  avoid: list(str(), '2 to 5 things to avoid'),
});

const ajv = new Ajv({ allErrors: true, strict: false });

export const WEBSITE_CLAIMS_SCHEMA = obj({ claims: list(obj({
  title: str(), explanation: str(), evidenceIds: list(str()),
})) });
// Each scan supplies its own allowed color and type choices to the gateway.
const identityShape = obj({ color: str(), font: str() });
export const validIdentityShape = ajv.compile(identityShape);
export function identitySelectionSchema(options) {
  const choice = kind => ({ type: 'string', enum: ['none', ...options[kind].map(option => option.key)] });
  return obj({ color: choice('color'), font: choice('font') });
}

export const WEBSITE_REVIEW_SCHEMA = obj({ accepted: list(str()) });
const checkWebsiteClaims = ajv.compile(WEBSITE_CLAIMS_SCHEMA);
const checkWebsiteReview = ajv.compile(WEBSITE_REVIEW_SCHEMA);

export function validWebsiteClaims(data, ids, limit) {
  return checkWebsiteClaims(data) && data.claims.length <= limit && data.claims.every(claim =>
    claim.title.trim() && claim.title.length <= 100 && claim.explanation.trim() && claim.explanation.length <= 260 &&
    claim.evidenceIds.length > 0 && claim.evidenceIds.length <= 4 && claim.evidenceIds.every(id => ids.has(id)));
}

export function validWebsiteReview(data, ids) {
  return checkWebsiteReview(data) && data.accepted.length <= ids.size &&
    new Set(data.accepted).size === data.accepted.length && data.accepted.every(id => ids.has(id));
}

export const VISUAL_CHANGES_SCHEMA = obj({ changes: list(obj({
  title: str(), desktopId: str(), desktopNote: str(), mobileId: str(), mobileNote: str(),
})) });
const checkVisualChanges = ajv.compile(VISUAL_CHANGES_SCHEMA);
function validCaptions({title, desktopNote, mobileNote}) {
  return [title, desktopNote, mobileNote].every(text => text.trim()) &&
    title.length <= 72 && desktopNote.length <= 160 && mobileNote.length <= 160;
}
export function validVisualChanges(data, frames) {
  if (!checkVisualChanges(data) || data.changes.length > 3) return false;
  const pairs = new Set();
  return data.changes.every(change => {
    const pair = change.desktopId + '/' + change.mobileId;
    if (pairs.has(pair)) return false;
    pairs.add(pair);
    return validCaptions(change) &&
      frames[0].regions.some(region => region.id === change.desktopId) &&
      frames[1].regions.some(region => region.id === change.mobileId);
  });
}

// Every word of every requested fragment must be covered by the review, including qualifiers.
const location = { type: 'string', enum: ['same', 'different', 'uncertain'] };
const visibleChange = { type: 'string', enum: ['visible', 'unchanged', 'uncertain'] };
const clauseChecks = list(obj({ partId: str(), quote: str(),
  status: { type: 'string', enum: ['supported', 'contradicted', 'uncertain'] }, evidence: str() }));
export const VISUAL_REVIEW_SCHEMA = obj({ reviews: list(obj({
  id: str(), location, change: visibleChange, checks: clauseChecks,
})) });
const checkVisualReview = ajv.compile(VISUAL_REVIEW_SCHEMA);
function coversParts(checks, parts) {
  if (checks.length > 60 || !checks.every(check => parts.some(part => part.id === check.partId) &&
      check.quote.trim() && check.quote.length <= 160 && check.evidence.trim() && check.evidence.length <= 300)) return false;
  const words = text => text.normalize('NFC').trim().replace(/[.,;:!?]+$/u, '').replace(/\s+/gu, ' ');
  return parts.every(part => {
    const covered = checks.filter(check => check.partId === part.id);
    return covered.length && words(covered.map(check => check.quote).join(' ')) === words(part.text);
  });
}
export function validVisualReview(data, items) {
  if (!checkVisualReview(data) || data.reviews.length !== items.length ||
      new Set(data.reviews.map(review => review.id)).size !== items.length) return false;
  return data.reviews.every(review => {
    const item = items.find(candidate => candidate.id === review.id);
    return item && coversParts(review.checks, item.parts);
  });
}

// The optional edit is proposed text. It must pass a separate review before display.
export const HIGHLIGHT_REVIEW_SCHEMA = obj({
  location, change: visibleChange, faithful: { type: 'boolean' }, checks: clauseChecks,
  revision: list(obj({title: str(), desktopNote: str(), mobileNote: str()})),
});
const checkHighlightReview = ajv.compile(HIGHLIGHT_REVIEW_SCHEMA);
export function validHighlightReview(data, parts, mayRevise) {
  return checkHighlightReview(data) && coversParts(data.checks, parts) &&
    data.revision.length <= (mayRevise ? 1 : 0) && data.revision.every(validCaptions);
}

export const PRESENCE_SCHEMA = obj({ observations: list(obj({
  id: str(), state: { type: 'string', enum: ['visible', 'not_seen', 'uncertain'] },
  point: list({ type: 'integer' }), evidence: str(),
})) });
const checkPresence = ajv.compile(PRESENCE_SCHEMA);
export function validPresenceReview(data, queries, frames) {
  if (!checkPresence(data) || data.observations.length !== queries.length ||
      new Set(data.observations.map(row => row.id)).size !== queries.length) return false;
  return data.observations.every(row => {
    const query = queries.find(q => q.id === row.id);
    if (!query || !row.evidence.trim() || row.evidence.length > 300) return false;
    if (row.state !== 'visible') return row.point.length === 0;
    const {width,height} = frames.find(frame => frame.device === query.device).viewport;
    const [x,y] = row.point;
    return row.point.length === 2 && x >= 0 && x < width && y >= 0 && y < height;
  });
}

export const SCREENSHOT_FINDINGS_SCHEMA = obj({
  findings: list(obj({
    screenshot: { type: 'integer' },
    observation: str('One short observation about the visual style, graphics or type of post'),
  })),
});
const checkScreenshotFindings = ajv.compile(SCREENSHOT_FINDINGS_SCHEMA);

export function validScreenshotFindings(data, imageCount) {
  return checkScreenshotFindings(data) && data.findings.length <= 8 &&
    data.findings.every(({ screenshot, observation }) => screenshot >= 1 &&
      screenshot <= imageCount && observation.trim().length > 0 && observation.length <= 200);
}
const checkShape = ajv.compile(KIT_SCHEMA);

const HEX = /^#[0-9A-Fa-f]{6}$/;
const FONT = /^[A-Za-z0-9 \-]{1,40}$/;

// Returns { errors, warnings }. Errors block display; warnings are shown next to the result.
export function validateKit(kit, brief = {}) {
  const errors = [];
  const warnings = [];

  if (!checkShape(kit)) {
    for (const e of checkShape.errors.slice(0, 8)) errors.push(`${e.instancePath || 'kit'} ${e.message}`);
    return { errors, warnings };
  }

  for (const role of ROLES) {
    const n = kit.palette.colors.filter((c) => c.role === role).length;
    if (n !== 1) errors.push(`Palette needs exactly one ${role} color (got ${n}).`);
  }
  kit.palette.colors.forEach((c) => { if (!HEX.test(c.hex)) errors.push(`Color "${c.name}" has an invalid hex code: ${c.hex}`); });
  for (const which of ['heading', 'body']) {
    if (!FONT.test(kit.typography[which].family)) errors.push(`The ${which} font name is not a plain font family name.`);
  }
  if (kit.typography.heading.family === kit.typography.body.family) warnings.push('Heading and body use the same font family.');
  if (kit.motifs.length < 2 || kit.motifs.length > 4) errors.push(`Expected 2 to 4 motifs (got ${kit.motifs.length}).`);
  if (kit.typography.hierarchy.length < 3) errors.push('Expected at least 3 type hierarchy levels.');
  if (kit.guidelines.length < 4) errors.push('Expected at least 4 guidelines.');
  if (!kit.identity.name.trim()) errors.push('The kit has no organization name.');

  // Provided colors and fonts must come back exactly, so nothing is silently changed.
  if (brief.existing) {
    const { colors, fonts } = lockedChoices(brief);
    for (const c of colors) {
      const match = kit.palette.colors.find((k) => k.hex.toUpperCase() === c.hex);
      if (!match) errors.push(`Your color ${c.hex} is missing from the palette.`);
      else if (c.role !== 'any' && match.role !== c.role) errors.push(`Your color ${c.hex} should be the ${c.role} color but came back as ${match.role}.`);
    }
    const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
    if (fonts.heading && !same(kit.typography.heading.family, fonts.heading)) errors.push(`Your heading font ${fonts.heading} was replaced with ${kit.typography.heading.family}.`);
    if (fonts.body && !same(kit.typography.body.family, fonts.body)) errors.push(`Your body font ${fonts.body} was replaced with ${kit.typography.body.family}.`);
  }

  if (brief.orgName && kit.identity.name.trim().toLowerCase() !== brief.orgName.trim().toLowerCase()) {
    warnings.push(`The kit calls the organization "${kit.identity.name}" but your brief says "${brief.orgName}".`);
  }
  warnings.push(...factWarnings(kit, brief));
  return { errors, warnings };
}

// Finds years, quotations and counts in text that don't appear in the organization's facts.
// A quotation must open after a space or line start and close before a space or punctuation, so
// text *between* two separate quotes (e.g. the "pinks" request and the "color") is not mistaken for one.
// Quoting the organization's own brief is fine and is not flagged.
export function suspiciousDetails(texts, brief = {}) {
  const known = String(brief.facts || '').toLowerCase();
  const briefText = JSON.stringify(brief).toLowerCase();
  const found = new Set();
  const QUOTE = /(?:^|[\s(\[])[“"]([^”"\n]{15,}?)[”"](?=[\s.,;:!?)\]]|$)/g;
  const YEAR = /\b(?:19|20)\d{2}\b/g;
  const COUNT = /\b\d[\d,]*\+?\s+(?:members|people|students|volunteers|events|years|customers|donors|attendees|followers|meals|trees)\b/gi;
  for (const t of texts) {
    if (!t) continue;
    for (const m of t.matchAll(YEAR)) if (!known.includes(m[0])) found.add(m[0]);
    for (const m of t.matchAll(COUNT)) if (!known.includes(m[0].toLowerCase())) found.add(m[0]);
    for (const m of t.matchAll(QUOTE)) {
      const q = m[1].toLowerCase();
      if (!known.includes(q) && !briefText.includes(q)) found.add(`“${m[1]}”`);
    }
  }
  return [...found];
}

// A simple safety net for "never invent facts": flag years, quotes and counts
// that don't appear in the facts the organization provided. It can't catch everything.
function factWarnings(kit, brief) {
  const texts = [
    kit.identity.descriptor, kit.identity.concept, kit.identity.whyItFits, kit.palette.balanceNote,
    ...kit.palette.colors.flatMap((c) => [c.usage, c.why]),
    ...kit.motifs.flatMap((m) => [m.inspiredBy, m.usage]),
    ...kit.guidelines.map((g) => g.rule), ...kit.avoid,
  ];
  return suspiciousDetails(texts, brief).map((f) => `Check this detail before using it, it isn't in your facts: ${f}`);
}

// ---------- Critic agent ----------
export const ISSUE_TYPES = ['invented_fact', 'generic', 'imitation', 'ignored_brief', 'changed_provided', 'readability', 'other'];
export const CRITIC_SCHEMA = obj({
  verdict: { type: 'string', enum: ['pass', 'revise'] },
  summary: str('One or two plain sentences on the overall quality'),
  issues: list(obj({
    type: { type: 'string', enum: ISSUE_TYPES },
    severity: { type: 'string', enum: ['high', 'medium', 'low'] },
    where: str('The exact part of the kit, quoting its text'),
    problem: str('What is wrong, tied to the brief'),
    fix: str('A concrete change the designer should make'),
  }), 'Only real problems. Empty if there are none.'),
  strengths: list(str(), 'Up to 3 things that fit the organization well'),
});
const checkCritique = ajv.compile(CRITIC_SCHEMA);
export function validateCritique(c) {
  if (!checkCritique(c)) return checkCritique.errors.slice(0, 5).map((e) => `${e.instancePath || 'review'} ${e.message}`);
  return [];
}

// ---------- Art Director agent: post templates ----------
export const LAYOUTS = ['type-poster', 'photo-top', 'photo-full', 'split', 'quote', 'list'];
export const POSTS_SCHEMA = obj({
  templates: list(obj({
    name: str('Short template name, e.g. "Event announcement"'),
    contentType: str('One of the organization\'s content types'),
    purpose: str('What this post is for, in one sentence'),
    layout: { type: 'string', enum: LAYOUTS },
    background: { type: 'string', enum: ROLES },
    text: { type: 'string', enum: ROLES },
    accent: { type: 'string', enum: ['badge', 'underline', 'corner-block', 'none'] },
    motif: str('Exact name of one motif from the kit, or "none"'),
    motifPlacement: { type: 'string', enum: ['corner', 'edge', 'band', 'behind', 'none'] },
    motifScale: { type: 'string', enum: ['small', 'medium', 'large'] },
    photo: { type: 'string', enum: ['none', 'arch', 'circle', 'rounded', 'full-bleed'] },
    photoNeeded: str('The real photo the organization needs for this post, or "none"'),
    eyebrow: str('A short label above the headline'),
    headline: str('6 words or fewer'),
    subline: str('One short supporting line'),
    points: list(str(), 'Only for the list layout: 3 short points. Otherwise empty.'),
    headlineSize: { type: 'string', enum: ['xl', 'l', 'm'] },
    why: str('How this template uses the kit and suits this content type'),
  }), '4 to 6 templates, each a different layout where possible'),
});
const checkPosts = ajv.compile(POSTS_SCHEMA);
export function validatePosts(data, kit, brief = {}, { min = 3, max = 6 } = {}) {
  const errors = [];
  const warnings = [];
  if (!checkPosts(data)) return { errors: checkPosts.errors.slice(0, 6).map((e) => `${e.instancePath || 'posts'} ${e.message}`), warnings };
  const n = data.templates.length;
  if (n < min || n > max) errors.push(`Expected ${min === max ? min : `${min} to ${max}`} post templates (got ${n}).`);
  const motifNames = new Set(kit.motifs.map((m) => m.name.toLowerCase()));
  data.templates.forEach((t, i) => {
    const label = `Template ${i + 1} (${t.name})`;
    if (t.motif.toLowerCase() !== 'none' && !motifNames.has(t.motif.toLowerCase())) warnings.push(`${label} uses a motif that isn't in the kit: ${t.motif}. It will be drawn without a motif.`);
    if (t.headline.length > 70) warnings.push(`${label} has a long headline that may not fit.`);
    if (t.layout === 'list' && t.points.length < 2) warnings.push(`${label} is a list with fewer than 2 points.`);
    if (t.background === t.text) errors.push(`${label} uses the same color for text and background.`);
  });
  const accentBgs = data.templates.filter((t) => t.background === 'accent').length;
  if (accentBgs > 1) warnings.push(`${accentBgs} templates use the accent color as the background. The 10% accent works best on one at most.`);
  // Same fact safety net as the kit.
  const texts = data.templates.flatMap((t) => [t.eyebrow, t.headline, t.subline, ...t.points]);
  warnings.push(...suspiciousDetails(texts, brief).map((f) => `Check this detail in your posts, it isn't in your facts: ${f}`));
  return { errors, warnings };
}

// Tiny schema used by the setup check to test structured-output support cheaply.
export const PROBE_SCHEMA = obj({ ok: { type: 'boolean' }, color: str('A hex color like #1A2B3C') });

// Creative Manager specialists have a fixed set of roles and verified outputs.
const creativeRoles = ['Content Strategist', 'Art Director', 'Critic', 'Graphics Finder', 'Feed Planner'];
const feedPatterns = ['center-spotlight', 'diagonal', 'checkerboard', 'row-bands', 'frame', 'column-stripes'];
export const CREATIVE_PLAN_SCHEMA = obj({
  summary: str(),
  postCount: { type: 'integer' },
  assignments: list(obj({ role: { type: 'string', enum: creativeRoles }, task: str() })),
});
export const POST_COPY_SCHEMA = obj({
  concepts: list(obj({
    name: str(), contentType: str(), purpose: str(),
    eyebrow: str(), headline: str(), subline: str(), points: list(str()),
  })),
});
export const GRAPHICS_SELECTION_SCHEMA = obj({ selected: list(obj({ name: str(), reason: str() })) });
export const FEED_PLAN_SCHEMA = obj({
  pattern: { type: 'string', enum: feedPatterns },
  postOrder: list({ type: 'integer' }),
});
export const MANAGED_PHOTO_LABELS = [
  'none', '[Event photo]', '[Member portrait]', '[Team photo]', '[Product photo]', '[Venue photo]',
  '[Supplied photo]', '[Project photo]', '[Behind-the-scenes photo]',
];
export const MANAGED_POSTS_SCHEMA = obj({
  templates: list(obj({
    ...POSTS_SCHEMA.properties.templates.items.properties,
    photoNeeded: { type: 'string', enum: MANAGED_PHOTO_LABELS },
  }), 'One template per Content Strategist concept in the supplied order'),
});

const checkCreativePlan = ajv.compile(CREATIVE_PLAN_SCHEMA);
const checkPostCopy = ajv.compile(POST_COPY_SCHEMA);
const checkGraphicsSelection = ajv.compile(GRAPHICS_SELECTION_SCHEMA);
const checkFeedPlan = ajv.compile(FEED_PLAN_SCHEMA);

export function validateCreativePlan(plan, request) {
  if (!checkCreativePlan(plan) || plan.postCount < 1 || plan.postCount > 9) return ['Expected a plan for one to nine posts.'];
  const roles = new Set(plan.assignments.map(({role}) => role));
  if (roles.size !== plan.assignments.length || !creativeRoles.slice(0, 3).every((role) => roles.has(role))) {
    return ['Assign Content Strategist, Art Director and Critic exactly once.'];
  }
  if (roles.has('Feed Planner') !== (plan.postCount === 9)) return ['Assign the Feed Planner for nine-post campaigns only.'];
  if (/\b(?:nine|9)[ -]posts?\b/i.test(request) && plan.postCount !== 9) return ['A nine-post request needs nine posts.'];
  if (!plan.summary.trim() || plan.summary.length > 400 ||
      plan.assignments.some(({task}) => !task.trim() || task.length > 200)) return ['Keep the plan and assignments brief.'];
  return [];
}

export function validatePostCopy(data, count, brief, allowedCopy) {
  if (!checkPostCopy(data) || data.concepts.length !== count) return ['Expected one copy concept per planned post.'];
  const normalize = (value) => String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  const facts = normalize(brief.facts);
  const approved = new Set([...allowedCopy, brief.orgName].map(normalize));
  const supported = (text) => {
    const value = normalize(text);
    if (!value || approved.has(value)) return true;
    const literal = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^\\p{L}\\p{N}])${literal}(?:$|[^\\p{L}\\p{N}])`, 'u').test(facts);
  };

  for (const [i, concept] of data.concepts.entries()) {
    const { name, contentType, purpose, eyebrow, headline, subline, points } = concept;
    if (![name, contentType, purpose, headline].every((field) => field.trim()) ||
        name.length > 70 || contentType.length > 70 || purpose.length > 180 || headline.length > 70 ||
        ![0, 3].includes(points.length) || points.some((point) => !point.trim())) {
      return [`Post ${i + 1} needs a name, content type, purpose and short headline. Lists need three points.`];
    }
    if ([eyebrow, headline, subline, ...points].some((text) => text.length > 150 || !supported(text))) {
      return [`Post ${i + 1} contains copy not found in your facts or approved placeholders.`];
    }
  }
  return [];
}

export function validateGraphicsSelection(data, kit) {
  if (!checkGraphicsSelection(data) || data.selected.length > 3) return ['Select up to three kit motifs.'];
  const names = new Set(kit.motifs.map(({name}) => name));
  if (data.selected.some(({name, reason}) => !names.has(name) || !reason.trim() || reason.length > 200) ||
      new Set(data.selected.map(({name}) => name)).size !== data.selected.length) return ['Use each selected kit motif only once.'];
  return [];
}

export function validateFeedPlan(data) {
  if (!checkFeedPlan(data) || data.postOrder.length !== 9 || new Set(data.postOrder).size !== 9 ||
      data.postOrder.some((n) => n < 1 || n > 9)) return ['Use each of the nine post indices exactly once.'];
  return [];
}
