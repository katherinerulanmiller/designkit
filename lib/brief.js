// Checks and trims the brief the browser sends, so the server only forwards sensible input.
const TEXT_FIELDS = ['orgName', 'orgType', 'mission', 'audience', 'personalityNotes', 'styleNotes', 'preferredColors', 'avoid', 'references', 'facts'];
const LIST_FIELDS = ['personalityTraits', 'styleChoices', 'contentTypes', 'mostOften'];
const REQUIRED = { orgName: 'organization name', mission: 'mission' };
const COLOR_ROLES = ['any', 'dominant', 'secondary', 'accent', 'neutral'];
const pick = (v, allowed) => (allowed.includes(v) ? v : '');
const text = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function cleanBrief(input) {
  const problems = [];
  if (!input || typeof input !== 'object') return { problems: ['No brief was sent.'] };
  const brief = {};
  for (const f of TEXT_FIELDS) {
    if (typeof input[f] === 'string' && input[f].trim().length > 2000) problems.push(`The ${f} field is too long (2000 characters max).`);
    brief[f] = text(input[f]);
  }
  for (const f of LIST_FIELDS) {
    brief[f] = Array.isArray(input[f]) ? input[f].filter((x) => typeof x === 'string').map((x) => x.slice(0, 60)).slice(0, 12) : [];
  }

  // Existing branding the organization already has.
  const ex = input.existing && typeof input.existing === 'object' ? input.existing : {};
  const colors = (Array.isArray(ex.colors) ? ex.colors : [])
    .filter((c) => c && /^#[0-9A-Fa-f]{6}$/.test(c.hex))
    .map((c) => ({ hex: c.hex.toUpperCase(), role: pick(c.role, COLOR_ROLES) || 'any' }))
    .slice(0, 4);
  const roles = colors.map((c) => c.role).filter((r) => r !== 'any');
  if (new Set(roles).size !== roles.length) problems.push('Two of your colors have the same role. Give each role to only one color.');
  const font = (v) => (typeof v === 'string' && /^[A-Za-z0-9 \-]{0,40}$/.test(v.trim()) ? v.trim() : '');
  brief.existing = {
    startingPoint: pick(ex.startingPoint, ['full', 'some', 'scratch']),
    direction: pick(ex.direction, ['keep', 'refine', 'explore']),
    hasLogo: ex.hasLogo === true,
    colorChoice: pick(ex.colorChoice, ['have', 'suggest', 'undecided']),
    colors,
    fontChoice: pick(ex.fontChoice, ['have', 'suggest', 'undecided']),
    fonts: { heading: font(ex.fonts?.heading), body: font(ex.fonts?.body) },
    // The organization's own description of its brand guide or past posts.
    brandNotes: text(ex.brandNotes ?? [ex.brandGuideNotes, ex.currentPostsNotes].filter(Boolean).join('\n')),
  };

  for (const [f, label] of Object.entries(REQUIRED)) if (!brief[f]) problems.push(`Add your ${label}.`);
  if (brief.contentTypes.length === 0) problems.push('Choose at least one content type.');
  return { brief, problems };
}

// Colors and fonts the kit must keep exactly: everything provided, unless the
// organization chose to explore a new direction.
export function lockedChoices(brief) {
  const ex = brief.existing || {};
  const locked = ex.direction !== 'explore';
  return {
    locked,
    colors: locked ? ex.colors || [] : [],
    fonts: locked ? ex.fonts || { heading: '', body: '' } : { heading: '', body: '' },
  };
}
