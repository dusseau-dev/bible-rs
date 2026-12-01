import { describe, expect, it, vi } from 'vitest';
import { createStudyCache, KEEP_MS, MAX_KEPT, needsRefresh, studyKey, type KeptStudy, type StudyStore } from './study-cache';
import type { StudyResult } from './study';

const result = (reference: string, extra: Partial<StudyResult> = {}): StudyResult => ({ reference, passageText: '', contextText: '', sources: [], terms: [], claims: [], videos: [], papers: [], guide: [], testimonials: [], answer: null, ...extra });
function memoryStore(): StudyStore & { data: Map<string, KeptStudy> } {
	const data = new Map<string, KeptStudy>();
	return {
		data,
		get: async key => data.get(key),
		put: async entry => { data.set(entry.key, entry); },
		remove: async key => { data.delete(key); },
		prune: async max => { [...data.values()].sort((a, b) => a.openedAt - b.openedAt).slice(0, Math.max(0, data.size - max)).forEach(e => data.delete(e.key)); }
	};
}

describe('study cache', () => {
	it('keys a study by passage and style', () => {
		expect(studyKey({ book: 42, chapter: 3, firstVerse: 16, lastVerse: 17 })).toBe('standard:42:3:16:17');
	});

	it('returns a kept study, also after the page reloads [story 1 AC-1, AC-3]', async () => {
		const store = memoryStore();
		await createStudyCache(store).keep('a', result('John 3:16'), 1_000);
		expect((await createStudyCache(store).kept('a', 2_000))?.reference).toBe('John 3:16');
	});

	it('forgets a study 30 days after it was fetched [story 1 AC-3]', async () => {
		const store = memoryStore();
		const cache = createStudyCache(store);
		await cache.keep('a', result('John 3:16'), 0);
		expect(await cache.kept('a', KEEP_MS + 1)).toBeNull();
		expect(store.data.has('a')).toBe(false);
	});

	it('keeps the 50 most recently opened studies [story 1 AC-4]', async () => {
		const store = memoryStore();
		const cache = createStudyCache(store);
		for (let i = 0; i <= MAX_KEPT; i++) await cache.keep(`p${i}`, result(`P${i}`), i + 1);
		expect(store.data.size).toBe(MAX_KEPT);
		expect(store.data.has('p0')).toBe(false);
		expect(store.data.has(`p${MAX_KEPT}`)).toBe(true);
	});

	it('keeps working in memory when device storage fails [story 1 AC-7]', async () => {
		const failing: StudyStore = { get: vi.fn().mockRejectedValue(new Error('x')), put: vi.fn().mockRejectedValue(new Error('x')), remove: vi.fn().mockRejectedValue(new Error('x')), prune: vi.fn().mockRejectedValue(new Error('x')) };
		const cache = createStudyCache(failing);
		await expect(cache.keep('a', result('John 3:16'))).resolves.toBeUndefined();
		expect((await cache.kept('a'))?.reference).toBe('John 3:16');
	});

	it('stores only the study response [story 1 AC-8]', async () => {
		const store = memoryStore();
		await createStudyCache(store).keep('a', result('John 3:16'), 1);
		expect(Object.keys(store.data.get('a')!).sort()).toEqual(['key', 'openedAt', 'result', 'savedAt']);
	});

	it('refreshes only after the server-given refresh time', () => {
		expect(needsRefresh(result('a', { refreshAfter: 100 }), 50)).toBe(false);
		expect(needsRefresh(result('a', { refreshAfter: 100 }), 150)).toBe(true);
		expect(needsRefresh(result('a'), 150)).toBe(false);
	});
});
