import { icon, initGalleryControls } from './ui.js';
import { pricing } from './marketing.js';
import { revealOnScroll } from './scroll-reveal.js';

const root = document.querySelector('#app');
const demoOnly = document.documentElement.hasAttribute('data-demo-only');
initGalleryControls(root);
revealOnScroll(root);
root.addEventListener('click', event => {
  const target = event.target.closest('button');
  if (!target) return;
  const { dataset } = target;
  if ('stripToggle' in dataset) {
    const paused = target.closest('.feature-strip').classList.toggle('paused');
    target.setAttribute('aria-label', paused ? 'Retomar faixa de recursos' : 'Pausar faixa de recursos');
    target.innerHTML = icon(paused ? 'play' : 'pause',16);
  }
  if (dataset.billing) {
    document.querySelector('#pricing-content').innerHTML = pricing(dataset.billing,demoOnly);
    document.querySelector('[data-billing="' + dataset.billing + '"]').focus();
  }
});
