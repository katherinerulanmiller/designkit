import { readFile } from 'node:fs/promises';
import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import robotsParser from 'robots-parser';
import { chromium, devices } from 'playwright';

const AGENT = 'ClubkitBrandScout';
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_IMAGE = 5 * 1024 * 1024;
const MAX_FONT = 4 * 1024 * 1024;
const MAX_DOCUMENT = 6 * 1024 * 1024;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const MAX_REQUESTS = 40;
// Give responsive images their own bounded request budget at each screen width.
const MAX_IMAGES_PER_VIEW = 28;
const MAX_TOTAL = 24 * 1024 * 1024;
// Shared CSS, fonts and images may load from these hosts under the same robots and byte limits.
export const STATIC_ASSET_HOSTS = ['cdn.jsdelivr.net', 'cdnjs.cloudflare.com'];
// Only the named publisher can load its media hosts, and only as passive assets.
const publisherMedia = new Map([
  ['mlb.com', ['img.mlbstatic.com', 'midfield.mlbstatic.com', 'www.mlbstatic.com', 'builds.mlbstatic.com', 'brand-colors.mlbstatic.com']],
  ['smittenkitchen.com', ['i0.wp.com']],
]);
export function publisherMediaHosts(hostname) {
  return publisherMedia.get(hostname.replace(/^www\./, '')) || [];
}
// A recorded publisher image can be reused only if the current Stanford homepage requests this exact version.
const STANFORD_POSTER = 'https://a2-us.storyblok.com/f/1023936/1920x1080/194d4d402c/digital-brain-cover.jpg/m/1500x0/filters:quality(60)';
export function isStanfordHomepage(url) {
  return /^(?:www\.)?stanford\.edu$/.test(url.hostname) && url.pathname === '/';
}
const RESOURCE_TYPES = new Set(['document', 'stylesheet', 'image', 'font', 'script']);

// Try the document's higher heading levels first, including ARIA equivalents.
const headingLevels = [1, 2, 3, 4, 5, 6].map(level =>
  `h${level},[role="heading" i][aria-level="${level}"]`);
headingLevels[1] += ',[role="heading" i]:not([aria-level])';
headingLevels.push('[role="heading" i]');
const allHeadings = headingLevels.join(',');

const profiles = {
  Desktop: { userAgent: devices['Desktop Chrome'].userAgent + ' ' + AGENT, viewport: {width: 1100, height: 750} },
  Mobile: { userAgent: devices['Pixel 7'].userAgent + ' ' + AGENT, viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true },
};

export function scoutUrl(value) {
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      url.port || isIP(url.hostname.replace(/^\[|\]$/g, '')) ||
      !url.hostname.includes('.') || url.hostname.endsWith('.')) {
    throw new Error('Enter a public website URL using HTTP or HTTPS.');
  }
  if (/(^|\.)(spotify\.com|spotify\.link|spoti\.fi)$/i.test(url.hostname)) {
    const error = new Error('Spotify restricts automated scans. Add a screenshot of the player to sample its colors.');
    error.code = 'SPOTIFY_SCREENSHOTS';
    throw error;
  }
  if (/(^|\.)instagram\.com$/i.test(url.hostname)) {
    throw new Error('Use screenshots for Instagram links.');
  }
  if (/^(?:www\.)?apple\.com$/i.test(url.hostname)) {
    throw new Error('Apple’s website terms restrict automated extraction. Add your own desktop and mobile screenshots below.');
  }
  url.hash = '';
  return url;
}

export function publicAddress(address) {
  const ip = ipaddr.process(address);
  return ip.range() === 'unicast' &&
    (ip.kind() === 'ipv4' || ip.match(ipaddr.parse('2000::'), 3));
}

