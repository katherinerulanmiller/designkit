import {readFile} from 'node:fs/promises';
import {Sandbox} from '@vercel/sandbox';
import {scoutUrl, publisherMediaHosts, STATIC_ASSET_HOSTS} from './website-scout.js';

export async function captureInSandbox(value, snapshotId) {
  const url = scoutUrl(value);
  const root = url.hostname.replace(/^www\./,'');
  const files = await Promise.all([
    readFile(new URL('./website-scout.js', import.meta.url)),
    readFile(new URL('../scripts/sandbox-capture.mjs', import.meta.url)),
  ]);
  const sandbox = await Sandbox.create({
    source:{type:'snapshot', snapshotId}, persistent:false, timeout:100_000,
    networkPolicy:{allow:[root, '*.' + root, ...publisherMediaHosts(root), ...STATIC_ASSET_HOSTS, 'unpkg.com', 'fonts.googleapis.com', 'fonts.gstatic.com']},
  });
  try {
    await sandbox.writeFiles([
      {path:'website-scout.mjs', content:files[0]},
      {path:'sandbox-capture.mjs', content:files[1]},
    ]);
    const result = await sandbox.runCommand('node',['sandbox-capture.mjs', url.href]);
    if (result.exitCode !== 0) {
      const file = await sandbox.readFileToBuffer({path:'failure.json'});
      const failure = file ? JSON.parse(file) : {message:'The website browser could not finish the scan.'};
      throw Object.assign(new Error(failure.message), {code:failure.code});
    }
    const file = await sandbox.readFileToBuffer({path:'capture.json'});
    if (!file) throw new Error('The website browser did not return a capture.');
    return JSON.parse(file);
  } finally {
    await sandbox.stop().catch(() => {}); // A VM also expires at its hard time limit.
  }
}
