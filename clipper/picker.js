(() => {
  globalThis.stopDesignKitPicker?.();
  const host = document.createElement('div');
  host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;pointer-events:none!important';
  const root = host.attachShadow({mode:'closed'});
  const css = document.createElement('style');
  css.textContent = '.outline{position:fixed;outline:3px solid #008f77;outline-offset:-2px;background:#00957914}.bar{position:fixed;bottom:16px;left:50%;transform:translateX(-50%);font:500 15px/1.4 system-ui;color:white;background:#153c35;padding:10px 14px;border-radius:7px;white-space:normal;min-width:210px;box-shadow:0 2px 12px #0003;pointer-events:auto}.bar a,.bar button{color:white;font:inherit;text-decoration:underline;background:none;border:0;padding:4px;cursor:pointer}';
  const outline = document.createElement('div');
  outline.className='outline';
  const bar=document.createElement('div'); bar.className='bar';bar.setAttribute('role','status');
  bar.textContent='Click a detail to save. Esc to cancel.';
  root.append(css,outline,bar);
  document.documentElement.append(host);
  const listeners = new AbortController();
  let downloadURL;
  function stop() {
    listeners.abort();
    host.remove();
    if (downloadURL) URL.revokeObjectURL(downloadURL);
    delete globalThis.stopDesignKitPicker;
  }
  globalThis.stopDesignKitPicker=stop;
  const listen=(name,callback)=>window.addEventListener(name,callback,{capture:true,signal:listeners.signal});
  function itemAt(x,y) {
    const hit=document.elementFromPoint(x,y);
    if (!hit || hit===host || hit.closest('input,textarea,select,[contenteditable]:not([contenteditable=false])')) return null;
    const item=hit.closest('h1,h2,h3,h4,h5,h6,button,[role=button],a[href],img') || hit;
    if (item===document.body || item===document.documentElement || item.querySelector('input,textarea,select,[contenteditable]:not([contenteditable=false])')) return null;
    return item;
  }
  function box(item) {
    const rect=item.getBoundingClientRect();
    const x=Math.max(0,rect.left), y=Math.max(0,rect.top);
    return {x,y,w:Math.min(innerWidth,rect.right)-x,h:Math.min(innerHeight,rect.bottom)-y};
  }
  listen('pointermove',event=>{
    const item=itemAt(event.clientX,event.clientY);
    outline.hidden=!item;
    if(item) {
      const {x,y,w,h}=box(item);
      Object.assign(outline.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
    }
  });
  listen('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();stop();}});
  for (const type of ['pointerdown','mousedown','pointerup','mouseup']) {
    listen(type,event=>{
      if(!event.composedPath().includes(host)) {event.preventDefault();event.stopImmediatePropagation();}
    });
  }
  listen('click',async event=>{
    if(event.composedPath().includes(host)) return;
    event.preventDefault();event.stopImmediatePropagation();
    const item=itemAt(event.clientX,event.clientY);
    if(!item) {bar.textContent='Choose a visible heading, button, image or other detail.';return;}
    const rect=box(item);
    if(rect.w<2 || rect.h<2) return;
    listeners.abort();
    const tag=item.tagName.toLowerCase();
    const kind=/^h[1-6]$/.test(tag)?'Heading':item.matches('button,[role=button]')?'Button':tag==='a'?'Link':tag==='img'?'Image':'Element';
    const title=(item.getAttribute('aria-label') || item.alt || item.innerText || kind).replace(/\s+/g,' ').trim().slice(0,100) || kind;
    const style=getComputedStyle(item);
    const detail='CSS font '+style.fontFamily+' · '+style.fontSize+' · weight '+style.fontWeight+' · text '+style.color+' · background '+style.backgroundColor;
    const view={w:innerWidth,h:innerHeight};
    const scroll=[scrollX,scrollY];
    host.style.setProperty('visibility','hidden','important');
    try {
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const selected=await chrome.runtime.sendMessage({type:'capture',rect,view,kind,title,detail:detail.slice(0,2000)});
      if(!selected?.clip) throw Error(selected?.error || 'The page could not be captured.');
      const now=box(item);
      if(!item.isConnected || innerWidth!==view.w || innerHeight!==view.h || scrollX!==scroll[0] || scrollY!==scroll[1] ||
         Object.keys(rect).some(k=>Math.abs(now[k]-rect[k])>1)) throw Error('The page moved. Choose the detail again.');
      const file=new Blob([JSON.stringify(selected.clip)],{type:'application/json'});
      downloadURL=URL.createObjectURL(file);
      const fallback=document.createElement('a');fallback.href=downloadURL;fallback.download='selection.designclip.json';fallback.textContent='Download clip';
      bar.replaceChildren('Clip ready. ',fallback);
      const sent=await chrome.runtime.sendMessage({type:'open-board',clip:selected.clip});
      bar.prepend(sent?.opened ? 'Review it in My board. ' : 'Open My board and import this file. ');
    } catch(error) {bar.textContent=error.message+' ';}
    outline.hidden=true;host.style.removeProperty('visibility');
    const close=document.createElement('button');close.textContent='Close';close.onclick=stop;bar.append(close);
  });
})();
