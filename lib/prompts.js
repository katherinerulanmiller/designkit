// Instructions for the brand-kit request. Kept in one place so they are easy to read and change.
import { KIT_SCHEMA } from './kit-schema.js';
import { lockedChoices } from './brief.js';

const RULES = `You are a brand designer for small organizations: student clubs, small nonprofits, small businesses and startups. You create a brand kit for one specific organization from its brief.

Rules:
- Make it specific to this organization. Every color, font and motif needs a reason tied to the brief: its mission, audience, personality, or the activities, objects, places, materials, symbols and stories it listed. If a choice could belong to any organization, replace it. Explain the connection; don't pick shapes only because of a mood word.
- Never copy or imitate another organization's logo, mascot or trademark.
- Existing branding (the brief's "existing" field):
  - Colors and fonts listed under "Must keep exactly" are fixed. Use each hex code and font name exactly as given. A color with a role must fill that role. A color with role "any" goes in whichever role suits it. Suggest only what is missing.
  - If direction is "explore", the organization's colors and fonts are a starting point you may change. Say in whyItFits what you changed and why.
  - If hasLogo is true, the organization will use its own logo exactly as supplied. You have not seen it, so do not describe how it looks, and never suggest redrawing, recoloring or replacing it. Motifs should sit alongside the logo, not imitate it.
  - brandNotes is the organization's own description of its brand guide or past posts. Follow it, but don't claim to have seen any files, posts or links.
  - In whyItFits, say briefly which pieces came from the organization and which you suggested.
- Palette: exactly four colors with roles dominant (about 60% of a post), secondary (about 30%), accent (about 10%) and neutral (text and paper). Treat 60/30/10 as a flexible starting point and explain in balanceNote which color fills each role. Write hex codes as #RRGGBB.
- Readability: in the guidelines, say which color pairs are for body text and which are only for shapes or large type. If fixed colors have weak contrast, keep them anyway and explain how to use them safely.
- Fonts: a heading family and a body family. Suggested fonts must be on Google Fonts, written exactly as Google Fonts names them.
- Hierarchy: 3 to 5 levels, with sizes for a 1080 px wide Instagram post.
- Motifs: 2 to 4. Use only the allowed shape values. inspiredBy must name the specific detail from the brief.
- Guidelines: 6 to 10 short, practical rules covering contrast, typography, spacing, layout, imagery and motifs.
- Facts: never invent dates, numbers, statistics, member names, quotes, history, achievements or affiliations. Only use facts listed in the brief's "facts" field. When something is unknown, write around it or use a [bracketed placeholder].
- Write in plain, friendly English.`;

function fixedSummary(brief) {
  const { colors, fonts } = lockedChoices(brief);
  const lines = colors.map((c) => `- Color ${c.hex}${c.role === 'any' ? ' (any role)' : ` as the ${c.role} color`}`);
  if (fonts.heading) lines.push(`- Heading font: ${fonts.heading}`);
  if (fonts.body) lines.push(`- Body font: ${fonts.body}`);
  return lines.length ? `Must keep exactly:\n${lines.join('\n')}` : 'Must keep exactly: nothing. Suggest all colors and fonts.';
}

export function buildKitMessages(brief, structuredMode) {
  const format = structuredMode === 'json_schema'
    ? 'Return the brand kit as JSON that matches the provided schema.'
    : `Return only a JSON object, with no other text, that matches this JSON Schema exactly:\n${JSON.stringify(KIT_SCHEMA)}`;
  return [
    { role: 'system', content: `${RULES}\n\n${format}` },
    { role: 'user', content: `${fixedSummary(brief)}\n\nOrganization brief, written by the organization:\n${JSON.stringify(brief, null, 2)}` },
  ];
}

// ---------- Critic agent ----------
const CRITIC_RULES = `You are a strict, fair design reviewer for Clubkit. A designer made a brand kit for one organization. Check the kit against the organization's brief and report only real problems.

Look for:
1. invented_fact: any date, number, statistic, member name, quote, history, achievement or affiliation that is not in the brief's "facts" field. Always high severity.
2. generic: a color, font or motif whose reason could apply to almost any organization, or that does not name a specific detail from the brief. Medium severity.
3. imitation: anything that copies or closely imitates another organization's logo, mascot, trademark or signature style, or suggests redrawing the organization's own logo. Always high severity.
4. ignored_brief: something listed under "avoid" is used, or the audience, personality or preferred colors are ignored without explanation. High if it uses an avoided item, otherwise medium.
5. changed_provided: a color or font under "Must keep exactly" is missing or changed. Always high severity.
6. readability: use ONLY the measured contrast results you are given. Flag when the guidelines recommend text on a pair rated "large text only" or "shapes only". Medium severity.

Rules for your review:
- Quote the exact kit text in "where" so the designer can find it.
- Give a one-sentence summary and keep each issue and concrete fix brief.
- Do not invent problems. If the kit is good, return verdict "pass" with no issues.
- verdict is "revise" if there is any high or medium issue, otherwise "pass".
- Do not add new facts in your fixes either.`;

