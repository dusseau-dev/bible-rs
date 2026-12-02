import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('./jev.js', async (actual) => ({ ...await actual<typeof import('./jev.js')>(), askNouls: vi.fn() }));
import { askNouls, JevBadAnswer, JevUnavailable } from './jev.js';
import { checkHistory, dropHistory, hideUnchecked, JEV_CONCURRENCY, historyQuestions, lensVerdict, LENS_THRESHOLDS } from './history-check';
import { HISTORY_TOPICS } from '#lib/read/history-topics.js';
import type { StudyResult, StudySource } from '#lib/read/study.js';

const record = (id: string): StudySource => ({ id, title: 'Census record', author: 'Museum', kind: 'historical_record', tradition: null, scope: 'context', url: 'https://example.org/r', location: '', license: 'Link only', excerpt: 'A census of the empire reached Galilean villages.' });
const study = (): StudyResult => ({
	reference: 'Luke 2:1', passageText: 'A decree went out.', contextText: 'A decree went out.', sources: [record('r1')], terms: [], videos: [], papers: [], guide: [], testimonials: [], answer: null,
	claims: [{ layer: 'history', title: 'Census', text: 'Roman taxation reached villages.', sourceIds: ['r1'], tradition: null }, { layer: 'language', text: 'A word', sourceIds: ['r1'], tradition: null }]
});
/** Jev answers with one lens strong and the rest weak. */
const answers = (lens: number, fit: number, beyond = 0.9) => Object.fromEntries([...HISTORY_TOPICS.map((_, i) => [`lens_${i}`, i === lens ? fit : 0.05]), ['beyond_text', beyond]]);
const logged = () => vi.mocked(console.warn).mock.calls.map(([line]) => JSON.parse(String(line)));
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => vi.restoreAllMocks());

it('asks one question per lens goal, read from HISTORY_TOPICS, plus whether the note goes beyond the text [AC-1, AC-5]', () => {
	const questions = historyQuestions();
	expect(Object.keys(questions)).toHaveLength(HISTORY_TOPICS.length + 1);
	HISTORY_TOPICS.forEach((topic, i) => expect(questions[`lens_${i}`]).toContain(topic.goal));
	expect(questions.beyond_text).toContain('does not say');
});

it('files a note under its best lens, and drops one that fits none or adds nothing beyond the text [AC-2, AC-3]', () => {
	expect(lensVerdict(answers(1, 0.9))).toEqual({ lens: 'Economics', fit: 0.9 });
	expect(lensVerdict(answers(2, LENS_THRESHOLDS.floor))).toEqual({ lens: 'Politics and power', fit: LENS_THRESHOLDS.floor });
	expect(lensVerdict(answers(1, LENS_THRESHOLDS.floor - 0.01))).toBeNull();
	expect(lensVerdict(answers(1, 0.9, LENS_THRESHOLDS.beyondText - 0.01))).toBeNull();
});

it('labels history claims and records and drops the off-lens ones, leaving other claims alone [AC-1, AC-2, AC-3]', async () => {
	vi.mocked(askNouls).mockResolvedValueOnce(answers(1, 0.9)).mockResolvedValueOnce(answers(0, 0.1));
	const result = study();
	expect(await checkHistory(result)).toBe(true);
	expect(result.claims).toEqual([expect.objectContaining({ layer: 'history', lens: 'Economics', fit: 0.9 }), expect.objectContaining({ layer: 'language' })]);
	expect(result.sources[0].lens).toBeNull();
});

it('hides every unchecked history result when Jev is unavailable, and logs why without the key [AC-6, AC-9]', async () => {
	vi.mocked(askNouls).mockRejectedValue(new JevUnavailable('http 401'));
	const result = study();
	expect(await checkHistory(result)).toBe(false);
	expect(result.claims.map(c => c.layer)).toEqual(['language']);
	expect(result.sources[0].lens).toBeNull();
	expect(logged()).toEqual([{ event: 'search-failed', search: 'jev-history', reason: 'http 401' }]);
});

