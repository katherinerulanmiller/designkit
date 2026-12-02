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

async function analyze(t, evidence, selection, approved = ['identity-color', 'identity-font'], layout = {claims:[]}) {
  const requests = [];
  // The SDK makes no network calls in this test.
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const body = JSON.parse(init.body);
    requests.push(body);
    const name = body.response_format.json_schema.name;
    const reply = name === 'website_identity_selection' ? selection : name === 'website_observations' ? layout : {accepted: approved};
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

test('each proposed note has its own cited measurements at review',async t=>{
  const {requests}=await analyze(t,evidence,{color:'color-1',font:'font-1'});
  const review=JSON.parse(requests.at(-1).messages[1].content);
  for(const claim of review.claims) assert.deepEqual(review.evidenceByClaim[claim.id].map(r=>r.id),claim.evidenceIds);
  assert.deepEqual(review.evidenceByClaim['identity-font'].map(r=>r.kind),['font','font']);
});

const desktopNav=measurement('Desktop','layout','d-nav','nav · global','flex · row · 900 × 60 px');
const mobileNav=measurement('Mobile','layout','m-nav','nav · global','flex · column · 350 × 90 px');
const mobileFooter=measurement('Mobile','layout','m-footer','footer','block · 350 × 90 px');
const layoutNote={title:'Navigation',explanation:'Navigation is a row on desktop and a column on mobile.'};
for(const [label,rows,cites,accepted] of [
  ['same section',[desktopNav,mobileNav],['d-nav','m-nav'],true],
  ['different sections',[desktopNav,mobileFooter],['d-nav','m-footer'],false],
  ['missing mobile citation',[desktopNav,mobileNav],['d-nav'],false],
  ['ambiguous match',[desktopNav,mobileNav,{...mobileNav,id:'m-nav-2'}],['d-nav','m-nav'],false],
]){
  test('layout notes check their viewport evidence: '+label,async t=>{
    const {result,requests}=await analyze(t,rows,{},['layout-1'],{claims:[{...layoutNote,evidenceIds:cites}]});
    assert.equal(result.claims.length,accepted ? 1 : 0);
    assert.equal(requests.length,accepted ? 2 : 1);
    if(!accepted) assert.match(result.notes.join(' '),/withheld/);
  });
}

test('the identity analyst can choose a repeated accent and type hierarchy with both sources',async t=>{
  const rows=[
    measurement('Desktop','color','logo','Logo fill','#7740ff'),
    measurement('Desktop','color','link','Link text','#7740FF'),
    measurement('Desktop','font','head','Heading','Geist rendered · 48px · weight 600'),
    measurement('Desktop','font','body','Body copy','Geist rendered · 20px · weight 400')
  ];
  const {result}=await analyze(t,rows,{color:'color-3',font:'font-3'});
  assert.deepEqual(result.claims.map(c=>c.evidenceIds),[['logo','link'],['head','body']]);
  assert.match(result.claims[0].explanation,/both use #7740FF/);
  assert.match(result.claims[1].explanation,/48 px.*20 px/);
});
test('the analyst never pairs elements from different page captures',async t=>{
  const rows=[
    measurement('Mobile','color','logo','Logo fill','#7740FF'),
    measurement('Desktop','color','link','Link text','#7740FF'),
    measurement('Desktop','font','head','Heading','Geist rendered · 48px · weight 600'),
    {...measurement('Desktop','font','body','Body copy','Geist rendered · 20px · weight 400'),page:'About'}
  ];
  const {requests}=await analyze(t,rows,{color:'none',font:'none'},[]);
  const choices=JSON.parse(requests[0].messages[1].content);
  assert.equal(choices.color.length,2);
  assert.equal(choices.font.length,2);
});
