// Local Figma development plugin. Install this file as the plugin's code.js.
const importPanel = `<style>
body{font:13px/1.5 system-ui;margin:20px;color:#191b19}input{width:100%;margin:12px 0}p{margin:8px 0}
</style><label for="file">Choose a DesignKit file</label><input id="file" type="file" accept=".json">
<p id="status" role="status"></p><script>
const file = document.getElementById('file'), status = document.getElementById('status');
file.onchange = async () => {
 const selected = file.files[0]; if (!selected) return;
 file.disabled = true; status.textContent = 'Reading kit…';
 try {
  if (selected.size > 48 * 1024 * 1024) throw Error('This kit exceeds 48 MB.');
  const kit = JSON.parse(await selected.text());
  if (kit.format !== 'designkit/1' || !Array.isArray(kit.pages) || !kit.pages.length || kit.pages.length > 6) throw Error('Choose a downloaded DesignKit file.');
  // Rasterize image formats Figma cannot import as fills, keeping their aspect ratio.
  for (const page of kit.pages) {
   for (const logo of (page.reference.logos || []).slice(0, 6)) {
    if (!/^data:image\\/(svg\\+xml|webp|x-icon|vnd\\.microsoft\\.icon);base64,/i.test(logo.image)) continue;
    try {
     const image = new Image(); image.src = logo.image; await image.decode();
     const scale = Math.min(1, 2048 / Math.max(image.naturalWidth,image.naturalHeight));
     const canvas = document.createElement('canvas'); canvas.width = Math.max(1,Math.round(image.naturalWidth*scale)); canvas.height = Math.max(1,Math.round(image.naturalHeight*scale));
     canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height); logo.image = canvas.toDataURL('image/png');
    } catch (error) { logo.image = null; }
   }
  }
  parent.postMessage({pluginMessage:{type:'import',kit}}, '*');
 } catch(e) { status.textContent = e.message; file.disabled = false; file.value = ''; }
};
onmessage = event => { if(event.data.pluginMessage){status.textContent=event.data.pluginMessage.status; file.disabled=false;file.value='';} };
</script>`;
figma.showUI(importPanel, { width: 310, height: 140 });

