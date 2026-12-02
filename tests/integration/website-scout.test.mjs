import assert from 'node:assert/strict';
import { comparisonFrames } from '../../lib/visual-comparison.js';
import { validVisualReview } from '../../lib/kit-schema.js';
import { scoutWebsite, scoutUrl, publicAddress, readableFontNames } from '../../lib/website-scout.js';

const base = 'https://clubs.example';
const seen = [];
const reply = (body, type = 'text/html', status = 200, headers = {}) =>
  ({ status, headers: { 'content-type': type, ...headers }, body: Buffer.from(body) });
const fixtures = {
  '/robots.txt': reply('User-agent: *\nDisallow: /private\n', 'text/plain'),
  '/': reply('<!doctype html><title>Studio Club</title><meta name="description" content="A studio club."><link rel="stylesheet" href="/style.css"><header><img src="/mark.svg" alt="Studio Club mark"><a href="/about">About us</a></header><main><h1>Welcome</h1><button>Join</button><input value="private-field-value"><img src="/mark.svg" alt="Studio mark"><img src="/mark.svg" alt="Studio mark"><img src="/private/asset.svg"><img src="https://other.example/image.png"></main>'),
  '/style.css': reply('h1 { color: rgb(24, 32, 72); font-family: Georgia, serif; }', 'text/css'),
  '/mark.svg': reply('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="10" fill="#152047"/></svg>', 'image/svg+xml'),
  '/about': reply('<!doctype html><title>About Studio Club</title><main><h1>About us</h1><p>We make things together.</p><a href="/extra">About chapter two</a></main>'),
  '/redirect': reply('', 'text/plain', 302, { location: 'http://127.0.0.1/' }),
};
const fetchResource = async (url) => {
  assert.equal(url.origin, base, 'network access must remain on the confirmed site');
  seen.push(url.pathname);
  return fixtures[url.pathname] ?? reply('', 'text/plain', 404);
};

