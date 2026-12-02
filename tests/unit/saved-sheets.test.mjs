import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {materializeFigArchive, parseFigBuffer} from '@open-pencil/fig';
import {createHash} from 'node:crypto';

async function openGallery(t) {
  const browser = await chromium.launch({chromiumSandbox:true});
  t.after(() => browser.close());
  const page = await browser.newPage();
  const unexpected = [];
  const root = new URL('../../public/', import.meta.url);
  const host = 'https://gallery.test';
  await page.route('**/*', async route => {
    const request = route.request();
    const {origin, pathname} = new URL(request.url());
    if (origin !== host) return route.abort();
    if (pathname === '/api/scout/research' && new URL(request.url()).search === '?capabilities=1' && request.method() === 'GET') {
      return route.fulfill({json:{review:true}});
    }
    if (request.method() !== 'GET' || pathname.startsWith('/api/')) {
      unexpected.push(request.method() + ' ' + pathname);
      return route.abort();
    }
    if (pathname === '/') {
      const html = await readFile(new URL('index.html', root), 'utf8');
      return route.fulfill({contentType:'text/html', body:html.replace('<html lang="en">','<html lang="en" data-hosting="live">')});
    }
    return route.fulfill({path:new URL('.' + pathname, root).pathname});
  });
  return {page, host, root, unexpected};
}

async function downloadFig(page) {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', {name:'Download Figma file'}).click();
  const file = await downloading;
  assert.match(file.suggestedFilename(), /\.fig$/);
  assert.equal(await file.failure(), null);
  const bytes = await readFile(await file.path());
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return {graph:materializeFigArchive(buffer).graph, records:parseFigBuffer(buffer).nodeChanges};
}

