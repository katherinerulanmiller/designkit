import { SceneGraph, computeImageHash } from '@open-pencil/scene-graph';
import { fractionalPosition } from '@open-pencil/scene-graph/order-keys';
import { writeFigArchive } from '@open-pencil/fig';
import { makeCanvasNodeChange, makeDocumentNodeChange, sceneNodeToKiwi } from '@open-pencil/fig/node-change';
import { getCompiledSchema, getSchemaBytes, initCodec } from '@open-pencil/kiwi/fig/codec';
import { deflateSync } from 'fflate';

const ink = '#232129';
const paper = '#ffffff';
const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value) || min));
const guid = localID => ({ sessionID: 0, localID });

function color(value) {
  if (/^#[0-9a-f]{6}$/i.test(value)) {
    const n = parseInt(value.slice(1), 16);
    return { r: (n >> 16) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255, a: 1 };
  }
  const match = /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\s*\)$/i.exec(value);
  return match && { r: +match[1]/255, g: +match[2]/255, b: +match[3]/255, a: Number(match[4] ?? 1) };
}
function paints(value) {
  const rgba = color(value);
  return rgba && rgba.a > 0 ? [{ type: 'SOLID', color: rgba, opacity: 1, visible: true }] : [];
}
function bytesFromDataURL(uri) {
  return Uint8Array.from(atob(uri.slice(uri.indexOf(',') + 1)), char => char.charCodeAt(0));
}
function canvasFor(image, width) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.max(1, Math.round(width * image.naturalHeight / image.naturalWidth));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}
// Only embedded captures are decoded. Site fonts and remote images are never fetched during export.
async function readPicture(uri) {
  if (!/^data:image\/(png|jpeg|gif|webp|svg\+xml|x-icon|vnd\.microsoft\.icon);base64,/i.test(uri)) return null;
  const image = new Image();
  image.src = uri;
  await image.decode();
  const original = /^data:image\/(png|jpeg|gif);/i.test(uri);
  const scale = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight));
  const bytes = original ? bytesFromDataURL(uri) : bytesFromDataURL(canvasFor(image, Math.max(1, Math.round(image.naturalWidth * scale))).toDataURL());
  return { image, bytes, hash: computeImageHash(bytes) };
}

