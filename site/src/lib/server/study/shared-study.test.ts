import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const store = vi.hoisted(() => {
	const data = new Map<string, { value: unknown; ex?: number }>();
	const redis = {
		get: vi.fn(async (key: string) => structuredClone(data.get(key)?.value ?? null)),
		set: vi.fn(async (key: string, value: unknown, options?: { nx?: boolean; ex?: number }) => {
			if (options?.nx && data.has(key)) return null;
			data.set(key, { value: structuredClone(value), ex: options?.ex });
			return 'OK';
		}),
		eval: vi.fn(async (_script: string, [key]: string[], [token]: string[]) => {
			if (data.get(key)?.value !== token) return 0;
			data.delete(key);
			return 1;
		})
	};
	return { data, redis: redis as typeof redis | null };
});
vi.mock('#lib/redis.js', () => ({ get redis() { return store.redis; } }));
vi.mock('$app/env/private', () => ({ CHEAPERINFERENCE_API_KEY: 'fixture-server-key', OPENAI_API_KEY: '' }));
vi.mock('./limits.js', () => ({ allowStudy: vi.fn(async () => 'allowed'), allowDiscovery: vi.fn(async () => 'disabled'), allowVideoRefresh: vi.fn(async () => false), allowPaperSearch: vi.fn(async () => 'disabled'), allowJevStudy: vi.fn(async () => 'allowed') }));
vi.mock('./academic.js', async (actual) => ({ ...await actual<typeof import('./academic.js')>(), passagePapers: vi.fn(async () => ({ items: [], status: 'disabled' })) }));
vi.mock('./research-packet.js', async (actual) => ({ ...await actual<typeof import('./research-packet.js')>(), collectResearch: vi.fn(), boundPacket: (packet: unknown) => packet }));
vi.mock('./discoveries.js', () => ({ selectDiscoveries: vi.fn() }));
vi.mock('./lens-research.js', async (actual) => ({ ...await actual<typeof import('./lens-research.js')>(), researchLenses: vi.fn(async () => ({ discoveries: [], documents: [], historyChecked: true, failed: false })), rankDiscoveries: (items: unknown) => items }));
vi.mock('./history-check.js', () => ({ checkHistory: vi.fn(async () => true), hideUnchecked: vi.fn(), dropHistory: vi.fn(() => false) }));
vi.mock('./lesson-store.js', () => ({ savePacket: vi.fn(), PROMPT_VERSION: 'test' }));
vi.mock('./answer.js', () => ({ generateStudy: vi.fn() }));
import { collectResearch } from './research-packet.js';
import { selectDiscoveries } from './discoveries.js';
import { savePacket } from './lesson-store.js';
import { generateStudy } from './answer.js';
import { allowJevStudy, allowPaperSearch, allowStudy } from './limits.js';
import { checkHistory } from './history-check.js';
import { researchLenses } from './lens-research.js';
import { POST } from '../../../routes/api/study/+server';
import { fixturePacket, fixtureDiscovery } from './discovery-fixtures';
import { KEEP_SECONDS, PARTIAL_SECONDS, refreshAfter, sharedKey } from './shared.js';
import type { StudyResult, StudyStreamEvent } from '#lib/read/study.js';

const passage = fixturePacket().passage;
const key = sharedKey(passage, 'standard');
const send = (extra: Record<string, unknown> = {}, owner = 'reader@example.test') => {
	const url = new URL('https://test.example/api/study');
	return POST({ url, locals: { ownerEmail: owner }, getClientAddress: () => 'test', request: new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ passage, mode: 'open', style: 'standard', ...extra }) }) } as Parameters<typeof POST>[0]) as Promise<Response>;
};
const stored = () => store.data.get(key) as { value: { cachedAt: number; complete: boolean; result: StudyResult }; ex?: number } | undefined;