test('shareable examples load saved captures and review decisions without a scan', async t => {
  const {page, host, root, unexpected} = await openGallery(t);
  await page.goto(host + '/?sheet=bootstrap');
  const sheets = page.getByRole('navigation', {name:'Saved brand sheets'});
  await sheets.waitFor();
  for (const [name, slug] of [['Bootstrap','bootstrap'], ['GOV.UK Design System','govuk'], ['CSS Zen Garden','css-zen-garden']]) {
    if (slug !== 'bootstrap') await sheets.getByRole('link', {name, exact:true}).click();
    const sheet = page.locator('.website-sheet:visible');
    await sheet.waitFor();
    assert.equal(await sheets.getByRole('link', {name, exact:true}).getAttribute('aria-current'), 'page');
    assert.equal(await page.locator('#reference-analysis').isVisible(), false);
    await page.getByRole('button',{name:'AI design notes',exact:true}).click();
    assert.equal(await page.locator('#reference-analysis-status').innerText(), 'Saved review · 4 approved');
    assert.equal(await page.locator('.reference-claim').count(), 4);
    const views = sheet.locator('.capture-pair img');
    await views.evaluateAll(images => Promise.all(images.map(img => img.decode())));
    assert.equal(await views.count(), 2);
    if (slug === 'govuk') {
      await page.locator('#earlier-review summary').click();
      assert.match(await page.locator('#earlier-review').innerText(), /Rejected · Heading type.*å½¿/s);
      assert.match(await page.locator('#reference-claims').innerText(), /declares "GDS Transport"/);
    } else {
      assert.equal(await page.locator('#earlier-review').isVisible(), false);
    }
  }
  await page.goBack();
  await page.locator('.website-sheet:visible').waitFor();
  assert.match(page.url(), /sheet=govuk/);
  await page.goto(host + '/?sheet=unknown#scan=https%3A%2F%2Fexample.org%2F');
  await page.getByText('Choose an available saved sheet below.').waitFor();
  await page.setViewportSize({width:390,height:844});
  await page.goto(host);
  const tiles = page.locator('#research-examples a:visible');
  await tiles.first().waitFor();
  assert.equal(await page.locator('#review-scan').isChecked(), false);
  assert.equal(await tiles.count(), 3);
  const toggle = page.locator('#gallery-toggle');
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  const catalog = JSON.parse(await readFile(new URL('gallery/catalog.json', root)));
  assert.equal(await tiles.count(), catalog.length);
  for (const img of await tiles.locator('img').all()) {
    await img.scrollIntoViewIfNeeded();
    await img.evaluate(element => element.decode());
  }
  await toggle.click();
  assert.equal(await tiles.count(), 3);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.locator('#local-shot-option summary').click();
  assert.equal(await page.locator('#local-shot').isVisible(), true);
  await page.locator('.featured-sheet').click();
  await page.locator('.website-sheet:visible').waitFor();
  assert.match(page.url(), /sheet=google/);
  await page.setViewportSize({width:320,height:844});
  const record = JSON.parse(await readFile(new URL('gallery/google.json', root)));
  const active = page.locator('.website-sheet:visible');
  assert.equal(await page.locator('#sheet-title').innerText(), 'Google');
  assert(await page.locator('#figma-download').isVisible());
  const {graph, records} = await downloadFig(page);
  const boards = graph.getChildren(graph.getPages()[0].id);
  assert.deepEqual(boards.filter(n => n.name !== 'Components').map(n => n.name), ['Home · Desktop','Home · Mobile']);
  const layers = [...graph.getAllNodes()];
  const about = layers.find(n => n.type === 'INSTANCE' && n.name === 'Link / About');
  assert.equal(graph.getNode(about.componentId).type, 'COMPONENT');
  assert.ok(graph.getChildren(about.id).some(n => n.type === 'TEXT' && n.text === 'About'));
  assert.equal(graph.variables.size, new Set(record.pages.flatMap(p => p.reference.colors.slice(0,10).map(c => c.hex.toUpperCase()))).size);
  const variables = records.filter(n => n.type === 'VARIABLE').map(n => n.guid);
  const alias = records.find(n => n.fillPaints?.[0]?.colorVar)?.fillPaints[0].colorVar.value.alias.guid;
  assert.ok(variables.some(v => v.sessionID === alias.sessionID && v.localID === alias.localID));
  assert.ok(records.some(n => n.styleType === 'TEXT' && n.fontName.family === 'Arial'));
  const style = records.find(n => n.styleType === 'TEXT' && n.fontName.family === 'Arial');
  assert.ok(records.some(n => n.textData?.characters === 'Aa' && n.styleIdForText?.guid?.localID === style.guid.localID));
  for (const capture of record.pages) {
    const sha = uri => createHash('sha1').update(Buffer.from(uri.split(',')[1], 'base64')).digest('hex');
    const picture = layers.find(n => n.name === capture.device + ' screenshot');
    assert.equal(picture.fills[0].imageHash, sha(capture.preview));
    assert.ok(graph.images.has(sha(capture.reference.logos[0].image)));
    await page.locator('#sheet-devices').getByRole('button', {name:capture.device,exact:true}).click();
    assert.equal(await active.locator('.sheet-swatch:visible').count(), capture.reference.colors.length);
    assert.equal(await active.locator('.sheet-mark img:visible').count(), capture.reference.logos.length);
    assert.equal(await active.locator('.sheet-face .type-evidence:visible').count(), capture.reference.fonts.length);
    assert.equal(await active.locator('.site-capture a[download]:visible').count(),record.pages.length);
    assert.equal(await active.locator('.sheet-face a[download]:visible').count(),capture.reference.fonts.filter(f=>f.specimen).length);
    assert(await active.locator('.token-download').isVisible());
    await active.locator('.sheet-swatch').first().click();
    await active.locator('.reference-selected-evidence').waitFor();
    assert.match(await active.locator('.reference-selected-evidence').innerText(), /#3186FF/);
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(unexpected, []);
});


test('the demo form explains optional notes and reviews the freshly submitted URL', async t => {
  const {page, host, root} = await openGallery(t);
  const record = JSON.parse(await readFile(new URL('gallery/stanford.json', root)));
  const requests = [];
  await page.route('**/api/scout/research', async route => {
    const body = route.request().postDataJSON();
    requests.push(body);
    await route.fulfill({json:{...record, analysis:body.review ? record.analysis : undefined}});
  });
  for (const review of [false, true]) {
    await page.goto(host);
    const option = page.getByRole('checkbox', {name:'Add AI design notes'});
    await option.waitFor();
    assert.equal(await option.isChecked(), false);
    assert.match(await page.locator('#review-help').innerText(), /analyst picks colors and type.*reads layout.*reviewer checks/i);
    if (review) await option.check();
    await page.locator('#research-url').fill('stanford.edu');
    await page.getByRole('button', {name:'Extract', exact:true}).click();
    await page.locator('.website-sheet:visible').waitFor();
    assert.deepEqual(requests.at(-1), review ? {url:'https://stanford.edu',review:true} : {url:'https://stanford.edu'});
    assert.equal(await page.locator('#reference-analysis').isVisible(), review);
    if (review) {
      const toggle=page.getByRole('button',{name:'AI design notes',exact:true});
      assert.equal(await toggle.getAttribute('aria-expanded'),'true');
      await toggle.click();
      assert.equal(await page.locator('#reference-analysis').isVisible(),false);
      await toggle.click();
      const {graph} = await downloadFig(page);
      const names = [...graph.getAllNodes()].map(n => n.name);
      assert.ok(names.includes('Desktop screenshot') && names.includes('Mobile screenshot'));
      assert.ok(names.includes('Components'));
      assert.match(await page.locator('#reference-analysis-status').innerText(), /^Live review/);
      const audit=page.locator('#website-run');
      await audit.locator('summary').click();
      assert.match(await audit.innerText(),/Color & type analyst · Sent 2 notes for review/);
      assert.match(await audit.innerText(),/Evidence reviewer · Checked 4 notes/);
      await page.locator('.reference-claim button').first().click();
      await page.locator('.reference-selected-evidence:visible').waitFor();
    }
  }
});

test('new library examples open both captures, reviewer verdicts and the Figma export', async t => {
  const {page, host, root, unexpected} = await openGallery(t);
  const examples = [
    ['Stanford University', 'stanford'],
    ['AMD', 'amd'],
    ['NVIDIA', 'nvidia'],
    ['Smitten Kitchen', 'smitten-kitchen'],
    ['Major League Baseball', 'mlb'],
  ];
  for (const [name, slug] of examples) {
    const saved = JSON.parse(await readFile(new URL('gallery/' + slug + '.json', root)));
    const approved = saved.analysis.decisions.filter(item => item.verdict === 'approved').length;
    const rejected = saved.analysis.decisions.filter(item => item.verdict === 'rejected').length;
    assert(approved > 0);
    if (slug !== 'stanford') assert(!saved.warnings.some(w => w.includes('some visible images did not load')));
    await page.goto(host);
    await page.locator('#gallery-toggle').click();
    await page.getByRole('link', {name, exact:true}).click();
    await page.locator('.website-sheet:visible').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('sheet'), slug);
    assert.equal(await page.locator('#reference-analysis-status').innerText(),
      `Saved review · ${approved} approved` + (rejected ? ` · ${rejected} rejected` : ''));
    const previews = page.locator('.website-sheet:visible .capture-pair img');
    assert.equal(await previews.count(), 2);
    await previews.evaluateAll(images => Promise.all(images.map(img => img.decode())));
    if (slug === 'stanford') {
      const pair = page.locator('.website-sheet:visible .capture-pair');
      assert.doesNotMatch(await pair.innerText(), /false/);
      assert.equal(await pair.getByText('Still from the homepage video.').count(), 2);
      assert.equal(await pair.getByText('The original video preview could not load.').count(), 0);
      // Inspect the middle of the photographic area, above the heading and below the navigation.
      // A decoded JPEG containing the previous blank video background must fail this check.
      for (const preview of await previews.all()) {
        const shades = await preview.evaluate(img => {
          const canvas = document.createElement('canvas');
          canvas.width = 24;
          canvas.height = 24;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, img.naturalWidth * .2, img.naturalHeight * .3,
            img.naturalWidth * .6, img.naturalHeight * .16, 0, 0, 24, 24);
          const data = ctx.getImageData(0, 0, 24, 24).data;
          const colors = new Set();
          for (let i = 0; i < data.length; i += 4) {
            colors.add([data[i] >> 4, data[i+1] >> 4, data[i+2] >> 4].join(','));
          }
          return colors.size;
        });
        assert(shades > 12, 'The Stanford hero should contain the recorded artwork.');
      }
    }
    const downloading = page.waitForEvent('download');
    await page.locator('#figma-menu > summary').click();
    await page.locator('#figma-menu details > summary').click();
    await page.getByRole('button', {name:'Download plugin data (.json)'}).click();
    const file = await downloading;
    assert.equal(await file.failure(), null);
    const kit = JSON.parse(await readFile(await file.path(), 'utf8'));
    assert.equal(kit.format, 'designkit/1');
    assert.deepEqual(kit.pages.map(p => p.device), ['Desktop', 'Mobile']);
  }
  assert.deepEqual(unexpected, []);
});

