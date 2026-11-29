// WCAG contrast math, used to give the Critic measured numbers instead of guesses.
function luminance(hex) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
// The pairs that matter most for posts, with a plain-language rating.
export function contrastReport(kit) {
  const by = (role) => kit.palette.colors.find((c) => c.role === role);
  const pairs = [['neutral', 'dominant'], ['dominant', 'neutral'], ['dominant', 'secondary'], ['neutral', 'secondary'], ['accent', 'dominant'], ['accent', 'neutral']];
  return pairs.map(([fg, bg]) => {
    const r = contrastRatio(by(fg).hex, by(bg).hex);
    const rating = r >= 7 ? 'fine for any text' : r >= 4.5 ? 'fine for body text' : r >= 3 ? 'large text only' : 'shapes only, not text';
    return { text: fg, on: bg, ratio: Math.floor(r * 10) / 10, rating };
  });
}

// Mix two hex colors: t = share of a.
export function mix(a, b, t) {
  return '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * t + parseInt(b.slice(i, i + 2), 16) * (1 - t)).toString(16).padStart(2, '0')).join('').toUpperCase();
}
// A readable text color on bg: the preferred one if it reaches 4.5:1, else the best candidate, else black or white.
export function readable(bg, preferred, candidates = []) {
  if (preferred && contrastRatio(bg, preferred) >= 4.5) return { hex: preferred, adjusted: false };
  const best = [...candidates, '#111111', '#FFFFFF'].filter(Boolean).reduce((a, b) => (contrastRatio(bg, b) > contrastRatio(bg, a) ? b : a));
  return { hex: best, adjusted: true };
}

// Brand board colors (same rules as public/brand-board.js): paper is the lightest kit color,
// tiles use the other kit colors, and text prefers kit colors (3:1 for display type).
export function pickOn(bg, options, min = 4.5) {
  const kitPick = options.filter(Boolean).filter((c) => c !== bg).sort((a, b) => contrastRatio(bg, b) - contrastRatio(bg, a))[0];
  if (kitPick && contrastRatio(bg, kitPick) >= min) return kitPick;
  return contrastRatio(bg, '#111111') >= contrastRatio(bg, '#FFFFFF') ? '#111111' : '#FFFFFF';
}
export function boardColors(kit) {
  const by = Object.fromEntries(kit.palette.colors.map((c) => [c.role, c.hex.toUpperCase()]));
  const all = ['dominant', 'secondary', 'accent', 'neutral'].map((r) => by[r]).filter(Boolean);
  const paper = [...all].sort((a, b) => contrastRatio(b, '#000000') - contrastRatio(a, '#000000'))[0];
  const off = all.filter((c) => c !== paper);
  return { all, paper, tiles: [off[0] || all[0], off[1] || all[1], off[2] || all[2]], by };
}
