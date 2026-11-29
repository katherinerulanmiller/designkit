// Finds the most common colors in an uploaded image by counting its pixels in the browser.
// Nothing is uploaded. Results are proposals: the person confirms which ones are real brand colors.

export function normalizeHex(value) {
  let v = String(value || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(v)) v = v.split('').map((c) => c + c).join('');
  return /^[0-9a-f]{6}$/i.test(v) ? `#${v.toUpperCase()}` : null;
}

const toHex = (r, g, b) => '#' + [r, g, b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('').toUpperCase();
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const timer = setTimeout(() => reject(new Error('This image took too long to open.')), 5000);
    img.onload = () => { clearTimeout(timer); resolve(img); };
    img.onerror = () => { clearTimeout(timer); reject(new Error('This image could not be opened.')); };
    img.src = src;
  });
}

// Returns up to `max` colors as [{ hex, share }] where share is the percent of counted pixels.
// White and transparent areas are skipped because they are usually background.
export async function extractColors(src, max = 5, { includeWhite = false } = {}) {
  const img = await loadImage(src);
  const size = 120;
  const scale = Math.min(1, size / Math.max(img.naturalWidth || size, img.naturalHeight || size));
  const w = Math.max(1, Math.round((img.naturalWidth || size) * scale));
  const h = Math.max(1, Math.round((img.naturalHeight || size) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  const buckets = new Map();
  let counted = 0;
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
    if (a < 128) continue;
    if (!includeWhite && r > 244 && g > 244 && b > 244) continue;
    const key = (r >> 4) << 8 | (g >> 4) << 4 | (b >> 4);
    const bk = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
    bk.n += 1; bk.r += r; bk.g += g; bk.b += b;
    buckets.set(key, bk);
    counted += 1;
  }
  if (!counted) return [];

  const ranked = [...buckets.values()]
    .map((bk) => ({ rgb: [bk.r / bk.n, bk.g / bk.n, bk.b / bk.n], n: bk.n }))
    .sort((a, b) => b.n - a.n);

  // Merge near-identical shades (anti-aliasing, gradients) into one color.
  const merged = [];
  for (const c of ranked) {
    const near = merged.find((m) => dist(m.rgb, c.rgb) < 48);
    if (near) near.n += c.n; else merged.push({ ...c });
  }
  return merged
    .sort((a, b) => b.n - a.n)
    .filter((c) => c.n / counted >= 0.02)
    .slice(0, max)
    .map((c) => ({ hex: toHex(...c.rgb), share: Math.round((c.n / counted) * 100) }));
}

// Downscale an image for a small, storable thumbnail.
export async function thumbnail(src, maxSide = 360) {
  const img = await loadImage(src);
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.82);
}

export function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('The file could not be read.'));
    r.readAsDataURL(file);
  });
}