test('a personal board preserves selected assets from different sites and searches them without model calls', async t => {
  const {page, host, root, unexpected} = await openGallery(t);
  const google = JSON.parse(await readFile(new URL('gallery/google.json', root)));
  const googleSource = google.pages[0].source;
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(host);
  const opener = page.locator('#open-board');
  const dialog = page.getByRole('dialog', {name:'My board'});
  const search = dialog.getByRole('searchbox');
  const pins = dialog.locator('.board-pin');
  await opener.click();
  await dialog.getByText(/to start your board/).waitFor();
  await page.keyboard.press('Escape');

  await page.goto(host + '/?sheet=google');
  const sheet = page.locator('.website-sheet:visible');
  await sheet.waitFor();
  const saveColor = sheet.locator('.sheet-palette .pin-action').first();
  await saveColor.click();
  await page.getByRole('button', {name:'My board (1)',exact:true}).waitFor();
  assert.equal(await saveColor.getAttribute('aria-pressed'),'true');
  await saveColor.click();
  await page.getByRole('button', {name:'My board',exact:true}).waitFor();
  await saveColor.click();
  await page.getByRole('button', {name:'My board (1)',exact:true}).waitFor();
  await sheet.locator('.sheet-face .pin-action').first().click();
  await page.getByRole('button', {name:'My board (2)',exact:true}).waitFor();

  await page.goto(host + '/?sheet=bootstrap');
  await sheet.locator('.featured-mark .pin-action').click();
  await page.getByRole('button', {name:'My board (3)',exact:true}).waitFor();
  await page.reload();
  await page.getByRole('button', {name:'My board (3)',exact:true}).waitFor();
  await opener.click();
  assert.equal(await pins.count(),3);
  await search.fill('google font');
  assert.equal(await pins.count(),1);
  assert.match(await pins.first().innerText(),/Arial/);
  assert.equal(await pins.first().locator('footer a').getAttribute('href'), googleSource);
  await pins.first().locator('img').evaluate(img => img.decode());
  await search.fill('#3186ff');
  assert.equal(await pins.count(),1);
  await search.fill('Bootstrap');
  assert.equal(await pins.count(),1);
  await pins.first().locator('img').evaluate(img => img.decode());
  await search.fill('not-on-my-board');
  await dialog.getByText(/No matching saves/).waitFor();
  await search.fill('');
  await page.setViewportSize({width:320,height:750});
  assert(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth));
  await pins.first().getByRole('button',{name:/Remove/}).click();
  await dialog.getByText('2 saved items',{exact:true}).waitFor();
  await page.reload();
  await page.getByRole('button', {name:'My board (2)',exact:true}).waitFor();
  assert.equal(await sheet.locator('.featured-mark .pin-action').getAttribute('aria-pressed'),'false');
  assert.deepEqual(errors,[]);
  assert.deepEqual(unexpected,[]);
});

