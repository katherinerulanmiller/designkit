import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Exercise the downloaded plugin's actual entry point with an in-memory Figma document.
const nodes = [], variables = [], messages = [];
function node(type) {
  const n = { type, children: [], width: 100, height: 100,
    resize(w,h) { this.width = w; this.height = h; },
    appendChild(child) { this.children.push(child); },
    createInstance() { return { ...node('INSTANCE'), main: this }; },
    rescale() {}, remove() { this.removed = true; },
    async setTextStyleIdAsync(id) { this.textStyleId = id; },
  };
  nodes.push(n);
  return n;
}
const original = node('PAGE');
const figma = {
  currentPage: original, showUI() {}, async setCurrentPageAsync(p) { this.currentPage = p; },
  ui: { postMessage(m) { messages.push(m.status); } }, viewport: { scrollAndZoomIntoView() {} },
  async loadFontAsync() {}, async listAvailableFontsAsync() { return [{ fontName: { family:'Georgia', style:'Regular' } }]; },
  createPage: () => node('PAGE'), createFrame: () => node('FRAME'), createText: () => node('TEXT'),
  createTextStyle: () => ({ ...node('STYLE'), id:'text-style' }), createRectangle: () => node('RECTANGLE'),
  createComponent: () => node('COMPONENT'), createImage: () => ({hash:'original-image'}), base64Decode: s => Buffer.from(s,'base64'),
  variables: {
    createVariableCollection: () => ({ defaultModeId:'default', remove() {} }),
    createVariable(name) { const v = { name, setValueForMode(_mode, value) { this.value = value; } }; variables.push(v); return v; },
    setBoundVariableForPaint(paint, _property, v) { return { ...paint, variable:v }; },
  },
};
const code = fs.readFileSync(new URL('../../public/designkit-import.js', import.meta.url), 'utf8');
vm.runInNewContext(code, { figma });
const reference = {
  title:'Fixture', colors:[{hex:'#182048', uses:['Heading text']}],
  fonts:[{role:'Heading', rendered:['Georgia'], evidence:{value:'Georgia rendered · 32px · weight 400'}}],
  logos:[{label:'Site icon', asset:'https://fixture.example/icon.png', image:'data:image/png;base64,AA=='}],
  controls:[{kind:'Button',text:'Join',box:[0,0,80,40],value:'80 × 40 px',
    style:{font:'Georgia',fontSize:16,color:'rgb(24, 32, 72)',background:'rgba(0, 0, 0, 0)',stroke:0,radius:4}}],
  layout:[{label:'nav',value:'flex',box:[0,0,100,40]}],
};
const kit = {format:'designkit/1',pages:['Desktop','Mobile'].map(device => ({
  device,label:'Home',source:'https://fixture.example/',viewport:{width:device==='Mobile'?390:1100,height:750},reference,
  preview:'data:image/jpeg;base64,AA==',
}))};
kit.pages[1].reference={...reference,layout:[{label:'nav',value:'flex',box:[-390,0,390,844]}]};
try {
  await figma.ui.onmessage({type:'import',kit});
  assert.match(messages.at(-1),/^2 sheets/);
  assert.equal(variables.length,1);
  assert.equal(nodes.filter(n=>n.type==='COMPONENT' && n.name==='Button / Join').length,1);
  assert.equal(nodes.find(n=>n.name==='Button / Join').children[0].characters,'Join');
  assert.ok(nodes.some(n=>n.textStyleId==='text-style'));
  assert.ok(nodes.some(n=>n.fills?.[0]?.imageHash==='original-image'));
  assert.ok(nodes.some(n=>n.fills?.[0]?.variable===variables[0]));
  assert.ok(nodes.filter(n=>n.type==='INSTANCE').length>=10);
  assert.ok(nodes.some(n=>n.characters==='nav · offscreen at x -390 px'));
  console.log('PASS  Figma plugin creates native components, shared palette, text styles, original image fills and both sheets');

  const before=figma.currentPage;
  const invalid=structuredClone(kit); invalid.pages[1].reference.controls=[{kind:'Button'}];
  await figma.ui.onmessage({type:'import',kit:invalid});
  assert.match(messages.at(-1),/Import failed/);
  assert.equal(figma.currentPage,before);
  assert.ok(nodes.some(n=>n.type==='PAGE' && n.removed));
  console.log('PASS  an interrupted Figma import cleans up its new page and restores the previous document view');
} catch(error) {
  console.error(error.message);
  console.log('FAIL  Figma import'); process.exitCode=1;
}
