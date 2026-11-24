const clamp = (value) => Math.max(0, Math.min(1, value));

function splitHeading(title) {
  title.setAttribute('aria-label', title.innerText.replace(/\s+/g, ' ').trim());
  title.classList.add('scroll-title');
  const walker = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
  const texts = [];
  while (walker.nextNode()) texts.push(walker.currentNode);
  const glyphs = [];
  for (const node of texts) {
    const fragment = document.createDocumentFragment();
    for (const part of node.textContent.split(/(\s+)/u).filter(Boolean)) {
      if (/^\s+$/u.test(part)) {
        fragment.append(part);
        continue;
      }
      const word = document.createElement('span');
      word.className = 'scroll-word';
      word.setAttribute('aria-hidden', 'true');
      for (const character of part) {
        const glyph = document.createElement('span');
        glyph.textContent = character;
        word.append(glyph);
        glyphs.push(glyph);
      }
      fragment.append(word);
    }
    node.replaceWith(fragment);
  }
  const center = (glyphs.length - 1) / 2 || 1;
  glyphs.forEach((glyph, index) => {
    const distance = Math.abs(index - center) / center;
    glyph.style.setProperty('--glyph-depth', (.25 + distance * .75).toFixed(3));
  });
}

export function revealOnScroll(root) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const titles = root.querySelectorAll('.section-heading h2');
  const blocks = new WeakMap();
  let frame;

  const update = () => {
    frame = undefined;
    if (motion.matches) return;
    const viewport = document.documentElement;
    const height = viewport.clientHeight;
    const remainingScroll = Math.max(0, viewport.scrollHeight - height - window.scrollY);
    const headingUpdates = Array.from(titles, title => [
      title, clamp((title.getBoundingClientRect().top - height * .59) / (height * .36))
    ]);
    const blockUpdates = [];

    for (const block of root.querySelectorAll('[data-scroll-reveal]')) {
      const previous = blocks.get(block);
      if (previous?.complete) continue;

      // A shared anchor keeps the Coverflow rotation out of the scroll calculation.
      const anchor = block.closest('[data-scroll-anchor]');
      const top = anchor ? anchor.getBoundingClientRect().top : block.getBoundingClientRect().top - (previous?.offset ?? 0);
      const stagger = Number(block.dataset.scrollReveal) * 12;
      const start = height - stagger;
      // Finish near the end of the page even if the block cannot reach the usual cutoff.
      const end = Math.max(height * .72 - stagger, Math.min(start - 1, top - remainingScroll + 16));
      const progress = (anchor ?? block).matches(':focus-within') || remainingScroll <= 1
        ? 1
        : clamp((start - top) / (start - end));
      if (progress === previous?.progress) continue;
      const eased = 1 - (1 - progress) ** 2;
      blockUpdates.push({block, progress, opacity:eased, offset:(1 - eased) * 18, complete:progress === 1});
    }

    for (const [title, progress] of headingUpdates) title.style.setProperty('--scroll-reveal', progress.toFixed(3));
    for (const {block, ...state} of blockUpdates) {
      blocks.set(block, state);
      if (state.complete) {
        block.style.removeProperty('--reveal-opacity');
        block.style.removeProperty('--reveal-translate');
      } else {
        block.style.setProperty('--reveal-opacity', state.opacity.toFixed(3));
        block.style.setProperty('--reveal-translate', '0 ' + state.offset + 'px');
      }
    }
  };

  const schedule = () => { frame ??= requestAnimationFrame(update); };
  function syncMotion() {
    if (!motion.matches) {
      for (const title of titles) {
        if (!title.classList.contains('scroll-title')) splitHeading(title);
      }
    }
    schedule();
  }
  motion.addEventListener('change', syncMotion);
  addEventListener('scroll', schedule, {passive:true});
  addEventListener('resize', schedule);
  root.addEventListener('focusin', schedule);
  root.addEventListener('toggle', schedule, true);
  document.fonts?.ready.then(schedule);
  syncMotion();
}
