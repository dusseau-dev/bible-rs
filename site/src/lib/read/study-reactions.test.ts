// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { ReadApp } from './app.svelte';
import { SETTINGS_KEY } from './settings';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });
function reader() {
	const app = new ReadApp({ translations: [], sections: [], translation: 'kjv', chapter: 0,
		content: { index: 0, book: 0, chapter: 1, status: { type: 'ready' }, bookName: 'Genesis', bookTitle: 'Genesis', blocks: [] },
		label: 'Genesis 1', short: 'Gen 1' });
	app.adopt('kjv');
	return app;
}

it('restores liked and saved research items after recreating the reader', () => {
	const first = reader();
	first.researchReactions.toggle('liked', 'history-item');
	first.researchReactions.toggle('saved', 'academic-item');
	const reopened = reader();
	expect(reopened.researchReactions.liked.has('history-item')).toBe(true);
	expect(reopened.researchReactions.saved.has('academic-item')).toBe(true);
	reopened.researchReactions.toggle('saved', 'academic-item');
	expect(reader().researchReactions.saved.has('academic-item')).toBe(false);
});

it('reports unavailable storage without falsely marking a research item as saved', () => {
	const app = reader();
	vi.stubGlobal('localStorage', { setItem: () => { throw new Error('Storage full'); } });
	app.researchReactions.toggle('saved', 'history-item');
	expect(app.researchReactions.saved.has('history-item')).toBe(false);
	expect(app.toasts.some(toast => toast.text.includes("Couldn't save"))).toBe(true);
});

it('ignores malformed reaction entries in old settings', () => {
	localStorage.setItem(SETTINGS_KEY, JSON.stringify({ researchReactions: { liked: ['valid', 4, null], saved: 'invalid' } }));
	const app = reader();
	expect([...app.researchReactions.liked]).toEqual(['valid']);
	expect([...app.researchReactions.saved]).toEqual([]);
});