test('a font opens its real capture with measured CSS and saves the same pixels', async t => {
  const {page, host, root, unexpected} = await openGallery(t);
  const record = JSON.parse(await readFile(new URL('gallery/bootstrap.json', root)));
  const heading = record.pages[0].reference.fonts.find(font => font.role === 'Heading');
  await page.context().grantPermissions(['clipboard-read','clipboard-write'], {origin:host});
  await page.goto(host + '/?sheet=bootstrap#heading');
  const dialog = page.getByRole('dialog', {name:'Heading'});
  await dialog.getByRole('link', {name:'Download crop'}).waitFor();
  assert.match(await dialog.innerText(), /Rendered font\nGeist/);
  assert.match(await dialog.innerText(), /Declared in CSS \(partial\)/);
  assert.match(await dialog.locator('dd').nth(1).innerText(), /^Geist,/);
  assert(!(await dialog.locator('dd').nth(1).innerText()).includes('Noto Color'));
  const crop = await dialog.locator('figure img').getAttribute('src');
  assert.notEqual(crop, heading.specimen);
  assert.equal(await dialog.getByRole('link', {name:'Download crop'}).getAttribute('href'), crop);
  assert.equal(await dialog.locator('figure img').evaluate(async img => { await img.decode(); return img.naturalWidth; }), heading.evidence.box[2]);
  await dialog.getByRole('button', {name:'Copy CSS'}).click();
  const css = await page.evaluate(() => navigator.clipboard.readText());
  const declared = await dialog.locator('dd').nth(1).innerText();
  assert(css.includes('font-family: ' + declared + ';'));
  const sheetCSS = await page.locator('.website-sheet:visible .token-download').getAttribute('href');
  assert(decodeURIComponent(sheetCSS).includes('--font-heading: ' + declared + ';'));
  assert.match(css, /font-size: [\d.]+px;/);
  assert.match(css, /font-weight: \d+;/);
  await dialog.locator('.pin-action').click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name:'My board (1)', exact:true}).click();
  assert.equal(await page.locator('.board-pin img').getAttribute('src'), crop);
  await page.keyboard.press('Escape');
  await page.setViewportSize({width:320,height:750});
  await page.goto(host + '/?sheet=govuk');
  const sheet = page.locator('.website-sheet:visible');
  await sheet.locator('.heading-sizes button').filter({hasText:'Mobile'}).click();
  await dialog.getByRole('link', {name:'Download crop'}).waitFor();
  assert.match(await dialog.innerText(), /Mobile/);
  assert.equal(await dialog.locator('dd').first().innerText(), 'Unverified');
  assert.match(await dialog.locator('dd').nth(1).innerText(), /GDS Transport/);
  assert(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth));
  await page.keyboard.press('Escape');
  await sheet.locator('.type-evidence[data-role="Link"]').click();
  await page.getByRole('dialog', {name:'Link'}).getByRole('link', {name:'Download crop'}).waitFor();
  assert.deepEqual(unexpected, []);
});

