import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeWebsite } from '../../lib/website-analysis.js';

const model = {model: 'fixture', structuredMode: 'json_schema'};
function measurement(device, kind, id, label, value) {
  return {page: 'Home', device, kind, id, label, value};
}
const evidence = ['Desktop', 'Mobile'].flatMap(device => [
  measurement(device, 'color', device+'-header', 'Header background', '#0C4B33'),
  measurement(device, 'font', device+'-heading', 'Heading', 'Roboto rendered · 32px · weight 400'),
]);

async function analyze(t, evidence, selection, approved = ['identity-color', 'identity-font']) {
  const requests = [];
  // The SDK makes no network calls in this test.
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const body = JSON.parse(init.body);
    requests.push(body);
    const name = body.response_format.json_schema.name;
    const reply = name === 'website_identity_selection' ? selection : {accepted: approved};
    return Response.json({id: 'fixture', model: 'fixture', choices: [{finish_reason: 'stop',
      message: {role: 'assistant', content: JSON.stringify(reply)}}]});
  });
  const previous = process.env.HOPSCOTCH_API_KEY;
  process.env.HOPSCOTCH_API_KEY = 'fixture';
  try {
    const result = await analyzeWebsite(evidence, model, model, () => {});
    return {result, requests};
  } finally {
    if (previous === undefined) delete process.env.HOPSCOTCH_API_KEY;
    else process.env.HOPSCOTCH_API_KEY = previous;
  }
}

test('identity choices bind both notes to matching captured values and original evidence', async t => {
  const {result, requests} = await analyze(t, evidence, {color: 'color-1', font: 'font-1'});
  const schema = requests[0].response_format.json_schema.schema;
  assert.deepEqual(schema.properties.color.enum, ['none', 'color-1']);
  assert.deepEqual(schema.properties.font.enum, ['none', 'font-1']);
  assert.deepEqual(result.claims.map(c => c.evidenceIds), [['Desktop-header', 'Mobile-header'], ['Desktop-heading', 'Mobile-heading']]);
  assert.deepEqual(result.decisions.map(d => d.verdict), ['approved', 'approved']);
  assert.match(result.claims[1].explanation, /rendered in Roboto at 32px/);
  assert.equal(requests[1].response_format.json_schema.name, 'website_evidence_review');
});

test('a wrong color choice cannot discard a valid font or bypass the reviewer', async t => {
  const {result, requests} = await analyze(t, evidence, {color: 'font-1', font: 'font-1'}, []);
  const reviewed = JSON.parse(requests[1].messages[1].content);
  assert.deepEqual(reviewed.claims.map(c => c.id), ['identity-font']);
  assert.equal(result.proposed, 1);
  assert.deepEqual(result.decisions, [{...reviewed.claims[0], verdict:'rejected'}]);
  assert.deepEqual(result.claims, []);
  assert.match(result.notes.join(' '), /color choice/);
});

test('a declared font measured only on mobile stays attributed to that viewport and CSS', async t => {
  const rows = [measurement('Mobile', 'font', 'm', 'Body copy', 'Arial, sans-serif declared · 16px · weight 400')];
  const {result, requests} = await analyze(t, rows, {color:'none', font:'font-1'}, ['identity-font']);
  assert.deepEqual(requests[0].response_format.json_schema.schema.properties.color.enum, ['none']);
  assert.match(result.claims[0].explanation, /mobile.*declares Arial, sans-serif/);
  assert.deepEqual(result.claims[0].evidenceIds, ['m']);
});

test('unknown selections fail with a reason and never reach the reviewer', async t => {
  const {result, requests} = await analyze(t, evidence, {color:'arbitrary', font:'invented'});
  assert.equal(requests.length, 1);
  assert.equal(result.timeline[0].status, 'failed');
  assert.match(result.notes.join(' '), /required fields or available evidence/);
});

test('an invalid reviewer reply leaves proposals unreviewed', async t => {
  const {result} = await analyze(t, evidence, {color:'color-1', font:'none'}, ['unknown-proposal']);
  assert.deepEqual(result.claims, []);
  assert.deepEqual(result.decisions.map(d => d.verdict), ['unreviewed']);
});
