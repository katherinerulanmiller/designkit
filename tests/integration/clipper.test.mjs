import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import express from 'express';
import {chromium} from 'playwright';
import JSZip from 'jszip';
import {packageClipper} from '../../scripts/package-clipper.mjs';

test('Chrome activation sends only the selected screenshot crop to the board for review',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'designkit-clip-test-'));
  const app=express();
  app.get('/fixture',(_req,res)=>res.send('<title>Clip fixture</title><input value="unsaved draft">'+
    '<h1 style="box-sizing:border-box;width:280px;height:60px;background:#d9fcf4;padding:8px">Study group</h1>'));
  app.use(express.static(new URL('../../public/',import.meta.url).pathname));
  const server=createServer(app);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const port=server.address().port, origin='http://127.0.0.1:'+port;
  let context;
  t.after(async()=>{
    await context?.close();
    await new Promise(resolve=>server.close(resolve));
    await rm(folder,{recursive:true,force:true});
  });
  const extension=join(folder,'clipper');await mkdir(extension);
  const archive=await JSZip.loadAsync(await packageClipper(origin+'/'));
  for(const [name,entry] of Object.entries(archive.files)) await writeFile(join(extension,name),await entry.async('nodebuffer'));
  context=await chromium.launchPersistentContext(join(folder,'profile'),{
    channel:'chromium',headless:true,chromiumSandbox:true,viewport:{width:900,height:650},
    args:['--disable-extensions-except='+extension,'--load-extension='+extension],
  });
  await context.route('https://**/*',route=>route.abort());
  const source=context.pages()[0];
  await source.goto('http://localhost:'+port+'/fixture?temporary=discarded');
  const worker=context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  assert(await worker.evaluate(async()=>{
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
    try {await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>true});return false;}
    catch {return true;}
  }));
  const session=await context.newCDPSession(source);
  const key={key:'S',code:'KeyS',windowsVirtualKeyCode:83,nativeVirtualKeyCode:process.platform==='darwin'?1:39,modifiers:9};
  for(const type of ['rawKeyDown','keyUp']) await session.send('Input.dispatchKeyEvent',{type,...key});
  await session.detach();
  await source.waitForFunction(()=>document.documentElement.lastElementChild?.style.zIndex==='2147483647');
  const [board]=await Promise.all([context.waitForEvent('page'),source.locator('h1').click()]);
  await board.waitForURL(origin+'/#receive-clip');
  const draft=board.locator('#clip-review');
  await draft.waitFor();
  assert.equal(await draft.locator('strong').innerText(),'Study group');
  const pixels=await draft.locator('img').evaluate(async img=>{
    await img.decode();
    const canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d');
    ctx.drawImage(img,0,0);
    return [img.naturalWidth,img.naturalHeight,...ctx.getImageData(1,1,1,1).data];
  });
  assert.deepEqual(pixels,[280,60,217,252,244,255]);
  assert.equal(await board.locator('.board-pin').count(),0);
  await draft.getByRole('button',{name:'Save to board'}).click();
  const pin=board.locator('.board-pin');
  await pin.waitFor();
  assert.equal(await pin.locator('a').getAttribute('href'),'http://localhost:'+port+'/fixture');
  assert.doesNotMatch(await pin.innerText(),/unsaved draft/);
});