// Validate all answers and connect to one of those exact addresses. The original
// hostname is retained for the HTTP Host header and HTTPS certificate check.
async function download(url, signal, limit, charge, userAgent = AGENT) {
  const timer = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
  const addresses = await lookup(url.hostname, { all: true });
  if (!addresses.length || !addresses.every(({ address }) => publicAddress(address))) {
    throw new Error('The website resolves to a private or reserved network.');
  }

  const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const pinnedLookup = (_hostname, options, callback) => {
      const { address, family } = addresses[0];
      if (options.all) callback(null, [{ address, family }]);
      else callback(null, address, family);
    };
    const req = request(url, {
      agent: false, lookup: pinnedLookup, signal: timer,
      headers: { 'User-Agent': userAgent, 'Accept-Language': 'en-US,en;q=0.9', 'Accept-Encoding': 'identity' },
    }, (res) => {
      if (Number(res.headers['content-length']) > limit) {
        res.destroy();
        return reject(sizeError(limit));
      }
      const chunks = [];
      let size = 0;
      res.on('error', reject);
      res.on('data', (chunk) => {
        size += chunk.length;
        try {
          charge(chunk.length);
          if (size > limit) throw sizeError(limit);
          chunks.push(chunk);
        } catch (error) { req.destroy(error); }
      });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

// Measure only regions visible in the top-aligned comparison screenshot.
function readComparisonRegions({device, viewport, headingSelector}) {
  const groups = [
    ['Navigation', 'nav,[role=navigation],aside', 4],
    ['Heading', headingSelector, 6],
    ['Button', 'button,[role=button],input[type=submit]', 5],
    ['Graphic', 'img,svg', 5],
    ['Group', 'header,ul,ol,[role=list],main section,main article,[class*=grid]', 8],
    ['Search', 'input[type=search],[role=search]', 3],
    ['Text', 'p', 4],
    ['Link', 'a[href]', 8],
  ];
  const landmarks = Array.from(document.querySelectorAll('header,nav,main,aside,section,article,footer,[role=banner],[role=navigation],[role=main],[role=contentinfo]'));
  const regions = [], seen = new Set();
  for (const [label, selector, limit] of groups) {
    let count = 0;
    for (const node of Array.from(document.querySelectorAll(selector)).slice(0, 100)) {
      if (!node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      let rect = node.getBoundingClientRect();
      if (label === 'Heading') {
        const text = document.createRange();
        text.selectNodeContents(node);
        if (text.getBoundingClientRect().width) rect = text.getBoundingClientRect();
      }
      const x = Math.max(0, Math.floor(rect.left)), y = Math.max(0, Math.floor(rect.top));
      const w = Math.min(innerWidth, Math.ceil(rect.right)) - x, h = Math.min(innerHeight, Math.ceil(rect.bottom)) - y;
      if (w < 8 || h < 8 || w * h > innerWidth * innerHeight * .91) continue;
      // Skip boxes whose visible center is covered by another element.
      const top = document.elementFromPoint(x + w / 2, y + h / 2);
      if (!top || (!node.contains(top) && !top.contains(node))) continue;
      // A phone can scale down an older page without a viewport meta tag. Review boxes
      // are displayed on the JPEG, whose pixels can differ from the page's CSS coordinates.
      const scale = window.visualViewport?.scale || 1;
      const left = Math.max(0, Math.floor(x * scale)), topPx = Math.max(0, Math.floor(y * scale));
      const right = Math.min(viewport.width, Math.ceil((x + w) * scale));
      const bottom = Math.min(viewport.height, Math.ceil((y + h) * scale));
      if (right <= left || bottom <= topPx) continue;
      const box = [left, topPx, right - left, bottom - topPx], signature = box.join(',');
      if (seen.has(signature)) continue;
      seen.add(signature);
      // DOM order includes hidden landmarks, so a responsive visibility change cannot renumber them.
      const owner = node.closest('header,nav,main,aside,section,article,footer,[role=banner],[role=navigation],[role=main],[role=contentinfo]');
      const section = owner ? owner.tagName.toLowerCase() + '-' + landmarks.indexOf(owner) : 'page';
      const clipped = rect.top < -1 || rect.left < -1 || rect.right > innerWidth + 1 || rect.bottom > innerHeight + 1;
      regions.push({ id: device[0] + (regions.length + 1), label, box, section, clipped });
      if (++count === limit) break;
    }
  }
  return regions;
}

// A webfont can expose a private or corrupt family name through the browser.
export function readableFontNames(fonts) {
  // An internal PostScript identifier can also be obfuscated. When there is no
  // readable family, leave the font unverified and show the site's declared stack.
  const names = fonts.filter(({glyphCount, familyName}) => glyphCount > 0 &&
    typeof familyName === 'string' && /[\p{L}\p{N}]/u.test(familyName) && !/[\p{Cc}\p{Cf}\uFFFD]/u.test(familyName));
  return [...new Set(names.map(font => font.familyName))];
}

function readPage({deliveredStyles, headingLevels}) {
  const headingSelector = headingLevels.join(',');
  const trim = (value, length = 200) => (value || '').trim().replace(/\s+/g, ' ').slice(0, length);
  const shown = node => {
    if (!node?.checkVisibility({checkOpacity: true, checkVisibilityCSS: true})) return false;
    const r = node.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && r.right > 0 && r.left < innerWidth;
  };
  const box = (node) => {
    const {x,y,width,height} = node.getBoundingClientRect();
    return [x + window.scrollX, y + window.scrollY, width, height].map(Math.round);
  };
  // Computed styles can use OKLCH, Display P3 and other CSS color spaces. Let
  // Chromium convert opaque paints into the same 8-bit sRGB space as the sheet.
  const context = new OffscreenCanvas(1, 1).getContext('2d', {willReadFrequently: true});
  const resolvedColors = new Map();
  function srgb(value) {
    if (!value || /^rgba?\(/.test(value) || !CSS.supports('color', value)) return value;
    if (!resolvedColors.has(value)) {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = value;
      context.fillRect(0, 0, 1, 1);
      const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
      resolvedColors.set(value, alpha === 255 ? 'rgb(' + [red, green, blue].join(', ') + ')' : value);
    }
    return resolvedColors.get(value);
  }
  // A heading or paragraph can be a wrapper. Take the style and rectangle
  // from the same visible text run, including on headings with mixed styles.
  function textSample(element) {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const runs = [];
    for (let i = 0, text; i < 256 && (text = walker.nextNode()); i++) {
      const value = text.textContent.trim();
      const parent = text.parentElement;
      if (!value || !parent || parent.closest('svg,script,style,select,textarea') || !shown(parent)) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      const r = range.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth) continue;
      runs.push({node:parent, value, rect:r});
    }
    if (!runs.length) return null;
    const longest = runs.reduce((a,b) => a.value.length >= b.value.length ? a : b);
    // A line break can split one styled phrase into several direct text nodes.
    const sameElement = runs.every(run => run.node === longest.node);
    const selected = sameElement ? runs : [longest];
    const x = Math.min(...selected.map(run => run.rect.left));
    const y = Math.min(...selected.map(run => run.rect.top));
    const width = Math.max(...selected.map(run => run.rect.right)) - x;
    const height = Math.max(...selected.map(run => run.rect.bottom)) - y;
    const text = sameElement ? selected.map(run => run.value).join(' ') : longest.value;
    return {node:longest.node, text:trim(text, 120),
      box:[x + scrollX, y + scrollY, width, height].map(Math.round)};
  }
  const main = document.querySelector('main,[role=main]') || document.body;
  const groups = [
    ['Page', 'body'], ['Heading', ...headingLevels], ['Body copy', 'p'], ['Button', 'button,[role=button]'],
    ['Link', 'a[href]'], ['Header', 'header,[role=banner]'],
  ];
  const styles = groups.flatMap(([label, ...selectors], index) => {
    // Prefer an element in the page's main content over a cookie or utility banner.
    function *samples() {
      const seen = new Set();
      for (const selector of selectors) {
        for (const scope of [main, document]) {
          for (const node of scope.querySelectorAll(selector)) {
            if (seen.has(node)) continue;
            seen.add(node);
            if (shown(node) && node.getBoundingClientRect().bottom > 0) yield node;
          }
        }
      }
    }
    let node, firstProse;
    for (const candidate of samples()) {
      if (label === 'Heading') {
        const identity = candidate.querySelector('[class*="logo" i],[class*="wordmark" i]');
        if (!candidate.innerText?.trim() || identity?.textContent.trim() === candidate.textContent.trim()) continue;
      }
      node ??= candidate;
      if (label !== 'Heading' && label !== 'Body copy') break;
      if (label === 'Body copy') {
        if (candidate.innerText.trim().length < 24 || parseFloat(getComputedStyle(candidate).fontSize) > 32) continue;
        // A display title written as a <p> can be the only paragraph above the fold.
        // Prefer the first actual prose sample below it if none is visible.
        firstProse ??= candidate;
        node = firstProse;
      }
      const r = candidate.getBoundingClientRect();
      if (r.bottom > 0 && r.top < innerHeight) {
        node = candidate;
        break;
      }
    }
    if (!node) return [];
    const sample = ['Heading','Body copy','Button','Link'].includes(label) ? textSample(node) : null;
    const fontNode = sample?.node || node;
    const css = getComputedStyle(node);
    const type = getComputedStyle(fontNode);
    const fontAttribute = `data-clubkit-scout-font-${index}`;
    const selectorForFont = `[${fontAttribute}='clubkit']`;
    fontNode.setAttribute(fontAttribute, 'clubkit');
    return [{ label, color: srgb(type.color), background: srgb(css.backgroundColor), font: type.fontFamily.slice(0, 8192), declaredComplete:type.fontFamily.length <= 8192, size: type.fontSize, weight: type.fontWeight, box: box(node),
      fontBox: sample?.box || box(node), sampleText: sample?.text, selectorForFont }];
  });
  // Summarize real controls by appearance. Never read input values or placeholders.
  const controls = [];
  const signatures = new Set();
  const kinds = [['Button', 'button,[role=button]'], ['Link', 'a[href]'], ['Field', 'input:not([type=hidden]),select,textarea']];
  for (const [kind, selector] of kinds) {
    let count = 0;
    for (const node of [...document.querySelectorAll(selector)].slice(0, 45)) {
      if (!shown(node)) continue;
      const bounds = box(node);
      if (bounds[2] < 2 || bounds[3] < 2 || bounds[0] + bounds[2] <= 0 || bounds[0] >= innerWidth) continue;
      const css = getComputedStyle(node);
      const style = { color: srgb(css.color), background: srgb(css.backgroundColor), border: srgb(css.borderTopColor),
        stroke: parseFloat(css.borderTopWidth) || 0, radius: parseFloat(css.borderTopLeftRadius) || 0,
        font: trim(css.fontFamily), fontSize: parseFloat(css.fontSize), weight: css.fontWeight };
      const signature = kind + JSON.stringify(style);
      if (signatures.has(signature)) continue;
      signatures.add(signature);
      controls.push({ kind, text: kind === 'Field' ? '' : trim(node.innerText, 72),
        label: kind, box: bounds, style, value: bounds[2] + ' × ' + bounds[3] + ' px' });
      if (++count >= 2) break;
    }
  }
  const siteNames = [document.title, document.title.split(/\s+[·|–—]\s+/)[0], location.hostname.replace(/^www\./, '').split('.')[0]]
    .map(value => value.trim().toLowerCase()).filter(Boolean);
  const labelFor = node => trim(node.getAttribute('alt') || node.getAttribute('aria-label') ||
    node.querySelector('title')?.textContent || node.closest('a')?.getAttribute('aria-label'));
  function backgroundAsset(node) {
    for (const pseudo of [null, '::before', '::after']) {
      const style = getComputedStyle(node, pseudo);
      if (pseudo && (style.content === 'none' || style.content === 'normal' || style.display === 'none')) continue;
      for (const paint of [style.maskImage, style.backgroundImage]) {
        const match = /^url\("([^"]+)"\)$/.exec(paint);
        if (match) return match[1];
      }
    }
    return null;
  }
  const marks = [...document.querySelectorAll('img,svg,[class*="logo" i],[id*="logo" i],[class*="wordmark" i]')].filter(shown).filter(node => {
    if (!node.matches('img,svg') && !backgroundAsset(node)) return false;
    const label = labelFor(node).toLowerCase();
    const tags = [node.id, node.getAttribute('class') || ''].join(' ');
    return /logo|wordmark|\bmark\b/i.test(tags) || /logo|wordmark|\bmark$/i.test(label) || siteNames.includes(label);
  }).slice(0, 6);
  // Linked SVGs and raster logos have no CSS paths in the host document. Sample only
  // repeated, opaque, flat-colored pixels from the actual decoded logo image.
  function imagePaint(node) {
    if (!(node instanceof HTMLImageElement) || !node.naturalWidth) return [];
    const scale = Math.min(1, 128 / Math.max(node.naturalWidth, node.naturalHeight));
    const width = Math.max(1, Math.round(node.naturalWidth * scale));
    const height = Math.max(1, Math.round(node.naturalHeight * scale));
    const ctx = new OffscreenCanvas(width, height).getContext('2d', {willReadFrequently:true});
    try {
      ctx.drawImage(node, 0, 0, width, height);
      const data = ctx.getImageData(0, 0, width, height).data;
      const pixels = new Uint32Array(data.buffer);
      const counts = new Map();
      for (let y = 1; y < height; y++) {
        for (let x = 1; x < width; x++) {
          const i = y * width + x;
          if (data[i * 4 + 3] !== 255 || pixels[i] !== pixels[i - 1] || pixels[i] !== pixels[i - width]) continue;
          const rgb = 'rgb(' + [data[i*4], data[i*4+1], data[i*4+2]].join(', ') + ')';
          counts.set(rgb, (counts.get(rgb) || 0) + 1);
        }
      }
      return [...counts].filter(([,count]) => count >= Math.max(3, width * height * .015))
        .sort((a, b) => b[1] - a[1]).slice(0, 5).map(([rgb]) => [rgb, 'Logo image', box(node)]);
    } catch { return []; } // Cross-origin images can display while disallowing pixel reads.
  }
  const logos = [
    ...marks.map((node, index) => {
      const marker = 'data-clubkit-scout-logo-' + index;
      node.setAttribute(marker, 'clubkit');
      let backdrop = null;
      for (let parent = node; parent && !backdrop; parent = parent.parentElement) {
        const color = srgb(getComputedStyle(parent).backgroundColor);
        if (/^rgb\(\d+, \d+, \d+\)$/.test(color)) backdrop = color;
      }
      return {label: labelFor(node) || trim(node.textContent, 60) || 'Page logo candidate',
        asset: node.currentSrc || node.src || backgroundAsset(node), backdrop,
        selector: '[' + marker + '="clubkit"]'};
    }),
    ...[...document.querySelectorAll('link[rel~=icon],link[rel=apple-touch-icon],meta[property="og:image"]')]
      .slice(0, 5).map((node) => ({ label: node.rel || 'Social preview image', asset: node.href || node.content })),
  ];
  const links = [...document.querySelectorAll('a[href]')];
  const about = links.find((node) => /\babout\b/i.test(node.textContent) && shown(node));
  const aboutSection = document.querySelector('section[id*="about" i],article[id*="about" i],section[aria-label*="about" i]');
  const graphics = new Map();
  for (const node of [...main.querySelectorAll('img,svg')].slice(0, 60).filter(shown)) {
    const label = trim(node.getAttribute('alt') || node.getAttribute('aria-label'));
    const asset = node.currentSrc || node.src || node.querySelector('use')?.getAttribute('href');
    if (!asset || !label) continue;
    const entry = graphics.get(asset) || { label, count: 0 };
    entry.count += 1;
    graphics.set(asset, entry);
  }
  const paint = [...document.querySelectorAll('main,section,p,a,button,nav,header,footer,svg path,' + headingSelector)]
    .slice(0, 180).filter(shown).flatMap((node) => {
      const css = getComputedStyle(node);
      const tag = node.tagName.toLowerCase();
      if (tag === 'path') return [[srgb(css.fill), 'SVG fill', box(node)]];
      const label = node.matches(headingSelector) ? 'Heading' : ({a:'Link', p:'Paragraph', nav:'Navigation'})[tag] || tag;
      return [[srgb(css.color), label + ' text', box(node)], [srgb(css.backgroundColor), label + ' background', box(node)]];
    });
  const requestedStyles = [...document.querySelectorAll('link[rel~="stylesheet" i][href]')].filter(link =>
    !link.disabled && !link.relList.contains('alternate') && (!link.media || matchMedia(link.media).matches));
  const stylesMissing = requestedStyles.some(link => !link.sheet || !deliveredStyles.includes(link.href));
  const hasStyles = [...document.styleSheets, ...document.adoptedStyleSheets].some(sheet => {
    if (sheet.disabled || (sheet.href && !deliveredStyles.includes(sheet.href)) ||
        (sheet.media.mediaText && !matchMedia(sheet.media.mediaText).matches)) return false;
    try { return sheet.cssRules.length > 0; } catch { return true; } // A loaded cross-origin sheet can hide its rules.
  }) || Boolean(document.querySelector('[style]:not([style=""])'));
  return {
    stylesMissing, hasStyles,
    viewportScale: window.visualViewport?.scale || 1,
    viewportOrigin: [window.visualViewport?.pageLeft ?? scrollX, window.visualViewport?.pageTop ?? scrollY],
    visibleCanvas: [...document.querySelectorAll('canvas')].some(node => {
      const r = node.getBoundingClientRect();
      return shown(node) && r.top < innerHeight && r.bottom > 0 && r.width >= 32 && r.height >= 32;
    }),
    visiblePosters: [...document.querySelectorAll('video[poster]')].filter(node => {
      const r = node.getBoundingClientRect();
      return node.readyState < 2 && shown(node) && r.top < innerHeight && r.bottom > 0;
    }).map(node => node.poster.split('#')[0]),
    missingImages: [...document.images].filter(node => {
      const r = node.getBoundingClientRect();
      return shown(node) && r.top < innerHeight && r.bottom > 0 && r.width >= 24 && r.height >= 24 && !node.naturalWidth;
    }).length,
    styles, paint, logos, controls,
    markPaint: marks.flatMap(node => [...imagePaint(node), ...[...node.querySelectorAll('path,circle,rect,polygon')].slice(0,60)
      .filter(shown).map(shape => [srgb(getComputedStyle(shape).fill), 'Logo fill', box(shape)])]),
    about: about?.href,
    width: document.documentElement.scrollWidth,
    layout: [...document.querySelectorAll('header,nav,main,main section,main article,main div,aside,footer,[role=banner]')]
      .slice(0, 160).filter(shown).flatMap((node) => {
        const css = getComputedStyle(node);
        const tag = node.tagName.toLowerCase();
        if (tag === 'div' && !/grid|flex/.test(css.display) && node.getAttribute('role') !== 'banner') return [];
        const qualifier = trim(node.id || node.classList[0], 30);
        return [{ name: qualifier ? `${tag} · ${qualifier}` : tag, display: css.display,
          flow: css.display.includes('grid') ? css.gridTemplateColumns :
            css.display.includes('flex') ? css.flexDirection : '', box: box(node) }];
      }).slice(0, 12),
    title: trim(document.title),
    description: trim(document.querySelector('meta[name="description"]')?.content),
    aboutText: shown(aboutSection) ? trim(aboutSection.innerText, 600) : '',
    text: trim(main.innerText, 600),
    graphics: [...graphics.values()].filter(({ count }) => count > 1).slice(0, 4),
    height: document.documentElement.scrollHeight,
  };
}

async function hasVisiblePixels(jpeg) {
  const bytes = Uint8Array.from(atob(jpeg), c => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], {type:'image/jpeg'}));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const {data} = ctx.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 4; i < data.length; i += 4) {
    if (data[i] !== data[0] || data[i+1] !== data[1] || data[i+2] !== data[2]) return true;
  }
  return false;
}

