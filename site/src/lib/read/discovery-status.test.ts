import { expect, it } from 'vitest';
import { discoveryBadges, discoveryNotices, emptyCategory } from './discovery-status';
import type { StudyResult } from './study';

it('labels each search problem with the approved badge wording and icon [story 4 AC-2]', () => {
	const result = { reference: '', passageText: '', contextText: '', sources: [], terms: [], claims: [], videos: [], papers: [], guide: [], testimonials: [], answer: null,
		discovery: { sources: 'rate_limited', testimonials: 'failed', papers: 'disabled', videos: 'partial' },
		message: 'No discoveries could be verified from the available evidence. Source excerpts are still available.' } satisfies StudyResult;
	expect(discoveryBadges(result, 'all').map(b => [b.label, b.icon])).toEqual([
		['Sources: limit reached', 'clock'], ['Testimonies unavailable', 'warning'], ['Papers off', 'slash-circle'], ['Videos: some missing', 'warning'], ['No verified discoveries', 'info']
	]);
	expect(discoveryBadges({ ...result, message: 'AI explanations are unavailable right now. Sources and language data are still available.' }, 'videos').map(b => b.label))
		.toEqual(['Videos: some missing', 'AI notes unavailable']);
	expect(discoveryBadges(result, 'all')[2].sentence).toBe('Paper search is not enabled.');
	expect(discoveryBadges(result, 'all').map(b => b.tone)).toEqual(['error', 'error', 'info', 'error', 'info']);
});
it('does not describe a disabled or failed search as a completed empty search', () => {
	for (const status of ['disabled', 'failed', 'rate_limited', 'partial'] as const) {
		const r = { discovery: { videos: status } } as StudyResult;
		expect(discoveryNotices(r, 'videos')).toHaveLength(1);
		expect(emptyCategory(r, 'videos')).toContain('reviewed');
	}
	const r = { discovery: { videos: 'complete' } } as StudyResult;
	expect(discoveryNotices(r, 'videos')).toEqual([]);
	expect(emptyCategory(r, 'videos')).toContain('matched');
});
it('shows the approved History badge when Jev could not check history, on History and All only [story 9 AC-6]', () => {
	const r = { discovery: { sources: 'complete', papers: 'complete', testimonials: 'complete', videos: 'complete', history: 'failed' } } as StudyResult;
	expect(discoveryBadges(r, 'history').map(b => [b.label, b.sentence, b.icon, b.tone])).toEqual([['History unavailable', 'History notes could not be checked. Try again later.', 'warning', 'error']]);
	expect(discoveryBadges(r, 'all').map(b => b.label)).toEqual(['History unavailable']);
	expect(discoveryBadges(r, 'videos')).toEqual([]);
	expect(discoveryBadges({ discovery: { ...r.discovery!, history: 'complete' } } as StudyResult, 'history')).toEqual([]);
});
it('shows unavailable paper discovery alongside existing Academic notes', () => {
	const r = { discovery: { sources: 'complete', papers: 'disabled', videos: 'failed' } } as StudyResult;
	expect(discoveryNotices(r, 'academic')).toEqual(['Paper search is not enabled.']);
});
