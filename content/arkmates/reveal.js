// Apply motion only after observing each element, leaving the page usable without JS.
if ('IntersectionObserver' in window) {
  const items = document.querySelectorAll(
    '.split > div > :not(ol), .split li, figure > *, #downloads > *'
  )
  const threshold = .12
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const above = entry.boundingClientRect.top < 0
      entry.target.dataset.reveal = entry.intersectionRatio >= threshold
        ? 'visible' : above ? 'above' : 'below'
    }
    // Set the initial state before enabling transitions, including deep links.
    if (!document.documentElement.hasAttribute('data-motion-ready')) {
      requestAnimationFrame(() => document.documentElement.setAttribute('data-motion-ready', ''))
    }
  }, { rootMargin: '-32px 0px', threshold })
  items.forEach(item => observer.observe(item))
}