test('capture geometry handles scaled and unavailable mobile viewports', async () => {
  const {captureFrames, intersection} = await import('../../public/capture-detail.js');
  const mobile = {device:'Mobile',viewport:{width:390,height:844}, size:[980,3200], preview:'preview', screenshot:'full'};
  assert.equal(captureFrames(mobile)[0].src,'full');
  assert.deepEqual(captureFrames({...mobile,screenshot:null}),[]);
  const frames = captureFrames({...mobile,previewBox:[0,100,980,2120]});
  assert.deepEqual(intersection([190,240,300,45],frames[0]), {x:190,y:140,w:300,h:45});
  assert.equal(intersection([0,-100,40,20],frames[0]),null);
  assert.deepEqual(intersection([10,2190,200,100],frames[0]), {x:10,y:2090,w:200,h:30});
});

test('a traced cutout keeps the source pixels, transparent edges and a searchable personal note', async t => {
  const {page, host, unexpected} = await openGallery(t);
  await page.goto(host+'/?sheet=bootstrap#cutout');
  const dialog=page.getByRole('dialog',{name:'Pick a detail'});
  assert.equal(await dialog.getByRole('button',{name:'Draw cutout'}).getAttribute('aria-pressed'),'true');
  const svg=dialog.locator('.cutout-surface');
  await dialog.locator('.pick-frame img').evaluate(i=>i.decode());
  const box=await svg.boundingBox();
  const coords=([x,y])=>[box.x+x/1100*box.width,box.y+y/750*box.height];
  const points=[[255,165],[890,170],[660,276],[310,264]];
  await page.mouse.move(...coords(points[0]));
  await page.mouse.down();
  for (const p of points.slice(1)) await page.mouse.move(...coords(p),{steps:4});
  await page.mouse.up();
  const preview=dialog.getByRole('img',{name:'Cutout preview'});
  await preview.waitFor();
  const result=await dialog.evaluate(async d=>{
    const crop=d.querySelector('.pick-preview'), source=d.querySelector('.pick-frame img');
    await crop.decode();
    function pixel(img,x,y) {
      const cv=document.createElement('canvas');cv.width=img.naturalWidth;cv.height=img.naturalHeight;
      const ctx=cv.getContext('2d');ctx.drawImage(img,0,0);return [...ctx.getImageData(x,y,1,1).data];
    }
    return {outside:pixel(crop,crop.naturalWidth-2,crop.naturalHeight-2)[3],inside:pixel(crop,30,15),source:pixel(source,285,180)};
  });
  assert.equal(result.outside,0);
  assert.equal(result.inside[3],255);
  result.inside.forEach((c,i)=>assert(Math.abs(c-result.source[i])<=3));
  await dialog.locator('.pin-action').click();
  await page.getByRole('button',{name:'My board (1)',exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'My board (1)',exact:true}).click();
  const pin=page.locator('.board-pin');
  assert.match(await pin.innerText(),/Cutout · Desktop/);
  assert.equal(new URL(await pin.locator('footer a').first().getAttribute('href')).hostname,'getbootstrap.com');
  const downloading=page.waitForEvent('download');
  await pin.getByRole('link',{name:'Download cutout PNG'}).click();
  const png=await downloading;
  assert.match(png.suggestedFilename(),/cutout\.png$/);
  const bytes=await readFile(await png.path());
  assert.deepEqual([...bytes.subarray(0,8)],[137,80,78,71,13,10,26,10]);
  await pin.getByRole('button',{name:/Add a note/}).click();
  await pin.getByRole('textbox').fill('The pale gradient lets the dark heading stand out.');
  await pin.getByRole('button',{name:'Save note'}).click();
  await pin.getByText('The pale gradient lets the dark heading stand out.',{exact:true}).waitFor();
  await page.reload();
  await page.getByRole('button',{name:'My board (1)',exact:true}).click();
  await page.getByRole('searchbox',{name:'Search your board'}).fill('pale gradient');
  assert.equal(await pin.count(),1);
  await pin.getByRole('button',{name:/Edit note/}).click();
  await pin.getByRole('textbox').fill('Changed my mind.');
  await pin.getByRole('button',{name:'Save note'}).click();
  await page.getByText(/No matching saves/).waitFor();
  assert.deepEqual(unexpected,[]);
});

