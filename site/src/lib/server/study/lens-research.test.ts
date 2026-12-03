import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('./answer.js', () => ({ requestJson: vi.fn() }));
vi.mock('./evidence-review.js', async (actual) => ({ ...await actual<typeof import('./evidence-review.js')>(), reviewUnits: vi.fn() }));
vi.mock('./jev.js', async (actual) => ({ ...await actual<typeof import('./jev.js')>(), askNouls: vi.fn() }));
vi.mock('./research-packet.js', async (actual) => ({ ...await actual<typeof import('./research-packet.js')>(), foundationDocuments: vi.fn(async () => []) }));
vi.mock('./academic.js', () => ({ abstractDocuments: vi.fn(async () => []) }));
import { requestJson } from './answer.js';
import { reviewUnits } from './evidence-review.js';
import { askNouls, JevBadAnswer, JevUnavailable } from './jev.js';
import { foundationDocuments, type ResearchDocument } from './research-packet.js';
import { abstractDocuments } from './academic.js';
import { ACADEMIA_THRESHOLDS, capPerLens, LENS_LIMITS, PERSPECTIVES, rankDiscoveries, researchLenses, STUDY_RUN_MS } from './lens-research';
import { discoveryUnits, PAYOFF_BASIS } from './discovery-schema.js';
import { fixtureDiscovery, fixturePacket } from './discovery-fixtures';
import type { Discovery } from '#lib/read/discoveries.js';
import type { StudySource } from '#lib/read/study.js';

const passage = { reference: 'Ruth 2:2', text: 'Let me glean.', context: 'Let me glean.' };
const input = (changes = {}) => ({ packet: fixturePacket(), passage, aiKey: 'ai', exaKey: 'exa', openAlexKey: 'oa', signal: AbortSignal.timeout(5000), ...changes });
const generated = (n: number, category = 'history') => Array.from({ length: n }, (_, i) => ({ ...fixtureDiscovery(), id: `d${i}`, category, title: { ...fixtureDiscovery().title, text: `Discovery ${i}` } }));
const economics = PERSPECTIVES.find(p => p.id === 'Economics')!;
/** Plans questions for the named perspectives only, then answers every lens with `items`. */
function ai(questions: Record<string, string[]>, items: (lens: string, round: number) => unknown[] = () => generated(1), followUp: string | null = null) {
	vi.mocked(requestJson).mockImplementation(async (_key, instruction, content) => {
		if ((content as { perspectives?: unknown }).perspectives) return { perspectives: Object.entries(questions).map(([id, qs]) => ({ id, questions: qs })) };
		const c = content as { perspective: { name: string }; alreadyWritten: string[] };
		return { items: items(c.perspective.name, c.alreadyWritten.length ? 1 : 0), followUp: c.alreadyWritten.length ? 'Another?' : followUp };
	});
}
/** Jev: every question passes except those listed; every answer fits Economics at `fit` and goes beyond the text. */
function jev(rejected: string[] = [], fit = 0.9) {
	vi.mocked(askNouls).mockImplementation(async (state, questions) => {
		const out: Record<string, number> = {};
		for (const [name, text] of Object.entries(questions)) out[name] = name.startsWith('q') ? (rejected.some(r => text.includes(r)) ? 0.1 : 0.9)
			: name === 'lens_1' || name === 'fits' ? fit : name === 'beyond_text' ? 0.9 : 0.05;
		return out as never;
	});
}
const answerCalls = () => vi.mocked(requestJson).mock.calls.filter(([, , content]) => (content as { perspective?: unknown }).perspective);
beforeEach(() => {
	vi.spyOn(console, 'info').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {});
	vi.mocked(reviewUnits).mockImplementation(async (units) => new Set(units.map(u => u.id)));
});
afterEach(() => { vi.restoreAllMocks(); vi.mocked(requestJson).mockReset(); vi.mocked(askNouls).mockReset(); vi.mocked(foundationDocuments).mockClear(); });

