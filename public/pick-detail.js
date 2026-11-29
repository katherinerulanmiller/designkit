import {captureFrames, cropImage, intersection} from './capture-detail.js';

// All hit targets use the same CSS-pixel coordinate system as the captured page.
export function detailPicker(page, el, board) {
  const {reference} = page;
  const capture = captureFrames(page)[0];
  if (!capture) return null;
  const [, , width, height] = capture.box;
  const measured = [
    ...(reference.controls || []),
    ...(reference.colors || []).flatMap(color => color.evidence || []),
    ...(reference.fonts || []).map(font => font.evidence),
    ...(reference.layout || []),
  ];
  const regions = [];
  for (const item of measured) {
    const region = intersection(item?.box, capture);
    if (region) regions.push({item, ...region});
  }
  if (!regions.length) return null;
  return () => {
    const image = el('img', {src:capture.src, alt:'Captured '+(page.device || 'Desktop')+' webpage'});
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
        const crop = cropImage(image, capture, region);
        const pin=board.saveButton(page,{kind:'Detail',key:[item.id,item.value,x,y,w,h],
          title,detail:item.value || '',image:crop,dimensions:Math.round(w)+' × '+Math.round(h)+' px'});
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
