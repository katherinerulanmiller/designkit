// Invoked inside a fresh browser VM. Only the public URL is passed to it.
import {writeFile} from 'node:fs/promises';
import {scoutWebsite} from './website-scout.mjs';

try {
  const {pages, warnings} = await scoutWebsite(process.argv[2], {includeAbout:false});
  await writeFile('capture.json', JSON.stringify({pages, warnings}));
} catch (error) {
  const message = error.message?.split('\n')[0] || 'Page capture failed.';
  await writeFile('failure.json', JSON.stringify({message}));
  process.exitCode = 1;
}