it('researches only the questions Jev keeps, searching foundation sites for each [AC-1, AC-2, AC-3]', async () => {
	ai({ Economics: ['Who could glean?', 'What did a harvest earn?', 'Trivia?'] });
	jev(['Trivia?']);
	const outcome = await researchLenses(input());
	expect(vi.mocked(foundationDocuments).mock.calls.map(([query]) => query)).toEqual(['Ruth 2:2 Who could glean?', 'Ruth 2:2 What did a harvest earn?']);
	expect(answerCalls()[0][1]).toContain(PAYOFF_BASIS);
	expect(answerCalls()).toHaveLength(1);
	expect((answerCalls()[0][2] as { questions: string[] }).questions).toEqual(['Who could glean?', 'What did a harvest earn?']);
	expect(outcome.discoveries).toEqual([expect.objectContaining({ category: 'history', lens: 'Economics', fit: 0.9 })]);
	expect(outcome.failed).toBe(false);
});

it('searches OpenAlex abstracts only for Academia questions [AC-3]', async () => {
	ai({ Academia: ['What do scholars debate?'], Economics: ['Who could glean?'] }, (lens) => generated(1, lens === 'Academia' ? 'academic' : 'history'));
	jev();
	await researchLenses(input());
	expect(vi.mocked(abstractDocuments).mock.calls.map(([query]) => query)).toEqual(['Ruth 2:2 What do scholars debate?']);
});

it('drops answers the evidence review rejects or that miss their lens, leaving support to the review [AC-5, rule 3]', async () => {
	ai({ Economics: ['Who could glean?'] }, () => generated(2));
	jev([], 0.9);
	vi.mocked(reviewUnits).mockImplementation(async (units) => new Set(units.filter(u => !u.id.startsWith('economics-0-1')).map(u => u.id)));
	expect((await researchLenses(input())).discoveries).toHaveLength(1);
	const answerChecks = vi.mocked(askNouls).mock.calls.filter(([, questions]) => !Object.keys(questions).some(n => n.startsWith('q')));
	expect(answerChecks.length).toBeGreaterThan(0);
	for (const [state, questions] of answerChecks) {
		expect(Object.keys(questions)).not.toContain('supported');
		expect(state).not.toHaveProperty('evidence');
	}
	jev([], 0.1);
	expect((await researchLenses(input())).discoveries).toHaveLength(0);
});

it('takes one follow-up round only, and shows at most three cards per lens [AC-4, AC-6]', async () => {
	ai({ Economics: ['Who could glean?'] }, (_lens, round) => generated(round ? 2 : 1), 'What did gleaners keep?');
	jev();
	const outcome = await researchLenses(input());
	expect(answerCalls()).toHaveLength(2);
	expect(vi.mocked(foundationDocuments).mock.calls.map(([query]) => query)).toEqual(['Ruth 2:2 Who could glean?', 'Ruth 2:2 What did gleaners keep?']);
	expect(outcome.discoveries).toHaveLength(3);

	ai({ Economics: ['Who could glean?'] }, () => generated(5));
	expect((await researchLenses(input())).discoveries).toHaveLength(LENS_LIMITS.cardsPerLens);
});

it('caps cards by the lens Jev files them under, even when several perspectives land in one lens [AC-6, pass 3]', async () => {
	// jev() files every history answer under Economics, so Society's cards join Economics' cards.
	ai({ Economics: ['Who could glean?'], Society: ['Who were the poor?'] }, () => generated(LENS_LIMITS.cardsPerLens));
	jev();
	const outcome = await researchLenses(input());
	expect(outcome.discoveries).toHaveLength(LENS_LIMITS.cardsPerLens);
	expect(outcome.discoveries.every(d => d.lens === 'Economics')).toBe(true);
	const ids = new Set(outcome.discoveries.flatMap(d => discoveryUnits(d).flatMap(u => u.sourceIds)));
	expect(outcome.documents.every(doc => ids.has(doc.source.id))).toBe(true);
});