const clamp = (n,min,max) => Math.min(max,Math.max(min,Number(n) || min));
const regular = {family:'Inter',style:'Regular'};
function solid(r,g,b,opacity=1) {
  return {type:'SOLID',color:{r:r/255,g:g/255,b:b/255},opacity};
}
function cssPaint(value) {
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(String(value));
  return m && Number(m[4]) !== 0 ? [solid(+m[1],+m[2],+m[3],m[4] == null ? 1 : +m[4])] : [];
}
function text(value,size=15,font=regular) {
  const node=figma.createText(); node.fontName=font; node.fontSize=size;
  node.characters=String(value || '').slice(0,300); node.fills=[solid(25,27,25)]; return node;
}
function stack(name,horizontal=false) {
  const frame=figma.createFrame(); frame.name=name; frame.fills=[]; frame.layoutMode=horizontal?'HORIZONTAL':'VERTICAL';
  frame.primaryAxisSizingMode='AUTO'; frame.counterAxisSizingMode='AUTO'; frame.itemSpacing=12; return frame;
}
function picture(uri,w,h) {
  if (typeof uri!=='string' || !/^data:image\/(png|jpeg|gif);base64,/i.test(uri)) return null;
  try {
    const hash=figma.createImage(figma.base64Decode(uri.slice(uri.indexOf(',')+1))).hash;
    const node=figma.createRectangle(); node.name='Source image'; node.resize(w,h);
    node.fills=[{type:'IMAGE',imageHash:hash,scaleMode:'FIT'}]; return node;
  } catch (error) { return null; }
}
function rows(parent,label,items,columns=3) {
  if (!items.length) return;
  const block=stack(label); parent.appendChild(block); block.appendChild(text(label,20));
  for(let i=0;i<items.length;i+=columns) {
    const row=stack(label+' row',true); block.appendChild(row);
    items.slice(i,i+columns).forEach(item=>row.appendChild(item));
  }
}
function familyMatch(fonts,names,weight) {
  const target=Number(weight)||400;
  const weights={thin:100,extralight:200,light:300,regular:400,normal:400,book:400,medium:500,semibold:600,demibold:600,bold:700,extrabold:800,black:900};
  for(const raw of names || []) {
    const family=String(raw).replace(/["']/g,'').trim().toLowerCase();
    const choices=fonts.filter(f=>f.fontName.family.toLowerCase()===family && !/italic|oblique/i.test(f.fontName.style));
    choices.sort((a,b)=>Math.abs((weights[a.fontName.style.replace(/ /g,'').toLowerCase()]||400)-target)-Math.abs((weights[b.fontName.style.replace(/ /g,'').toLowerCase()]||400)-target));
    if(choices.length) return choices[0].fontName;
  }
  return null;
}
async function buildKit(kit) {
  if (kit.format!=='designkit/1' || !Array.isArray(kit.pages) || !kit.pages.length || kit.pages.length>6) throw Error('Invalid DesignKit file.');
  for(const p of kit.pages) {
    if(!/^https?:\/\//i.test(p.source) || !p.reference || !p.viewport ||
       !['colors','fonts','logos','layout'].every(k=>Array.isArray(p.reference[k]))) throw Error('The sheet is missing measurements.');
  }
  await figma.loadFontAsync(regular);
  const fonts=await figma.listAvailableFontsAsync();
  const previous=figma.currentPage, page=figma.createPage(), styles=[], cache=new Map(), components=[];
  let collection;
  try {
    page.name=(kit.example?'Example · ':'')+String(kit.pages[0].reference.title || kit.pages[0].source).slice(0,80);
    await figma.setCurrentPageAsync(page);
    const library=stack('Components');page.appendChild(library);
    const paints=new Map(), typeStyles=new Map();
    function instance(key,name,children,source,fixed) {
      let component=cache.get(key);
      if(!component) {
        component=figma.createComponent();component.name=name;component.description=source;
        component.fills=[]; library.appendChild(component);
        if(fixed) { component.resize(fixed[0],fixed[1]); component.clipsContent=true; }
        else {component.layoutMode='VERTICAL';component.primaryAxisSizingMode='AUTO';component.counterAxisSizingMode='AUTO';component.itemSpacing=6;}
        children(component);cache.set(key,component);
      }
      return component.createInstance();
    }
    let x=0;
    for(const p of kit.pages) {
      const ref=p.reference, board=stack(p.label+' · '+p.device);
      page.appendChild(board);board.x=x;board.fills=[solid(255,255,255)];board.itemSpacing=32;
      board.paddingTop=board.paddingBottom=board.paddingLeft=board.paddingRight=32;
      board.appendChild(text(ref.title || page.name,36));
      const source=text(p.source,13);source.hyperlink={type:'URL',value:p.source};board.appendChild(source);
      board.appendChild(text((kit.example?'Fictional example · ':'')+p.device+' · '+p.viewport.width+' px',14));
      const compact=p.device==='Mobile', cols=compact?2:4;
      if(p.preview) {const width=compact?280:640; const capture=picture(p.preview,width,width*clamp(p.viewport.height,1,4096)/clamp(p.viewport.width,1,4096));if(capture) board.appendChild(capture);}
      const swatches=[];
      for(const c of ref.colors.slice(0,10)) {
        if(!/^#[0-9a-f]{6}$/i.test(c.hex)) continue;
        if(!paints.has(c.hex)) {
          if(!collection) collection=figma.variables.createVariableCollection(page.name+' · Palette');
          const v=figma.variables.createVariable('Measured/'+c.hex.slice(1),collection,'COLOR'), n=parseInt(c.hex.slice(1),16);
          v.setValueForMode(collection.defaultModeId,solid(n>>16,(n>>8)&255,n&255).color);paints.set(c.hex,v);
        }
        swatches.push(instance('color/'+c.hex,'Color / '+c.hex,comp=>{
          const chip=figma.createRectangle();chip.resize(118,62);chip.strokes=[solid(207,211,206)];
          chip.fills=[figma.variables.setBoundVariableForPaint(solid(0,0,0),'color',paints.get(c.hex))];comp.appendChild(chip);comp.appendChild(text(c.hex,13));
        },p.source+' · '+(c.uses || []).join(', ')));
      }
      rows(board,'Colors',swatches,cols);
      const type=[];
      for(const f of ref.fonts.slice(0,8)) {
        const value=(f.evidence && f.evidence.value) || '', size=Number((/([\d.]+)px/.exec(value)||[])[1]) || 16, weight=(/weight (\d+)/.exec(value)||[])[1] || '400';
        const measured=(f.rendered && f.rendered.length) ? f.rendered.join(', ') : f.declared, family=familyMatch(fonts,f.rendered,weight);
        const key=[f.role,measured,size,weight].join(' / ');
        let style=typeStyles.get(key);
        if(family && !style) {await figma.loadFontAsync(family);style=figma.createTextStyle();styles.push(style);style.name=page.name+' / '+key;style.fontName=family;style.fontSize=clamp(size,1,512);typeStyles.set(key,style);}
        type.push(instance('type/'+key,'Type / '+key,comp=>{
          if(style) {const sample=text('Aa',style.fontSize,family);comp.appendChild(sample);}
          else {const img=picture(f.specimen,140,62);if(img)comp.appendChild(img);}
          const label=text(f.role+' · '+measured,13);label.resize(152,label.height);label.textAutoResize='HEIGHT';comp.appendChild(label);
          comp.appendChild(text(((f.rendered && f.rendered.length)?'Rendered':'CSS')+' · '+size+' px',12));
        },p.source+' · '+value));
        if(style) await cache.get('type/'+key).children[0].setTextStyleIdAsync(style.id);
      }
      rows(board,'Typography',type,compact?2:3);
      const logos=[];
      for(const l of ref.logos.slice(0,6)) {
        logos.push(instance('logo/'+(l.asset || l.image || l.label),'Logo / '+l.label,comp=>{
          const img=picture(l.image,128,96);if(img)comp.appendChild(img);
          const label=text(l.label,13);if(/^https?:\/\//i.test(l.asset))label.hyperlink={type:'URL',value:l.asset};comp.appendChild(label);
        },l.asset || p.source));
      }
      rows(board,'Logo candidates',logos,cols);
      const controls=[];
      for(const c of (ref.controls||[]).slice(0,6)) {
        const s=c.style, w=clamp(c.box[2],1,4096),h=clamp(c.box[3],1,4096), typeface=familyMatch(fonts,String(s.font).split(','),s.weight)||regular;
        await figma.loadFontAsync(typeface);
        const control=instance('control/'+JSON.stringify([c.kind,c.text,w,h,s]),c.kind+' / '+(c.text||c.kind),comp=>{
          comp.fills=cssPaint(s.background);comp.strokes=s.stroke?cssPaint(s.border):[];comp.strokeWeight=clamp(s.stroke,0,32);comp.cornerRadius=clamp(s.radius,0,Math.min(w,h)/2);
          if(c.text){const caption=text(c.text,clamp(s.fontSize,1,256),typeface);caption.fills=cssPaint(s.color);comp.appendChild(caption);caption.x=Math.max(0,(w-caption.width)/2);caption.y=Math.max(0,(h-caption.height)/2);}
        },p.source+' · '+p.device+' · '+c.value+' · CSS '+s.font+' · Figma '+typeface.family,[w,h]);
        const surround=stack(c.kind+' sample');surround.paddingLeft=surround.paddingRight=12;surround.paddingTop=surround.paddingBottom=12;
        const paper=ref.colors.find(color=>(color.uses || []).includes('Page background'));
        if(paper && paints.has(paper.hex)) surround.fills=[figma.variables.setBoundVariableForPaint(solid(255,255,255),'color',paints.get(paper.hex))];
        surround.appendChild(control);controls.push(surround);
      }
      rows(board,'Components',controls,1);
      const layouts=ref.layout.slice(0,12);
      if(layouts.length) {
        const width=clamp(p.viewport.width,1,4096),height=clamp(p.viewport.height,1,4096);
        const diagram=instance('layout/'+p.source+'/'+p.device,'Layout / '+p.label+' / '+p.device,comp=>{
          comp.fills=[solid(245,246,243)];comp.strokes=[solid(207,211,206)];
          layouts.forEach(l=>{const r=figma.createRectangle();r.name=l.label+' · '+l.value;comp.appendChild(r);
            r.x=l.box[0];r.y=l.box[1];r.resize(clamp(l.box[2],1,32000),clamp(l.box[3],1,32000));
            r.fills=[solid(88,93,88,.035)];r.strokes=[solid(88,93,88,.65)];});
        },p.source+' · measured viewport geometry',[width,height]);
        diagram.rescale(Math.min(1,(compact?280:640)/width));rows(board,'Layout',[diagram],1);
        for(const l of layouts) {
          if(l.box[0]+l.box[2]<=0 || l.box[0]>=width) board.appendChild(text(l.label+' · offscreen at x '+l.box[0]+' px',13));
        }
      }
      components.push(board); x+=board.width+100;
    }
    library.x=x;library.itemSpacing=24; await figma.setCurrentPageAsync(page);
    page.selection=[components[0]];figma.viewport.scrollAndZoomIntoView([components[0]]);
    return components.length+' sheets · '+cache.size+' components';
  } catch(e) {
    await figma.setCurrentPageAsync(previous);page.remove();
    styles.forEach(s=>s.remove());if(collection)collection.remove();throw e;
  }
}
let importing=false;
figma.ui.onmessage=async msg=>{
  if(msg.type!=='import'||importing)return;
  importing=true;
  try {figma.ui.postMessage({status:await buildKit(msg.kit)});}
  catch(e){figma.ui.postMessage({status:'Import failed. '+e.message});}
  finally {importing=false;}
};
