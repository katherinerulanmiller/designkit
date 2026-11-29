// A small, editable reference for the selected captured page and viewport.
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
    const families = font.rendered.filter(name => typeof name === 'string' && name.trim());
    if (families.length) lines.push('  --font-' + role + ': ' + families.map(quote).join(', ') + ';');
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