it('gives a lens with nothing to add no cards, and reports each lens as it finishes [AC-7, AC-8]', async () => {
	ai({ Economics: ['Who could glean?'], 'Technology and infrastructure': [] });
	jev();
	const finished: string[] = [];
	const outcome = await researchLenses(input(), found => finished.push(`${found.perspective.id}:${found.discoveries.length}`));
	expect(finished).toHaveLength(PERSPECTIVES.length);
	expect(finished).toContain('Economics:1');
	expect(finished).toContain('Technology and infrastructure:0');
	expect(outcome.discoveries).toHaveLength(1);
});

it('shows no unchecked answers when Jev is down, and keeps other lenses when one fails [AC-10, AC-11]', async () => {
	ai({ Economics: ['Who could glean?'], Society: ['Who were the poor?'] });
	vi.mocked(askNouls).mockRejectedValue(new JevUnavailable('timeout'));
	const down = await researchLenses(input());
	expect(down).toMatchObject({ discoveries: [], historyChecked: false, failed: true });

	jev();
	ai({ Economics: ['Who could glean?'], Society: ['Who were the poor?'] }, (lens) => { if (lens === 'Society') throw new Error('provider down'); return generated(1); });
	const partial = await researchLenses(input());
	expect(partial.discoveries).toHaveLength(1);
	expect(partial.historyChecked).toBe(true);
	// A failed lens is reported so the study is not cached as complete.
	expect(partial.failed).toBe(true);
	expect(vi.mocked(console.warn).mock.calls.map(([line]) => JSON.parse(String(line)))).toContainEqual({ event: 'search-failed', search: 'lens-society', reason: 'provider down' });
});

it('stays within the AI call cap for a full study [AC-12]', async () => {
	ai(Object.fromEntries(PERSPECTIVES.map(p => [p.id, ['One?', 'Two?', 'Three?']])), (lens, round) => generated(round ? 2 : 1, lens === 'Academia' ? 'academic' : 'history'), 'Follow up?');
	jev();
	await researchLenses(input());
	expect(vi.mocked(requestJson).mock.calls.length + vi.mocked(reviewUnits).mock.calls.length).toBeLessThanOrEqual(LENS_LIMITS.aiCalls);
});

/** CheaperInference took 11–33 s per call on 2026-12-02, whatever the model, tier or output length. */
const PROVIDER_CALL_MS = 30_000;
it('leaves each lens time to plan, answer and review at the provider\'s measured speed [AC-12]', () => {
	expect(LENS_LIMITS.totalMs).toBeGreaterThanOrEqual(3 * PROVIDER_CALL_MS + 10_000);
	// A follow-up turn starts only when its answer and the review still fit.
	expect(LENS_LIMITS.followUpMinMs).toBeGreaterThanOrEqual(2 * PROVIDER_CALL_MS);
	expect(STUDY_RUN_MS).toBeGreaterThan(LENS_LIMITS.totalMs);
});

it('gives every unit a study-wide unique id and keeps the cited documents [AC-6]', async () => {
	const doc: ResearchDocument = { ...fixturePacket().documents[0], originalWork: 'gleaning', source: { ...fixturePacket().documents[0].source, id: 'research:gleaning' } };
	vi.mocked(foundationDocuments).mockResolvedValue([doc]);
	ai({ Economics: ['Who could glean?'] }, () => generated(1).map(d => ({ ...d, title: { ...d.title, sourceIds: ['research:gleaning'] } })));
	jev();
	const outcome = await researchLenses(input());
	const ids = outcome.discoveries.flatMap(d => discoveryUnits(d).map(u => u.id));
	expect(new Set(ids).size).toBe(ids.length);
	expect(ids.every(id => id.startsWith(economics.slug))).toBe(true);
	expect(outcome.documents.map(d => d.source.id).sort()).toEqual(['research:gleaning', 's1']);
});