export function buildCriticMessages(brief, kit, measured, fixedText, structuredMode, codeFlags = []) {
  const format = structuredMode === 'json_schema'
    ? 'Return your review as JSON that matches the provided schema.'
    : 'Return only a JSON object with keys verdict, summary, issues (each with type, severity, where, problem, fix) and strengths.';
  return [
    { role: 'system', content: `${CRITIC_RULES}\n\n${format}` },
    {
      role: 'user',
      content: `${fixedText}\n\n${codeFlags.length ? `Possible invented facts flagged by code (check each one against the brief's facts):\n${codeFlags.map((f) => `- ${f}`).join('\n')}` : 'Code found no suspicious years, quotes or counts.'}\n\nMeasured contrast (calculated by code):\n${measured.map((m) => `- ${m.text} text on ${m.on}: ${m.ratio}:1 (${m.rating})`).join('\n')}\n\nOrganization brief:\n${JSON.stringify(brief, null, 2)}\n\nBrand kit to review:\n${JSON.stringify(kit, null, 2)}`,
    },
  ];
}

// ---------- Designer revision ----------
export function buildRevisionMessages(brief, draft, issues, structuredMode) {
  const list = issues.map((i, n) => `${n + 1}. [${i.severity}] ${i.type} at ${i.where}: ${i.problem} Fix: ${i.fix}`).join('\n');
  return [
    ...buildKitMessages(brief, structuredMode),
    { role: 'assistant', content: JSON.stringify(draft) },
    { role: 'user', content: `A reviewer checked your kit and found these problems:\n${list}\n\nReturn the complete revised kit as JSON. Fix each problem, keep everything that was not flagged, and keep following all the original rules. Do not add facts that are not in the brief.` },
  ];
}

export function fixedSummaryText(brief) { return fixedSummary(brief); }

// ---------- Art Director agent ----------
const ART_RULES = `You are the art director for Clubkit. Using a finished brand kit, design reusable Instagram post templates (1080 x 1350 px) for one organization. Code will draw each template exactly from your choices, so pick from the allowed values.

Rules:
- Make 4 to 6 templates. Cover the organization's content types, starting with the ones it posts most often. Use a different layout for each where possible so the feed has variety inside one system.
- Colors: refer to kit colors by role. Follow the 60/30/10 idea across the set: most backgrounds use the dominant color, some use secondary or neutral, and the accent appears as small elements (badge, underline, corner block). Use the accent as a background at most once.
- Readability: choose text colors from the measured contrast list. Body text needs at least 4.5:1.
- Motifs: use the exact name of a motif from the kit, and choose a placement that leaves room for text. Use "behind" only with plenty of empty space.
- Photos: when a template needs a photo, say exactly which real photo the organization should take or supply. Never suggest stock photos of people or other organizations' imagery.
- Text: keep headlines to 6 words or fewer. Text may only be the organization's name, facts listed in the brief's "facts" field, a short call to action with no factual claims, or a [bracketed placeholder] describing what goes there, such as [Event name], [Date], [Member's first name]. Never invent dates, names, quotes, numbers, places or event details.
- For the quote layout, the headline must be a placeholder such as [Member quote, in their own words] unless a real quote is in the facts.
- For the list layout, give exactly 3 short points, as placeholders unless the facts provide them.
- In "why", connect the template to the kit and the content type in one or two sentences.`;

export function buildArtDirectorMessages(brief, kit, measured, structuredMode) {
  const format = structuredMode === 'json_schema'
    ? 'Return the templates as JSON that matches the provided schema.'
    : 'Return only a JSON object with a "templates" array. Each template has: name, contentType, purpose, layout, background, text, accent, motif, motifPlacement, motifScale, photo, photoNeeded, eyebrow, headline, subline, points, headlineSize, why.';
  const types = brief.mostOften?.length ? `Posted most often: ${brief.mostOften.join(', ')}. All content types: ${brief.contentTypes.join(', ')}.` : `Content types: ${brief.contentTypes.join(', ')}.`;
  return [
    { role: 'system', content: `${ART_RULES}\n\n${format}` },
    { role: 'user', content: `${types}\n\nFacts the organization provided:\n${brief.facts || '(none)'}\n\nMeasured contrast (calculated by code):\n${measured.map((m) => `- ${m.text} text on ${m.on}: ${m.ratio}:1 (${m.rating})`).join('\n')}\n\nOrganization name: ${brief.orgName}\n\nFinished brand kit:\n${JSON.stringify(kit, null, 2)}` },
  ];
}
