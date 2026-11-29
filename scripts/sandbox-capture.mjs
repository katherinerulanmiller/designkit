// Invoked inside a fresh browser VM. Only the public URL is passed to it.
import {writeFile} from 'node:fs/promises';
import {scoutWebsite} from './website-scout.mjs';

try {
  const {pages, warnings, unavailableViews} = await scoutWebsite(process.argv[2], {includeAbout:false});
  await writeFile('capture.json', JSON.stringify({pages, warnings, unavailableViews}));
} catch (error) {
  const message = error.message?.split('\n')[0] || 'Page capture failed.';
  await writeFile('failure.json', JSON.stringify({message, code:error.code === 'SPOTIFY_SCREENSHOTS' ? error.code : undefined}));
  process.exitCode = 1;
}
