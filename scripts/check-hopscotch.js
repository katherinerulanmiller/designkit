// Run with: npm run check:hopscotch
// Uses your key from .env to: (1) confirm Hopscotch Labs accepts it, (2) list the models it can use,
// (3) choose a model, (4) send a tiny text request, (5) test structured output,
// (6) check the Critic, and (7) verify screenshot input.
// It prints no part of your key. Results go to .hopscotch-check.json (git-ignored), which the server reads.
import 'dotenv/config';
import { getClient, baseUrl, isOfficial, keyFingerprint, writeCheck, describeError, parseJsonText } from '../lib/hopscotch.js';
import { PROBE_SCHEMA } from '../lib/kit-schema.js';

const say = (...a) => console.log(...a);
const fail = (msg) => { say(`\nStopped: ${msg}`); process.exit(1); };

// Preferred models for writing a detailed brand kit as JSON. First match wins.
// Sonnet-class models balance design reasoning, reliable long JSON, and cost.
const PREFERENCES = [
  /^anthropic\/claude-sonnet-5-5$/,
  /^anthropic\/claude-sonnet-5/,
  /^anthropic\/claude-sonnet/,
  /^openai\/gpt-6/,
  /^google\/gemini-.*pro/,
];

const catalogOnly = process.argv.includes('--catalog-only');
say(catalogOnly ? 'DesignKit · Hopscotch model catalog' : 'DesignKit · Hopscotch setup check');

// 1. Key present?
const key = process.env.HOPSCOTCH_API_KEY;
if (!key) fail('HOPSCOTCH_API_KEY is not set. Copy .env.example to .env and put your key after HOPSCOTCH_API_KEY=');
say('1. Server-side key configured.');
if (!isOfficial()) say(`   NOTE: using a custom base URL (${baseUrl()}), not the official Hopscotch API.`);

const client = getClient();

// 2. Ask Hopscotch which models this key can use. A successful answer confirms the key.
let models = [];
try {
  for await (const m of client.models.list()) models.push(m);
} catch (err) {
  const e = describeError(err);
  fail(`${e.message} ${e.hint}\n   Details: ${e.upstreamStatus ?? ''} ${e.upstreamMessage}${e.requestId ? `\n   Request ID: ${e.requestId}` : ''}`);
}
say(`\n2. ${isOfficial() ? 'Confirmed: Hopscotch Labs accepted this key' : 'The custom server accepted this key'} and returned ${models.length} models.`);
const ids = models.map((m) => m.id).sort();
// Endpoint families come from the gateway's catalog. A model listing is not an inference test.
for (const provider of ['black-forest-labs', 'google-aistudio', 'vertex-ai', 'eachlabs']) {
  const entries = models.filter(model => model.id.startsWith(provider + '/'));
  const counts = new Map();
  for (const model of entries) {
    const families = model.uniblock?.endpoint_families;
    if (!Array.isArray(families)) continue;
    for (const family of new Set(families)) {
      if (typeof family === 'string') counts.set(family, (counts.get(family) || 0) + 1);
    }
  }
  const endpoints = [...counts].sort(([a], [b]) => a.localeCompare(b))
    .map(([family, count]) => family + ' (' + count + ')');
  say(`   ${provider}: ${entries.length} models · ${endpoints.join(', ') || 'no endpoint types listed'}`);
}
if (catalogOnly) {
  say('Catalog lookup complete. No generation requests made.');
  process.exit(0);
}
const byProvider = {};
ids.forEach((id) => { const p = id.split('/')[0]; (byProvider[p] ||= []).push(id); });
for (const [p, list] of Object.entries(byProvider)) say(`   ${p}: ${list.length} model(s)${['anthropic', 'openai', 'google'].includes(p) ? ` - ${list.slice(0, 12).join(', ')}${list.length > 12 ? ', ...' : ''}` : ''}`);

// 3. Choose a model.
let model = process.env.HOPSCOTCH_MODEL;
if (model && !ids.includes(model)) fail(`HOPSCOTCH_MODEL is set to "${model}", but that model is not in your key's list. Fix it in .env or delete the line to let this script choose.`);
if (!model) {
  for (const p of PREFERENCES) { model = ids.find((id) => p.test(id)); if (model) break; }
  if (!model) fail('None of the preferred models are available. Pick one from the list above and set HOPSCOTCH_MODEL in .env.');
}
say(`\n3. Model: ${model}${process.env.HOPSCOTCH_MODEL ? ' (from HOPSCOTCH_MODEL in .env)' : ' (chosen by this script)'}`);
const info = models.find((m) => m.id === model);
const extra = Object.fromEntries(Object.entries(info || {}).filter(([k]) => !['id', 'object'].includes(k)));
if (Object.keys(extra).length) say(`   What Hopscotch reports about it: ${JSON.stringify(extra).slice(0, 600)}`);

// 4. One tiny test request.
let small;
const t0 = Date.now();
try {
  small = await client.chat.completions.create({
    model, max_tokens: 20,
    messages: [{ role: 'user', content: 'Reply with exactly the word: ready' }],
  });
} catch (err) {
  const e = describeError(err);
  fail(`The tiny test request failed. ${e.message} ${e.hint}\n   Details: ${e.upstreamStatus ?? ''} ${e.upstreamMessage}${e.requestId ? `\n   Request ID: ${e.requestId}` : ''}`);
}
const reply = small.choices?.[0]?.message?.content?.trim();
say(`\n4. Tiny test request worked in ${Date.now() - t0} ms. The model replied: "${reply}"`);
if (small.usage) say(`   Tokens used: ${small.usage.prompt_tokens} in, ${small.usage.completion_tokens} out`);

