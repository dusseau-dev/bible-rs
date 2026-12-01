/**
 * Studies kept on this device so reopening one never waits: the 50 most recently opened passages,
 * each for 30 days from when it was fetched. Only the study response is kept, never notes,
 * highlights, reflections or saved items. Storage failures fall back to memory for the visit.
 */
import type { StudyPassage, StudyResult } from './study';

export const KEEP_MS = 30 * 86_400_000;
export const MAX_KEPT = 50;

export interface KeptStudy { key: string; result: StudyResult; savedAt: number; openedAt: number }
export interface StudyStore {
	get(key: string): Promise<KeptStudy | undefined>;
	put(entry: KeptStudy): Promise<void>;
	remove(key: string): Promise<void>;
	/** Drops the least recently opened entries beyond `max`. */
	prune(max: number): Promise<void>;
}

export const studyKey = (p: StudyPassage, style = 'standard') => `${style}:${p.book}:${p.chapter}:${p.firstVerse}:${p.lastVerse}`;

/** A study is refreshed in the background once the server's refresh time has passed. */
export const needsRefresh = (result: StudyResult, now = Date.now()) => result.refreshAfter !== undefined && now > result.refreshAfter;

export function createStudyCache(store: StudyStore | null) {
	const memory = new Map<string, KeptStudy>();
	const quietly = async (work: () => Promise<void> | undefined) => { try { await work(); } catch { /* Memory still holds it. */ } };
	const trimMemory = () => {
		if (memory.size <= MAX_KEPT) return;
		const oldest = [...memory.values()].sort((a, b) => a.openedAt - b.openedAt).slice(0, memory.size - MAX_KEPT);
		for (const entry of oldest) memory.delete(entry.key);
	};
	return {
		async kept(key: string, now = Date.now()): Promise<StudyResult | null> {
			let entry = memory.get(key);
			if (!entry && store) try { entry = await store.get(key); } catch { /* Treat as not kept. */ }
			if (!entry) return null;
			if (now - entry.savedAt > KEEP_MS) {
				memory.delete(key);
				await quietly(() => store?.remove(key));
				return null;
			}
			const opened = { ...entry, openedAt: now };
			memory.set(key, opened);
			void quietly(() => store?.put(opened));
			return opened.result;
		},
		async keep(key: string, result: StudyResult, now = Date.now()): Promise<void> {
			const entry = { key, result, savedAt: now, openedAt: now };
			memory.set(key, entry);
			trimMemory();
			await quietly(() => store?.put(entry));
			await quietly(() => store?.prune(MAX_KEPT));
		}
	};
}

function indexedStore(): StudyStore | null {
	if (typeof indexedDB === 'undefined') return null;
	let db: Promise<IDBDatabase> | undefined;
	const open = () => db ??= new Promise((resolve, reject) => {
		const request = indexedDB.open('bible-study', 1);
		request.onupgradeneeded = () => request.result.createObjectStore('studies', { keyPath: 'key' }).createIndex('openedAt', 'openedAt');
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
	const run = <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) => open().then(database => new Promise<T>((resolve, reject) => {
		const request = work(database.transaction('studies', mode).objectStore('studies'));
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	}));
	return {
		get: (key) => run<KeptStudy | undefined>('readonly', store => store.get(key)),
		put: (entry) => run('readwrite', store => store.put(entry)).then(() => {}),
		remove: (key) => run('readwrite', store => store.delete(key)).then(() => {}),
		prune: (max) => open().then(database => new Promise<void>((resolve, reject) => {
			const transaction = database.transaction('studies', 'readwrite');
			const store = transaction.objectStore('studies');
			const count = store.count();
			count.onsuccess = () => {
				let extra = count.result - max;
				if (extra <= 0) return;
				const cursor = store.index('openedAt').openCursor();
				cursor.onsuccess = () => {
					if (!cursor.result || extra-- <= 0) return;
					cursor.result.delete();
					cursor.result.continue();
				};
			};
			transaction.oncomplete = () => resolve();
			transaction.onerror = () => reject(transaction.error);
		}))
	};
}

export const studyCache = createStudyCache(indexedStore());