it('keeps the copy of a shared source whose excerpt holds the verified quote, whichever lens finished last [AC-6]', async () => {
	const base = fixturePacket().documents[0];
	const copy = (excerpt: string): ResearchDocument => ({ ...base, originalWork: 'gleaning', source: { ...base.source, id: 'research:gleaning', kind: 'academic', excerpt } });
	const quote = 'a gleaner kept what she gathered';
	vi.mocked(foundationDocuments).mockImplementation(async (query) => [copy(query.includes('glean') ? `Law and custom: ${quote}.` : 'Harvest households and their labor.')]);
	vi.mocked(reviewUnits).mockImplementation(async (units, packet) => {
		const holds = packet.documents.some(d => d.source.excerpt.includes(quote));
		packet.reviews = units.map(u => ({ unitId: u.id, supports: holds ? [{ sourceId: 'research:gleaning', quote }] : [] }));
		return new Set(units.map(u => u.id));
	});
	ai({ Economics: ['Who could glean?'], Society: ['Who worked the harvest?'] }, () => generated(1).map(d => ({ ...d, title: { ...d.title, sourceIds: ['research:gleaning'] } })));
	jev();
	const outcome = await researchLenses(input());
	expect(outcome.documents.find(d => d.source.id === 'research:gleaning')?.source.excerpt).toContain(quote);
});

it('keeps every lens\'s verified quote when two lenses cite different excerpts of one source [AC-6, final2]', async () => {
	const base = fixturePacket().documents[0];
	const copy = (excerpt: string): ResearchDocument => ({ ...base, originalWork: 'gleaning', source: { ...base.source, id: 'research:gleaning', kind: 'academic', excerpt } });
	const quotes = ['a gleaner kept what she gathered', 'harvest households hired day laborers'];
	vi.mocked(foundationDocuments).mockImplementation(async (query) => [copy(query.includes('glean') ? `Law and custom: ${quotes[0]}.` : `Labor: ${quotes[1]}.`)]);
	vi.mocked(reviewUnits).mockImplementation(async (units, packet) => {
		const held = quotes.filter(q => packet.documents.some(d => d.source.excerpt.includes(q)));
		packet.reviews = [...(packet.reviews ?? []), ...units.map(u => ({ unitId: u.id, supports: held.map(quote => ({ sourceId: 'research:gleaning', quote })) }))];
		return new Set(units.map(u => u.id));
	});
	ai({ Economics: ['Who could glean?'], Society: ['Who worked the harvest?'] }, () => generated(1).map(d => ({ ...d, title: { ...d.title, sourceIds: ['research:gleaning'] } })));
	jev();
	const outcome = await researchLenses(input());
	const excerpt = outcome.documents.find(d => d.source.id === 'research:gleaning')?.source.excerpt ?? '';
	for (const quote of quotes) expect(excerpt).toContain(quote);
});

// Value: protects=every excerpt a lens's searches find reaches its writer and reviewer; fails_when=gather keeps only the first copy of a source; why_new=final7 review
it('keeps every excerpt of one source found by different questions in one lens [AC-3, final7]', async () => {
	const base = fixturePacket().documents[0];
	const copy = (excerpt: string): ResearchDocument => ({ ...base, originalWork: 'gleaning', source: { ...base.source, id: 'research:gleaning', kind: 'academic', excerpt } });
	const quotes = ['a gleaner kept what she gathered', 'a harvest earned a season of bread'];
	vi.mocked(foundationDocuments).mockImplementation(async (query) => [copy(query.includes('glean') ? `Law: ${quotes[0]}.` : `Wages: ${quotes[1]}.`)]);
	ai({ Economics: ['Who could glean?', 'What did a harvest earn?'] }, () => generated(1).map(d => ({ ...d, title: { ...d.title, sourceIds: ['research:gleaning'] } })));
	jev();
	await researchLenses(input());
	const excerpts = vi.mocked(reviewUnits).mock.calls.flatMap(([, packet]) => packet.documents.filter(d => d.source.id === 'research:gleaning').map(d => d.source.excerpt));
	expect(excerpts.length).toBeGreaterThan(0);
	for (const excerpt of excerpts) for (const quote of quotes) expect(excerpt).toContain(quote);
});