export async function createFigmaFile(kit) {
  const views = kit.pages;
  if (kit.format !== 'designkit/1' || !Array.isArray(views) || !views.length) throw Error('This sheet has no measurements to export.');
  const graph = new SceneGraph();
  const [page] = graph.getPages();
  const site = views[0].reference.title || new URL(views[0].source).hostname;
  page.name = site;
  function layer(type, parent, name, x, y, width, height, options = {}) {
    return graph.createNode(type, parent.id, { name, x, y, width, height, fills: [], ...options });
  }
  function text(parent, value, x, y, width, size = 14, options = {}) {
    const str = String(value || '');
    return layer('TEXT', parent, str, x, y, width, size * 1.5, {
      text: str, fontFamily: 'Inter', fontSize: size, fills: paints(ink), textAutoResize: 'HEIGHT', ...options
    });
  }
  const library = layer('FRAME', page, 'Components', 0, 0, 780, 100, { fills: paints(paper) });
  text(library, 'Components', 32, 28, 700, 32);
  const masters = new Map(), palette = new Map(), pictures = new Map(), styles = new Map();
  let boardX = 0, thumbnail, missing = 0;
  async function asset(uri) {
    if (!uri) return null;
    if (!pictures.has(uri)) {
      const pic = await readPicture(uri).catch(() => null);
      if (!pic) missing++;
      pictures.set(uri, pic);
      if (pic) graph.images.set(pic.hash, pic.bytes);
    }
    return pictures.get(uri);
  }
  function picture(parent, name, pic, x, y, w, h) {
    if (!pic) return;
    layer('RECTANGLE', parent, name, x, y, w, h, { fills: [{
      type: 'IMAGE', color: color(paper), opacity: 1, visible: true, imageScaleMode: 'FIT', imageHash: pic.hash
    }] });
  }
  function sample(board, key, name, x, y, width, height, draw) {
    let main = masters.get(key);
    if (!main) {
      main = layer('COMPONENT', library, name, 0, 0, width, height);
      draw(main);
      masters.set(key, main);
    }
    graph.createInstance(main.id, board.id, { x, y, name });
  }

  for (const view of views) {
    const { reference: ref, viewport } = view;
    const mobile = view.device === 'Mobile';
    const content = mobile ? 360 : 680;
    const board = layer('FRAME', page, view.label + ' · ' + view.device, boardX, 0, content + 64, 100, { fills: paints(paper) });
    let y = 32;
    text(board, site, 32, y, content, 32);
    y += 52;
    text(board, (kit.example ? 'Fictional example · ' : '') + view.device + ' · ' + viewport.width + ' × ' + viewport.height, 32, y, content, 16);
    y += 26;
    text(board, view.source, 32, y, content, 13);
    y += 39;
    const shot = await asset(view.preview);
    if (shot) {
      const h = content * shot.image.naturalHeight / shot.image.naturalWidth;
      picture(board, view.device + ' screenshot', shot, 32, y, content, h);
      y += h + 20;
      thumbnail ??= bytesFromDataURL(canvasFor(shot.image, Math.min(360, shot.image.naturalWidth)).toDataURL());
    }
    function heading(title) { y += 20; text(board, title, 32, y, content, 22); y += 40; }
    const colors = (ref.colors || []).filter(c => /^#[0-9a-f]{6}$/i.test(c.hex)).slice(0,10);
    if (colors.length) {
      heading('Colors');
      const cols = mobile ? 3 : 5;
      colors.forEach((c, i) => {
        const hex = c.hex.toUpperCase();
        if (!palette.has(hex)) palette.set(hex, guid(10 + palette.size));
        const w = 100;
        sample(board, 'swatch/' + hex + '/' + w, 'Color / ' + hex, 32 + (i % cols) * Math.floor(content / cols), y + Math.floor(i / cols) * 78, w, 68, main => {
          layer('RECTANGLE', main, hex, 0, 0, w, 40, { fills: paints(hex), strokes:[{...paints('#D9D7DC')[0], weight:1, align:'INSIDE'}], boundVariables: { 'fills/0/color': hex } });
          text(main, hex, 0, 46, w, 13);
        });
      });
      y += Math.ceil(colors.length / cols) * 78;
    }
    if (ref.fonts?.length) heading('Typography');
    for (const f of (ref.fonts || []).slice(0,8)) {
      const metrics = f.evidence?.value || '';
      const size = clamp((/([\d.]+)px/.exec(metrics) || [])[1] || 16, 1, 256);
      const weight = clamp((/weight (\d+)/.exec(metrics) || [])[1] || 400, 100, 900);
      const family = f.rendered?.[0];
      const name = family || f.declared || 'Unspecified';
      const title = f.role + ' · ' + name;
      const specimen = await asset(f.specimen);
      const liveH = family ? Math.ceil(size * 1.5) : 0;
      const sampleH = Math.max(liveH, specimen ? 50 : 0);
      const h = sampleH + 70;
      sample(board, JSON.stringify(['type', title, size, weight, content, specimen?.hash]), 'Type / ' + title, 32, y, content, h, main => {
        if (family) {
          const key = [family, size, weight].join(' / ');
          if (!styles.has(key)) styles.set(key, layer('TEXT', page, key, 0, 0, 100, 50, {
            sharedStyleType:'TEXT', fontFamily:family, fontSize:size, fontWeight:weight
          }));
          text(main, 'Aa', 0, 0, content, size, {fontFamily:family, fontWeight:weight, textStyleId:styles.get(key).id});
        }
        picture(main, 'Captured type specimen', specimen, family ? content / 2 : 0, 0, 150, sampleH);
        text(main, title, 0, sampleH + 2, content, 15);
        text(main, (family ? 'Rendered' : 'Declared in CSS') + ' · ' + size + ' px · weight ' + weight, 0, sampleH + 43, content, 12);
      });
      y += h + 12;
    }
    if (ref.logos?.length) heading('Marks');
    for (const logo of (ref.logos || []).slice(0,6)) {
      const pic = await asset(logo.image);
      const title = logo.label || 'Mark';
      sample(board, JSON.stringify(['mark', logo.asset, title, pic?.hash]), 'Mark / ' + title, 32, y, 240, 106, main => {
        picture(main, 'Original mark', pic, 0, 0, 180, 76);
        text(main, pic ? title : title + ' · image unavailable', 0, 82, 240, 13);
      });
      y += 120;
    }
    if (ref.controls?.length) heading('Controls');
    for (const c of (ref.controls || []).slice(0,6)) {
      const [,,rawW,rawH] = c.box, w = clamp(rawW, 1, 4096), h = clamp(rawH, 1, 4096);
      const st = c.style;
      const name = c.kind + (c.text ? ' / ' + c.text : '');
      const background = ref.colors?.find(c => c.uses?.includes('Page background'))?.hex || paper;
      const mount = layer('FRAME', board, name + ' sample', 32, y, w, h, {fills: paints(background)});
      sample(mount, JSON.stringify([name,w,h,st]), name, 0, 0, w, h, main => {
        main.fills = paints(st.background);
        main.cornerRadius = clamp(st.radius, 0, Math.min(w,h)/2);
        if (st.stroke && color(st.border)) {
          main.strokes = paints(st.border).map(s => ({...s, weight: Number(st.stroke), align:'INSIDE'}));
          main.strokeWeight = Number(st.stroke);
        }
        if (c.text) {
          const size = clamp(st.fontSize || 14, 1, 256);
          text(main, c.text, 0, Math.max(0,(h-size*1.5)/2), w, size, { fills: paints(st.color), textAlignHorizontal:'CENTER', fontWeight: Number(st.weight) || 400 });
        }
      });
      board.width = Math.max(board.width, w + 64);
      y += h + 16;
    }
    const layout = (ref.layout || []).filter(l => l.box?.length === 4).slice(0,12);
    if (layout.length) {
      heading('Layout');
      const scale = Math.min(1,content/viewport.width);
      const w = viewport.width * scale, h = viewport.height * scale;
      sample(board, JSON.stringify(['layout', view.source, view.device, layout]), 'Layout / ' + view.device, 32, y, w, h, main => {
        main.fills = paints('#F6F5F8');
        main.clipsContent = true;
        for (const l of layout) {
          const [x,y,width,height] = l.box.map(n=>n*scale);
          layer('RECTANGLE', main, l.label + ' · ' + l.value, x,y,Math.max(1,width),Math.max(1,height), {
            fills: paints('rgba(80, 65, 112, 0.08)'), strokes: [{...paints('#80768E')[0], weight:1, align:'INSIDE'}]
          });
        }
      });
      y += h;
    }
    board.height = y + 32;
    boardX += board.width + 80;
  }
  library.x = boardX;
  // Keep the masters together in columns beside the captured views.
  let columnX = 32, columnY = 92, columnWidth = 0, bottom = 92;
  for (const main of masters.values()) {
    if (columnY > 92 && columnY + main.height > 2200) {
      columnX += columnWidth + 40;
      columnY = 92;
      columnWidth = 0;
    }
    main.x = columnX;
    main.y = columnY;
    columnWidth = Math.max(columnWidth, main.width);
    columnY += main.height + 22;
    bottom = Math.max(bottom, columnY);
  }
  library.width = Math.max(360, columnX + columnWidth + 32);
  library.height = bottom + 32;
  const bytes = await encode(graph, page, palette, styles, thumbnail);
  return { bytes, missing };
}

async function encode(graph, page, palette, styles, thumbnail) {
  await initCodec();
  const doc = guid(0), canvas = guid(1), resources = guid(2), collection = guid(3), mode = guid(4);
  const position = fractionalPosition;
  const records = [makeDocumentNodeChange(doc,'srgb'), makeCanvasNodeChange(canvas,doc,position(0),page.name)];
  if (palette.size || styles.size) records.push(makeCanvasNodeChange(resources,doc,position(1),'Internal Only Canvas',{internalOnly:true}));
  if (palette.size) {
    records.push({guid:collection, type:'VARIABLE_SET', phase:'CREATED', name:'Measured colors', parentIndex:{guid:resources,position:position(0)}, variableSetModes:[{id:mode,name:'Default',sortPosition:position(0)}]});
    for (const [hex,id] of palette) {
      records.push({guid:id, type:'VARIABLE', phase:'CREATED', name:'Measured/' + hex.slice(1),
        parentIndex:{guid:resources,position:position(id.localID-9)}, variableSetID:{guid:collection}, variableResolvedType:'COLOR',
        variableDataValues:{entries:[{modeID:mode,variableData:{value:{colorValue:color(hex)},dataType:'COLOR',resolvedDataType:'COLOR'}}]}});
    }
  }
  const blobs = [], counter = { value: 10 + palette.size };
  const options = { nodeIdToGuid:new Map(), varIdToGuid:palette };
  let styleIndex = palette.size ? palette.size + 1 : 0;
  for (const style of styles.values()) {
    records.push(...sceneNodeToKiwi(style, resources, styleIndex++, counter, graph, blobs, options));
  }
  const visible = graph.getChildren(page.id).filter(node => !node.sharedStyleType);
  for (const [i, child] of visible.entries()) records.push(...sceneNodeToKiwi(child, canvas, i, counter, graph, blobs, options));
  const message = { type:'NODE_CHANGES', sessionID:0, ackID:0, nodeChanges:records, blobs:blobs.map(bytes => ({bytes})) };
  return writeFigArchive({
    schemaDeflated:deflateSync(getSchemaBytes()), kiwiData:getCompiledSchema().encodeMessage(message),
    thumbnailPNG:thumbnail || bytesFromDataURL('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jxfcAAAAASUVORK5CYII='),
    metaJSON:JSON.stringify({version:1,app:'DesignKit'}),
    images:[...graph.images].map(([hash, data]) => ({name:'images/'+hash, data}))
  });
}
