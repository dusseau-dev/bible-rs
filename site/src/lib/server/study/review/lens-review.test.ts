import { describe, expect, it } from 'vitest';
import type { Discovery, EvidenceUnit } from '#lib/read/discoveries.js';
import type { StudySource } from '#lib/read/study.js';
import { passageLabel } from '../evidence.js';
import { historyCandidates, missingEnv, outputNames, parseReference, renderReview, researchFailures, REVIEW_PASSAGES, selectPassages, type PassageReview } from './lens-review.js';

const unit = (text: string, sourceIds: string[] = []): EvidenceUnit => ({ id: text, text, sourceIds, basis: 'history', tradition: null });
const card = (category: Discovery['category'], title: string, extra: Partial<Discovery> = {}): Discovery => ({
	id: title, category, title: unit(title, ['s1']), explanation: [unit(`${title} explained.`, ['s1'])], payoff: unit(`${title} matters.`, ['s2']), ...extra
});
const record = (title: string, kind: StudySource['kind'] = 'historical_record'): StudySource => ({
	id: title, title, author: 'A', kind, tradition: null, scope: 'related', url: 'https://r.example', location: '', license: '', excerpt: `${title} excerpt.`
});
const review = (over: Partial<PassageReview> = {}): PassageReview => ({
	reference: 'Ruth 2:2',
	passage: { reference: 'Ruth 2:2', text: '2 Ruth said…', context: 'c'.repeat(2000) },
	singlePass: [], lens: [], lensCounts: {}, failures: [], durationMs: 42_400,
	sources: [{ id: 's1', title: 'Source [One]', url: 'https://one.example' }, { id: 's2', title: 'World English Bible', url: '/read/web/ruth/2' }],
	checks: [], judged: { singlePass: [], records: [] },
	...over
});

describe('review passages', () => {
	it('lists the 14 passages of story 13 test T-7', () => {
		expect(REVIEW_PASSAGES).toEqual(['Ruth 2:2', 'Luke 2:1', 'Nehemiah 3:1', 'Genesis 3:7', 'Genesis 1:1', 'Psalm 23:1', 'Isaiah 53:5',
			'Jeremiah 29:11', 'Matthew 5:3', 'John 3:16', 'Romans 8:28', 'Philippians 4:13', 'Hebrews 11:1', 'Leviticus 20:10']);
	});
	it('parses each one back to the label the app shows for it', () => {
		for (const reference of REVIEW_PASSAGES) expect(passageLabel(parseReference(reference))).toBe(reference);
	});
});

describe('parseReference', () => {
	it('accepts Psalm and Psalms, and a single verse is its own range', () => {
		const psalm = { book: 18, chapter: 23, firstVerse: 1, lastVerse: 1 };
		expect(parseReference('Psalm 23:1')).toEqual(psalm);
		expect(parseReference('Psalms 23:1')).toEqual(psalm);
		expect(parseReference('ruth 2:2')).toEqual({ book: 7, chapter: 2, firstVerse: 2, lastVerse: 2 });
	});
	it('reads a verse range', () => {
		expect(parseReference('Genesis 1:1-3')).toEqual({ book: 0, chapter: 1, firstVerse: 1, lastVerse: 3 });
	});
	it('throws on an unknown book or a malformed reference', () => {
		expect(() => parseReference('Hezekiah 1:1')).toThrow(/Hezekiah/);
		expect(() => parseReference('Ruth')).toThrow(/Ruth/);
	});
});

describe('runner settings', () => {
	it('names every missing or blank required variable, and OpenAlex is optional', () => {
		expect(missingEnv({ CHEAPERINFERENCE_API_KEY: 'k', EXA_API_KEY: ' ' })).toEqual(['EXA_API_KEY', 'JEV_PROXY_URL', 'JEV_PROXY_TOKEN']);
		expect(missingEnv({ CHEAPERINFERENCE_API_KEY: 'k', EXA_API_KEY: 'k', JEV_PROXY_URL: 'u', JEV_PROXY_TOKEN: 't' })).toEqual([]);
	});
	it('runs every passage, or only those REVIEW_ONLY names', () => {
		expect(selectPassages(undefined)).toEqual(REVIEW_PASSAGES);
		expect(selectPassages(' ')).toEqual(REVIEW_PASSAGES);
		expect(selectPassages('john 3:16, Ruth 2:2')).toEqual(['John 3:16', 'Ruth 2:2']);
		expect(() => selectPassages('Ruth 2:2,Acts 1:1')).toThrow(/Acts 1:1/);
	});
	it('records research searches that did not complete, but not those that are switched off', () => {
		expect(researchFailures({ scholarship: 'failed', questions: 'complete', news: 'rate_limited' })).toEqual(['research scholarship: failed', 'research news: rate_limited']);
		expect(researchFailures({ scholarship: 'complete', questions: 'disabled', news: 'disabled' })).toEqual([]);
	});
	it('never overwrites an earlier run: both files take the first suffix free for both', () => {
		const taken = (names: string[]) => (name: string) => names.includes(name);
		expect(outputNames('2026-12-01', taken([]))).toEqual({ review: '2026-12-01-lens-research-review.md', candidates: '2026-12-01-history-candidates.json' });
		expect(outputNames('2026-12-01', taken(['2026-12-01-history-candidates.json']))).toEqual({ review: '2026-12-01-lens-research-review-2.md', candidates: '2026-12-01-history-candidates-2.json' });
		expect(outputNames('2026-12-01', taken(['2026-12-01-lens-research-review.md', '2026-12-01-lens-research-review-2.md'])))
			.toEqual({ review: '2026-12-01-lens-research-review-3.md', candidates: '2026-12-01-history-candidates-3.json' });
	});
});

