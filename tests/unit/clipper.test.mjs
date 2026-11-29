import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import JSZip from 'jszip';
import {packageClipper} from '../../scripts/package-clipper.mjs';

test('the packaged clipper targets exactly the installed board and requests access on click',async()=>{
  const url='https://designkit.example/class/';
  const zip=await JSZip.loadAsync(await packageClipper(url));
  const manifest=JSON.parse(await zip.file('manifest.json').async('string'));
  assert.deepEqual(Object.keys(zip.files).sort(),['bridge.js','manifest.json','picker.js','worker.js']);
  assert.equal(manifest.homepage_url,url);
  assert.deepEqual(manifest.permissions,['activeTab','scripting','storage']);
  assert.deepEqual(manifest.content_scripts[0].matches,[url+'*']);
  assert.equal(manifest.host_permissions,undefined);
});

test('clips require review, survive reload, deduplicate, and invalid imports leave existing pins intact',async t=>{
  const browser=await chromium.launch({chromiumSandbox:true});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const problems=[];page.on('pageerror',e=>problems.push(e.message));
  const root=new URL('../../public/',import.meta.url), host='https://board.test';
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==host || url.pathname.startsWith('/api/')) return route.abort();
    if(url.pathname==='/') {
      const html=await readFile(new URL('index.html',root),'utf8');
      return route.fulfill({contentType:'text/html',body:html.replace('<html lang="en">','<html lang="en" data-hosting="pages">')});
    }
    return route.fulfill({path:new URL('.'+url.pathname,root).pathname});
  });
  await page.goto(host);
  await page.locator('#open-board').click();
  const image=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=40;c.height=18;
    c.getContext('2d').fillRect(0,0,40,18);
    return c.toDataURL('image/png');
  });
  const clip={format:'designkit-clip/1',kind:'Heading',source:'https://source.example/about',
    width:40,height:18,title:'Meet the club',detail:'CSS font Arial · 28px',image};
  const input=page.locator('#clip-file'), review=page.locator('#clip-review'), pins=page.locator('.board-pin');
  async function choose(value){
    await input.setInputFiles({name:'sample.designclip.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
  }
  await choose(clip);
  await review.waitFor(); assert.equal(await pins.count(),0);
  await review.getByRole('button',{name:'Discard'}).click();assert.equal(await pins.count(),0);
  for(let i=0;i<2;i++) {
    await choose(clip);await review.getByRole('button',{name:'Save to board'}).click();
    await review.waitFor({state:'hidden'});assert.equal(await pins.count(),1);
  }
  await page.reload();await page.getByRole('button',{name:'My board (1)',exact:true}).click();
  assert.equal(await pins.locator('a').getAttribute('href'),clip.source);
  await page.locator('#board-search').fill('Arial heading');
  assert.equal(await pins.count(),1);
  for(const invalid of [{...clip,source:'javascript:void(0)'},{...clip,image:'data:image/png;base64,invalid'}]) {
    await choose(invalid);await page.locator('#clip-status').getByText(/could not be read/).waitFor();
    assert.equal(await pins.count(),1);assert.equal(await review.isVisible(),false);
  }
  assert.deepEqual(problems,[]);
});

test('Google’s screenshot picker saves the selected measured region without installing an extension',async t=>{
  const browser=await chromium.launch({chromiumSandbox:true});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const root=new URL('../../public/',import.meta.url), host='https://board.test';
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==host || url.pathname.startsWith('/api/')) return route.abort();
    if(url.pathname==='/') return route.fulfill({contentType:'text/html',body:await readFile(new URL('index.html',root),'utf8')});
    return route.fulfill({path:new URL('.'+url.pathname,root).pathname});
  });
  await page.goto(host+'/?sheet=google#pick');
  const dialog=page.getByRole('dialog',{name:'Pick a detail'});
  const img=dialog.locator('.pick-frame img');
  await img.waitFor();await img.evaluate(i=>i.decode());
  const bounds=await img.boundingBox();
  const google=JSON.parse(await readFile(new URL('gallery/google.json',root),'utf8')).pages[0];
  const evidence=google.reference.colors[0].evidence[0],[x,y,w,h]=evidence.box;
  await img.click({position:{x:(x+w/2)*bounds.width/google.viewport.width,y:(y+h/2)*bounds.height/google.viewport.height}});
  const choose=dialog.getByRole('combobox');
  assert.match(await choose.locator('option:checked').innerText(),/#3186FF/);
  await dialog.getByRole('button',{name:/^Save .* to my board/}).click();
  await dialog.getByRole('button',{name:/^Remove .* from my board/}).waitFor();
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  await page.getByRole('button',{name:'My board (1)',exact:true}).click();
  const pin=page.locator('.board-pin');
  assert.match(await pin.innerText(),/#3186FF/);
  assert.equal(await pin.locator('a').getAttribute('href'),google.source);
  assert.deepEqual(await pin.locator('img').evaluate(async i=>{await i.decode();return [i.naturalWidth,i.naturalHeight]}),[w,h]);
  await page.keyboard.press('Escape');
  await page.locator('#sheet-devices').getByRole('button',{name:'Mobile',exact:true}).click();
  await page.getByRole('button',{name:'Pick a detail',exact:true}).click();
  await choose.selectOption({index:1});await dialog.locator('.pin-action').waitFor();
  assert(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth));
  assert.deepEqual(errors,[]);
});
