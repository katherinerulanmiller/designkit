import {captureFrames, cropImage, intersection} from './capture-detail.js';
import {drawingSurface} from './draw-cutout.js';

export function detailPicker(page, el, board) {
  const frames = captureFrames(page);
  if (!frames.length) return null;
  const ref = page.reference;
  const measured = [...(ref.controls || []), ...(ref.colors || []).flatMap(c => c.evidence || []),
    ...(ref.fonts || []).map(f => f.evidence), ...(ref.layout || [])];

  return () => {
    const image = el('img', {src:frames[0].src, alt:'Captured '+(page.device || 'Desktop')+' webpage', draggable:'false'});
    const outline = el('span', {class:'pick-outline', hidden:'', 'aria-hidden':'true'});
    const frame = el('div', {class:'pick-frame'},image,outline);
    const scroll = el('div',{class:'pick-scroll'},frame);
    const status = el('p', {role:'status',class:'pick-status'});
    const options = el('select', {'aria-label':'Measured detail'});
    const actions = el('div', {class:'pick-actions'});
    const block = el('button',{type:'button'},'Select block');
    const cutout = el('button',{type:'button'},'Draw cutout');
    const extent = el('input',{type:'checkbox'});
    const hasFullPage = frames.length > 1 && frames[0].box.some((v,i)=>v !== frames[1].box[i]);
    const toolbar = el('div',{class:'pick-tools'},
      el('div',{class:'pick-modes',role:'group','aria-label':'Selection mode'},block,cutout),
      hasFullPage && el('label',{class:'pick-extent'},extent,'Full page'));
    const finish = el('button',{type:'button',class:'plain-control'},'Finish outline');
    const clear = el('button',{type:'button',class:'plain-control'},'Start over');
    const drawActions = el('div',{class:'pick-draw-actions'},finish,clear);
    const close = el('button',{type:'button',class:'board-close'},'Close');
    const dialog = el('dialog',{class:'detail-picker','aria-labelledby':'pick-title'},
      el('header',{class:'board-header'},el('h2',{id:'pick-title'},'Pick a detail'),close),
      toolbar,status,scroll,el('div',{class:'pick-footer'},options,drawActions,actions));
    let capture, width, height, regions, drawing, revision = 0;
    let mode = location.hash === '#cutout' ? 'cutout' : 'block';
    const drawHint = 'Drag around a detail and lift, or tap points around its edges.';
    const blockHint = 'Click a block in the screenshot or choose one from the list.';
    function wipe() {
      revision++;
      actions.replaceChildren();
      outline.hidden=true;
      options.value='';
    }
    function mark(region) {
      outline.hidden=!region;
      if (region) Object.assign(outline.style,{left:region.x/width*100+'%',top:region.y/height*100+'%',
        width:region.w/width*100+'%',height:region.h/height*100+'%'});
    }
    function chooseMode(requested) {
      mode = requested === 'block' && !regions.length ? 'cutout' : requested;
      wipe();
      drawing.reset();
      const free = mode === 'cutout';
      block.disabled=!regions.length;
      block.setAttribute('aria-pressed',String(!free));
      cutout.setAttribute('aria-pressed',String(free));
      drawing.surface.style.display = free ? 'block' : 'none';
      options.hidden=free;
      drawActions.hidden=!free;
      finish.disabled=clear.disabled=true;
      status.textContent = free ? drawHint : blockHint;
    }
    async function showSelection(pin, region, points) {
      const version = ++revision;
      actions.replaceChildren();
      try {
        await image.decode();
        if (version!==revision || !dialog.open) return;
        const png = cropImage(image,capture,region,points);
        const save = board.saveButton(page,{...pin, image:png,
          dimensions:Math.round(region.w)+' × '+Math.round(region.h)+' px'});
        if (points) actions.append(el('img',{class:'pick-preview',src:png,alt:'Cutout preview'}));
        if (save) actions.append(save);
      } catch {
        if (revision===version) status.textContent='The screenshot could not be opened. Try another capture.';
      }
    }
    function select(index) {
      wipe();
      const region=regions[index];
      if (!region) {status.textContent=blockHint; return;}
      options.value=String(index);
      mark(region);
      const {item,x,y,w,h}=region, title=item.text || item.label || item.kind;
      status.textContent=[title,item.value].filter(Boolean).join(' · ');
      showSelection({kind:'Detail',key:[item.id,item.value,x,y,w,h],title,detail:item.value || ''}, region);
    }
    function loadCapture() {
      capture=frames[extent.checked ? 1 : 0];
      [, ,width,height]=capture.box;
      image.src=capture.src;
      scroll.classList.toggle('full-capture',capture.src===page.screenshot && height > (page.viewport?.height || height));
      scroll.scrollTop=0;
      regions=[];
      for (const item of measured) {
        const r=intersection(item?.box,capture);
        if (r) regions.push({item,...r});
      }
      options.replaceChildren(el('option',{value:''},'Choose a block'),...regions.map(({item},i) =>
        el('option',{value:i},[item.text || item.label || item.kind,item.value].filter(Boolean).join(' · '))));
      drawing?.reset();
      drawing?.surface.remove();
      drawing=drawingSurface(width,height,{
        onStart() {wipe(); finish.disabled=clear.disabled=false; status.textContent=drawHint;},
        onHint(message) {status.textContent=message;},
        onFinish(region, points) {
          finish.disabled=true;
          status.textContent='Save your cutout, or draw another outline.';
          const sourceBox=[capture.box[0]+region.x,capture.box[1]+region.y,region.w,region.h];
          const site = String(ref.title || '').split(/\s+[·|–—]\s+/)[0].trim();
          const shortName = site && site.length <= 45 ? site : new URL(page.source).hostname.replace(/^www\./,'');
          showSelection({kind:'Cutout',key:crypto.randomUUID(),title:shortName+' cutout',
            detail:'',sourceBox},region,points);
        }
      });
      frame.append(drawing.surface);
      chooseMode(mode);
    }
    function hit(event) {
      const bounds=image.getBoundingClientRect();
      const x=(event.clientX-bounds.left)*width/bounds.width, y=(event.clientY-bounds.top)*height/bounds.height;
      let best=-1, area=Infinity;
      regions.forEach((r,i) => {
        if(x>=r.x && x<r.x+r.w && y>=r.y && y<r.y+r.h && r.w*r.h<area) {best=i;area=r.w*r.h;}
      });
      return best;
    }
    options.onchange=()=>select(options.value===''?-1:Number(options.value));
    frame.onpointermove=e=>{if(mode==='block') mark(regions[hit(e)]);};
    frame.onpointerleave=()=>{if(mode==='block') mark(options.value===''?null:regions[Number(options.value)]);};
    frame.onclick=e=>{if(mode==='block') select(hit(e));};
    block.onclick=()=>chooseMode('block');
    cutout.onclick=()=>chooseMode('cutout');
    clear.onclick=()=>chooseMode('cutout');
    finish.onclick=()=>drawing.finish();
    extent.onchange=loadCapture;
    close.onclick=()=>dialog.close();
    dialog.onclose=()=>{revision++;drawing.reset();dialog.remove();};
    loadCapture();
    document.body.append(dialog);
    dialog.showModal();
  };
}