it('caps any list of cards at the per-lens limit, best fit first', () => {
	const cards = Array.from({ length: LENS_LIMITS.cardsPerLens + 2 }, (_, i): Discovery => ({ ...fixtureDiscovery(), id: `c${i}`, category: 'history', lens: 'Economics', fit: i / 10 }));
	const kept = capPerLens([...cards, { ...fixtureDiscovery(), id: 'other', category: 'history', lens: 'Society', fit: 0 }]);
	expect(kept.filter(d => d.lens === 'Economics').map(d => d.id)).toEqual(cards.slice(-LENS_LIMITS.cardsPerLens).reverse().map(d => d.id));
	expect(kept.some(d => d.id === 'other')).toBe(true);
});

it('keeps the passage\'s scripture text in a lens packet however much the searches return [AC-4]', async () => {
	const base = fixturePacket().documents[0];
	const hits = Array.from({ length: 18 }, (_, i): ResearchDocument => ({ ...base, originalWork: `hit${i}`, source: { ...base.source, id: `research:hit${i}`, kind: 'academic', excerpt: 'x'.repeat(6000) } }));
	vi.mocked(foundationDocuments).mockResolvedValue(hits);
	ai({ Economics: ['Who could glean?'] }, () => [], 'And then?');
	jev();
	await researchLenses(input());
	for (const [, , content] of answerCalls()) expect((content as { documents: Array<{ id: string }> }).documents.map(d => d.id)).toContain('s1');
	const reviewed = vi.mocked(reviewUnits).mock.calls.map(([, packet]) => packet.documents.map(d => d.source.id));
	for (const ids of reviewed) expect(ids).toContain('s1');
});

it('orders by category, then scope, then fit, leaving the general pass in its own order [story 9 AC-4]', () => {
	const sources = [{ id: 's1', scope: 'direct' }, { id: 'c', scope: 'context' }] as StudySource[];
	const make = (id: string, category: Discovery['category'], fit?: number, source = 's1'): Discovery => {
		const d = fixtureDiscovery();
		const cite = (u: typeof d.title) => ({ ...u, sourceIds: [source] });
		return { ...d, id, category, ...(fit === undefined ? {} : { fit }), title: cite(d.title), explanation: d.explanation.map(cite), payoff: cite(d.payoff) };
	};
	const ranked = rankDiscoveries([make('reflect', 'reflection'), make('weak', 'history', 0.3), make('context', 'history', 0.95, 'c'), make('strong', 'history', 0.9), make('related', 'related')], sources);
	expect(ranked.map(d => d.id)).toEqual(['strong', 'weak', 'context', 'related', 'reflect']);
});

/** Jev: the answer titled `Discovery 0` fits Economics, any other fits no lens. */
function jevFittingFirst() {
	vi.mocked(askNouls).mockImplementation(async (state, questions) => Object.fromEntries(Object.keys(questions).map(name =>
		[name, name === 'lens_1' ? ((state as { note: { title: string } }).note.title === 'Discovery 0' ? 0.9 : 0.05) : name.startsWith('q') || name === 'beyond_text' ? 0.9 : 0.05])) as never);
}

it('reports every checked answer with Jev\'s raw answers, category and whether it was kept [calibration]', async () => {
	ai({ Economics: ['Who could glean?'] }, () => generated(2));
	jevFittingFirst();
	const onChecked = vi.fn();
	const outcome = await researchLenses(input({ onChecked }));
	expect(onChecked).toHaveBeenCalledTimes(2);
	const checks = onChecked.mock.calls.map(([check]) => check);
	expect(checks.map(c => c.kept).sort()).toEqual([false, true]);
	for (const check of checks) {
		expect(check).toMatchObject({ perspective: 'Economics', category: 'history' });
		expect(check.answers).toEqual(expect.objectContaining({ lens_1: expect.any(Number), beyond_text: 0.9 }));
	}
	expect(outcome.discoveries.map(d => d.id)).toEqual([checks.find(c => c.kept).discovery.id]);
});

