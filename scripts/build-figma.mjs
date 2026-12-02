import {build} from 'esbuild';
import path from 'node:path';
import {appendFile, readFile, readdir} from 'node:fs/promises';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
export async function buildFigmaWriter(directory) {
  const outfile = path.join(directory, 'figma-writer.js');
  const result = await build({
    absWorkingDir:root, entryPoints:['lib/figma-file.js'], outfile,
    bundle:true, minify:true, format:'esm', platform:'browser', target:'es2022',
    metafile:true, legalComments:'eof'
  });
  // Keep bundled dependency licenses with the file on both static hosts.
  const packages = new Set();
  for (const input of Object.keys(result.metafile.inputs)) {
    const match = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input);
    if (match) packages.add(match[1]);
  }
  for (const dir of [...packages].sort()) {
    const files = await readdir(path.join(root, dir));
    for (const name of files.filter(f => /^(LICENSE|LICENCE|NOTICE)(\.md|\.txt)?$/i.test(f))) {
      const notice = await readFile(path.join(root, dir, name),'utf8');
      await appendFile(outfile, '\n/*! ' + dir + ' ' + name + '\n' + notice.replaceAll('*/', '* /') + '\n*/\n');
    }
  }
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  await buildFigmaWriter(path.join(root, 'public'));
}
