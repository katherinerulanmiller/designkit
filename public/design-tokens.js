// A small, editable reference for the selected captured page and viewport.
export function renderedFontNames(font) {
  return (font.rendered || []).filter(name => typeof name === 'string' &&
    /[\p{L}\p{N}]/u.test(name) && !/[\p{Cc}\p{Cf}]/u.test(name)).map(name => name.trim());
}

// Early captures stored just the first 200 characters. Only offer complete
// family names from those records, even when the cut fell inside a quote.
export function capturedFontStack(font) {
  const raw = String(font.declared || '');
  const partial = font.declaredComplete === false || (font.declaredComplete == null && raw.length === 200);
  if (!partial) return {value:raw, partial};
  let quote = '', lastComma = -1;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '\\') { i++; continue; }
    if (quote) { if (raw[i] === quote) quote = ''; }
    else if (raw[i] === '"' || raw[i] === "'") quote = raw[i];
    else if (raw[i] === ',') lastComma = i;
  }
  return {value:lastComma < 0 ? '' : raw.slice(0,lastComma).trim(), partial};
}

export function declaredFontNames(font) {
  return capturedFontStack(font).value.match(/"[^"]*"|'[^']*'|[^,]+/g)?.map(name =>
    name.trim().replace(/^(["'])(.*)\1$/, '$2')).filter(name => /^[\p{L}\p{N} _-]+$/u.test(name)) || [];
}

function fontMetrics(font) {
  return /·\s*(\d+(?:\.\d+)?px)\s*·\s*weight\s+(\d+(?:\.\d+)?)$/.exec(font.evidence?.value || '');
}

export function measuredFontStyle(font) {
  const metrics = fontMetrics(font);
  const {value, partial} = capturedFontStack(font);
  let family = '';
  if (typeof document !== 'undefined') {
    const declaration = document.createElement('span').style;
    declaration.fontFamily = value;
    family = declaration.fontFamily;
  } else if (/^[\p{L}\p{N} _,.'"()-]+$/u.test(value)) {
    family = value;
  }
  const lines = [];
  if (family) lines.push('font-family: ' + family + ';');
  if (metrics) lines.push('font-size: ' + metrics[1] + ';', 'font-weight: ' + metrics[2] + ';');
  return {family, partial, size:metrics?.[1], weight:metrics?.[2], css:lines.join('\n')};
}

export function designTokens(page, example = false) {
  const lines = [];
  const comment = value => String(value).replaceAll('*/', '* /').replace(/[\r\n]/g, ' ');
  const quote = value => '"' + value.replace(/["\\\x00-\x1f\x7f]/g,
    ch => '\\' + ch.charCodeAt(0).toString(16) + ' ') + '"';

  for (const [index, color] of page.reference.colors.entries()) {
    if (!/^#[0-9a-f]{6}$/i.test(color.hex)) continue;
    const uses = (color.uses || []).join(', ');
    lines.push('  --color-' + (index + 1) + ': ' + color.hex + ';' + (uses ? ' /* ' + comment(uses) + ' */' : ''));
  }
  for (const font of page.reference.fonts) {
    const role = font.role.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!role) continue;
    const rendered = renderedFontNames(font);
    const {family, partial, size, weight} = measuredFontStyle(font);
    const stack = family || rendered.map(quote).join(', ');
    const note = rendered.length ? 'Rendered: ' + rendered.join(', ') : 'CSS declaration';
    if (stack) lines.push('  --font-' + role + ': ' + stack + '; /* ' + comment(note + (partial ? ' · partial CSS stack' : '')) + ' */');
    if (size && weight) {
      lines.push('  --size-' + role + ': ' + size + ';');
      lines.push('  --weight-' + role + ': ' + weight + ';');
    }
  }
  if (!lines.length) return null;
  const source = new URL(page.source);
  const context = [page.label, page.device, page.viewport?.width && page.viewport.width + ' px'].filter(Boolean).join(' · ');
  const header = example ? 'Fictional example' : source.origin + source.pathname;
  return '/* ' + comment(header + ' · ' + context) + ' */\n:root {\n' + lines.join('\n') + '\n}\n';
}
