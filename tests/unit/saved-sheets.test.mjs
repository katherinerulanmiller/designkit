import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';

test('shareable examples load saved captures and review decisions without a scan', async t => {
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
  assert.equal(await tiles.count(), 6);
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
  for (const capture of record.pages) {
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