describe('renderReview', () => {
	const results = [
		review({
			singlePass: [card('history', 'Gleaning rights'), card('related', 'Leviticus 19')],
			lens: [card('history', 'Harvest wages', { lens: 'Economics', fit: 0.7249 }), card('academic', 'Levirate debate', { fit: 0.5 }),
				card('history', 'Threshing floors', { lens: 'Society', title: unit('Threshing floors', ['odd']) })],
			sources: [...review().sources, { id: 'odd', title: 'Odd URL', url: 'https://odd.example/a (b) c' }],
			lensCounts: { Economics: 2, Society: 1, Politics: 0 },
			failures: ['lens-economics: timeout']
		}),
		review({ reference: 'Luke 2:1', durationMs: 1_000 })
	];
	const markdown = renderReview(results, { date: '2026-12-01' });

	it('opens with a title, the date and how the review was produced', () => {
		expect(markdown).toMatch(/^# .+\n\n2026-12-01\n/);
		expect(markdown).toContain('production check route');
		expect(markdown).toMatch(/rate limits/);
		expect(markdown).toMatch(/beyond the text/);
	});
	it('summarises each passage in one table row', () => {
		expect(markdown).toContain('| Passage | Single-pass history | Single-pass academia | Lens cards | Failures |');
		expect(markdown).toContain('| Ruth 2:2 | 1 | 0 | Economics 2, Society 1 | 1 |');
		expect(markdown).toContain('| Luke 2:1 | 0 | 0 | None | 0 |');
	});
	it('shows each card as a bullet with its label, bold title, text and linked sources', () => {
		expect(markdown).toContain('- History: **Gleaning rights** Gleaning rights explained. Gleaning rights matters. Sources: [Source \\[One\\]](<https://one.example>), World English Bible');
		expect(markdown).toContain('[Odd URL](<https://odd.example/a (b) c>)');
		expect(markdown).toContain('- Economics (fit 0.72): **Harvest wages**');
		expect(markdown).toContain('- Academia (fit 0.50): **Levirate debate**');
		expect(markdown).toContain('- Related: **Leviticus 19**');
	});
	it('lists failures and shows None for empty sections, without emoji', () => {
		expect(markdown).toContain('lens-economics: timeout');
		const luke = markdown.slice(markdown.indexOf('## Luke 2:1'));
		expect(luke).toMatch(/### Single pass\n\nNone\.\n\n### Lens research\n\nNone\./);
		expect(markdown).not.toMatch(/\p{Extended_Pictographic}/u);
	});
});

describe('historyCandidates', () => {
	const historyLens = card('history', 'Harvest wages', { lens: 'Economics', fit: 0.7 });
	const dropped = { perspective: 'Economics', category: 'history' as const, discovery: card('history', 'Dropped'), answers: { lens_1: 0.1 }, kept: false };
	const result = review({
		checks: [{ perspective: 'Economics', category: 'history', discovery: historyLens, answers: { lens_1: 0.7 }, kept: true }, dropped],
		judged: {
			singlePass: [{ discovery: card('history', 'Gleaning rights'), answers: { lens_3: 0.6 } }],
			records: [{ source: record('Gezer calendar'), answers: { lens_0: 0.4 } }]
		}
	});
	const candidates = historyCandidates([result]);

	it('lists records, then single-pass cards, then lens checks, with ids from the passage, origin and note', () => {
		expect(candidates.map(c => c.origin)).toEqual(['record', 'single-pass', 'lens', 'lens']);
		for (const c of candidates) expect(c.id).toMatch(new RegExp(`^ruth-2-2:${c.origin}:[0-9a-f]{10}$`));
		expect(new Set(candidates.map(c => c.id)).size).toBe(4);
	});
	it('gives the same note the same id wherever it appears in the list', () => {
		const moved = historyCandidates([{ ...result, checks: [dropped, ...result.checks] }]);
		const id = (list: typeof candidates) => list.find(c => c.note.title === 'Dropped')!.id;
		expect(id(moved)).toBe(id(candidates));
	});
	it('keeps ids unique when the same note is checked twice', () => {
		const ids = historyCandidates([{ ...result, checks: [dropped, dropped] }]).filter(c => c.origin === 'lens').map(c => c.id);
		expect(ids[1]).toBe(`${ids[0]}-2`);
	});
	it('records the note Jev judged, its raw answers and, for lens checks, whether it was kept', () => {
		const [gezer, gleaning, wages, dropped] = candidates;
		expect(gezer).toMatchObject({ origin: 'record', category: 'historical_record', note: { title: 'Gezer calendar', text: 'Gezer calendar excerpt.' }, answers: { lens_0: 0.4 } });
		expect(gezer.kept).toBeUndefined();
		expect(gleaning).toMatchObject({ origin: 'single-pass', category: 'history', note: { title: 'Gleaning rights', text: 'Gleaning rights explained. Gleaning rights matters.' } });
		expect(wages).toMatchObject({ origin: 'lens', category: 'Economics', kept: true, answers: { lens_1: 0.7 } });
		expect(dropped.kept).toBe(false);
	});
	it('carries the passage with its context cut to 1500 characters', () => {
		expect(candidates[0].passage).toEqual({ reference: 'Ruth 2:2', text: '2 Ruth said…', context: 'c'.repeat(1500) });
	});
});
