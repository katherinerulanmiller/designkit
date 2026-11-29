import {readFile} from 'node:fs/promises';
import JSZip from 'jszip';

export async function packageClipper(boardURL) {
  const url=new URL(boardURL);
  url.search=''; url.hash='';
  if(!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw Error('Invalid board URL');
  if(!url.pathname.endsWith('/')) url.pathname += '/';
  const manifest={
    manifest_version:3, name:'DesignKit Clipper', version:'1.0.0',
    description:'Select a detail on a webpage and save its appearance and measured styles to your board.',
    homepage_url:url.href, permissions:['activeTab','scripting','storage'],
    action:{default_title:'Pick a detail for My board'},
    commands:{_execute_action:{suggested_key:{default:'Alt+Shift+S',mac:'Alt+Shift+S'}}},
    background:{service_worker:'worker.js'},
    content_scripts:[{matches:[url.protocol+'//'+url.hostname+url.pathname+'*'],js:['bridge.js']}],
  };
  const zip=new JSZip();
  zip.file('manifest.json',JSON.stringify(manifest,null,2));
  for(const file of ['picker.js','worker.js','bridge.js']) {
    zip.file(file,await readFile(new URL('../clipper/'+file,import.meta.url)));
  }
  return zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
}
