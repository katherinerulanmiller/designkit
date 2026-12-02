import { enableBoardClips } from './board-clip.js';
// Each record is one selection from one captured page and device.
export function personalBoard(el) {
  const dialog = document.querySelector('#personal-board');
  const opener = document.querySelector('#open-board');
  const search = dialog.querySelector('#board-search');
  const grid = dialog.querySelector('.board-grid');
  const status = dialog.querySelector('.board-status');
  const notice = document.querySelector('#board-notice');
  let database;
  let items = new Map();
  let revision = 0;
  function connect() {
    if (!database) database = new Promise((resolve, reject) => {
      const request = indexedDB.open('designkit-personal-board', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('pins', {keyPath:'id'});
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    }).catch(error => { database = null; throw error; });
    return database;
  }

  async function access(mode, action) {
    const db = await connect();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('pins', mode);
      const result = action(tx.objectStore('pins'));
      tx.oncomplete = () => resolve(result.result);
      tx.onabort = () => reject(tx.error);
    });
  }
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('designkit-board') : null;
  function reflect(button) {
    const saved = items.has(button.dataset.pin);
    button.textContent = saved ? 'Saved' : 'Save';
    button.setAttribute('aria-pressed', String(saved));
    button.setAttribute('aria-label', (saved ? 'Remove ' : 'Save ') + button.dataset.label + (saved ? ' from' : ' to') + ' my board');
  }
  function update() {
    opener.textContent = items.size ? 'My board (' + items.size + ')' : 'My board';
    document.querySelectorAll('.pin-action').forEach(reflect);
    if (dialog.open) render();
  }
  async function refresh() {
    const n = ++revision;
    const records = await access('readonly', store => store.getAll());
    if (n !== revision) return;
    items = new Map(records.map(pin => [pin.id, pin]));
    update();
  }
  function unavailable() {
    const message = 'Your board could not access browser storage. Check storage settings or try again.';
    if (dialog.open) status.textContent = message;
    else {
      notice.classList.add('board-error');
      notice.textContent = message;
    }
  }
  async function change(pin, save) {
    try {
      if (save) await access('readwrite', store => store.put({...pin, savedAt:Date.now()}));
      else await access('readwrite', store => store.delete(pin.id));
      await refresh();
      notice.classList.remove('board-error');
      notice.textContent = save ? pin.title + ' saved to your board.' : pin.title + ' removed from your board.';
      channel?.postMessage('refresh');
      return true;
    } catch { unavailable(); return false; }
  }

  function saveButton(page, selection, loadImage) {
    const {source, label, device = 'Desktop'} = page;
    let url;
    try { url = new URL(source); } catch { return null; }
    if (!['https:', 'http:'].includes(url.protocol)) return null;
    const pin = {...selection, site:page.reference.title, source:url.href, page:label, device};
    pin.id = JSON.stringify([pin.source, label, device, pin.kind, pin.key]);
    const button = el('button', {class:'pin-action', type:'button', 'data-pin':pin.id, 'data-label':pin.title});
    reflect(button);
    button.onclick = async () => {
      button.disabled = true;
      try {
        const save = !items.has(pin.id);
        const image = save && loadImage ? await loadImage() : null;
        await change(image ? {...pin, image} : pin, save);
      } finally { button.disabled = false; }
    };
    return button;
  }
  function noteEditor(pin) {
    const name = pin.note ? 'Edit note' : 'Add a note';
    const open = el('button', {type:'button',class:'pin-note-link','data-note-id':pin.id,
      'aria-label':name+' for '+pin.title,'aria-expanded':'false'},name);
    const input = el('textarea', {rows:2,maxlength:240,'aria-label':'What caught your eye?',placeholder:'What caught your eye?'});
    const cancel = el('button',{type:'button',class:'pin-note-link'},'Cancel');
    const save = el('button',{type:'submit',class:'pin-note-link'},'Save note');
    const form = el('form',{class:'pin-note-form',hidden:''},input,save,cancel);
    open.onclick = () => {
      open.hidden=true;
      open.setAttribute('aria-expanded','true');
      form.hidden=false;
      input.value=pin.note || '';
      input.focus();
    };
    cancel.onclick = () => {
      open.hidden=false;
      open.setAttribute('aria-expanded','false');
      form.hidden=true;
      open.focus();
    };
    form.onsubmit = async e => {
      e.preventDefault();
      const note=input.value.trim();
      save.disabled=true;
      try {
        await access('readwrite', store => {
          const request=store.get(pin.id);
          request.onsuccess=()=>{if(request.result) store.put({...request.result,note});};
          return request;
        });
        await refresh();
        channel?.postMessage('refresh');
        const next=[...grid.querySelectorAll('[data-note-id]')].find(button=>button.dataset.noteId===pin.id);
        (next || search).focus();
      } catch { save.disabled=false; unavailable(); }
    };
    return el('div',{class:'pin-notes'},pin.note && el('p',{class:'pin-note-text'},pin.note),open,form);
  }
  function render() {
    const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const pins = [...items.values()].filter(pin => {
      const haystack = [pin.title, pin.detail, pin.site, pin.source, pin.device, pin.kind, pin.page, pin.note].join(' ').toLowerCase();
      return words.every(word => haystack.includes(word));
    }).sort((a,b) => b.savedAt - a.savedAt);
    status.textContent = !items.size ? 'Save a color, a block, or a cutout from a sheet to start your board.' :
      !pins.length ? 'No matching saves. Try a site, color, or font name.' :
      pins.length + (pins.length === 1 ? ' saved item' : ' saved items');
    grid.replaceChildren(...pins.map(pin => {
      const visual = pin.kind === 'Color' ? el('div', {class:'pin-color', style:'background-color:'+pin.title}) :
        pin.image ? el('img', {src:pin.image, alt:pin.title + ' captured specimen'}) : el('span', {}, pin.title);
      const remove = el('button', {class:'pin-remove', type:'button', 'aria-label':'Remove '+pin.title+' from board'}, 'Remove');
      remove.onclick = async () => {
        remove.disabled = true;
        await change(pin,false);
        remove.disabled = false;
        if (!remove.isConnected) search.focus();
      };
      return el('article', {class:'board-pin'}, el('div', {class:'pin-stage',style:pin.backdrop || null}, visual),
        el('small', {}, pin.kind + ' · ' + pin.device), el('h3', {}, pin.title),
        pin.detail && el('p', {}, pin.detail), noteEditor(pin), pin.dimensions ? el('small', {}, pin.dimensions) : null, el('footer', {}, el('a', {href:pin.source,target:'_blank',rel:'noopener noreferrer'},
          new URL(pin.source).hostname.replace(/^www\./,'')),pin.kind === 'Cutout' && pin.image ?
          el('a',{href:pin.image,download:new URL(pin.source).hostname+'-cutout.png','aria-label':'Download cutout PNG'},'Download PNG') : null,remove));
    }));
  }
  opener.onclick = () => {
    search.value = '';
    dialog.showModal();
    render();
    refresh().catch(unavailable);
    search.focus();
  };
  dialog.querySelector('.board-close').onclick = () => dialog.close();
  search.oninput = render;
  if (channel) channel.onmessage = () => refresh().catch(unavailable);
  window.addEventListener('pageshow', () => refresh().catch(unavailable));
  refresh().catch(unavailable);
  enableBoardClips(dialog, pin => change(pin,true), () => opener.click());
  return {saveButton};
}
