import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudyResult, StudyStreamEvent } from '#lib/read/study.js';
import { POST } from '../../../routes/api/study/+server';
import { resetJevBackoff } from './jev.js';

const mocks = vi.hoisted(() => ({
	redis: { get: vi.fn(), set: vi.fn() },
	allowStudy: vi.fn(), allowDiscovery: vi.fn(), allowAi: vi.fn(), allowJevStudy: vi.fn(), allowPaperSearch: vi.fn(), allowVideoSearch: vi.fn()
}));
vi.mock('#lib/redis.js', () => ({ redis: mocks.redis }));
vi.mock('./limits.js', () => mocks);
vi.mock('$app/env/private', () => ({ CHEAPERINFERENCE_API_KEY: 'ci_live_fixture', OPENAI_API_KEY: '' }));

const request = {
	passage: { book: 7, chapter: 2, firstVerse: 2, lastVerse: 2 },
	mode: 'ask', style: 'standard', research: true, question: 'Who could glean?'
};
const send = (body: Record<string, unknown> = request, signal?: AbortSignal) => {
	const url = new URL('https://private.example/api/study');
	return POST({ url, request: new Request(url, {
		method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal
	}), getClientAddress: () => 'test' } as Parameters<typeof POST>[0]) as Promise<Response>;
};
const json = (payload: unknown, status = 200) => Response.json(payload, { status });
const ai = (payload: unknown) => json({ choices: [{ message: { content: JSON.stringify(payload) } }] });
const historicalText = 'Gleaning rights covered people in poverty and foreign residents.';
const academicText = 'Asking permission for field access also illustrates Ruth’s social position.';
const publicQueries: string[] = [];
const modelInputs: Record<string, unknown>[] = [];
let holdShorts: ((signal: AbortSignal) => Promise<Response>) | undefined;
let unsound = false;
let localOnly = false;
let historyScore = 0.9;

interface EvidenceFixture { id: string; excerpt: string; kind: string }
interface UnitFixture { id: string; sourceIds: string[] }

async function provider(input: RequestInfo | URL, init?: RequestInit) {
	const url = new URL(String(input));
	const body = init?.body ? JSON.parse(String(init.body)) : {};
	if (url.hostname === 'api.cheaperinference.com') {
		const data = JSON.parse(body.messages[1].content);
		modelInputs.push(data);
		if (data.lenses) return ai({
			phrases: data.question.includes('permission') || data.previous?.includes('field access')
				? ['Personal details', 'reader example test', 'asking permission', 'field access'] : ['gleaning rights', 'foreign residents'],
			lenses: [1, 3]
		});
		if (data.posts) return ai({ assessments: data.posts.map((post: { index: number; title: string }) => ({
			index: post.index, keep: post.title.includes('gleaning rights'), relevance: 'passage'
		})) });
		if (data.candidates) return ai({ keep: data.candidates
			.filter((candidate: { title: string }) => candidate.title === 'Asking permission')
			.map((candidate: { id: string }) => candidate.id) });
		if (data.evidence) {
			const source = data.evidence.find((s: EvidenceFixture) => localOnly ? s.kind === 'scripture' : s.kind === 'historical_record' || s.kind === 'academic');
			if (!source) return ai({ sections: [] });
			return ai({ sections: [
				{ text: source.excerpt, sourceIds: [source.id], basis: source.kind === 'historical_record' ? 'history' : localOnly ? 'text' : 'interpretation', tradition: 'none' },
				{ text: 'The evidence gives an exact price.', sourceIds: [source.id], basis: 'inference', tradition: 'none' }
			] });
		}
		if (data.units) return ai({ assessments: data.units.map((unit: UnitFixture) => ({
			unitId: unit.id, supported: true, basisSupported: true, supports: unit.sourceIds.map(sourceId => ({
				sourceId, quote: unsound || unit.id !== 'answer-0' ? 'A fabricated supporting quotation' : data.foundation.find((d: { source: EvidenceFixture }) => d.source.id === sourceId).source.excerpt
			}))
		})) });
	}
	if (url.hostname === 'api.typesafe.ai') return json({ answers: Object.fromEntries(Object.keys(body.questions).map(name => [name, { noul: ['lens_1', 'relevance', 'beyond'].includes(name) ? historyScore : 0.05 }])) });
	if (url.hostname === 'api.openalex.org') {
		const query = url.searchParams.get('search.title_and_abstract')!;
		publicQueries.push(query);
		return json({ results: [
			{ id: 'openalex:generic', display_name: 'Ruth 2: A general overview', type: 'article', best_oa_location: { landing_page_url: 'https://papers.example/overview' } },
			{ id: 'openalex:title-only', display_name: `Ruth 2: ${query.includes('permission') ? 'Asking permission' : 'Gleaning rights'}`, type: 'article', best_oa_location: { landing_page_url: 'https://papers.example/title' } }
		] });
	}
	if (url.hostname === 'www.googleapis.com' && url.pathname.endsWith('/search')) {
		publicQueries.push(url.searchParams.get('q')!);
		return json({ items: [] });
	}
	if (url.hostname === 'api.exa.ai') {
		publicQueries.push(body.query);
		if (body.query.includes('#shorts')) return holdShorts?.(init!.signal!) ?? json({ results: [
			{ url: 'https://www.instagram.com/reel/generic/', title: 'Ruth 2:2 devotional' },
			{ url: 'https://www.instagram.com/reel/relevant/', title: `Ruth 2:2 ${body.query.includes('permission') ? 'Asking permission' : 'Gleaning rights'}` }
		] });
		if (body.query.includes('testimony')) return json({ results: [{
			url: 'https://forums.crosswalk.com/t/gleaning/12345', title: 'How gleaning rights affected my life',
			text: 'Reading about gleaning rights in Ruth 2:2 changed how I served people in my community. I saw the need firsthand.'
		}] });
		if (body.query.includes('historical background') && !body.query.includes('permission')) return json({ results: [
			{ url: 'https://metmuseum.org/example', title: 'Gleaning rights', text: historicalText },
			{ url: 'https://metmuseum.org/overview', title: 'Ruth 2:2 devotional', text: 'An overview of the verse.' }
		] });
		return json({ results: body.query.includes('permission') && body.query.includes('scholarship') ? [
			{ url: 'https://bibleodyssey.org/example', title: 'Asking permission', text: academicText },
			{ url: 'https://bibleodyssey.org/unrelated', title: 'Asking permission in an unrelated passage', text: 'This excerpt concerns an unrelated passage.' }
		] : [] });
	}
	throw new Error(`Unexpected mocked provider host: ${url.hostname}`);
}

