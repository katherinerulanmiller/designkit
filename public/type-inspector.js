import {measuredCrop} from './capture-detail.js';
import {measuredFontStyle, renderedFontNames} from './design-tokens.js';

export function typeActions(page, font, selection, el, board) {
  const loadCrop = () => measuredCrop(page, font.evidence?.box);
  const save = () => board.saveButton(page, selection, async () => (await loadCrop())?.image);
  async function open() {
    const rendered = renderedFontNames(font);
    const {family, partial, size, weight, css} = measuredFontStyle(font);
    const close = el('button', {class:'board-close', type:'button'}, 'Close');
    const source = new URL(page.source);
    const field = (label, value) => [el('dt', {}, label), el('dd', {}, value)];
    const figure = el('figure', {class:'type-crop'}, el('figcaption', {role:'status'}, 'Opening capture…'));
    const actions = el('div', {class:'type-actions'});
    const cssFallback = el('pre', {class:'type-css', hidden:''}, css);
    if (css) {
      const copy = el('button', {class:'board-close', type:'button'}, 'Copy CSS');
      copy.onclick = async () => {
        try { await navigator.clipboard.writeText(css); copy.textContent = 'Copied'; }
        catch { cssFallback.hidden = false; copy.textContent = 'Select CSS below'; }
      };
      actions.append(copy);
    }
    const dialog = el('dialog', {class:'type-inspector', 'aria-labelledby':'type-title'},
      el('header', {class:'board-header'}, el('h2', {id:'type-title'}, font.role), close),
      el('p', {class:'type-source'}, el('a', {href:source.href, target:'_blank', rel:'noopener noreferrer'}, source.hostname),
        ' · ' + [page.label, page.device || 'Desktop'].filter(Boolean).join(' · ')),
      figure, el('dl', {class:'type-facts'},
        ...field('Rendered font', rendered.join(', ') || 'Unverified'),
        ...field(partial ? 'Declared in CSS (partial)' : 'Declared in CSS', family || 'Unavailable'),
        ...field('Size', size || 'Unavailable'), ...field('Weight', weight || 'Unavailable')),
      actions, cssFallback);
    document.body.append(dialog);
    close.onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    dialog.showModal();
    const crop = await loadCrop();
    if (!dialog.open) return;
    if (crop) {
      const caption = crop.partial ? 'Visible part of the measured area' : 'From the captured page';
      figure.replaceChildren(el('img', {src:crop.image, alt:font.evidence?.sampleText || font.role + ' area from the website'}),
        el('figcaption', {}, caption));
      const download = el('a', {href:crop.image, download:source.hostname + '-' + (page.device || 'Desktop').toLowerCase() +
        '-' + font.role.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.png'}, 'Download crop');
      actions.append(download);
    } else {
      figure.replaceChildren(el('figcaption', {}, 'No screenshot covers this measurement.'));
    }
    const pin = board.saveButton(page, {...selection, image:crop?.image});
    if (pin) actions.append(pin);
  }
  return {save, open};
}
