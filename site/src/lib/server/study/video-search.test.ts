import { afterEach, beforeEach, expect, it, vi, type MockInstance } from 'vitest';
const mocks = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
vi.mock('#lib/redis.js', () => ({ redis: { get: mocks.get, set: mocks.set } }));
vi.mock('./limits.js', () => ({ allowVideoSearch: vi.fn().mockResolvedValue('allowed') }));
import { discoverPassageVideos } from './youtube';
import { discoverSocialShorts } from './shorts';

const john = { book: 42, chapter: 3, firstVerse: 16, lastVerse: 16 };
const KEY = 'secret-test-key-123';
const short = { id: 'abcdefghijk', snippet: { title: 'John 3:16 explained', channelTitle: 'Church' }, contentDetails: { duration: 'PT45S' }, status: { privacyStatus: 'public' }, player: { embedWidth: 360, embedHeight: 640 } };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let warn: MockInstance<(...args: unknown[]) => void>;
const logged = () => warn.mock.calls.map(([line]) => JSON.parse(String(line)) as { event: string; search: string; reason: string });
beforeEach(() => { vi.clearAllMocks(); mocks.get.mockResolvedValue(null); mocks.set.mockResolvedValue('OK'); warn = vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllGlobals(); warn.mockRestore(); });

it('logs which YouTube query failed and why, without the key [story 6 AC-1]', async () => {
	vi.stubGlobal('fetch', vi.fn(async (url: URL) => {
		if (url.pathname.endsWith('/search')) return url.searchParams.get('q')!.includes(':')
			? json({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403)
			: json({ items: [{ id: { videoId: short.id } }] });
		return json({ items: [short] });
	}));
	const result = await discoverPassageVideos(john, KEY, 'client');
	expect(result.status).toBe('partial');
	expect(logged()).toEqual([{ event: 'search-failed', search: 'youtube-verse', reason: 'http 403 quotaExceeded' }]);
	expect(JSON.stringify(warn.mock.calls)).not.toContain(KEY);
});

it('reports complete with no log when every search succeeds [story 6 AC-3]', async () => {
	vi.stubGlobal('fetch', vi.fn(async (url: URL) => url.pathname.endsWith('/search') ? json({ items: [{ id: { videoId: short.id } }] }) : json({ items: [short] })));
	const result = await discoverPassageVideos(john, KEY, 'client');
	expect(result).toMatchObject({ status: 'complete', items: [{ id: short.id }] });
	expect(warn).not.toHaveBeenCalled();
});

it('reports failed and logs both queries when both fail [story 6 AC-6]', async () => {
	vi.stubGlobal('fetch', vi.fn(async () => { throw Object.assign(new Error('The operation timed out.'), { name: 'TimeoutError' }); }));
	expect((await discoverPassageVideos(john, KEY, 'client')).status).toBe('failed');
	expect(logged().map(l => [l.search, l.reason])).toEqual([['youtube-verse', 'timeout'], ['youtube-chapter', 'timeout']]);
});

it('logs a rejected social search key, and drops a TikTok preview failure without going partial [story 6 AC-1, AC-4]', async () => {
	vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'Invalid API key' }, 401)));
	expect((await discoverSocialShorts(john, KEY)).status).toBe('failed');
	expect(logged()).toEqual([{ event: 'search-failed', search: 'exa-social', reason: 'http 401' }]);

	warn.mockClear();
	vi.stubGlobal('fetch', vi.fn(async (url: string) => url.startsWith('https://api.exa.ai')
		? json({ results: [{ url: 'https://www.tiktok.com/@a/video/7312345678901234567', title: 'John 3:16' }, { url: 'https://www.instagram.com/reel/C1a2b3c4d5/', title: 'John 3:16 reel' }] })
		: json({}, 404)));
	const result = await discoverSocialShorts(john, KEY);
	expect(result.status).toBe('complete');
	expect(result.items.map(v => v.platform)).toEqual(['instagram']);
	expect(logged()).toEqual([{ event: 'search-failed', search: 'tiktok-preview', reason: 'http 404' }]);
});
