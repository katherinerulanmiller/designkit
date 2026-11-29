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
  assert.deepEqual(unexpected, []);
});
