// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { ReadApp } from './app.svelte';

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); localStorage.clear(); });
function reader() {
	return new ReadApp({ translations: [], sections: [], translation: 'kjv', chapter: 0,
		content: { index: 0, book: 0, chapter: 1, status: { type: 'ready' }, bookName: 'Genesis', bookTitle: 'Genesis', blocks: [] },
		label: 'Genesis 1', short: 'Gen 1' });
}
function hide(hidden: boolean) {
	vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
	document.dispatchEvent(new Event('visibilitychange'));
}

it('pauses a toast while the tab is hidden and gives it the rest of its time after', () => {
	vi.useFakeTimers();
	const app = reader();
	app.toastNow('Saved');
	vi.advanceTimersByTime(1000);
	hide(true);
	vi.advanceTimersByTime(60_000);
	expect(app.toasts.map((t) => t.text)).toEqual(['Saved']);
	hide(false);
	vi.advanceTimersByTime(2900);
	expect(app.toasts).toHaveLength(1);
	vi.advanceTimersByTime(200);
	expect(app.toasts).toHaveLength(0);
});

it('stops the clock of a toast dismissed by hand', () => {
	vi.useFakeTimers();
	const app = reader();
	app.toastKeyed('bookmark', 'Bookmarked');
	app.dismissToast(app.toasts[0].id);
	app.toastNow('Next');
	vi.advanceTimersByTime(3999);
	expect(app.toasts.map((t) => t.text)).toEqual(['Next']);
});