test('touch and keyboard can outline an unmeasured mobile capture and switch back to measured blocks', async t => {
  const {page, host, root, unexpected} = await openGallery(t);
  const record=JSON.parse(await readFile(new URL('gallery/google.json',root)));
  const mobile=record.pages[1];
  mobile.reference={...mobile.reference, controls:[], fonts:[], colors:[], layout:[]};
  await page.route('**/gallery/google.json',r=>r.fulfill({json:record}));
  await page.setViewportSize({width:390,height:844});
  await page.goto(host+'/?sheet=google');
  await page.locator('#sheet-devices').getByRole('button',{name:'Mobile'}).click();
  await page.locator('#pick-detail').click();
  const dialog=page.getByRole('dialog',{name:'Pick a detail'});
  const svg=dialog.locator('.cutout-surface');
  assert.equal(await dialog.getByRole('button',{name:'Select block'}).isDisabled(),true);
  await svg.focus();
  for(const key of ['Space','ArrowRight','ArrowRight','Space','ArrowDown','ArrowDown','Space','Enter']) await page.keyboard.press(key);
  await dialog.getByRole('img',{name:'Cutout preview'}).waitFor();
  await dialog.getByRole('button',{name:'Start over'}).click();
  assert.equal(await dialog.locator('.pin-action').count(),0);
  await dialog.getByRole('checkbox',{name:'Full page'}).check();
  assert.equal(await dialog.locator('.pick-frame img').getAttribute('src'),mobile.screenshot);
  const device=await page.context().newCDPSession(page);
  await device.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  const b=await svg.boundingBox();
  for(const [fx,fy] of [[.2,.12],[.75,.17],[.3,.30]]) {
    await device.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:b.x+b.width*fx,y:b.y+b.height*fy}]});
    await device.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }
  await dialog.getByRole('button',{name:'Finish outline'}).click();
  await dialog.locator('.pin-action').click();
  await page.getByRole('button',{name:'My board (1)',exact:true}).waitFor();
  assert(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth));
  await dialog.getByRole('button',{name:'Close'}).click();
  await page.locator('#sheet-devices').getByRole('button',{name:'Desktop'}).click();
  await page.locator('#pick-detail').click();
  await dialog.getByRole('button',{name:'Draw cutout'}).click();
  await dialog.getByRole('button',{name:'Select block'}).click();
  await dialog.getByRole('combobox',{name:'Measured detail'}).selectOption({index:1});
  await dialog.locator('.pin-action').waitFor();
  assert.deepEqual(unexpected,[]);
});

