export function revealOnScroll(root) {
  if (!('IntersectionObserver' in window)) return;
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('scroll-enter');
      observer.unobserve(entry.target);
    }
  });
  for (const element of root.querySelectorAll('.section-heading h2, [data-scroll-reveal]')) {
    observer.observe(element);
  }
}
