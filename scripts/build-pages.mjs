import {buildFigmaWriter} from './build-figma.mjs';
import {packageClipper} from './package-clipper.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'public');
const target = path.join(root, 'dist');
await fs.mkdir(target, {recursive:true});
for (const name of await fs.readdir(source)) {
  if (name === 'figma-writer.js' || !/^[\w-]+\.(?:js|css)$/.test(name)) continue;
  await fs.copyFile(path.join(source,name), path.join(target,name));
}
await buildFigmaWriter(target);
const hosting = process.argv.includes('--live') ? 'live' : 'pages';
const boardUrl = hosting === 'pages' ? 'https://katherinerulanmiller.github.io/designkit/' :
  process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_URL ? 'https://' + process.env.VERCEL_URL + '/' : 'https://designkit-sable.vercel.app/';
await fs.writeFile(path.join(target,'designkit-clipper.zip'), await packageClipper(boardUrl));
const html = await fs.readFile(path.join(source,'index.html'),'utf8');
await fs.writeFile(path.join(target,'index.html'), html.replace('<html lang="en">',`<html lang="en" data-hosting="${hosting}">`));
await fs.copyFile(path.join(source, 'how-it-works.html'), path.join(target, 'how-it-works.html'));
await fs.cp(path.join(source,'gallery'),path.join(target,'gallery'),{recursive:true});
await fs.mkdir(path.join(target,'examples'),{recursive:true});
for(const name of ['risd-vision.json','openstreetmap-vision.json']) {
  await fs.copyFile(path.join(source,'examples',name),path.join(target,'examples',name));
}
await fs.writeFile(path.join(target,'.nojekyll'),'');
console.log('GitHub Pages files are ready in dist/.');