// Value: protects=one bad note does not hide all history; fails_when=a bad answer or ordinary error drops every note; why_new=final5 review
it.each([
	['a bad answer', new JevBadAnswer('missing answer'), 'missing answer'],
	['an ordinary error', new Error('boom'), 'boom']
])('drops only the note that got %s and keeps the rest [final5]', async (_name, error, reason) => {
	vi.mocked(askNouls).mockRejectedValueOnce(error).mockResolvedValueOnce(answers(2, 0.8));
	const result = study();
	expect(await checkHistory(result)).toBe(true);
	expect(result.claims.map(c => c.layer)).toEqual(['language']);
	expect(result.sources[0]).toMatchObject({ lens: 'Politics and power', fit: 0.8 });
	expect(logged()).toEqual([{ event: 'search-failed', search: 'jev-history', reason }]);
});

// Value: protects=an outage hides all history even when another note already passed; fails_when=a JevUnavailable is treated per note; why_new=final5 review
it('hides all history when Jev is unavailable for any note, even after another note passed [final5]', async () => {
	vi.mocked(askNouls).mockResolvedValueOnce(answers(1, 0.9)).mockRejectedValueOnce(new JevUnavailable('backoff'));
	const result = study();
	expect(await checkHistory(result)).toBe(false);
	expect(result.claims.map(c => c.layer)).toEqual(['language']);
	expect(result.sources[0].lens).toBeNull();
});

// Value: protects=a long record list cannot fan out unbounded Jev calls; fails_when=more than JEV_CONCURRENCY calls are in flight; why_new=final5 review
it('keeps at most JEV_CONCURRENCY Jev calls in flight and keeps verdicts in order [final5]', async () => {
	let inFlight = 0, peak = 0;
	vi.mocked(askNouls).mockImplementation(async () => {
		peak = Math.max(peak, ++inFlight);
		await new Promise(resolve => setTimeout(resolve, 1));
		inFlight--;
		return answers(1, 0.9);
	});
	const result = { ...study(), sources: Array.from({ length: 10 }, (_, i) => record(`r${i}`)) };
	expect(await checkHistory(result)).toBe(true);
	expect(askNouls).toHaveBeenCalledTimes(11);
	expect(peak).toBe(JEV_CONCURRENCY);
	expect(result.sources.every(source => source.lens === 'Economics')).toBe(true);
});

it('dropHistory removes history claims and record lenses and reports no completed check [final5]', () => {
	const result = study();
	Object.assign(result.sources[0], { lens: 'Economics', fit: 0.9 });
	expect(dropHistory(result)).toBe(false);
	expect(result.claims.map(c => c.layer)).toEqual(['language']);
	expect(result.sources[0].lens).toBeNull();
	expect(result.sources[0]).not.toHaveProperty('fit');
});

it('hides records while the check runs, so a streamed snapshot never shows them unchecked [AC-6]', async () => {
	let finish!: (value: Record<string, number>) => void;
	vi.mocked(askNouls).mockResolvedValueOnce(answers(1, 0.9)).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
	const result = study();
	const running = checkHistory(result);
	expect(result.sources[0].lens).toBeNull();
	await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
	finish(answers(2, 0.8));
	await running;
	expect(result.sources[0]).toMatchObject({ lens: 'Politics and power', fit: 0.8 });
});

it('hides historical records before any snapshot, leaving claims for the check to judge [AC-6]', () => {
	const result = study();
	hideUnchecked(result);
	expect(result.sources[0].lens).toBeNull();
	expect(result.claims).toHaveLength(2);
});

it('judges against the thresholds it is given, defaulting to the production ones', () => {
	const strict = { floor: 0.6, beyondText: 0.95 };
	expect(lensVerdict(answers(1, 0.5))).toEqual({ lens: 'Economics', fit: 0.5 });
	expect(lensVerdict(answers(1, 0.5), strict)).toBeNull();
	expect(lensVerdict(answers(1, 0.9), strict)).toBeNull();
	expect(lensVerdict(answers(1, 0.9, 0.96), strict)).toEqual({ lens: 'Economics', fit: 0.9 });
	expect(lensVerdict(answers(1, 0.1), { floor: 0.05, beyondText: 0.4 })).toEqual({ lens: 'Economics', fit: 0.1 });
});