beforeEach(() => {
	store.data.clear();
	vi.clearAllMocks();
	for (const name of ['EXA_API_KEY', 'YOUTUBE_API_KEY', 'OPENALEX_API_KEY']) vi.stubEnv(name, '');
	vi.mocked(collectResearch).mockResolvedValue(fixturePacket());
	vi.mocked(selectDiscoveries).mockResolvedValue([fixtureDiscovery()]);
	vi.mocked(savePacket).mockImplementation(async (owner, packet, items) => ({ packetId: owner ? `packet-for-${owner}` : null, evidenceVersion: packet.evidenceVersion, promptVersion: '1', research: packet.research, items }));
	vi.mocked(allowStudy).mockResolvedValue('allowed');
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

it('stores a complete study for 30 days and serves it to another reader without searching or limits [story 2 AC-1, AC-2, AC-8]', async () => {
	const first = await (await send()).json() as StudyResult;
	expect(first.cachedAt).toBeTypeOf('number');
	expect(stored()?.ex).toBe(KEEP_SECONDS);
	expect(stored()?.value.result.discoveries?.packetId).toBeNull();
	vi.clearAllMocks();
	const second = await (await send({}, 'second@example.test')).json() as StudyResult;
	expect(collectResearch).not.toHaveBeenCalled();
	expect(selectDiscoveries).not.toHaveBeenCalled();
	expect(allowStudy).not.toHaveBeenCalled();
	expect(second.discoveries?.items).toHaveLength(1);
	expect(second.discoveries?.packetId).toBe('packet-for-second@example.test');
});

it('keeps a study with a failed search for only an hour [story 2 AC-4]', async () => {
	vi.mocked(collectResearch).mockRejectedValueOnce(new Error('provider down'));
	await send();
	expect(stored()?.ex).toBe(PARTIAL_SECONDS);
	expect(stored()?.value.complete).toBe(false);
});

it('keeps a study for only an hour when a lens search failed [story 13 AC-11]', async () => {
	vi.mocked(researchLenses).mockResolvedValueOnce({ discoveries: [], documents: [], historyChecked: true, failed: true });
	await send();
	expect(stored()?.ex).toBe(PARTIAL_SECONDS);
	expect(stored()?.value.complete).toBe(false);
});

it('stores passage research only, and never shares Ask mode [story 2 AC-5, AC-9]', async () => {
	await send();
	const text = JSON.stringify(stored()?.value);
	expect(text).not.toContain('reader@example.test');
	expect(text).not.toContain('packet-for');
	vi.mocked(generateStudy).mockResolvedValue({ claims: [], guide: [], answer: { text: 'Answer', sourceIds: [] } });
	const before = store.redis!.set.mock.calls.length;
	await send({ mode: 'ask', question: 'What does this mean?' });
	expect(store.redis!.set.mock.calls.slice(before).some(([k]) => String(k).startsWith('bible:study:shared'))).toBe(false);
});

it('runs a study normally when the shared store fails [story 2 AC-6]', async () => {
	store.redis!.get.mockRejectedValueOnce(new Error('down'));
	store.redis!.set.mockRejectedValueOnce(new Error('down')).mockRejectedValueOnce(new Error('down'));
	const response = await send();
	expect(response.status).toBe(200);
	expect((await response.json() as StudyResult).discoveries?.items).toHaveLength(1);
});

it('runs simultaneous requests for a new passage once [story 2 AC-7]', async () => {
	let finish!: () => void;
	vi.mocked(selectDiscoveries).mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve([fixtureDiscovery()]); }));
	const first = send();
	await vi.waitFor(() => expect(selectDiscoveries).toHaveBeenCalledOnce());
	const second = send({}, 'second@example.test');
	finish();
	const [a, b] = await Promise.all([first, second]).then(r => Promise.all(r.map(x => x.json() as Promise<StudyResult>)));
	expect(collectResearch).toHaveBeenCalledOnce();
	expect(a.discoveries?.items).toHaveLength(1);
	expect(b.discoveries?.items).toHaveLength(1);
});

it('refreshes a day-old study once, and keeps a complete study when the refresh is worse [story 2 AC-10, AC-11, AC-12]', async () => {
	await send();
	const entry = stored()!;
	entry.value.cachedAt -= 25 * 3_600_000;
	vi.clearAllMocks();
	await send({ refresh: true });
	expect(collectResearch).toHaveBeenCalledOnce();
	const refreshedAt = stored()!.value.cachedAt;
	expect(Date.now() - refreshedAt).toBeLessThan(5_000);

	stored()!.value.cachedAt -= 25 * 3_600_000;
	store.data.delete(`${key}:refresh`);
	vi.clearAllMocks();
	vi.mocked(collectResearch).mockRejectedValueOnce(new Error('provider down'));
	const kept = await (await send({ refresh: true })).json() as StudyResult;
	expect(collectResearch).toHaveBeenCalledOnce();
	expect(stored()!.value.complete).toBe(true);
	expect(kept.discoveries?.items).toHaveLength(1);

	vi.clearAllMocks();
	await send({ refresh: true });
	expect(collectResearch).not.toHaveBeenCalled();
});

it('does not refresh a study that is less than a day old [story 2 AC-10]', async () => {
	await send();
	vi.clearAllMocks();
	await send({ refresh: true });
	expect(collectResearch).not.toHaveBeenCalled();
});

