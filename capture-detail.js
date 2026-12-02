// A frame maps document CSS coordinates to the pixels in one captured image.
export function captureFrames(page) {
  const frames = [];
  const box = page.previewBox || [0, 0, page.viewport?.width, page.viewport?.height];
  const ambiguousMobile = !page.previewBox && page.device === 'Mobile' && page.size?.[0] > box[2];
  if (page.preview && !ambiguousMobile) frames.push({src:page.preview, box});
  if (page.screenshot && page.size) frames.push({src:page.screenshot, box:[0, 0, ...page.size]});
  return frames.filter(frame => frame.box.every(Number.isFinite) && frame.box[2] > 0 && frame.box[3] > 0);
}

export function intersection(box, frame) {
  if (!box || box.length !== 4 || !box.every(Number.isFinite)) return null;
  const [left, top, width, height] = box;
  const [fx, fy, fw, fh] = frame.box;
  const x = Math.max(left, fx), y = Math.max(top, fy);
  const w = Math.min(left + width, fx + fw) - x, h = Math.min(top + height, fy + fh) - y;
  return w > 0 && h > 0 ? {x:x-fx, y:y-fy, w, h} : null;
}

export function cropImage(image, frame, region, outline) {
  const {x, y, w, h} = region;
  const sx = image.naturalWidth / frame.box[2], sy = image.naturalHeight / frame.box[3];
  const scale = Math.min(1, 900 / (w*sx), 540 / (h*sy));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w*sx*scale));
  canvas.height = Math.max(1, Math.round(h*sy*scale));
  const ctx = canvas.getContext('2d');
  if (outline) {
    ctx.beginPath();
    for (const [i, [px,py]] of outline.entries()) {
      const cx = (px-x)*canvas.width/w, cy = (py-y)*canvas.height/h;
      if (i === 0) ctx.moveTo(cx,cy);
      else ctx.lineTo(cx,cy);
    }
    ctx.closePath();
    ctx.clip('evenodd');
  }
  ctx.drawImage(image, x*sx, y*sy, w*sx, h*sy, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

export async function measuredCrop(page, box) {
  const candidates = captureFrames(page).map(frame => ({frame, region:intersection(box, frame)}))
    .filter(({region}) => region).sort((a,b) => b.region.w*b.region.h - a.region.w*a.region.h);
  for (const {frame, region} of candidates) {
    try {
      const image = new Image();
      image.src = frame.src;
      await image.decode();
      return {image:cropImage(image, frame, region), partial:region.w < box[2] || region.h < box[3]};
    } catch { /* Try the other capture if this one could not be decoded. */ }
  }
  return null;
}
