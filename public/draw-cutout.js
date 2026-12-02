// Points stay in capture coordinates even when the browser scales the screenshot.
export function drawingSurface(width, height, {onStart, onFinish, onHint}) {
  const ns = 'http://www.w3.org/2000/svg';
  const surface = document.createElementNS(ns, 'svg');
  surface.setAttribute('class', 'cutout-surface');
  surface.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
  surface.setAttribute('preserveAspectRatio', 'none');
  surface.setAttribute('tabindex', '0');
  surface.setAttribute('role', 'group');
  surface.setAttribute('aria-label', 'Trace a cutout. Use arrow keys to move, Space to add a point, and Enter to finish.');
  function shape(tag, attributes) {
    const node = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    surface.append(node);
    return node;
  }
  const edge = shape('path', {class:'cutout-edge'});
  const line = shape('path', {class:'cutout-line'});
  const cursor = shape('circle', {class:'cutout-cursor',r:3,visibility:'hidden'});
  let points = [], pointer = null, dragged = false, closed = false;
  let cursorPoint = [width/2, height/2], down = null;

  function draw() {
    const d = points.length ? 'M' + points.map(p => p.join(',')).join(' L') + (closed ? ' Z' : '') : '';
    edge.setAttribute('d',d);
    line.setAttribute('d',d);
  }
  function reset() {
    if (pointer !== null && surface.hasPointerCapture(pointer)) surface.releasePointerCapture(pointer);
    pointer = null;
    points = [];
    closed = false;
    cursor.setAttribute('visibility','hidden');
    draw();
  }
  function begin() {
    if (closed) reset();
    if (!points.length) onStart();
  }
  function add(point) {
    const last = points.at(-1);
    if (last && last[0] === point[0] && last[1] === point[1]) return;
    if (points.length >= 2048) points = points.filter((_,i) => i % 2 === 0);
    points.push(point);
  }
  function finish() {
    if (closed || !points.length) return;
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    const w = Math.max(...xs)-x, h = Math.max(...ys)-y;
    // Reject a line or a tiny accidental gesture. A self-crossing outline can still enclose area.
    const [ax,ay] = points[0];
    const far = points.reduce((best,p) => Math.hypot(p[0]-ax,p[1]-ay)>Math.hypot(best[0]-ax,best[1]-ay) ? p : best);
    const area = points.some(([px,py]) => Math.abs((far[0]-ax)*(py-ay)-(far[1]-ay)*(px-ax)) >= 8);
    if (w < 2 || h < 2 || !area) {
      onHint('Enclose an area. Add another point or start again.');
      return;
    }
    closed = true;
    draw();
    onFinish({x,y,w,h}, points.map(p => [...p]));
  }
  function at(e) {
    const box = surface.getBoundingClientRect();
    return [Math.max(0,Math.min(width,Math.round((e.clientX-box.left)*width/box.width))),
      Math.max(0,Math.min(height,Math.round((e.clientY-box.top)*height/box.height)))];
  }
  surface.onpointerdown = e => {
    if (pointer !== null || !e.isPrimary || e.button !== 0) return;
    begin();
    pointer = e.pointerId;
    dragged = false;
    down = [e.clientX,e.clientY];
    surface.setPointerCapture(pointer);
    cursor.setAttribute('visibility','hidden');
    add(at(e));
    draw();
  };
  surface.onpointermove = e => {
    if (e.pointerId !== pointer) return;
    if (!dragged && Math.hypot(e.clientX-down[0],e.clientY-down[1]) < 3) return;
    dragged = true;
    add(at(e));
    draw();
  };
  surface.onpointerup = e => {
    if (e.pointerId !== pointer) return;
    add(at(e));
    surface.releasePointerCapture(pointer);
    pointer = null;
    if (dragged) finish();
    else { draw(); onHint('Tap around the edges, then choose Finish outline.'); }
  };
  function cancelPointer(e) {
    if (e.pointerId !== pointer) return;
    reset();
    onStart();
    onHint('Drawing interrupted. Trace the detail again.');
  }
  surface.onpointercancel = cancelPointer;
  surface.onlostpointercapture = cancelPointer;
  surface.onkeydown = e => {
    const moves = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    if (!moves[e.key] && e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (e.key === 'Enter') { finish(); return; }
    if (e.key === ' ') { begin(); add([...cursorPoint]); draw(); onHint('Move to the next point. Press Enter to finish.'); }
    else {
      const step = e.shiftKey ? 1 : Math.max(1,Math.round(width/50));
      const [dx,dy] = moves[e.key];
      cursorPoint = [Math.max(0,Math.min(width,cursorPoint[0]+dx*step)),Math.max(0,Math.min(height,cursorPoint[1]+dy*step))];
    }
    cursor.setAttribute('cx',cursorPoint[0]);
    cursor.setAttribute('cy',cursorPoint[1]);
    cursor.setAttribute('visibility','visible');
  };
  return {surface, reset, finish};
}