test('the scan bar shows real stages, clears on errors and resets for a new scan', async t => {
  const {page, host, root}=await openGallery(t);
  const result=JSON.parse(await readFile(new URL('gallery/stanford.json',root)));
  // Hold the scan open and deliver the same newline-delimited events as the live server.
  await page.addInitScript(() => {
    const fetchPage=window.fetch.bind(window);
    window.fetch=(input, init) => {
      if (input!=='/api/scout/research' || init?.method!=='POST') return fetchPage(input,init);
      const stream=new ReadableStream({start(controller) {
        window.scanEvent=event=>controller.enqueue(new TextEncoder().encode(JSON.stringify(event)+'\n'));
        window.endScan=()=>controller.close();
      }});
      return Promise.resolve(new Response(stream,{headers:{'Content-Type':'application/x-ndjson'}}));
    };
  });
  await page.goto(host);
  const bar=page.locator('#scan-progress');
  const start=page.getByRole('button',{name:'Extract',exact:true});
  const url=page.locator('#research-url');
  const send=(event)=>page.evaluate(e=>window.scanEvent(e),event);
  const stage=(n)=>page.locator('#scan-progress[aria-valuenow="'+n+'"]').waitFor();
  assert.equal(await bar.isVisible(),false);
  await start.click();
  assert.equal(await bar.isVisible(),false);
  await url.fill('stanford.edu');
  await page.getByRole('checkbox',{name:'Add AI design notes'}).check();
  await start.click();
  await page.getByRole('progressbar',{name:'Website scan progress'}).waitFor();
  assert.equal(await bar.getAttribute('aria-valuenow'),null);
  await send({type:'progress',agents:[]});
  await stage(1);
  await send({type:'progress',agents:[{agent:'Layout Analyst',status:'running'}]});
  await page.waitForFunction(()=>document.querySelector('#scan-progress').getAttribute('aria-valuetext').includes('Layout analyst'));
  await send({type:'progress',agents:[{agent:'Evidence Reviewer',status:'running'}]});
  await stage(2);
  await send({type:'progress',agents:[{agent:'Evidence Reviewer',status:'done'}]});
  await stage(3);
  await send({type:'error',message:'The connection was interrupted.'});
  await page.evaluate(()=>window.endScan());
  await bar.waitFor({state:'hidden'});
  assert.equal(await page.locator('#research-status').innerText(),'The connection was interrupted.');
  await page.getByRole('checkbox',{name:'Add AI design notes'}).uncheck();
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  await start.click();
  await bar.waitFor();
  assert.equal(await bar.getAttribute('aria-valuenow'),null);
  assert.equal(await bar.evaluate(node=>getComputedStyle(node,'::before').animationName),'none');
  const box=await bar.boundingBox();
  assert(box.width>100 && box.x>=0 && box.x+box.width<=390);
  await send({type:'sheet',sheet:{...result,analysis:undefined}});
  await page.evaluate(()=>window.endScan());
  await page.locator('.website-sheet:visible').waitFor();
  assert.equal(await bar.getAttribute('aria-valuenow'),'4');
  assert.equal(await bar.isVisible(),false);
  await page.goto(host+'/?sheet=bootstrap');
  await page.locator('.website-sheet:visible').waitFor();
  assert.equal(await bar.getAttribute('aria-valuenow'),null);
  assert.equal(await bar.isVisible(),false);
});

