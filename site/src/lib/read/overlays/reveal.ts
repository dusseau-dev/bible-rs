/**
 * Cards rise into place the first time they scroll into view, once per opening of the study.
 * `seen` holds the keys already revealed, so a card that re-renders (a category switch) stays put.
 * With reduced motion, or without IntersectionObserver, cards are simply shown.
 */
export function reveal(node: HTMLElement, { key, seen }: { key: string; seen: Set<string> }) {
	const still = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.hasAttribute('data-reduce-motion');
	if (still || seen.has(key) || typeof IntersectionObserver === 'undefined') {
		node.classList.add('revealed');
		seen.add(key);
		return;
	}
	const observer = new IntersectionObserver(([entry]) => {
		if (!entry?.isIntersecting) return;
		node.classList.add('revealed');
		seen.add(key);
		observer.disconnect();
	}, { root: node.closest('.content') });
	observer.observe(node);
	return { destroy: () => observer.disconnect() };
}
