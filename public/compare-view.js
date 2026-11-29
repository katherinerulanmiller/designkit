// One visual comparison per scan. Closing the dialog keeps the current run and selection.
export function createComparisonView(dialog, el) {
  const get = selector => dialog.querySelector(selector);
  const status = get('[role=status]'), choices = get('.compare-choices'), pair = get('.compare-pair');
  const retry = get('.compare-retry');
  let current = null;
  get('.compare-close').onclick = () => dialog.close();
  retry.onclick = () => { if (current) load(current); };

  function select(session, index) {
    const change = session.changes[index];
    Array.from(choices.children).forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
    session.frames.forEach((frame, i) => {
      const [x, y, w, h] = i === 0 ? change.desktopBox : change.mobileBox;
      const { width, height } = frame.viewport;
      const figure = pair.children[i], marker = figure.querySelector('.compare-mark');
      Object.assign(marker.style, { left: x / width * 100 + '%', top: y / height * 100 + '%',
        width: w / width * 100 + '%', height: h / height * 100 + '%' });
      marker.hidden = false;
      marker.dataset.tag = x + w <= width * .90 ? 'right' : y >= height * .10 ? 'above' : 'none';
      marker.firstChild.textContent = String(index + 1);
      figure.querySelector('.compare-note').textContent = i === 0 ? change.desktopNote : change.mobileNote;
    });
  }

  function showResult(session, changes, message) {
    session.changes = changes;
    if (!changes.length) {
      status.textContent = 'No changes were confirmed for these screenshots.';
      return;
    }
    status.textContent = message;
    choices.replaceChildren(...changes.map((change, i) =>
      el('button', { type: 'button', 'aria-pressed': 'false', onclick: () => select(session, i) },
        el('span', { 'aria-hidden': 'true' }, String(i+1)), change.title)));
    select(session, 0);
  }

  async function load(session) {
    if (session.pending || session.changes !== null) return;
    session.pending = true;
    retry.hidden = true;
    status.textContent = 'Finding visible changes…';
    try {
      const response = await fetch('/api/scout/compare', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scanId: session.id, confirmed: true }) });
      const start = await response.json();
      if (!response.ok) throw new Error(start.error?.message || 'Could not start the comparison.');
      const until = Date.now() + 240000;
      while (current === session && Date.now() < until) {
        const poll = await fetch('/api/jobs/' + encodeURIComponent(start.jobId));
        if (!poll.ok) throw new Error('Comparison status is unavailable.');
        const job = await poll.json();
        if (session !== current) return;
        if (job.error) throw new Error(job.error.message);
        if (job.done) {
          showResult(session, job.result.changes, 'Checked by the Visual Evidence Reviewer');
          return;
        }
        status.textContent = job.timeline?.[0]?.label || 'Finding visible changes…';
        await new Promise(resolve => setTimeout(resolve, 800));
      }
      if (current === session) throw new Error('This comparison is taking longer. Check it again.');
    } catch (err) {
      if (session === current) {
        status.textContent = err.message;
        retry.hidden = false;
      }
    } finally { session.pending = false; }
  }

  return {
    reset(id, frames, example) {
      if (dialog.open) dialog.close();
      current = frames ? { id, frames, changes: null, pending: false } : null;
      choices.replaceChildren();
      pair.replaceChildren();
      status.textContent = '';
      retry.hidden = true;
      if (!current) return;
      get('.compare-source').textContent = example ? 'Fictional example · ' + example : new URL(frames[0].source).hostname;
      for (const frame of frames) {
        pair.append(el('figure', {}, el('figcaption', {}, frame.device,
          el('small', {}, frame.viewport.width + ' × ' + frame.viewport.height)),
          el('div', { class: 'compare-image' }, el('img', { src: frame.preview, alt: frame.device + ' homepage capture' }),
            el('span', { class: 'compare-mark', hidden: '', 'aria-hidden': 'true' }, el('b'))),
          el('p', { class: 'compare-note' })));
      }
    },
    openSaved(record, name) {
      this.reset(null, record.frames, false);
      showResult(current, record.changes, 'Saved ' + name + ' comparison · ' + record.date + ' · Checked by the Visual Evidence Reviewer');
      dialog.showModal();
    },
    open() {
      if (!current) return;
      if (!dialog.open) dialog.showModal();
      load(current);
    },
  };
}