it('reports the Academia category, and a throwing onChecked never costs the lens its cards [calibration]', async () => {
	ai({ Academia: ['What do scholars debate?'] }, () => generated(1, 'academic'));
	jev();
	const onChecked = vi.fn(() => { throw new Error('recorder broke'); });
	const outcome = await researchLenses(input({ onChecked }));
	expect(onChecked).toHaveBeenCalledWith(expect.objectContaining({ category: 'academic', kept: true }));
	expect(outcome.discoveries).toHaveLength(1);
});

it('judges Academia against its own thresholds [calibration]', async () => {
	expect(ACADEMIA_THRESHOLDS).toEqual({ floor: 0.2, beyondText: 0.4 });
	ai({ Academia: ['What do scholars debate?'] }, () => generated(1, 'academic'));
	const academia = (fits: number, beyond: number) => vi.mocked(askNouls).mockImplementation(async (_s, qs) => Object.fromEntries(Object.keys(qs).map(n => [n, n === 'fits' ? fits : n === 'beyond_text' ? beyond : 0.9])) as never);
	academia(ACADEMIA_THRESHOLDS.floor, ACADEMIA_THRESHOLDS.beyondText);
	expect((await researchLenses(input())).discoveries).toHaveLength(1);
	academia(ACADEMIA_THRESHOLDS.floor - 0.01, 0.9);
	expect((await researchLenses(input())).discoveries).toHaveLength(0);
	academia(0.9, ACADEMIA_THRESHOLDS.beyondText - 0.01);
	expect((await researchLenses(input())).discoveries).toHaveLength(0);
});

it('still answers from the passage text when a foundation search rejects, and logs the failed search [story 13 AC-11]', async () => {
	vi.mocked(foundationDocuments).mockRejectedValueOnce(new Error('exa down'));
	ai({ Economics: ['Who could glean?'] });
	jev();
	const outcome = await researchLenses(input());
	expect(outcome.discoveries).toHaveLength(1);
	expect(outcome.failed).toBe(true);
	expect(vi.mocked(console.warn).mock.calls.map(([line]) => JSON.parse(String(line)))).toContainEqual({ event: 'search-failed', search: 'lens-economics-search', reason: 'exa down' });
});

it('reports a malformed question plan as failed, so an empty study is not cached as complete [final3]', async () => {
	vi.mocked(requestJson).mockResolvedValue({});
	jev();
	const outcome = await researchLenses(input());
	expect(outcome).toMatchObject({ discoveries: [], failed: true });
	expect(vi.mocked(console.warn).mock.calls.map(([line]) => JSON.parse(String(line)))).toContainEqual({ event: 'search-failed', search: 'lens-questions', reason: 'malformed plan' });
});

// Value: protects=a valid plan with no questions is not a failure; fails_when=an empty perspectives list marks sources partial; why_new=final5 review
it('accepts a valid plan with no questions as complete, not failed [final5]', async () => {
	vi.mocked(requestJson).mockResolvedValue({ perspectives: [] });
	jev();
	expect(await researchLenses(input())).toMatchObject({ discoveries: [], failed: false });
});

it('reports an answer without an items array as failed, but accepts a real empty answer [final4]', async () => {
	const plan = { perspectives: [{ id: 'Economics', questions: ['Who could glean?'] }] };
	vi.mocked(requestJson).mockImplementation(async (_key, _instruction, content) => (content as { perspectives?: unknown }).perspectives ? plan : {});
	jev();
	expect(await researchLenses(input())).toMatchObject({ discoveries: [], failed: true });
	expect(vi.mocked(console.warn).mock.calls.map(([line]) => JSON.parse(String(line)))).toContainEqual({ event: 'search-failed', search: 'lens-economics', reason: 'malformed lens answer' });
	vi.mocked(requestJson).mockImplementation(async (_key, _instruction, content) => (content as { perspectives?: unknown }).perspectives ? plan : { items: [], followUp: null });
	expect(await researchLenses(input())).toMatchObject({ discoveries: [], failed: false });
});

