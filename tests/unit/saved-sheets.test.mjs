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
    assert.equal(await page.locator('#reference-analysis-status').innerText(), 'Saved review · 4 approved · 0 rejected');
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
    assert.match(await page.locator('#review-help').innerText(), /colors and fonts.*layout changes/);
    if (review) await option.check();
    await page.locator('#research-url').fill('stanford.edu');
    await page.getByRole('button', {name:'Extract', exact:true}).click();
    await page.locator('.website-sheet:visible').waitFor();
    assert.deepEqual(requests.at(-1), review ? {url:'https://stanford.edu',review:true} : {url:'https://stanford.edu'});
    assert.equal(await page.locator('#reference-analysis').isVisible(), review);
    if (review) {
      await page.getByRole('button', {name:'AI design notes', exact:true}).click();
      const {graph} = await downloadFig(page);
      const names = [...graph.getAllNodes()].map(n => n.name);
      assert.ok(names.includes('Desktop screenshot') && names.includes('Mobile screenshot'));
      assert.ok(names.includes('Components'));
      assert.match(await page.locator('#reference-analysis-status').innerText(), /^Live review/);
      assert.match(await page.locator('#review-explainer').innerText(), /reviewer checks each note/);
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
      `Saved review · ${approved} approved · ${rejected} rejected`);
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