function sizeError(limit) {
  if (limit === MAX_IMAGE) return new Error('An image exceeds the 5 MB limit.');
  if (limit === MAX_FONT) return new Error('A font exceeds the 4 MB limit.');
  return new Error(limit === MAX_DOCUMENT
    ? 'This page exceeds the 6 MB HTML limit. Try a lighter page on the same site.'
    : 'A site resource exceeds the 2 MB limit.');
}

// Browser requests are fulfilled from our bounded downloader. A local dead-end
// proxy prevents incidental Chromium traffic from bypassing the route handler.
export async function scoutWebsite(value, { fetchResource = download, includeAbout = true, launchBrowser = options => chromium.launch(options), allowPageScripts = true } = {}) {
  const home = scoutUrl(value);
  const assetRoot = home.hostname.replace(/^www\./, '');
  const assetOrigins = ['static', 'assets', 'cdn', 'media', 'images', 'fonts'].map(prefix => 'https://' + prefix + '.' + assetRoot);
  const staticOrigins = STATIC_ASSET_HOSTS.map(host => 'https://' + host);
  const publisherOrigins = publisherMediaHosts(home.hostname).map(host => 'https://' + host);
  const fontOrigins = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'];
  const signal = AbortSignal.timeout(25_000);
  let requests = 0;
  let bytes = 0;
  const robots = new Map();

  const imageRequests = new Map();
  async function pull(url, limit = MAX_BYTES, userAgent = AGENT, imageProfile = null) {
    signal.throwIfAborted();
    if (imageProfile) {
      const count = (imageRequests.get(imageProfile) || 0) + 1;
      if (count > MAX_IMAGES_PER_VIEW) throw new Error('Website image request limit reached.');
      imageRequests.set(imageProfile, count);
    } else if (++requests > MAX_REQUESTS) {
      throw new Error('Website download limit reached.');
    }
    if (bytes >= MAX_TOTAL) throw new Error('Website download limit reached.');
    let charged = 0;
    const charge = n => {
      bytes += n;
      charged += n;
      if (bytes > MAX_TOTAL) throw new Error('Website download limit reached.');
    };
    const response = await fetchResource(url, signal, limit, charge, userAgent);
    if (!charged) charge(response.body.length);
    if (response.body.length > limit) throw sizeError(limit);
    return response;
  }

  function sameSite(url, from = home) {
    const root = home.hostname.replace(/^www\./, '');
    if (![root, 'www.' + root].includes(url.hostname) || (from.protocol === 'https:' && url.protocol !== 'https:')) {
      throw new Error('This address redirects outside the website. Paste the final address from your browser.');
    }
    return url;
  }

  async function readRobots(origin, imageProfile) {
    const original = new URL('/robots.txt', origin);
    let current = original;
    for (let i = 0; i <= 5; i++) {
      const { status, headers, body } = await pull(current, MAX_BYTES, AGENT, imageProfile);
      if (REDIRECTS.has(status) && headers.location) {
        const next = scoutUrl(new URL(headers.location, current));
        // Some sites serve the root domain’s rules from a language subdomain.
        // Only the public HTTPS policy may cross to that host. The rules still govern the original origin.
        const delegatedPolicy = next.protocol === 'https:' && next.pathname === '/robots.txt' && !next.search &&
          next.hostname.endsWith('.' + home.hostname.replace(/^www\./, ''));
        current = delegatedPolicy ? next : sameSite(next, current);
        continue;
      }
      if (status === 404 || status === 410) return robotsParser(original.href, '');
      if (status < 200 || status >= 300) throw new Error('The site’s robots.txt could not be verified.');
      return robotsParser(original.href, body.toString('utf8'));
    }
    throw new Error('The site redirected its robots.txt too many times.');
  }

  async function allowed(url, imageProfile) {
    if (!robots.has(url.origin)) robots.set(url.origin, readRobots(url.origin, imageProfile));
    const rules = await robots.get(url.origin);
    if (!rules.isAllowed(url.href, AGENT)) throw new Error('The site’s robots.txt disallows this URL.');
  }

  async function load(url, limit = MAX_BYTES, userAgent = AGENT, followRedirect = sameSite) {
    const imageProfile = limit === MAX_IMAGE ? userAgent : null;
    for (let redirects = 0; redirects < 4; redirects++) {
      await allowed(url, imageProfile);
      const response = await pull(url, limit, userAgent, imageProfile);
      if (!REDIRECTS.has(response.status)) return { ...response, url };
      if (!response.headers.location) break;
      url = followRedirect(scoutUrl(new URL(response.headers.location, url)), url);
    }
    throw new Error('The website returned too many redirects.');
  }

  // Playwright disables its own cache while routing. Reuse permitted assets so
  // the mobile capture can render the CSS and fonts already fetched for desktop.
  const assets = new Map();
  async function loadAsset(url, userAgent, limit = MAX_BYTES) {
    const prior = assets.get(url.href);
    if (prior) {
      if (prior.userAgent === userAgent) return prior.response;
      const response = await prior.response.catch(() => null);
      if (response && !/user-agent|\*/i.test(response.headers.vary || '')) return response;
    }
    const response = load(url, limit, userAgent, (next, from) => {
      if (next.origin === from.origin) return next;
      return sameSite(next, from);
    });
    assets.set(url.href, {userAgent, response});
    return response;
  }

  const first = await load(home, MAX_DOCUMENT, profiles.Desktop.userAgent);
  function requireHtml(response) {
    if (response.status < 200 || response.status >= 300 ||
        !/^text\/html\b/i.test(response.headers['content-type'] || '')) {
      throw new Error('The website did not return a readable HTML page.');
    }
  }
  requireHtml(first);

  const browser = await launchBrowser({
    chromiumSandbox: true,
    env: Object.fromEntries(['HOME', 'PATH', 'TMPDIR'].flatMap((key) =>
      process.env[key] ? [[key, process.env[key]]] : [])),
    timeout: 8000,
    proxy: { server: 'http://127.0.0.1:1', bypass: '<-loopback>' },
    args: ['--disable-background-networking'],
  });
  const findings = [];
  const pages = [];
  const unavailableViews = [];
  const warnings = allowPageScripts ? [] : ['The hosted scanner measures HTML and CSS. Content drawn by site scripts may be missing.'];
  // The browser can execute first-party presentation scripts, but all network traffic still
  // goes through the bounded downloader. Workers, sockets, forms and embedded frames are blocked.
  const watchdog = setTimeout(() => { browser.close().catch(() => {}); }, 45_000);
  const assetsPolicy = assetOrigins.join(' ');
  const paintPolicy = [...assetOrigins, ...staticOrigins, ...publisherOrigins].join(' ');
  const fontsPolicy = fontOrigins.join(' ');
  const scriptPolicy = scripts => scripts ? `script-src 'self' 'unsafe-inline' ${assetsPolicy} https://unpkg.com` : "script-src 'none'";
  const policy = (scripts, posterSource) => `default-src 'none'; base-uri 'self'; form-action 'none'; ${scriptPolicy(scripts)}; connect-src 'self' data:; style-src 'self' 'unsafe-inline' ${paintPolicy} ${fontsPolicy}; img-src 'self' data: ${paintPolicy} ${posterSource}; font-src 'self' data: ${paintPolicy} ${fontsPolicy}`;
  try {
    async function openViewport(document, device, scripts) {
      const profile = profiles[device];
      const posterSource = document.url.protocol === 'https:' && isStanfordHomepage(document.url) ? STANFORD_POSTER : '';
      const context = await browser.newContext({...profile, deviceScaleFactor: 1, locale: 'en-US',
        serviceWorkers: 'block', acceptDownloads: false});
      await context.routeWebSocket('**/*', socket => socket.close());
      const page = await context.newPage();
      const issues = {blockedExpression: false, blockedArtwork: false};
      page.on('pageerror', error => {
        if (error.name === 'EvalError' && error.message.includes('unsafe-eval')) issues.blockedExpression = true;
      });
      const failedImages = new Set();
      page.on('requestfailed', request => {
        if (request.resourceType() === 'image') failedImages.add(request.url().split('#')[0]);
      });
      page.on('requestfinished', request => {
        if (request.resourceType() === 'image') failedImages.delete(request.url().split('#')[0]);
      });
      const missingStyles = new Set();
      const deliveredStyles = new Set();
      await context.route('**/*', async route => {
        const req = route.request();
        try {
          const url = scoutUrl(req.url());
          const type = req.resourceType();
          if (type === 'image' && url.href === posterSource && req.method() === 'GET' && req.frame() === page.mainFrame()) {
            const body = await readFile(new URL('./stanford-digital-brain-poster.webp', import.meta.url));
            await route.fulfill({contentType:'image/webp', body});
            issues.servedPoster = posterSource;
            return;
          }
          if (!scripts && type === 'script') return await route.abort();
          // Public, versioned modules used by the page, including graphics libraries.
          const module = type === 'script' && url.origin === 'https://unpkg.com' &&
            /^\/(?:@[\w.-]+\/)?[\w.-]+@\d+\.\d+\.\d+\/[\w./-]+\.m?js$/.test(url.pathname) && !url.search;
          const designAsset = ['image', 'font', 'stylesheet', 'script'].includes(type) && assetOrigins.includes(url.origin);
          const webFont = ['font', 'stylesheet'].includes(type) && fontOrigins.includes(url.origin);
          const staticAsset = ['stylesheet', 'font', 'image'].includes(type) && staticOrigins.includes(url.origin);
          const publisherAsset = publisherOrigins.includes(url.origin) && (url.hostname === 'i0.wp.com'
            ? type === 'image' && url.pathname.startsWith('/' + assetRoot + '/')
            : ['image', 'font', 'stylesheet'].includes(type));
          if (!module && !designAsset && !webFont && !staticAsset && !publisherAsset) sameSite(url);
          if (['fetch','xhr'].includes(type) && /\.(?:wasm|riv)$/i.test(url.pathname)) issues.blockedArtwork = true;
          const modelAsset = ['fetch','xhr'].includes(type) && /\.(?:glb|gltf|bin)$/i.test(url.pathname);
          if (req.frame() !== page.mainFrame() || req.method() !== 'GET' || (!RESOURCE_TYPES.has(type) && !modelAsset)) return await route.abort();
          const response = type === 'document' ? (url.href === document.url.href ? document : null) :
            await loadAsset(url, profile.userAgent, type === 'font' ? MAX_FONT : type === 'image' ? MAX_IMAGE : MAX_BYTES);
          if (!response || response.status < 200 || response.status >= 300) {
            if (type === 'stylesheet') missingStyles.add(url.hostname);
            return await route.abort();
          }
          if (type === 'stylesheet' && response.body.length) deliveredStyles.add(url.href);
          const upstreamPolicy = response.headers['content-security-policy'];
          await route.fulfill({status: response.status, contentType: response.headers['content-type'] || 'application/octet-stream',
            headers: {'content-security-policy': [policy(scripts, posterSource), upstreamPolicy].filter(Boolean).join(', '),
              ...(response.headers['access-control-allow-origin'] ? {'access-control-allow-origin': response.headers['access-control-allow-origin']} : {})}, body: response.body});
        } catch {
          if (req.resourceType() === 'stylesheet') missingStyles.add(new URL(req.url()).hostname);
          await route.abort().catch(() => {});
        }
      });
      const cdp = await context.newCDPSession(page);
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');
      return {page, cdp, context, missingStyles, deliveredStyles, failedImages, issues};
    }

    async function renderedFonts(cdp, style, rootId) {
      try {
        const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: rootId, selector: style.selectorForFont });
        const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
        return readableFontNames(fonts);
      } catch { return []; }
    }

    async function captureElement(page, selector) {
      if (!selector) return null;
      const node = page.locator(selector);
      const bounds = await node.boundingBox({ timeout: 600 }).catch(() => null);
      if (!bounds || bounds.width < 2 || bounds.height < 2 || bounds.width > 1100 || bounds.height > 230) return null;
      const bytes = await node.screenshot({ type: 'png', timeout: 1200 }).catch(() => null);
      return bytes && bytes.length <= 256 * 1024 ? `data:image/png;base64,${bytes.toString('base64')}` : null;
    }

    async function captureFont(page, selector) {
      const added = await page.evaluate((source) => {
        const node = document.querySelector(source);
        if (!node) return false;
        const css = getComputedStyle(node);
        const specimen = document.createElement('div');
        specimen.setAttribute('data-clubkit-specimen', 'true');
        specimen.style.cssText = 'all:initial;position:fixed;top:12px;left:12px;z-index:2147483647;' +
          'display:grid;place-items:center;width:180px;height:80px;background:#f2f3f6;color:#161b26;font-size:48px;';
        specimen.style.fontFamily = css.fontFamily;
        specimen.style.fontWeight = css.fontWeight;
        specimen.style.fontStyle = css.fontStyle;
        specimen.textContent = 'Aa';
        document.body.append(specimen);
        return true;
      }, selector);
      if (!added) return null;
      try {
        return await captureElement(page, '[data-clubkit-specimen="true"]');
      } finally {
        await page.evaluate(() => document.querySelector('[data-clubkit-specimen="true"]')?.remove());
      }
    }

    const logoAssets = new Map();
    async function originalLogo(asset, userAgent) {
      if (!logoAssets.has(asset)) {
        logoAssets.set(asset, loadAsset(scoutUrl(asset), userAgent).then(({ status, headers, body }) => {
          const type = (headers['content-type'] || '').split(';')[0].trim().toLowerCase();
          if (status < 200 || status >= 300 || body.length > 256 * 1024 ||
              !/^image\/(png|jpeg|webp|gif|svg\+xml|x-icon|vnd\.microsoft\.icon)$/.test(type)) return null;
          return `data:${type};base64,${body.toString('base64')}`;
        }).catch(() => null));
      }
      return logoAssets.get(asset);
    }

    async function collect(response, label, device = 'Desktop', scripts = allowPageScripts) {
      const source = response.url.href;
      const {page, cdp, context, missingStyles, deliveredStyles, failedImages, issues} = await openViewport(response, device, scripts);
      const viewportSize = profiles[device].viewport;
      const prefix = `${label.toLowerCase()}-${device.toLowerCase()}`;
      await page.goto(source, { waitUntil: 'domcontentloaded', timeout: 10000 });
      await page.waitForLoadState('load', { timeout: 3500 }).catch(() => {
        warnings.push(label + ' · ' + device + ': some assets were still loading at capture.');
      });
      if (scripts) {
        // Give a client-rendered shell time to mount its visible content.
        await page.waitForFunction(headingSelector => {
          const root = document.querySelector('#app, #root, #__next, [data-reactroot]') || document.body;
          return root?.innerText.trim().length > 20 ||
            root?.querySelector(headingSelector + ',input,img,svg,canvas')?.getBoundingClientRect().height > 0;
        }, allHeadings, {timeout:2500}).catch(() => {});
      }
      await page.evaluate(() => {
        const visible = [...document.images].filter(img => {
          const r = img.getBoundingClientRect();
          return r.width && r.height && r.top < innerHeight && r.bottom > 0;
        });
        return Promise.race([Promise.allSettled([document.fonts.ready, ...visible.map(img => img.decode())]),
          new Promise(resolve => setTimeout(resolve, 2000))]);
      });
      await page.waitForLoadState('networkidle', {timeout: 1200}).catch(() => {});
      // If bindings failed, opening a menu the visitor never opened gives false evidence.
      // Render the site's original no-script state with identical CSS, fonts and device settings.
      if (scripts && issues.blockedExpression && response.body.includes('x-cloak') &&
          await page.locator('[x-show]').count()) {
        await context.close();
        warnings.push(label + ' · ' + device + ': showing the site’s HTML and CSS because its interactive controls could not start.');
        return collect(response, label, device, false);
      }
      await page.evaluate(() => window.scrollTo({top:0, left:0, behavior:'instant'}));
      const info = await page.evaluate(readPage, {deliveredStyles:[...deliveredStyles], headingLevels});
      const atOrigin = await page.evaluate(() => scrollX === 0 && scrollY === 0);
      const comparisonRegions = label === 'Home' && atOrigin ? await page.evaluate(readComparisonRegions, {device, viewport: viewportSize, headingSelector:allHeadings}) : [];
      const viewport = await page.screenshot({ type:'jpeg', quality:80, timeout:4000 }).catch(() => null);
      let reason;
      if ((info.stylesMissing || missingStyles.size) && !info.hasStyles) reason = 'the page styles did not load';
      else if (!viewport || viewport.length > MAX_BYTES) reason = 'the viewport image was unavailable';
      else if (!await page.evaluate(hasVisiblePixels, viewport.toString('base64'))) reason = 'the viewport was blank';
      if (reason) {
        unavailableViews.push({label, device, reason});
        await context.close();
        return null;
      }
      if (missingStyles.size) warnings.push(label + ' · ' + device + ': a stylesheet could not load from ' + [...missingStyles].join(', ') + '.');
      if (info.visibleCanvas && issues.blockedArtwork) warnings.push(label + ' · ' + device + ': animated artwork may be missing from this screenshot.');
      if (info.visiblePosters.some(url => failedImages.has(url))) {
        warnings.push(label + ' · ' + device + ': the video poster did not load.');
      }
      if (info.missingImages) warnings.push(label + ' · ' + device + ': some visible images did not load.');
      const fontsFound = [];
      const logosFound = [];
      const visitedLogos = new Set();
      const add = (kind, observation, asset) => device === 'Desktop' && findings.push({ kind, observation, source, ...(asset ? { asset } : {}) });
      if (info.title) add('Page title', info.title);
      if (info.description) add('Page description', info.description);
      if (label === 'About' && info.text) add('About text', info.text);
      else if (info.aboutText) add('About text', info.aboutText);
      const { root } = await cdp.send('DOM.getDocument');
      for (const style of info.styles) {
        add('Color', `${style.label} text ${style.color} · background ${style.background}`);
        const fonts = await renderedFonts(cdp, style, root.nodeId);
        if (fonts.length) add('Font', `${style.label} rendered · ${fonts.join(', ')}`);
        else if (style.font) add('Font', `${style.label} declared stack · ${style.font}`);
        if (fonts.length || style.font) {
          const specimen = style.label !== 'Page' && fontsFound.filter(font => font.specimen).length < 3
            ? await captureFont(page, style.selectorForFont) : null;
          fontsFound.push({ role: style.label, rendered: fonts, declared: style.font, declaredComplete:style.declaredComplete, specimen,
            evidence: { id: `${prefix}-font-${fontsFound.length + 1}`, label: style.label, box: style.fontBox, sampleText: style.sampleText,
              value: `${fonts.length ? fonts.join(', ') + ' rendered' : style.font + ' declared'} · ${style.size} · weight ${style.weight}` } });
        }
      }
      for (const logo of info.logos) {
        let original = null;
        try {
          if (logo.asset) {
            const asset = scoutUrl(new URL(logo.asset, source));
            original = (assetOrigins.includes(asset.origin) || staticOrigins.includes(asset.origin) ? asset : sameSite(asset)).href;
          }
        } catch { /* Off-site and inline graphics have no same-site asset URL. */ }
        add('Logo candidate', logo.label, original);
        const candidate = original || logo.selector;
        if (!candidate || visitedLogos.has(candidate) || logosFound.length >= 6) continue;
        visitedLogos.add(candidate);
        const image = (original && await originalLogo(original, profiles[device].userAgent)) || await captureElement(page, logo.selector);
        if (image) logosFound.push({ label: logo.label, asset: original, image, backdrop:logo.backdrop || null });
      }
      for (const { label: graphic, count } of info.graphics) add('Recurring graphic', `${graphic} appears ${count} times on this page`);
      await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
      const canAlign = comparisonRegions.length > 0 && viewport && viewport.length <= MAX_BYTES;
      const screenshot = info.height <= 12_000
        ? await page.screenshot({ fullPage: true, type: 'jpeg', quality: 60, timeout: 6000 }).catch(() => null)
        : null;
      const captured = screenshot && screenshot.length <= MAX_BYTES;
      if (!captured) warnings.push(`${label} could not be captured within the screenshot limits.`);
      const colors = new Map();
      const observed = info.styles.flatMap(({label, color, background, box, fontBox}) => [[color, `${label} text`, fontBox], [background, `${label} background`, box]]);
      for (const [value, use, box] of [...info.markPaint, ...observed, ...info.paint]) {
        const channels = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(value);
        if (!channels) continue;
        const hex = '#' + channels.slice(1).map(number => Number(number).toString(16).padStart(2, '0')).join('').toUpperCase();
        if (!colors.has(hex)) colors.set(hex, new Map());
        if (!colors.get(hex).has(use)) colors.get(hex).set(use, box);
      }
      pages.push({
        preview: viewport && viewport.length <= MAX_BYTES ? `data:image/jpeg;base64,${viewport.toString('base64')}` : null,
        previewBox: [...info.viewportOrigin, viewportSize.width / info.viewportScale, viewportSize.height / info.viewportScale],
        comparisonRegions: canAlign ? comparisonRegions : [],
        ...(canAlign ? { comparisonAnchor: 'page-top' } : {}),
        ...(info.visiblePosters.includes(issues.servedPoster) && !failedImages.has(issues.servedPoster)
          ? {captureSource:{kind:'matched-publisher-poster', url:source, poster:issues.servedPoster}} : {}),
        source, label, device, viewport: viewportSize, size: [info.width, info.height], screenshot: captured ? `data:image/jpeg;base64,${screenshot.toString('base64')}` : null,
        reference: {
          title: info.title,
          colors: [...colors].slice(0, 10).map(([hex, matches], index) => ({
            hex, uses: [...matches.keys()].slice(0, 3),
            evidence: [...matches].slice(0, 3).map(([label, box], position) => ({
              id: `${prefix}-color-${index + 1}-${position + 1}`, label, box, value: hex,
            })),
          })),
          controls: info.controls.map((control, i) => ({ ...control, id: prefix + '-control-' + (i + 1) })),
          layout: info.layout.map(({name, display, flow, box}, index) => ({
            id: `${prefix}-layout-${index + 1}`, label: name, box,
            value: [display, flow, `${box[2]} × ${box[3]} px`].filter(Boolean).join(' · '),
          })),
          fonts: fontsFound,
          logos: logosFound,
        },
      });
      await context.close();
      return info.about;
    }

    // Reserve the phone's own document before desktop assets can consume the scan budget.
    const mobile = await load(home, MAX_DOCUMENT, profiles.Mobile.userAgent).catch(() => null);
    const about = await collect(first, 'Home');
    try {
      if (!mobile) throw new Error('Unavailable document');
      requireHtml(mobile);
      await collect(mobile, 'Home', 'Mobile');
    } catch {
      unavailableViews.push({label:'Home', device:'Mobile', reason:'the page could not be captured'});
    }
    if (!pages.length) {
      const reasons = unavailableViews.map(v => v.device + ' — ' + v.reason).join('. ');
      throw new Error('No usable homepage capture. ' + reasons + '. Add a screenshot to sample colors.');
    }
    if (includeAbout && about) {
      try {
        const url = sameSite(scoutUrl(about));
        if (url.href !== first.url.href && url.pathname !== first.url.pathname) {
          const second = await load(url, MAX_DOCUMENT, profiles.Desktop.userAgent);
          requireHtml(second);
          if (second.url.href !== first.url.href) {
            await collect(second, 'About');
          }
        }
      } catch { warnings.push('The About page was unavailable or outside the approved website.'); }
    }
    return { findings, pages, warnings, unavailableViews };
  } finally {
    clearTimeout(watchdog);
    await browser.close();
  }
}