try {
  assert.deepEqual(readableFontNames([
    {familyName: '.\x7f', postScriptName:'', glyphCount: 4},
    {familyName: '.\x7f', postScriptName:'å½¿', glyphCount: 3},
    {familyName: '仿宋', glyphCount: 2},
    {familyName: 'Unused', glyphCount: 0},
  ]), ['仿宋']);
  const pageWithModernColors = await scoutWebsite(base, {includeAbout:false, fetchResource: async url =>
    url.pathname === '/robots.txt' ? fixtures['/robots.txt'] : reply(
      '<style>h1{color:oklch(from #3355aa l c h);font-size:32px} h2{font-size:12px} button{background:color(srgb 0 1 0)} main{background:color(srgb 1 0 1 / .5)}</style>' +
      '<aside><h2>Cookie preferences</h2><button>Dismiss</button></aside><main><h1>Brand heading</h1><p>Hi.</p><button>Get started</button></main>')});
  for (const {reference} of pageWithModernColors.pages) {
    assert(reference.colors.some(c => c.hex === '#3355AA' && c.uses.includes('Heading text')));
    assert(reference.colors.some(c => c.hex === '#00FF00' && c.uses.includes('Button background')));
    assert(!reference.colors.some(c => c.hex === '#FF00FF'));
    assert(reference.fonts.find(f => f.role === 'Heading').evidence.value.includes('32px'));
  }
  console.log('PASS  modern CSS colors, main heading and readable font metadata yield grounded evidence');
  for (const url of ['http://localhost', 'http://127.0.0.1', 'http://[::1]', 'http://0x7f000001', 'file:///tmp/fixture', 'https://user:pass@clubs.example', 'https://clubs.example:444']) {
    assert.throws(() => scoutUrl(url), /public website URL/);
  }
  for (const address of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '100.64.0.1', '::1', 'fc00::1', '::ffff:192.168.1.7']) assert.equal(publicAddress(address), false);
  assert.equal(publicAddress('8.8.8.8'), true);
  assert.equal(publicAddress('2606:4700::1111'), true);
  console.log('PASS  website scout blocks local addresses and disallowed URL forms');

  await assert.rejects(scoutWebsite(base + '/private', { fetchResource }), /robots.txt disallows/);
  await assert.rejects(scoutWebsite(base + '/redirect', { fetchResource }), /public website URL/);
  assert.ok(!seen.includes('/private'));
  console.log('PASS  website scout blocks robots-disallowed pages and private redirects');

  // A typed bare domain frequently redirects both robots.txt and the page to www.
  const redirectSeen = [];
  const redirectFixture = async url => {
    redirectSeen.push(url.href);
    if (url.hostname === 'clubs.example') {
      return reply('', 'text/plain', 301, {location:'https://www.clubs.example' + url.pathname});
    }
    assert.equal(url.hostname, 'www.clubs.example');
    if (url.pathname === '/robots.txt') return fixtures['/robots.txt'];
    return reply('<html><title>Large homepage</title><h1>Reference</h1><!--' + ' '.repeat(3*1024*1024) + '--></html>');
  };
  const aligned = await scoutWebsite(base, {fetchResource: async url => url.pathname === '/robots.txt' ?
    fixtures['/robots.txt'] : reply('<style>body{margin:0;height:3000px} header{height:320px}@media(max-width:500px){header{height:1000px}}</style><header><nav><a href="/">Search</a></nav></header><main><h1>Long page</h1></main>')});
  const frames = comparisonFrames(aligned.pages);
  assert.ok(frames.every(f => f.anchor === 'page-top' && f.regions.some(r => r.label === 'Link' && r.box[1] < 10)));
  assert.equal(frames[1].preview, aligned.pages.find(p => p.device === 'Mobile').preview);
  assert.equal(comparisonFrames(aligned.pages.map(p => ({...p,comparisonAnchor:null}))),null);
  console.log('PASS  sheet and comparison both show the actual first viewport above a later heading');
  const wrapped = await scoutWebsite(base, {includeAbout:false, fetchResource: async url => url.pathname === '/robots.txt' ?
    fixtures['/robots.txt'] : reply('<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<style>h2{font:16px Arial}h2 span{font:700 36px Georgia;color:#2948ba}.skip{position:absolute;top:-320px}</style>' +
      '<main><a class="skip" href="#main">Skip</a><h1 style="position:absolute;width:1px;height:1px;overflow:hidden">Hidden</h1>' +
      '<h2><span>Making the Web<br>Accessible</span></h2><a href="/">Visible link</a></main>')});
  for (const page of wrapped.pages) {
    const heading = page.reference.fonts.find(f => f.role === 'Heading');
    assert.match(heading.evidence.value, /36px · weight 700/);
    assert.equal(heading.evidence.sampleText, 'Making the Web Accessible');
    assert.match(heading.declared, /Georgia/);
    const paint = page.reference.colors.find(c => c.hex === '#2948BA');
    assert.deepEqual(paint.evidence.find(e => e.label === 'Heading text').box, heading.evidence.box);
    assert(heading.rendered.includes('Georgia'));
    assert(heading.evidence.box[2] < page.viewport.width);
    assert(heading.evidence.box[3] >= 72);
    assert(heading.declaredComplete);
    assert.equal(page.reference.fonts.find(f => f.role === 'Link').evidence.sampleText, 'Visible link');
    assert.deepEqual(page.previewBox, [0, 0, page.viewport.width, page.viewport.height]);
  }
  console.log('PASS  heading type follows visible nested lettering and link samples skip offscreen text');
  const items = [{id:'1',parts:[{id:'m1',text:'Three columns with a small globe.'}]}];
  const check = (quote,status) => ({partId:'m1',quote,status,evidence:'Seen in mobile header.'});
  const audit = checks => ({reviews:[{id:'1',location:'same',change:'visible',checks}]});
  assert.ok(validVisualReview(audit([check('Three columns','supported'),check('with a small globe.','uncertain')]),items));
  assert.equal(validVisualReview(audit([check('Three columns','supported')]),items),false);
  assert.equal(validVisualReview(audit([check('Three columns with a globe.','supported')]),items),false);
  console.log('PASS  clause evidence must cover every word, including modifiers, in the original order');
  let attemptedApple = false;
  await assert.rejects(scoutWebsite('https://www.apple.com/', {fetchResource: async () => {attemptedApple = true;}}), /screenshots/);
  assert.equal(attemptedApple, false);
  console.log('PASS  Apple directs the user to supplied screenshots before making a request');
  for (const url of ['https://open.spotify.com/', 'https://www.spotify.com/us/', 'https://spoti.fi/example', 'https://spotify.link/example']) {
    let contactedSite = false;
    await assert.rejects(scoutWebsite(url, {fetchResource:async () => {contactedSite = true;}}),
      error => error.code === 'SPOTIFY_SCREENSHOTS');
    assert.equal(contactedSite, false);
  }
  assert.equal(scoutUrl('https://spotify.com.unrelated.example/').hostname, 'spotify.com.unrelated.example');
  console.log('PASS  Spotify inputs open screenshot mode before contacting the site');
  const blank = '<main style="opacity:0"><h1>Content present in the markup but invisible on screen</h1></main>';
  const fallback = '<link rel="stylesheet" href="https://unavailable.example/site.css"><main><h1>Popular items</h1><a href="/">Link on fallback page</a></main>';
  const simple = '<main><h1>A deliberately simple website</h1><a href="/">Home</a></main>';
  const capturePair = (desktop, phone) => scoutWebsite(base, {includeAbout:false, fetchResource:async (url, _signal, _limit, _charge, agent) => {
    if (url.pathname === '/robots.txt') return fixtures['/robots.txt'];
    assert.equal(url.origin, base);
    return reply(agent.includes('Mobile') ? phone : desktop);
  }});
  await assert.rejects(capturePair(blank, fallback), /No usable homepage capture.*Desktop.*blank.*Mobile.*styles did not load/);
  const mobileOnly = await capturePair(blank, simple);
  assert.deepEqual(mobileOnly.pages.map(p => p.device), ['Mobile']);
  assert.equal(mobileOnly.unavailableViews[0].reason, 'the viewport was blank');
  assert.deepEqual(mobileOnly.findings, []);
  const desktopOnly = await capturePair(simple, fallback);
  assert.deepEqual(desktopOnly.pages.map(p => p.device), ['Desktop']);
  assert.equal(desktopOnly.unavailableViews[0].device, 'Mobile');
  assert.equal(desktopOnly.unavailableViews[0].reason, 'the page styles did not load');
  console.log('PASS  blank and failed-style views are withheld, and simple valid views remain available');
  const lowerHeadings = await capturePair(
    '<main><h1 hidden>Hidden</h1><h5>Minor detail</h5><h3>Latest release</h3></main>',
    '<main><h6>Small print</h6></main>');
  const ariaHeadings = await capturePair(
    '<main><h3>Section</h3><div role="heading" aria-level="2">Primary section</div></main>',
    '<main><div role="heading">Guide</div><h4>Detail</h4></main>');
  for (const [page, text] of [
    [lowerHeadings.pages[0], 'Latest release'], [lowerHeadings.pages[1], 'Small print'],
    [ariaHeadings.pages[0], 'Primary section'], [ariaHeadings.pages[1], 'Guide'],
  ]) {
    const heading = page.reference.fonts.find(font => font.role === 'Heading');
    assert.equal(heading?.evidence.sampleText, text);
    assert(heading.evidence.box[2] > 0 && heading.evidence.box[3] > 0);
    assert(page.reference.colors.some(c => c.evidence.some(e =>
      e.label === 'Heading text' && e.box.every((v, i) => v === heading.evidence.box[i]))));
    assert(page.comparisonRegions.some(region => region.label === 'Heading'));
  }
  console.log('PASS  deeper HTML and ARIA headings supply measured font, color and screenshot evidence');
  const requestedDevices = [];
  const dynamic = await scoutWebsite(base, {fetchResource: async (url, signal, limit, charge, agent) => {
    if (url.pathname === '/robots.txt') return fixtures['/robots.txt'];
    if (url.pathname === '/show.js') return reply('document.querySelector("h1").textContent="Rendered";','application/javascript');
    assert.equal(url.pathname, '/');
    const mobile = agent.includes('Mobile');
    requestedDevices.push(mobile ? 'Mobile' : 'Desktop');
    return reply('<meta name="viewport" content="width=device-width,initial-scale=1"><title>Measured</title><main>' +
      '<svg aria-label="Measured" width="90" height="40"><rect fill="#123456" width="90" height="40"/></svg>' +
      '<h1></h1><p>'+(mobile?'Phone navigation':'Wide navigation')+'</p><script src="/show.js"></script></main>');
  }});
  assert.deepEqual(requestedDevices, ['Desktop','Mobile']);
  const mobileBounds = frames[1].viewport;
  assert.ok(frames[1].regions.every(({box:[x,y,w,h]})=>x>=0 && y>=0 && x+w<=mobileBounds.width && y+h<=mobileBounds.height));
  assert.ok(dynamic.pages.every(p => p.reference.fonts.some(f=>f.role==='Heading' && f.rendered.length)));
  assert.ok(dynamic.pages.every(p => p.reference.colors.some(c=>c.hex==='#123456' && c.uses.includes('Logo fill')) &&
    p.reference.logos.some(l=>l.label==='Measured' && l.image.startsWith('data:image/png'))));
  console.log('PASS  separate device documents render first-party page content and cite the visible wordmark fill');
  const editorial = await scoutWebsite(base, {includeAbout:false, fetchResource:async url => {
    if (url.pathname === '/robots.txt') return fixtures['/robots.txt'];
    if (url.pathname === '/mark.svg' || url.pathname === '/person.svg') return fixtures['/mark.svg'];
    return reply(`<style>.identity-logo::before{display:block;width:24px;height:24px;content:"";mask-image:url(/mark.svg);background:black}
      main h2{font:38px Georgia} canvas{width:100px;height:60px}</style>
      <header><h1><a href="/" class="identity-logo">Studio Club</a></h1></header>
      <main><h2>The editorial heading</h2><img src="/person.svg" alt="Mark Dalgleish">
      <img src="/mark.svg" alt="Studio logo"><canvas></canvas>
      <script>fetch('/animation.wasm').catch(()=>{})</script></main>`);
  }});
  for (const page of editorial.pages) {
    assert(page.reference.fonts.find(f => f.role === 'Heading').evidence.value.includes('38px'));
    assert(page.reference.logos.some(l => l.label === 'Studio Club' && l.asset === base + '/mark.svg'));
    assert(!page.reference.logos.some(l => l.label === 'Mark Dalgleish'));
    assert(page.reference.colors.some(c => c.hex === '#152047' && c.uses.includes('Logo image')));
    assert(editorial.warnings.some(w => w.includes(page.device) && w.includes('animated artwork')));
  }
  console.log('PASS  editorial headings, pseudo-element wordmarks, linked logo colors and blocked animation evidence');
  const bindings = await capturePair(...Array(2).fill(`<style>[x-cloak]{display:none}</style>
    <div><h1 style="font-size:42px">Original page</h1><p>A complete paragraph describing the project.</p></div><main style="margin-top:900px"><h2>More</h2><p>Features</p></main><nav x-show="open" x-cloak>Panel</nav>
    <script>document.querySelector('nav').removeAttribute('x-cloak');new Function('return false')()</script>`));
  assert.equal(bindings.pages.length, 2);
  assert(bindings.pages.every(p => p.reference.fonts.find(f => f.role === 'Heading').evidence.value.includes('42px')));
  assert(bindings.pages.every(p => p.reference.fonts.find(f => f.role === 'Body copy').evidence.box[1] < 900));
  assert(bindings.pages.every(p => !p.reference.layout.some(e => e.label === 'nav')));
  assert(bindings.warnings.filter(w => w.includes('interactive controls')).length === 2);
  console.log('PASS  failed interactive bindings preserve the original closed controls in both views');
  const prose = await capturePair(...Array(2).fill(`<main><p style="font-size:48px">Open source</p>
    <p style="margin-top:1000px;font-size:18px">Here is the explanatory paragraph just beyond the first screen.</p></main>`));
  assert(prose.pages.every(p => p.reference.fonts.find(f => f.role === 'Body copy').evidence.value.includes('18px')));
  assert(prose.pages.every(p => !p.reference.fonts.some(f => f.role === 'Heading')));
  console.log('PASS  body type cites editorial prose even when the only visible paragraph is a display title');
  const large = await scoutWebsite(base, {fetchResource:redirectFixture});
  assert.equal(large.pages[0].source, 'https://www.clubs.example/');
  assert.ok(large.pages[1].preview);
  await assert.rejects(scoutWebsite(base + '/private', {fetchResource:redirectFixture}), /disallows/);
  assert.ok(!redirectSeen.some(url=>url.endsWith('/private')));
  console.log('PASS  www and robots redirects respect the final rules and a 3 MB HTML page yields both captures');
  await assert.rejects(scoutWebsite(base, {fetchResource:async url => url.pathname === '/robots.txt'
    ? fixtures['/robots.txt'] : reply(Buffer.alloc(6*1024*1024+1))}), /6 MB HTML/);
  await assert.rejects(scoutWebsite(base, {fetchResource:async () => reply('', 'text/plain', 302,
    {location:'https://other.example/policy'})}), /outside the website/);
  console.log('PASS  document size limits and cross-site robots redirect restrictions remain enforced');

  const delegatedRequests = [];
  await assert.rejects(scoutWebsite(base + '/private', {fetchResource:async url => {
    delegatedRequests.push(url.href);
    if (url.href === base + '/robots.txt') return reply('', 'text/plain', 302, {location:'https://en.clubs.example/robots.txt'});
    if (url.href === 'https://en.clubs.example/robots.txt') return fixtures['/robots.txt'];
    throw new Error('Unexpected page fetch');
  }}), /disallows/);
  assert.deepEqual(delegatedRequests,[base+'/robots.txt','https://en.clubs.example/robots.txt']);
  console.log('PASS  delegated language-subdomain robots rules apply to the original website');
  const mediaRequests = [];
  const photoSite = await scoutWebsite('https://www.mlb.com/', {includeAbout:false, fetchResource:async (url, signal, limit, charge, userAgent) => {
    mediaRequests.push(url.href);
    if (url.pathname === '/robots.txt') return fixtures['/robots.txt'];
    if (url.pathname === '/') {
      const phone = userAgent.includes('Mobile');
      const image = 'https://img.mlbstatic.com/' + (phone ? 'phone.svg' : 'desktop.svg');
      const extras = Array.from({length:42}, (_,i) => '<script defer src="/script-' + i + '.js"></script>').join('');
      return reply('<h1>Baseball news</h1>' + extras + '<img width="120" height="90" src="' + image + '"><script src="https://img.mlbstatic.com/widget.js"></script>');
    }
    if (url.pathname.endsWith('.svg')) return fixtures['/mark.svg'];
    return reply('', 'application/javascript');
  }});
  assert.equal(photoSite.pages.length, 2);
  assert(mediaRequests.includes('https://img.mlbstatic.com/robots.txt'));
  assert(mediaRequests.includes('https://img.mlbstatic.com/desktop.svg'));
  assert(mediaRequests.includes('https://img.mlbstatic.com/phone.svg'));
  assert(!mediaRequests.includes('https://img.mlbstatic.com/widget.js'));
  assert(!photoSite.warnings.some(w => w.includes('visible images did not load')));
  console.log('PASS  visible publisher photos decode at both widths on a resource-heavy homepage');

  const posterScan = await scoutWebsite(base, {includeAbout:false, fetchResource:async url =>
    url.pathname === '/robots.txt' ? fixtures['/robots.txt'] : reply(
      '<h1>Video story</h1><video width="300" height="180" poster="https://other.example/hero.jpg"></video>')});
  assert.equal(posterScan.warnings.filter(w => w.includes('the video poster did not load')).length, 2);
  console.log('PASS  a missing visible video poster is reported for each affected viewport');

  const publishedPoster = 'https://a2-us.storyblok.com/f/1023936/1920x1080/194d4d402c/digital-brain-cover.jpg/m/1500x0/filters:quality(60)';
  const stanfordFixture = (poster, seen) => async url => {
    seen.push(url.href);
    if (url.pathname === '/robots.txt') return fixtures['/robots.txt'];
    if (url.hostname === 'stanford.edu') return reply('', 'text/plain', 301, {location:'https://www.stanford.edu/'});
    if (url.href !== 'https://www.stanford.edu/') throw Error('Unexpected request');
    return reply('<main><h1>Fresh page heading</h1><video width="300" height="180" poster="' + poster + '"></video></main>');
  };
  const stanfordRequests = [];
  const fresh = await scoutWebsite('https://stanford.edu', {includeAbout:false,fetchResource:stanfordFixture(publishedPoster, stanfordRequests)});
  assert.deepEqual(fresh.pages.map(p=>p.device), ['Desktop','Mobile']);
  assert(!fresh.warnings.some(w=>w.includes('video poster')));
  for (const p of fresh.pages) {
    assert.equal(p.captureSource.kind, 'matched-publisher-poster');
    assert.equal(p.captureSource.poster, publishedPoster);
    assert.equal(p.reference.fonts.find(f=>f.role==='Heading').evidence.sampleText, 'Fresh page heading');
  }
  assert(!stanfordRequests.some(u=>u.includes('storyblok')));
  const changed = await scoutWebsite('https://www.stanford.edu/', {includeAbout:false,
    fetchResource:stanfordFixture(publishedPoster.replace('digital-brain-cover','new-story'), [])});
  assert(changed.pages.every(p=>!p.captureSource));
  assert.equal(changed.warnings.filter(w=>w.includes('the video poster did not load')).length,2);
  console.log('PASS  fresh Stanford views use the exact publisher still and never substitute it for a different story');

  const assetsSeen = [];
  const hosted = await scoutWebsite(base, {includeAbout:false, fetchResource:async url => {
    assetsSeen.push(url.href);
    if (url.pathname === '/robots.txt') return fixtures['/robots.txt'];
    if (url.href === base + '/') return reply('<link rel="stylesheet" href="https://cdn.jsdelivr.net/theme.css"><script src="https://cdn.jsdelivr.net/widget.js"></script><link rel="stylesheet" href="https://static.clubs.example/brand.css"><link rel="stylesheet" href="https://static.clubs.example/private/test.css"><header style="background:#235"><a class="logo" href="/">Club</a></header><div id="app"></div><script src="https://static.clubs.example/app.js"></script>');
    if (url.href === 'https://cdn.jsdelivr.net/theme.css') return reply('button {background: #ea5712}', 'text/css');
    if (url.href === 'https://static.clubs.example/brand.css') return reply('h1 { color: #137647 } .logo { display:block; width:60px; height:18px; background-image:url(/mark.svg) }', 'text/css');
    if (url.href === 'https://static.clubs.example/mark.svg') return fixtures['/mark.svg'];
    if (url.href === 'https://static.clubs.example/app.js') return reply('setTimeout(() => { document.querySelector("#app").innerHTML = "<h1>Site identity</h1><button>Register for meetings</button>"; }, 800);', 'application/javascript');
    return reply('', 'text/plain',404);
  }});
  assert(assetsSeen.includes('https://cdn.jsdelivr.net/robots.txt'));
  assert(!assetsSeen.includes('https://cdn.jsdelivr.net/widget.js'));
  assert(hosted.pages.every(p => p.reference.colors.some(c => c.hex === '#EA5712' && c.uses.includes('Button background'))));
  assert(!assetsSeen.includes('https://static.clubs.example/private/test.css'));
  assert(assetsSeen.includes('https://static.clubs.example/robots.txt'));
  assert(hosted.pages.every(p => p.reference.colors.some(c => c.hex === '#137647') &&
    p.reference.controls.some(c => c.text === 'Register for meetings')));
  assert(hosted.pages.every(p => p.reference.logos.some(l => l.asset === 'https://static.clubs.example/mark.svg' && l.image === 'data:image/svg+xml;base64,' + fixtures['/mark.svg'].body.toString('base64') && l.backdrop === 'rgb(34, 51, 85)')));
  assert(hosted.warnings.some(w => w.includes('a stylesheet could not load')));
  console.log('PASS  delayed script content and first-party asset CSS appear in both captures while disallowed styles stay blocked');
  const before = seen.length;
  const result = await scoutWebsite(base, { fetchResource });
  assert.deepEqual(seen.slice(before, before + 3), ['/robots.txt', '/', '/']);
  console.log('PASS  each viewport reserves its device-specific page before desktop loads heavy assets');
  assert.equal(result.pages.length, 3);
  assert.equal(result.pages[0].device, 'Desktop');
  assert.equal(result.pages[1].device, 'Mobile');
  assert.equal(result.pages[1].viewport.width, 390);
  assert.equal(seen.filter(path => path === '/style.css').length, 1);
  assert.ok(result.pages[1].reference.colors.some(({ hex }) => hex === '#182048'));
  assert.ok(result.pages[1].reference.fonts.some(({ rendered }) => rendered.includes('Georgia')));
  console.log('PASS  mobile reuses permitted desktop styles without spending its scan budget twice');
  assert.ok(result.pages[1].reference.layout.some(({ id, box }) => id.startsWith('home-mobile-layout-') && box[2] > 0));
  assert.ok(result.pages[0].reference.colors.every(color => color.evidence.every(({ id, box }) => id.includes('desktop-color') && box.length === 4)));
  assert.ok(result.pages[1].reference.fonts.every(font => font.evidence.id.includes('mobile-font')));
  console.log('PASS  both viewports produce stable, positioned color, type and layout evidence');
  assert.ok(result.pages.every((page) => page.screenshot?.startsWith('data:image/jpeg;base64,')));
  assert.ok(result.findings.some(({kind, observation}) => kind === 'Color' && observation.includes('24, 32, 72')));
  assert.ok(result.findings.some(({kind, observation}) => kind === 'Font' && observation.includes('Georgia')));
  assert.ok(result.findings.some(({kind, asset}) => kind === 'Logo candidate' && asset === base + '/mark.svg'));
  assert.ok(result.findings.some(({kind, source, observation}) => kind === 'About text' && source === base + '/about' && observation.includes('We make things together')));
  assert.ok(result.findings.some(({kind, observation}) => kind === 'Recurring graphic' && observation.includes('appears 2 times')));
  assert.ok(!seen.includes('/extra') && !seen.includes('/private/asset.svg'));
  const reference = result.pages[0].reference;
  assert.equal(reference.title, 'Studio Club');
  assert.ok(result.pages[0].preview?.startsWith('data:image/jpeg;base64,'));
  assert.ok(reference.colors.some(({hex, uses}) => hex === '#182048' && uses.includes('Heading text')));
  assert.ok(reference.fonts.some(({rendered, specimen}) => rendered.includes('Georgia') && specimen?.startsWith('data:image/png;base64,')));
  assert.ok(reference.controls.some(c => c.kind === 'Button' && c.text === 'Join' && c.box[2] > 0 && c.style.fontSize > 0));
  assert.ok(reference.controls.every(c => !JSON.stringify(c).includes('private-field-value')));
  console.log('PASS  Figma component samples have measured styles and exclude form values');
  const logo = reference.logos.find(({asset}) => asset === base + '/mark.svg');
  assert.equal(logo.image, 'data:image/svg+xml;base64,' + fixtures['/mark.svg'].body.toString('base64'));
  console.log('PASS  reference sheet includes measured swatches, rendered type and the original logo bytes');
  console.log('PASS  website scout reports cited styles, graphics, About text, and full-page screenshots from the fixture');
} catch (error) {
  console.error(error.message);
  console.log('FAIL  website scout fixture checks');
  process.exitCode = 1;
}
