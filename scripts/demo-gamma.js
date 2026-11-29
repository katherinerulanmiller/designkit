// Run with: npm run demo:gamma
// A small, honest demo of the Gamma API using your own key from .env (GAMMA_API_KEY).
// 1. Lists the themes in your Gamma workspace (so you can pick one for your brand).
// 2. Asks Gamma to make 3 Instagram-style social cards from your latest real Clubkit kit,
//    using only placeholder text and the kit's colors and fonts. No invented facts.
// 3. Waits for the result and prints the Gamma link and the export link.
// Everything sent and received is saved to logs/gamma-demo.json (no key included).
import 'dotenv/config';
import fs from 'node:fs';

const BASE = process.env.GAMMA_BASE_URL || 'https://public-api.gamma.app/v1.0';
const KEY = process.env.GAMMA_API_KEY;
const say = (...a) => console.log(...a);
const fail = (m) => { say(`\nStopped: ${m}`); process.exitCode = 1; };
const log = { at: new Date().toISOString(), steps: [] };
const LOG_DIR = process.env.CLUBKIT_LOG_DIR || 'logs';
const saveLog = () => { fs.mkdirSync(LOG_DIR, { recursive: true }); fs.writeFileSync(`${LOG_DIR}/gamma-demo.json`, JSON.stringify(log, null, 2) + '\n'); };

async function call(method, path, body) {
  const r = await fetch(`${BASE}${path}`, { method, headers: { 'X-API-KEY': KEY, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  log.steps.push({ request: { method, path, body: body ?? null }, response: { status: r.status, body: json ?? text.slice(0, 2000) } });
  if (!r.ok) {
    const msg = json?.message || json?.error?.message || json?.error || text.slice(0, 200) || `status ${r.status}`;
    const hint = r.status === 401 ? 'Check GAMMA_API_KEY in .env (Gamma: Account Settings → API Keys).'
      : r.status === 403 ? 'Your Gamma account may be out of credits, or this feature needs a different plan.'
      : r.status === 429 ? 'Too many jobs at once (Free allows two). Wait a minute and try again.' : 'See logs/gamma-demo.json for details.';
    throw new Error(`${method} ${path} failed (${r.status}): ${typeof msg === 'string' ? msg : JSON.stringify(msg)}\n   ${hint}`);
  }
  return json;
}

// The latest real kit Clubkit generated, from the agent log. Falls back to just the name if none.
function latestKit() {
  try {
    const ex = JSON.parse(fs.readFileSync(`${process.env.CLUBKIT_LOG_DIR || 'logs'}/last-exchange.json`, 'utf8'));
    const steps = ex.steps || (ex.received ? [{ agent: 'Designer', received: ex.received }] : []);
    const designer = [...steps].reverse().find((s) => String(s.agent).startsWith('Designer') && s.received?.content);
    return designer ? JSON.parse(designer.received.content) : null;
  } catch { return null; }
}

say('Clubkit: Gamma API demo\n');
if (!KEY) { fail('GAMMA_API_KEY is not set. Add it to .env (Gamma: Account Settings → API Keys), then run this again.'); }
else {
  try {
    // 1. Themes
    const themesRes = await call('GET', '/themes');
    const themes = (Array.isArray(themesRes) ? themesRes : themesRes?.data || themesRes?.themes || themesRes?.items || []);
    say(`1. Your Gamma workspace has ${themes.length} theme(s) visible to the API.`);
    themes.slice(0, 10).forEach((t) => say(`   - ${t.name || t.title || '(unnamed)'}  id: ${t.id}`));
    const themeId = process.env.GAMMA_THEME_ID || null;
    say(themeId ? `   Using GAMMA_THEME_ID from .env: ${themeId}` : '   No GAMMA_THEME_ID set. Gamma needs a theme for branding: make one in Gamma with your kit colors and fonts, then add its id to .env.');

    // 2. Content: placeholders only, from the real kit
    const kit = latestKit();
    const name = kit?.identity?.name || process.env.DEMO_ORG_NAME || 'Our club';
    const colors = kit?.palette?.colors?.map((c) => `${c.role} ${c.hex}`).join(', ');
    const fonts = kit ? `${kit.typography.heading.family} for headings, ${kit.typography.body.family} for body` : null;
    say(`\n2. Using ${kit ? `your latest real kit for "${name}"` : `only the name "${name}" (no kit found in logs/last-exchange.json)`}.`);
    const prompt = [
      `Three Instagram posts for ${name}, a student organization.`,
      'Post 1, event announcement. Headline: [Event name]. Details: [Date] · [Place].',
      'Post 2, member spotlight. Headline: [Member’s first name]. Line: [One real detail, in their words].',
      `Post 3, join us. Headline: Come say hi. Line: Follow ${name} for updates.`,
    ].join('\n');
    const additionalInstructions = [
      'Use only the text provided. Keep every [bracketed placeholder] exactly as written.',
      'Do not add dates, numbers, names, quotes, statistics, history or event details.',
      'Do not include photos or illustrations of people, and no logos.',
      colors ? `Brand colors: ${colors}.` : '', fonts ? `Fonts: ${fonts}.` : '',
    ].filter(Boolean).join(' ');
    const body = { prompt, format: 'social', numCards: 3, exportAs: process.env.GAMMA_EXPORT || 'pdf', additionalInstructions, ...(themeId ? { themeId } : {}) };
    const start = await call('POST', '/agent/generations', body);
    const id = start.generationId || start.id;
    say(`   Gamma accepted the job: ${id}. Waiting (usually a few minutes)...`);

    // 3. Poll every 5 s, up to 25 min, as Gamma's docs recommend
    const t0 = Date.now(); let res = null;
    while (Date.now() - t0 < 25 * 60_000) {
      await new Promise((r) => setTimeout(r, Number(process.env.GAMMA_POLL_MS || 5000)));
      res = await call('GET', `/agent/generations/${id}`);
      if (res.progress?.percent != null) process.stdout.write(`\r   ${res.progress.percent}% `);
      if (res.status === 'completed' || res.status === 'failed') break;
    }
    say('');
    if (res?.status === 'completed') {
      say(`3. Done in ${Math.round((Date.now() - t0) / 1000)} s.`);
      say(`   Open in Gamma: ${res.gamma?.gammaUrl}`);
      if (res.exportUrl) say(`   Export: ${res.exportUrl}`);
      if (res.warnings?.length) say(`   Gamma warnings: ${JSON.stringify(res.warnings)}`);
      say('   Check the cards: Gamma may add its own wording or images. Anything not in the prompt above was added by Gamma.');
    } else if (res?.status === 'failed') fail(`Gamma reported the job failed: ${JSON.stringify(res.error)}`);
    else say(`Still running after 25 minutes. Don't resubmit; check ${id} later.`);
  } catch (err) { fail(err.message); }
  saveLog();
  say('\nSaved what was sent and received to logs/gamma-demo.json (your key is not in it).');
}
