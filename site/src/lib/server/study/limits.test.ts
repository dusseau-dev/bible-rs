import { beforeEach, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ limit: vi.fn() }));
vi.mock('#lib/redis.js', () => ({ redis: {} }));
vi.mock('@upstash/ratelimit', () => ({ Ratelimit: class {
	static slidingWindow() {} static fixedWindow() {}
	limit = mock.limit;
} }));
import { allowLessonStatus, allowAi, allowDiscovery, allowJevCheck, allowJevStudy, allowLensSearch, allowPaperSearch, allowStudy, allowVideoRefresh, allowVideoSearch } from './limits';
beforeEach(() => vi.clearAllMocks());
it('treats Upstash fail-open timeout responses as unavailable', async () => {
	mock.limit.mockResolvedValue({ success: true, reason: 'timeout' });
	expect(await allowStudy('timeout-test')).toBe('failed');
	expect(await allowDiscovery('test')).toBe('failed');
	expect(await allowPaperSearch('test')).toBe('failed');
	expect(await allowVideoSearch('test')).toBe('failed');
	expect(await allowVideoRefresh()).toBe(false);
	expect(await allowAi()).toBe(false);
	expect(await allowLessonStatus('owner')).toBe('failed');
});
// Value: protects=lens searches never run unmetered when Redis is absent, spent or erroring;
// fails_when=allowLensSearch returns allowed without Redis or treats a timeout or throw as success;
// why_new=no prior test touched allowLensSearch; seam=none; no_claim=real Upstash behavior (mocked Ratelimit)
it('charges lens searches to a global budget: allowed, spent, timed out or erroring [D6]', async () => {
	mock.limit.mockResolvedValueOnce({ success: true });
	expect(await allowLensSearch()).toBe('allowed');
	mock.limit.mockResolvedValueOnce({ success: false });
	expect(await allowLensSearch()).toBe('rate_limited');
	mock.limit.mockResolvedValueOnce({ success: true, reason: 'timeout' });
	expect(await allowLensSearch()).toBe('failed');
	mock.limit.mockRejectedValueOnce(new Error('redis down'));
	expect(await allowLensSearch()).toBe('failed');
});
// Value: protects=the owner Jev route never runs unmetered; fails_when=allowJevCheck treats a spent, timed out
// or erroring budget as allowed; why_new=final2 review found the route uncapped; seam=none; no_claim=real Upstash
it('charges Jev route checks to a daily budget: allowed, spent, timed out or erroring [final2]', async () => {
	mock.limit.mockResolvedValueOnce({ success: true });
	expect(await allowJevCheck()).toBe('allowed');
	mock.limit.mockResolvedValueOnce({ success: false });
	expect(await allowJevCheck()).toBe('rate_limited');
	mock.limit.mockResolvedValueOnce({ success: true, reason: 'timeout' });
	expect(await allowJevCheck()).toBe('failed');
	mock.limit.mockRejectedValueOnce(new Error('redis down'));
	expect(await allowJevCheck()).toBe('failed');
});
// Value: protects=study Jev checks never run unmetered; fails_when=allowJevStudy treats a spent, timed out or erroring
// budget as allowed; why_new=final5 review found study Jev calls uncapped; seam=none; no_claim=real Upstash
it('charges study Jev checks to a daily budget: allowed, spent, timed out or erroring [final5]', async () => {
	mock.limit.mockResolvedValueOnce({ success: true });
	expect(await allowJevStudy()).toBe('allowed');
	mock.limit.mockResolvedValueOnce({ success: false });
	expect(await allowJevStudy()).toBe('rate_limited');
	mock.limit.mockResolvedValueOnce({ success: true, reason: 'timeout' });
	expect(await allowJevStudy()).toBe('failed');
	mock.limit.mockRejectedValueOnce(new Error('redis down'));
	expect(await allowJevStudy()).toBe('failed');
});
it('disables lens searches and Jev checks without Redis, so none runs unmetered [D6, final2, final5]', async () => {
	vi.resetModules();
	vi.doMock('#lib/redis.js', () => ({ redis: undefined }));
	const { allowLensSearch: unmetered, allowJevCheck: unmeteredJev, allowJevStudy: unmeteredStudy } = await import('./limits');
	expect(await unmetered()).toBe('disabled');
	expect(await unmeteredJev()).toBe('disabled');
	expect(await unmeteredStudy()).toBe('disabled');
	vi.doUnmock('#lib/redis.js');
});
