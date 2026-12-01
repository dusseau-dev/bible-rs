import { afterEach, expect, it, vi } from 'vitest';
import { requestStudy } from './study-stream';
import type { StudyResult, StudyStreamEvent } from './study';

const result = (reference: string): StudyResult => ({ reference, passageText: '', contextText: '', sources: [], terms: [], claims: [], videos: [], papers: [], guide: [], testimonials: [], answer: null });
const request = { passage: { book: 42, chapter: 3, firstVerse: 16, lastVerse: 16 }, mode: 'open' as const, style: 'standard' as const };
const chunks = (parts: string[]) => new ReadableStream<Uint8Array>({ start(c) { const e = new TextEncoder(); parts.forEach(p => c.enqueue(e.encode(p))); c.close(); } });
afterEach(() => vi.unstubAllGlobals());

it('reports each event as it arrives, across split chunks, and returns the finished study', async () => {
	const progress = JSON.stringify({ type: 'progress', result: result('local'), pending: ['papers'] });
	const done = JSON.stringify({ type: 'done', result: result('final') });
	vi.stubGlobal('fetch', vi.fn(async () => new Response(chunks([progress.slice(0, 10), `${progress.slice(10)}\n${done.slice(0, 5)}`, `${done.slice(5)}\n`]), { headers: { 'content-type': 'application/x-ndjson' } })));
	const seen: StudyStreamEvent[] = [];
	const finished = await requestStudy(request, new AbortController().signal, e => seen.push(e));
	expect(seen.map(e => e.type)).toEqual(['progress', 'done']);
	expect(finished.reference).toBe('final');
	const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string);
	expect(body.stream).toBe(true);
});

it('treats a plain JSON reply as the finished study', async () => {
	vi.stubGlobal('fetch', vi.fn(async () => Response.json(result('stored'))));
	const seen: StudyStreamEvent[] = [];
	expect((await requestStudy(request, new AbortController().signal, e => seen.push(e))).reference).toBe('stored');
	expect(seen).toEqual([{ type: 'done', result: result('stored') }]);
});

it('surfaces server errors, before and during the stream', async () => {
	vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'Too many study requests. Try again later.' }, { status: 429 })));
	await expect(requestStudy(request, new AbortController().signal, () => {})).rejects.toThrow('Too many study requests');
	vi.stubGlobal('fetch', vi.fn(async () => new Response(chunks([`${JSON.stringify({ type: 'error', error: 'The study could not load' })}\n`]), { headers: { 'content-type': 'application/x-ndjson' } })));
	await expect(requestStudy(request, new AbortController().signal, () => {})).rejects.toThrow('The study could not load');
});
