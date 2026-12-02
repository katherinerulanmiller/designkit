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

test('hosted progress is readable before the final sheet and excludes private step data', async () => {
  const {PassThrough, Readable}=await import('node:stream');
  const {createGunzip}=await import('node:zlib');
  const {streamReview}=await import('../../api/scout/research.js');
  const {readScan,reviewProgress}=await import('../../public/review-progress.js');
  const res=new PassThrough(), headers=new Headers();
  res.setHeader=(key,value)=>headers.set(key,value);
  const stream=streamReview(res);
  const response=new Response(Readable.toWeb(res.pipe(createGunzip())),{headers});
  const events=[];
  let first;
  const received=new Promise(resolve=>{first=resolve;});
  const body=readScan(response,agents=>{events.push(agents);first();});
  stream.progress([{agent:'Layout Analyst',status:'running',private:'hidden'}]);
  await received;
  assert.deepEqual(events[0],[{agent:'Layout Analyst',status:'running'}]);
  assert.match(reviewProgress(events[0]),/Layout analyst/);
  stream.progress([{agent:'Evidence Reviewer',status:'running'}]);
  await stream.finish(JSON.stringify({type:'sheet',sheet:{pages:[{label:'Café'}]}}));
  assert.deepEqual((await body).pages,[{label:'Café'}]);
  assert.match(reviewProgress(events[1]),/each note/);
});

test('a broken review stream reports a missing sheet or the supplied scan error',async()=>{
  const {readScan}=await import('../../public/review-progress.js');
  const response=body=>new Response(body,{headers:{'Content-Type':'application/x-ndjson'}});
  await assert.rejects(readScan(response('{"type":"progress","agents":[]}\n'),()=>{}),/connection closed/);
  await assert.rejects(readScan(response('{"type":"error","message":"Capture unavailable"}\n'),()=>{}),/Capture unavailable/);
});