it('streams local evidence first, then each group, then the finished study [story 3 AC-1, AC-2]', async () => {
	const response = await send({ stream: true });
	expect(response.headers.get('content-type')).toContain('ndjson');
	const events = (await response.text()).trim().split('\n').map(line => JSON.parse(line) as StudyStreamEvent);
	const first = events[0];
	expect(first.type).toBe('progress');
	if (first.type === 'progress') {
		expect(first.pending.sort()).toEqual(['discoveries', 'papers', 'testimonials', 'videos']);
		expect(first.result.sources.length).toBeGreaterThan(0);
	}
	const last = events.at(-1)!;
	expect(last.type).toBe('done');
	const progress = events.filter(e => e.type === 'progress');
	expect(progress.at(-1)?.type === 'progress' && progress.at(-1)).toMatchObject({ pending: [] });
	if (last.type === 'done') expect(last.result.discoveries?.items).toHaveLength(1);
});

it('streams a stored study as a single finished event [story 3]', async () => {
	await send();
	const events = (await (await send({ stream: true })).text()).trim().split('\n').map(line => JSON.parse(line) as StudyStreamEvent);
	expect(events.map(e => e.type)).toEqual(['done']);
});

it('ignores a study stored under an older cache version and runs it again [story 13 cache version]', async () => {
	expect(key).toContain(':2:');
	store.data.set(key.replace(':2:', ':1:'), { value: { result: { sources: [] }, packet: null, discoveries: [], cachedAt: Date.now(), complete: true } });
	const result = await (await send()).json() as StudyResult;
	expect(collectResearch).toHaveBeenCalledOnce();
	expect(result.discoveries?.items).toHaveLength(1);
});

it('retries a failed History check after 30 minutes, not sooner [story 9 AC-7, D6]', async () => {
	await send();
	const entry = stored()!;
	entry.value.complete = false;
	entry.value.cachedAt -= 1_000;
	entry.value.result.discovery = { ...entry.value.result.discovery!, history: 'failed' };
	vi.clearAllMocks();
	await send({ refresh: true });
	expect(collectResearch).not.toHaveBeenCalled();
	stored()!.value.cachedAt -= 31 * 60_000;
	for (const k of [...store.data.keys()]) if (k !== key) store.data.delete(k);
	vi.clearAllMocks();
	await send({ refresh: true });
	expect(collectResearch).toHaveBeenCalledOnce();
});

it('checks History on the records research collected [story 9, D6]', async () => {
	const packet = fixturePacket();
	packet.documents.push({ ...packet.documents[0], source: { ...packet.documents[0].source, id: 'met:321775', kind: 'historical_record' }, originalWork: 'met:321775' });
	vi.mocked(collectResearch).mockResolvedValueOnce(packet);
	let checked: string[] = [];
	vi.mocked(checkHistory).mockImplementationOnce(async result => { checked = result.sources.map(source => source.id); return true; });
	await send();
	expect(checked).toContain('met:321775');
});

// Value: protects=shared cache completeness fails_when=a study missing papers because of a refused budget is cached as complete why_new=final5 review
it('keeps a study for only an hour when the paper search budget refused it [final5]', async () => {
	vi.stubEnv('OPENALEX_API_KEY', 'oa-key');
	vi.mocked(allowPaperSearch).mockResolvedValueOnce('rate_limited');
	await send();
	expect(stored()?.ex).toBe(PARTIAL_SECONDS);
	expect(stored()?.value.complete).toBe(false);
});

it('records the History status as failed when the Jev history check fails [story 9 AC-7]', async () => {
	vi.mocked(checkHistory).mockResolvedValueOnce(false);
	await send();
	expect(stored()?.value.result.discovery?.history).toBe('failed');
	expect(stored()?.value.complete).toBe(false);
});

// Value: protects=a spent Jev budget is retried on the normal schedule; fails_when=a rate-limited history is labelled failed and refreshed every 30 minutes; why_new=final6 review
it('records History as rate limited when the Jev study budget is spent [final6]', async () => {
	vi.mocked(allowJevStudy).mockResolvedValueOnce('rate_limited');
	await send();
	expect(stored()?.value.result.discovery?.history).toBe('rate_limited');
	expect(vi.mocked(checkHistory)).not.toHaveBeenCalled();
});

// Value: protects=refresh timing; fails_when=a rate-limited History refreshes as fast as a failed one; why_new=final6 review
it('refreshes a rate-limited History after an hour and a failed one after 30 minutes [final6]', () => {
	const study = (history: string) => ({ cachedAt: 0, complete: false, result: { discovery: { history } } }) as never;
	expect(refreshAfter(study('rate_limited'))).toBe(3_600_000);
	expect(refreshAfter(study('failed'))).toBe(1_800_000);
});