it('reports an answer whose items break the schema as failed, not as an empty success [final4 post-review]', async () => {
	const plan = { perspectives: [{ id: 'Economics', questions: ['Who could glean?'] }] };
	vi.mocked(requestJson).mockImplementation(async (_key, _instruction, content) => (content as { perspectives?: unknown }).perspectives ? plan : { items: [{ title: 'x' }], followUp: null });
	jev();
	expect(await researchLenses(input())).toMatchObject({ discoveries: [], failed: true });
	expect(vi.mocked(console.warn).mock.calls.map(([line]) => JSON.parse(String(line)))).toContainEqual({ event: 'search-failed', search: 'lens-economics', reason: 'malformed lens answer' });
});

it('skips the follow-up turn when the first answer already fills the lens or Jev rejects the follow-up question [story 13 AC-4]', async () => {
	ai({ Economics: ['Who could glean?'] }, () => generated(LENS_LIMITS.cardsPerLens), 'What did gleaners keep?');
	jev();
	await researchLenses(input());
	expect(answerCalls()).toHaveLength(1);

	vi.mocked(requestJson).mockReset();
	ai({ Economics: ['Who could glean?'] }, () => generated(1), 'Trivia?');
	jev(['Trivia?']);
	await researchLenses(input());
	expect(answerCalls()).toHaveLength(1);
});

it('does not mark History unchecked when only Academia\'s Jev check fails [story 13 AC-10]', async () => {
	ai({ Academia: ['What do scholars debate?'] }, () => generated(1, 'academic'));
	vi.mocked(askNouls).mockImplementation(async (_state, questions) => {
		if ('fits' in questions) throw new JevUnavailable('timeout');
		return Object.fromEntries(Object.keys(questions).map(n => [n, 0.9])) as never;
	});
	const outcome = await researchLenses(input());
	expect(outcome).toMatchObject({ discoveries: [], historyChecked: true });
});

const searchLogs = () => vi.mocked(console.warn).mock.calls.map(([line]) => JSON.parse(String(line)));

// Value: protects=a malformed question plan is reported, not trusted; fails_when=a plan with bad questions or an unknown lens throws or reports success; why_new=final6 review
it.each([
	[{ perspectives: [{ id: 'Economics', questions: null }] }],
	[{ perspectives: [{ id: 'Economics', questions: 'x' }] }],
	[{ perspectives: [{ id: 'Nope', questions: ['q'] }] }]
])('a malformed question plan marks research failed [final6] %#', async plan => {
	vi.mocked(requestJson).mockResolvedValue(plan as never);
	jev();
	const outcome = await researchLenses(input());
	expect(outcome.failed).toBe(true);
	expect(searchLogs()).toContainEqual({ event: 'search-failed', search: 'lens-questions', reason: 'malformed plan' });
});

// Value: protects=one bad Jev answer costs one card, not the lens or History; fails_when=a JevBadAnswer rejects the whole lens or marks History unchecked; why_new=final6 review
it('one bad Jev answer drops only that card [final6]', async () => {
	ai({ Economics: ['Who could glean?'] }, () => generated(2));
	jev();
	const checked = vi.mocked(askNouls).getMockImplementation()!;
	vi.mocked(askNouls).mockImplementation(async (state, questions, signal) => {
		if ((state as { note?: { title?: string } }).note?.title === 'Discovery 0') throw new JevBadAnswer('malformed');
		return checked(state, questions, signal);
	});
	const outcome = await researchLenses(input());
	expect(outcome.discoveries).toHaveLength(1);
	expect(outcome).toMatchObject({ failed: true, historyChecked: true });
	expect(searchLogs()).toContainEqual({ event: 'search-failed', search: 'jev-answer-economics', reason: 'malformed' });
});