test('How it works links the scanner and saved example, and supports keyboard and reduced motion', async t => {
  const {page, host, unexpected} = await openGallery(t);
  await page.setViewportSize({width:320,height:800});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto(host);
  const guide = page.getByRole('link', {name:'How it works'});
  await guide.click();
  await page.getByRole('heading', {name:'How DesignKit works'}).waitFor();
  const desktop = page.getByRole('radio', {name:'Desktop'});
  const mobile = page.getByRole('radio', {name:'Mobile'});
  assert(await mobile.isChecked());
  await page.setViewportSize({width:1100,height:800});
  await page.waitForFunction(() => document.querySelector('input[value="desktop"]').checked);
  await desktop.focus();
  await page.keyboard.press('ArrowRight');
  assert(await mobile.isChecked());
  await page.setViewportSize({width:320,height:800});
  await page.setViewportSize({width:1000,height:800});
  assert(await mobile.isChecked());
  await page.setViewportSize({width:320,height:800});
  assert.equal(await page.locator('.guide-desktop').isVisible(), false);
  const capture = page.locator('.guide-mobile');
  await capture.evaluate(img => img.decode());
  assert(await capture.isVisible());
  assert.equal(await capture.evaluate(img => getComputedStyle(img).animationName), 'none');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.getByRole('link', {name:'Explore the Bootstrap sheet'}).click();
  await page.locator('.website-sheet:visible').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('sheet'), 'bootstrap');
  assert.match(await page.locator('#sheet-title').innerText(), /^Bootstrap\b/);
  await page.goBack();
  await page.getByRole('link', {name:'Scan a website'}).click();
  await page.locator('#research-url').waitFor();
  assert.deepEqual(unexpected, []);
});

test('homepage previews unpack on hover, keyboard focus and touch without replacing the sheet link', async t => {
  const {page,host,root} = await openGallery(t);
  const catalog = JSON.parse(await readFile(new URL('gallery/catalog.json', root)));
  await page.goto(host);
  const sample = page.locator('.featured-sheet');
  const specimen = page.locator('.specimen-type');
  const toggle = page.getByRole('button', {name:'Unpack preview'});
  const opacity = target => target.evaluate(node => Number(getComputedStyle(node).opacity));
  await sample.waitFor();
  assert.equal(await opacity(specimen), 0);
  await sample.hover();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.specimen-type')).opacity === '1');
  await specimen.locator('img').evaluate(img => img.decode());
  const tile = page.locator('.library-sheet:visible').first();
  await tile.hover();
  const strip = tile.locator('.library-colors');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.library-sheet .library-colors')).transform === 'none');
  assert.deepEqual(await strip.locator('code').allTextContents(), catalog[0].palette);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.mouse.move(0,0);
  await sample.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await opacity(specimen), 1);
  assert.equal(await specimen.evaluate(node=>getComputedStyle(node).transitionDuration),'0s');
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-pressed'),'true');
  assert.equal(await opacity(specimen),1);
  await toggle.click();
  assert.equal(await opacity(specimen),0);
  await page.setViewportSize({width:320,height:760});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await sample.click();
  await page.locator('.website-sheet:visible').waitFor();
  assert.equal(await page.locator('#sheet-title').innerText(),'Google');
});

test('a saved sheet shows its own preview through loading and recovers from a failed download', async t => {
  const {page,host,root,unexpected} = await openGallery(t);
  const catalog = JSON.parse(await readFile(new URL('gallery/catalog.json',root)));
  const bootstrap = catalog.find(sheet => sheet.slug === 'bootstrap');
  let release, fail = true;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/gallery/bootstrap.json', async route => {
    await held;
    if (fail) return route.fulfill({status:503,json:{error:'Unavailable'}});
    await route.fallback();
  });
  await page.goto(host+'/?sheet=bootstrap#notes', {waitUntil:'domcontentloaded'});
  const opening = page.locator('#sheet-opening');
  await opening.getByRole('heading',{name:bootstrap.name,exact:true}).waitFor();
  assert.equal(await page.locator('#view-research').isVisible(),false);
  assert.equal(await page.locator('#figma-download').isVisible(),false);
  await opening.locator('img').evaluate(img => img.decode());
  assert.equal(await opening.locator('#opening-palette i').count(),bootstrap.palette.length);
  release();
  const retry = page.getByRole('button',{name:'Try again'});
  await retry.waitFor();
  assert.equal(await opening.isVisible(),false);
  fail = false;
  await retry.click();
  await page.locator('.website-sheet:visible').waitFor();
  assert.equal(await opening.isVisible(),false);
  assert.deepEqual(unexpected,[]);
});
