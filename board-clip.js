const kinds=new Set(['Heading','Button','Link','Image','Element']);
export const maxClipBytes=3*1024*1024;

async function pinFromClip(clip) {
  if(clip?.format!=='designkit-clip/1' || !kinds.has(clip.kind) ||
      typeof clip.title!=='string' || !clip.title.trim() || clip.title.length>150 ||
      typeof clip.detail!=='string' || clip.detail.length>2000 ||
      typeof clip.source!=='string' || clip.source.length>4000 ||
      ![clip.width,clip.height].every(n=>Number.isInteger(n)&&n>0&&n<=32000) ||
      typeof clip.image!=='string' || clip.image.length>maxClipBytes ||
      !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(clip.image)) throw Error('Invalid clip');
  const url=new URL(clip.source);
  if(!['http:','https:'].includes(url.protocol) || url.username || url.password) throw Error('Invalid source');
  const header=Uint8Array.from(atob(clip.image.slice(22,54)),c=>c.charCodeAt(0));
  const bytes=new DataView(header.buffer);
  if(bytes.getUint32(12)!==0x49484452 || bytes.getUint32(16)>900 || bytes.getUint32(20)>540) throw Error('Invalid dimensions');
  const img=new Image(); img.src=clip.image; await img.decode();
  if(!img.naturalWidth || !img.naturalHeight || img.naturalWidth>900 || img.naturalHeight>540) throw Error('Invalid image');
  const data=[url.href,clip.kind,clip.title,clip.detail,clip.width,clip.height,clip.image];
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(data))));
  const id='clip:'+Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('');
  return {id,source:url.href,site:url.hostname,title:clip.title,kind:clip.kind,detail:clip.detail,
    device:'Browser clip',page:'',image:clip.image,dimensions:clip.width+' × '+clip.height+' px'};
}

export function enableBoardClips(dialog, save, openBoard) {
  const preview=dialog.querySelector('#clip-review');
  const status=dialog.querySelector('#clip-status');
  const file=dialog.querySelector('#clip-file');
  const confirm=preview.querySelector('button');
  let pending=null;
  let revision=0;
  function reset() {
    revision++;pending=null;preview.hidden=true;
    preview.querySelector('img').removeAttribute('src');file.value='';status.textContent='';
  }
  function finishTransfer() {
    if(location.hash==='#receive-clip') {
      window.postMessage({type:'designkit:clip-done'},location.origin);
      history.replaceState(null,'',location.pathname+location.search);
    }
  }
  async function show(value) {
    reset();
    const version=revision;
    try {
      const pin=await pinFromClip(await value);
      if(version!==revision) return;
      pending=pin;
      preview.querySelector('img').src=pin.image;
      preview.querySelector('strong').textContent=pin.title;
      preview.querySelector('small').textContent=pin.source+' · '+pin.dimensions;
      preview.querySelector('p').textContent=pin.detail;
      confirm.disabled=false;preview.hidden=false;confirm.focus();
    } catch {
      if(version===revision) status.textContent='That clip could not be read. Choose a .designclip.json file from the DesignKit clipper.';
    }
  }
  file.onchange=()=>{
    const selected=file.files[0];
    if(!selected) return;
    if(selected.size>maxClipBytes) { reset();status.textContent='Choose a clip under 3 MB.';return; }
    show(selected.text().then(text=>JSON.parse(text)));
  };
  confirm.onclick=async()=>{
    if(!pending || confirm.disabled) return;
    const pin=pending;
    confirm.disabled=true;
    const saved=await save(pin);
    if (pin!==pending) return;
    if(saved) {
      const title=pin.title;
      finishTransfer();reset();status.textContent=title+' saved to your board.';
      dialog.querySelector('#board-search').focus();
    } else confirm.disabled=false;
  };
  preview.querySelector('.discard-clip').onclick=()=>{finishTransfer();reset();dialog.querySelector('#board-search').focus();};
  dialog.addEventListener('close',()=>{finishTransfer();reset();});
  if(location.hash==='#receive-clip') {
    openBoard();
    status.textContent='Waiting for the selected clip. You can also import a clip file.';
    window.addEventListener('message', event=>{
      if(event.source!==window || event.origin!==location.origin || location.hash!=='#receive-clip') return;
      if(event.data?.type==='designkit:clipper-ready') window.postMessage({type:'designkit:read-clip'},location.origin);
      if(event.data?.type==='designkit:incoming-clip' && !pending) show(event.data.clip);
    });
    window.postMessage({type:'designkit:read-clip'},location.origin);
  }
}
