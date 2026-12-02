// A static preview still opens its sheet. The separate toggle also works on touch.
const toggle = document.querySelector('.unpack-toggle');
if (toggle) {
  toggle.hidden = false;
  toggle.addEventListener('click', () => {
    toggle.setAttribute('aria-pressed', String(toggle.getAttribute('aria-pressed') !== 'true'));
  });
}

const trackPointer = matchMedia('(any-hover:hover) and (prefers-reduced-motion:no-preference)');
for (const stage of document.querySelectorAll('.specimen-stage, .guide-stage')) {
  function follow(event) {
    if (!trackPointer.matches || event.pointerType === 'touch') return;
    const bounds = stage.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width;
    const y = (event.clientY - bounds.top) / bounds.height;
    stage.style.setProperty('--lean', ((x - .5) * 10).toFixed(1) + 'deg');
    stage.style.setProperty('--look-x', (x * 100).toFixed(1) + '%');
    stage.style.setProperty('--look-y', (y * 100).toFixed(1) + '%');
  }
  function reset() {
    for (const name of ['--lean', '--look-x', '--look-y']) stage.style.removeProperty(name);
  }
  stage.addEventListener('pointermove', follow);
  stage.addEventListener('pointerleave', reset);
  trackPointer.addEventListener('change', reset);
}
