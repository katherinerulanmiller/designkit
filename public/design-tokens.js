// A small, editable reference for the selected captured page and viewport.
const genericFamilies = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui',
  'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'emoji', 'math', 'fangsong']);

export function renderedFontNames(font) {
  return (font.rendered || []).filter(name => typeof name === 'string' &&
    /[\p{L}\p{N}]/u.test(name) && !/[\p{Cc}\p{Cf}]/u.test(name)).map(name => name.trim());
}

export function declaredFontNames(font) {
  return String(font.declared || '').match(/"[^"]*"|'[^']*'|[^,]+/g)?.map(name =>
    name.trim().replace(/^(["'])(.*)\1$/, '$2')).filter(name => /^[\p{L}\p{N} _-]+$/u.test(name)) || [];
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
    const families = rendered.length ? rendered.map(quote) : declaredFontNames(font).map(name =>
      genericFamilies.has(name.toLowerCase()) ? name.toLowerCase() : quote(name));
    if (families.length) lines.push('  --font-' + role + ': ' + families.join(', ') + ';' + (rendered.length ? '' : ' /* CSS declaration */'));
    const metrics = /·\s*(\d+(?:\.\d+)?px)\s*·\s*weight\s+(\d+(?:\.\d+)?)$/.exec(font.evidence?.value || '');
    if (metrics) {
      lines.push('  --size-' + role + ': ' + metrics[1] + ';');
      lines.push('  --weight-' + role + ': ' + metrics[2] + ';');
    }
  }
  if (!lines.length) return null;
  const source = new URL(page.source);
  const context = [page.label, page.device, page.viewport?.width && page.viewport.width + ' px'].filter(Boolean).join(' · ');
  const header = example ? 'Fictional example' : source.origin + source.pathname;
  return '/* ' + comment(header + ' · ' + context) + ' */\n:root {\n' + lines.join('\n') + '\n}\n';
}