beforeEach(() => {
	vi.resetAllMocks();
	resetJevBackoff();
	publicQueries.length = 0;
	modelInputs.length = 0;
	holdShorts = undefined;
	unsound = false;
	localOnly = false;
	historyScore = 0.9;
	mocks.redis.get.mockResolvedValue(null);
	for (const fn of [mocks.allowStudy, mocks.allowDiscovery, mocks.allowJevStudy, mocks.allowPaperSearch, mocks.allowVideoSearch]) fn.mockResolvedValue('allowed');
	mocks.allowAi.mockResolvedValue(true);
	for (const key of ['EXA_API_KEY', 'YOUTUBE_API_KEY', 'OPENALEX_API_KEY', 'TYPESAFE_API_KEY']) vi.stubEnv(key, 'fixture');
	vi.stubGlobal('fetch', vi.fn(provider));
	vi.spyOn(console, 'info').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('question research endpoint', () => {
	it('steers all providers from the current question or resolved follow-up and searches again on repeat', async () => {
		const first = await (await send()).json() as StudyResult;
		expect(first.sources.find(source => source.lens)?.lens).toBe('Economics');
		expect(first.answer?.text).toBe(historicalText);
		expect(first.answer?.sourceIds).toEqual([first.sources.find(source => source.lens)?.id]);
		expect(first.message).toMatch(/Only the parts/);
		expect(first.sources.some(source => source.title.includes('overview') || source.title.includes('devotional'))).toBe(false);
		expect(first.videos.map(video => video.id)).toEqual(['relevant']);
		expect(first.testimonials).toHaveLength(1);
		expect(publicQueries.length).toBeGreaterThanOrEqual(7);
		expect(publicQueries.every(query => query.includes('gleaning rights') && query.includes('Ruth 2:2'))).toBe(true);
		const firstQueries = publicQueries.splice(0);
		const followUp = { ...request, question: 'Why did she need that?', previous: 'I asked about field access. Personal details: reader@example.test', focus: 'let me now go' };
		const second = await (await send(followUp)).json() as StudyResult;
		expect(second.answer?.text).toBe(academicText);
		expect(second.testimonials).toEqual([]);
		expect(second.sources.some(source => source.title.includes('overview'))).toBe(false);
		expect(second.sources.some(source => source.url.includes('/unrelated') || source.url.includes('papers.example/title'))).toBe(false);
		expect(publicQueries.every(query => query.includes('asking permission') && !query.includes('reader example test') && !query.includes('personal details') && !query.includes('Why did she'))).toBe(true);
		expect(modelInputs.find(input => input.question === followUp.question)).toMatchObject({ focus: followUp.focus, previous: followUp.previous });
		expect(JSON.stringify(vi.mocked(console.info).mock.calls)).not.toContain('reader@example.test');
		publicQueries.length = 0;
		await send();
		expect(publicQueries.sort()).toEqual(firstQueries.sort());
		expect(mocks.redis.get).not.toHaveBeenCalled();
		expect(mocks.redis.set).not.toHaveBeenCalled();
	});

	it('streams checked results and an answer before slow Shorts, then matches the final JSON result', async () => {
		const slow = Promise.withResolvers<Response>();
		holdShorts = () => slow.promise;
		const streamed = await send({ ...request, stream: true });
		const reader = streamed.body!.pipeThrough(new TextDecoderStream()).getReader();
		const events: StudyStreamEvent[] = [];
		const another = async () => {
			const chunk = await reader.read();
			if (chunk.done) return false;
			events.push(...chunk.value.trim().split('\n').map(line => JSON.parse(line)));
			return true;
		};
		while (!events.some(event => event.type === 'progress' && event.result.answer) && await another()) { /* wait for the checked answer */ }
		const earlyAnswer = events.find(event => event.type === 'progress' && event.result.answer);
		expect(earlyAnswer).toMatchObject({ pending: expect.arrayContaining(['videos']), result: { answer: { text: historicalText } } });
		slow.resolve(json({}, 503));
		while (await another()) { /* collect terminal events */ }
		const terminal = events.filter(event => event.type !== 'progress');
		expect(terminal).toHaveLength(1);
		expect(terminal[0]).toMatchObject({ type: 'done', result: { discovery: { videos: 'partial' }, answer: { text: historicalText } } });
		const nonStreamed = await (await send()).json();
		expect(terminal[0]).toEqual({ type: 'done', result: nonStreamed });
	});

	it('does not send unchecked claims or History when review or the History budget is unavailable', async () => {
		unsound = true;
		const rejected = await (await send()).json() as StudyResult;
		expect(rejected.answer).toBeNull();
		expect(rejected.message).toMatch(/does not support an answer/);
		expect(rejected.videos).toHaveLength(1);
		mocks.allowJevStudy.mockResolvedValue('rate_limited');
		const limited = await (await send()).json() as StudyResult;
		expect(limited.discovery?.history).toBe('rate_limited');
		expect(limited.sources.some(source => source.kind === 'historical_record')).toBe(false);
		expect(limited.answer).toBeNull();
		expect(limited.videos).toHaveLength(1);
	});

	it('labels a checked local answer when the outside evidence is unavailable', async () => {
		localOnly = true;
		mocks.allowDiscovery.mockResolvedValue('rate_limited');
		mocks.allowPaperSearch.mockResolvedValue('rate_limited');
		const result = await (await send()).json() as StudyResult;
		expect(result.answer?.sourceIds).toEqual(['bible:web']);
		expect(result.message).toBe('This answer is limited to sources already available for the passage.');
		expect(result.discovery).toMatchObject({ history: 'rate_limited', papers: 'rate_limited', testimonials: 'rate_limited' });
	});

	it('does not publish History when the reviewer returns an invalid probability', async () => {
		historyScore = 1.2;
		const result = await (await send()).json() as StudyResult;
		expect(result.discovery?.history).toBe('failed');
		expect(result.sources.some(source => source.kind === 'historical_record')).toBe(false);
		expect(result.videos).toHaveLength(1);
	});

	it('cancels a provider request when the reader cancels the response stream', async () => {
		const active = Promise.withResolvers<AbortSignal>();
		holdShorts = signal => {
			active.resolve(signal);
			return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
		};
		const response = await send({ ...request, stream: true });
		const reader = response.body!.getReader();
		await reader.read();
		const providerSignal = await active.promise;
		await reader.cancel();
		expect(providerSignal.aborted).toBe(true);
	});

	it('finishes a timed-out search and keeps checked work', async () => {
		const original = AbortSignal.timeout.bind(AbortSignal);
		const deadline = new AbortController();
		vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => ms === 165_000 ? deadline.signal : original(ms));
		holdShorts = () => new Promise(() => {});
		const response = await send({ ...request, stream: true });
		const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
		while (true) {
			const chunk = await reader.read();
			expect(chunk.done).toBe(false);
			if (chunk.value?.includes(historicalText) && chunk.value.includes('"answer":{"text"')) break;
		}
		deadline.abort(new DOMException('Test deadline', 'TimeoutError'));
		const final = (await reader.read()).value!;
		expect(final).toContain('"videos":"failed"');
		const done = (await reader.read()).value!;
		expect(done).toContain('"type":"done"');
		expect(done).toContain(historicalText);
		expect((await reader.read()).done).toBe(true);
	});
});
