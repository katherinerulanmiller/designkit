// All hit targets use the same CSS-pixel coordinate system as the captured page.
export function detailPicker(page, el, board) {
  const {reference} = page;
  const full = !page.preview;
  const [width, height] = full ? (page.size || []) : [page.viewport?.width, page.viewport?.height];
  if (!(width > 0 && height > 0) || !(page.preview || page.screenshot)) return null;
  const measured = [
    ...(reference.controls || []),
    ...(reference.colors || []).flatMap(color => color.evidence || []),
    ...(reference.fonts || []).map(font => font.evidence),
    ...(reference.layout || []),
  ];
  const regions = [];
  for (const item of measured) {
    if (!item?.box) continue;
    const [left, top, w, h] = item.box;
    const x = Math.max(0, left), y = Math.max(0, top);
    const right = Math.min(width, left+w), bottom = Math.min(height, top+h);
    if (right <= x || bottom <= y) continue;
    regions.push({item, x, y, w:right-x, h:bottom-y});
  }
  if (!regions.length) return null;
  return () => {
    const image = el('img', {src:page.preview || page.screenshot, alt:'Captured '+(page.device || 'Desktop')+' webpage'});
    const outline = el('span', {class:'pick-outline', hidden:'', 'aria-hidden':'true'});
    const frame = el('div', {class:'pick-frame'},image,outline);
    const steps = el('p', {role:'status',class:'pick-status'}, 'Click a detail in the screenshot or choose it from the list.');
    const options = el('select', {'aria-label':'Measured detail'},
      el('option', {value:''}, 'Choose a detail'),
      ...regions.map(({item},i) => el('option', {value:i}, [item.text || item.label || item.kind,item.value].filter(Boolean).join(' · '))));
    const actions = el('div', {class:'pick-actions'});
    const close = el('button', {type:'button',class:'board-close'}, 'Close');
    const dialog = el('dialog', {class:'detail-picker','aria-labelledby':'pick-title'},
      el('header', {class:'board-header'},el('h2',{id:'pick-title'},'Pick a detail'),close),
      steps, frame, el('div',{class:'pick-footer'},options,actions));
    document.body.append(dialog);
    close.onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    function mark(region) {
      outline.hidden=!region;
      if (region) Object.assign(outline.style,{
        left:region.x/width*100+'%',top:region.y/height*100+'%',
        width:region.w/width*100+'%',height:region.h/height*100+'%',
      });
    }
    let selection=0;
    async function select(index) {
      const version=++selection;
      options.value=index<0?'':String(index);
      actions.replaceChildren();
      const region=regions[index];
      mark(region);
      if (!region) {steps.textContent='Choose a measured detail from the list or click another part of the screenshot.';return;}
      const {item,x,y,w,h}=region;
      const title=item.text || item.label || item.kind;
      steps.textContent=[title,item.value].filter(Boolean).join(' · ');
      try {
        await image.decode();
        if (selection!==version || !dialog.open) return;
        const sx=image.naturalWidth/width, sy=image.naturalHeight/height;
        const scale=Math.min(1,900/(w*sx),540/(h*sy));
        const crop=document.createElement('canvas');
        crop.width=Math.max(1,Math.round(w*sx*scale));crop.height=Math.max(1,Math.round(h*sy*scale));
        crop.getContext('2d').drawImage(image,x*sx,y*sy,w*sx,h*sy,0,0,crop.width,crop.height);
        const pin=board.saveButton(page,{kind:'Detail',key:[item.id,item.value,x,y,w,h],
          title,detail:item.value || '',image:crop.toDataURL('image/png'),dimensions:Math.round(w)+' × '+Math.round(h)+' px'});
        if (pin) actions.replaceChildren(pin);
      } catch {steps.textContent='The screenshot could not be opened. Close and try again.';}
    }
    options.onchange=() => select(options.value===''?-1:Number(options.value));
    function at(event) {
      const bounds=image.getBoundingClientRect();
      const x=(event.clientX-bounds.left)*width/bounds.width, y=(event.clientY-bounds.top)*height/bounds.height;
      let best=-1, area=Infinity;
      regions.forEach((r,i) => {
        if(x>=r.x && x<r.x+r.w && y>=r.y && y<r.y+r.h && r.w*r.h<area) {best=i;area=r.w*r.h;}
      });
      return best;
    }
    frame.onpointermove=event=>mark(regions[at(event)]);
    frame.onpointerleave=()=>mark(options.value===''?null:regions[Number(options.value)]);
    frame.onclick=event=>select(at(event));
    dialog.showModal();
  };
}
