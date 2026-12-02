import { constants, createGzip, gzipSync } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { chromium } from 'playwright';
import serverChromium from '@sparticuz/chromium';
import { captureInSandbox } from '../../lib/hosted-browser.js';
import { scoutWebsite } from '../../lib/website-scout.js';

let binary;
let running = false;

async function launchHostedBrowser(options) {
  if (!process.env.VERCEL || process.platform !== 'linux') return chromium.launch(options);
  binary ??= serverChromium.executablePath().catch(error => { binary = undefined; throw error; });
  const executablePath = await binary;
  // Only the font and library paths belong in the isolated browser process.
  const env = {...options.env};
  for (const name of ['FONTCONFIG_PATH', 'LD_LIBRARY_PATH']) {
    if (process.env[name]) env[name] = process.env[name];
  }
  return chromium.launch({...options, executablePath, env, chromiumSandbox: false, timeout: 15000,
    args: [...options.args, '--no-zygote', '--disable-dev-shm-usage', '--disable-gpu']});
}

function prepareSheet(scan) {
  const pages = scan.pages.map(({comparisonRegions, ...page}) => page);
  const warnings = [...scan.warnings];
  const result = {publicReference:true, pages, warnings, unavailableViews:scan.unavailableViews, date:scan.date, analysis:scan.analysis};
  let json = JSON.stringify(result);
  let body = gzipSync(json);
  if (body.length > 4_300_000) {
    for (const page of pages) page.screenshot = null;
    warnings.push('The full-page images exceeded the hosting limit. The viewport previews and measurements are available.');
    json = JSON.stringify(result);
    body = gzipSync(json);
  }
  if (body.length > 4_300_000) throw new Error('This sheet is too large to return. Try a smaller page on the same site.');
  return {json, body};
}

export function hostedScanPayload(scan) {
  return prepareSheet(scan).body;
}

function publicSteps(timeline) {
  return timeline.map(({agent, status, ms}) => ({agent, status, ms}));
}

// A single gzip stream keeps the same image budget as the JSON route. Flush each
// short progress line immediately, even while model calls are still running.
export function streamReview(res) {
  res.setHeader('Content-Type','application/x-ndjson; charset=utf-8');
  res.setHeader('Content-Encoding','gzip');
  const gzip = createGzip({flush:constants.Z_SYNC_FLUSH});
  const ended = pipeline(gzip, res).catch(() => {}); // Visitors may leave mid-scan.
  return {
    progress(timeline) {
      if (!gzip.destroyed) gzip.write(JSON.stringify({type:'progress', agents:publicSteps(timeline)}) + '\n');
    },
    async finish(line) {
      if (!gzip.destroyed) gzip.end(line + '\n');
      await ended;
    }
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control','private, no-store');
  function fail(status, message, code) { return res.status(status).json({error:{message, code}}); }
  if (req.method === 'GET' && req.query?.capabilities === '1') {
    return res.status(200).json({review:Boolean(process.env.HOPSCOTCH_API_KEY)});
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow','GET, POST');
    return fail(405,'Use the website URL field to scan a page.');
  }
  if (!req.headers['content-type']?.startsWith('application/json')) return fail(415,'Send a JSON website URL.');
  const url = req.body?.url;
  if (typeof url !== 'string' || !url.trim() || url.length > 1000) return fail(400,'Enter a public website URL.');
  if (running) return fail(429,'Another scan is running. Try again in a moment.');
  running = true;
  let stream;
  try {
    const scan = process.env.DESIGNKIT_BROWSER_SNAPSHOT
      ? await captureInSandbox(url, process.env.DESIGNKIT_BROWSER_SNAPSHOT)
      : await scoutWebsite(url, {includeAbout:false, launchBrowser:launchHostedBrowser, allowPageScripts:false});
    if (req.body.review === true && process.env.HOPSCOTCH_API_KEY) {
      if (req.headers.accept?.includes('application/x-ndjson')) {
        stream = streamReview(res);
        stream.progress([]);
      }
      try {
        const {analyzeWebsite, referenceEvidence} = await import('../../lib/website-analysis.js');
        const model = {model:'anthropic/claude-sonnet-5-5', structuredMode:'json_schema'};
        const reviewer = {model:'anthropic/claude-haiku-5-5', structuredMode:'json_schema'};
        const {claims, decisions, notes, timeline, proposed} = await analyzeWebsite(referenceEvidence(scan.pages), model, reviewer, timeline => stream?.progress(timeline));
        scan.analysis = {claims, decisions, notes, proposed, approved:claims.length,
          agents:publicSteps(timeline)};
        scan.date = new Date().toISOString().slice(0,10);
      } catch {
        scan.warnings.push('AI review did not finish. The measurements are available.');
      }
    }
    if (stream) return await stream.finish('{"type":"sheet","sheet":' + prepareSheet(scan).json + '}');
    const payload = hostedScanPayload(scan);
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.setHeader('Content-Encoding','gzip');
    return res.status(200).end(payload);
  } catch (error) {
    const message = error.message?.split('\n')[0] || '';
    if (error.code === 'SPOTIFY_SCREENSHOTS') return fail(422, message, error.code);
    const readable = /^(?:Enter |Use screenshots|Apple’s|The (?:site|website|About|captured|mobile)|This (?:address|page|sheet)|No usable homepage capture|No visible|Website download|A (?:font|site resource))/.test(message);
    if (!readable) console.error('Hosted scanner stage:', error.name, /launch|\.so|executable|chromium|spawn/i.test(message) ? 'browser startup' : 'page capture');
    const reason = readable ? message : 'The hosted browser could not capture this page. Try another URL or add a screenshot.';
    if (stream) return await stream.finish(JSON.stringify({type:'error', message:reason}));
    return fail(422, reason);
  } finally { running = false; }
}
