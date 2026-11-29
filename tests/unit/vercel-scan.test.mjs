import test from 'node:test';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import handler, {hostedScanPayload} from '../../api/scout/research.js';

async function call(method, body, query) {
  const res = {headers:{}, setHeader(k,v){this.headers[k]=v;},status(code){this.code=code;return this;},json(value){this.body=value;return this;}};
  await handler({method,query,body,headers:{'content-type':'application/json'}},res);
  return res;
}
test('the public route rejects bad input before launching a browser', async () => {
  assert.equal((await call('GET')).code,405);
  assert.equal((await call('POST',{})).code,400);
  assert.match((await call('POST',{url:'https://www.apple.com/'})).body.error.message,/screenshots/);
  const spotify = await call('POST',{url:'https://open.spotify.com/', review:true});
  assert.equal(spotify.code,422);
  assert.equal(spotify.body.error.code,'SPOTIFY_SCREENSHOTS');
  assert.equal(spotify.body.analysis,undefined);
});
test('the capabilities response exposes only availability', async () => {
  const res=await call('GET',null,{capabilities:'1'});
  assert.deepEqual(Object.keys(res.body),['review']);
  assert.equal(typeof res.body.review,'boolean');
});
test('the response keeps measured evidence and reviewed notes', () => {
  const page={device:'Desktop',preview:'saved preview',reference:{colors:[]},comparisonRegions:['private working data']};
  const result=JSON.parse(gunzipSync(hostedScanPayload({pages:[page],warnings:[],analysis:{claims:[],notes:['No accepted claims']}})));
  assert.equal(result.pages[0].preview,page.preview);
  assert.equal(result.pages[0].comparisonRegions,undefined);
  assert.equal(result.analysis.notes[0],'No accepted claims');
});