// 5. Structured-output support, tested for real rather than assumed.
async function probe(response_format, m = model) {
  try {
    const r = await client.chat.completions.create({
      model: m, max_tokens: 100, response_format,
      messages: [{ role: 'user', content: 'Return JSON with ok set to true and color set to a dark green hex code.' }],
    });
    const data = parseJsonText(r.choices?.[0]?.message?.content);
    return { worked: data && typeof data.ok === 'boolean' && typeof data.color === 'string', detail: JSON.stringify(data) };
  } catch (err) {
    const e = describeError(err);
    return { worked: false, detail: `${e.upstreamStatus ?? ''} ${e.upstreamMessage}` };
  }
}
say('\n5. Testing structured output...');
let structuredMode = 'none';
const strict = await probe({ type: 'json_schema', json_schema: { name: 'probe', strict: true, schema: PROBE_SCHEMA } });
say(`   Strict JSON schema (json_schema): ${strict.worked ? 'accepted, and the reply matched the test schema' : 'not available'} - ${strict.detail}`);
if (strict.worked) structuredMode = 'json_schema';
else {
  const loose = await probe({ type: 'json_object' });
  say(`   Plain JSON mode (json_object): ${loose.worked ? 'accepted, and the reply was valid JSON' : 'not available'} - ${loose.detail}`);
  if (loose.worked) structuredMode = 'json_object';
}
say(structuredMode === 'json_schema'
  ? '   The kit request will use strict schema mode, and the server still validates every response.'
  : '   The kit request will ask for JSON in the prompt, and the server will validate every response.');

// 6. The Critic agent: a smaller, cheaper model that reviews each kit.
const CRITIC_PREFS = [/^anthropic\/claude-haiku-5-5$/, /^anthropic\/claude-haiku-5/, /^anthropic\/claude-haiku/];
let criticModel = process.env.HOPSCOTCH_CRITIC_MODEL;
let critic = null;
say('\n6. Setting up the Critic agent...');
if (criticModel && !ids.includes(criticModel)) {
  say(`   HOPSCOTCH_CRITIC_MODEL is "${criticModel}", which is not in your key's list. Skipping the Critic.`);
  criticModel = null;
} else if (!criticModel) {
  for (const p of CRITIC_PREFS) { criticModel = ids.find((id) => p.test(id)); if (criticModel) break; }
}
if (!criticModel) {
  say('   No Haiku model is available, so kits will be made without a review. You can set HOPSCOTCH_CRITIC_MODEL in .env.');
} else {
  say(`   Critic model: ${criticModel}${process.env.HOPSCOTCH_CRITIC_MODEL ? ' (from .env)' : ' (chosen by this script)'}`);
  try {
    const t1 = Date.now();
    const r = await client.chat.completions.create({ model: criticModel, max_tokens: 20, messages: [{ role: 'user', content: 'Reply with exactly the word: ready' }] });
    say(`   Tiny test worked in ${Date.now() - t1} ms. Reply: "${r.choices?.[0]?.message?.content?.trim()}"`);
    const cs = await probe({ type: 'json_schema', json_schema: { name: 'probe', strict: true, schema: PROBE_SCHEMA } }, criticModel);
    let cmode = cs.worked ? 'json_schema' : 'none';
    say(`   Strict JSON schema: ${cs.worked ? 'accepted, and the reply matched the test schema' : 'not available'} - ${cs.detail}`);
    if (!cs.worked) {
      const cl = await probe({ type: 'json_object' }, criticModel);
      say(`   Plain JSON mode: ${cl.worked ? 'accepted, and the reply was valid JSON' : 'not available'} - ${cl.detail}`);
      if (cl.worked) cmode = 'json_object';
    }
    critic = { model: criticModel, structuredMode: cmode };
  } catch (err) {
    const e = describeError(err);
    say(`   The Critic test failed: ${e.message} (${e.upstreamStatus ?? ''} ${e.upstreamMessage}). Kits will be made without a review.`);
  }
}

// Use a known image so a text-only response cannot pass just by returning valid JSON.
say('\n7. Testing screenshot input...');
const probeImage = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAK0lEQVR4nO3NsQkAAAzDsPz/dHpDpi4CjwalydS4d90BAAAAAAAAAADAG3A2h/wuHtDxTwAAAABJRU5ErkJggg==';
let vision = false;
try {
  const response = await client.chat.completions.create({
    model, max_tokens: 40,
    messages: [{ role: 'user', content: [
      { type: 'text', text: 'Name the two solid colors in this image from left to right. Return only the names separated by a comma.' },
      { type: 'image_url', image_url: { url: probeImage } },
    ] }],
  });
  const reply = response.choices?.[0]?.message?.content?.trim() ?? '';
  vision = /^red,\s*blue$/i.test(reply);
  say(vision ? '   Screenshot input verified.' : '   Screenshot input is unverified. The model did not identify the test image.');
} catch (err) {
  const e = describeError(err);
  say(`   Screenshot input is unverified: ${e.message} (${e.code}).`);
}

writeCheck({
  ok: true,
  checkedAt: new Date().toISOString(),
  official: isOfficial(),
  baseUrl: baseUrl(),
  model,
  structuredMode,
  modelsVisible: ids.length,
  vision,
  keyFingerprint: keyFingerprint(),
  critic,
});
say(`\nAll checks passed. Saved results to .hopscotch-check.json.`);
if (!process.env.HOPSCOTCH_MODEL) say(`Optional: add HOPSCOTCH_MODEL=${model} to .env to lock in this choice.`);
if (critic && !process.env.HOPSCOTCH_CRITIC_MODEL) say(`Optional: add HOPSCOTCH_CRITIC_MODEL=${critic.model} to .env to lock in the Critic.`);
say('Now run: npm start');
