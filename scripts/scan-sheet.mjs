import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {renderedFontNames} from '../public/design-tokens.js';
import {scoutWebsite} from '../lib/website-scout.js';
const url = process.argv[2] || process.env.SCAN_URL;
if (!url) throw new Error('Supply a public website URL.');
const scan = await scoutWebsite(url, {includeAbout:false});
if (!scan.pages.length) throw new Error('No homepage could be measured.');
const pages = scan.pages.map(({source,label,device,viewport,preview,reference}) =>
  ({source,label,device,viewport,preview,reference}));
const output = path.resolve('scan-output');
await fs.mkdir(output,{recursive:true});
const kit = {format:'designkit/1', example:false, pages:pages.map(page => ({...page, reference:{
  ...page.reference, fonts:page.reference.fonts.map(f => ({...f, rendered:renderedFontNames(f)}))
}}))};
await fs.writeFile(path.join(output,'website.designkit.json'), JSON.stringify(kit));
// Use the same browser writer as the website, with no network access during conversion.
const bundle = await build({entryPoints:[fileURLToPath(new URL('../lib/figma-file.js',import.meta.url))],
  bundle:true, write:false, format:'iife', globalName:'DesignKitFigma', platform:'browser', minify:true});
const browser = await chromium.launch({chromiumSandbox:true});
try {
  const tab = await browser.newPage({offline:true});
  await tab.addScriptTag({content:bundle.outputFiles[0].text});
  const download = tab.waitForEvent('download');
  await tab.evaluate(async kit => {
    const {bytes} = await DesignKitFigma.createFigmaFile(kit);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([bytes]));
    link.download = 'website.fig';
    document.body.append(link);
    link.click();
  }, kit);
  await (await download).saveAs(path.join(output,'website.fig'));
} finally { await browser.close(); }
const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const views = pages.map(({device,viewport,preview,reference})=>{
  const colors = reference.colors.map(c=>'<li><i style="background:'+escape(c.hex)+'"></i> '+escape(c.hex)+' · '+escape(c.uses.join(', '))+'</li>').join('');
  const fonts=reference.fonts.map(f=>'<li>'+escape(f.role)+' · '+escape(f.rendered.join(', ')||f.declared)+'</li>').join('');
  const layout=reference.layout.map(l=>'<li>'+escape(l.label)+' · '+escape(l.value)+'</li>').join('');
  const controls=reference.controls.map(c=>'<li>'+escape(c.text||c.kind)+' · '+escape(c.value)+'</li>').join('');
  const marks=reference.logos.filter(l=>l.image).map(l=>'<img class="mark" src="'+escape(l.image)+'" alt="'+escape(l.label)+'">').join('');
  return '<section><h2>'+escape(device)+' · '+viewport.width+' × '+viewport.height+'</h2>'+
    (preview?'<img class="capture" src="'+escape(preview)+'" alt="'+escape(device)+' homepage">':'')+
    '<h3>Palette</h3><ul>'+colors+'</ul><h3>Typography</h3><ul>'+fonts+'</ul>'+
    (marks?'<h3>Page marks</h3>'+marks:'')+'<h3>Layout and components</h3><ul>'+layout+controls+'</ul></section>';
}).join('');
const page=pages[0];
const title=escape(page.reference.title||new URL(page.source).hostname);
const html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; img-src data:; style-src &#39;unsafe-inline&#39;"><title>'+title+' · DesignKit</title><style>body{max-width:1100px;margin:3rem auto;padding:0 1.25rem;font:16px/1.55 system-ui;color:#162a20}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:2rem}.capture{max-width:100%;max-height:390px}i{display:inline-block;width:1em;height:1em;border:1px solid #aaa}.mark{max-width:140px;max-height:65px;margin-right:15px}li{overflow-wrap:anywhere}</style><h1>'+title+'</h1><p>Measured by DesignKit · <a href="'+escape(page.source)+'">'+escape(page.source)+'</a></p><main>'+views+'</main></html>';
await fs.writeFile(path.join(output,'brand-sheet.html'),html);
console.log('Created the offline brand sheet and Figma kit.');
