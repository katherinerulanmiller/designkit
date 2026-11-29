import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'public');
const target = path.join(root, 'dist');
await fs.mkdir(target, {recursive:true});
for (const name of await fs.readdir(source)) {
  if (!/^[\w-]+\.(?:js|css)$/.test(name)) continue;
  await fs.copyFile(path.join(source,name), path.join(target,name));
}
const hosting = process.argv.includes('--live') ? 'live' : 'pages';
const html = await fs.readFile(path.join(source,'index.html'),'utf8');
await fs.writeFile(path.join(target,'index.html'), html.replace('<html lang="en">',`<html lang="en" data-hosting="${hosting}">`));
await fs.cp(path.join(source,'gallery'),path.join(target,'gallery'),{recursive:true});
await fs.mkdir(path.join(target,'examples'),{recursive:true});
for(const name of ['risd-vision.json','openstreetmap-vision.json']) {
  await fs.copyFile(path.join(source,'examples',name),path.join(target,'examples',name));
}
await fs.writeFile(path.join(target,'.nojekyll'),'');
console.log('GitHub Pages files are ready in dist/.');
