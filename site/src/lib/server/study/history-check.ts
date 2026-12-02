import { HISTORY_TOPICS, type HistoryLens } from '#lib/read/history-topics.js';
import type { StudyResult } from '#lib/read/study.js';
import { askNouls, JevBadAnswer, JevUnavailable, type Nouls } from './jev.js';
import { searchFailed } from './search-log.js';

/**
 * Story 9 thresholds. Provisional: test T-8 sets them from 20 labelled production results.
 * Below `floor` a note fits no lens and is dropped; between `floor` and `confident` it is kept and ranks lower.
 */
export const LENS_THRESHOLDS = { floor: 0.2, confident: 0.5, beyondText: 0.4 } as const;

export interface Thresholds { floor: number; beyondText: number }
export interface JevPassage { reference: string; text: string; context: string }
export interface LensVerdict { lens: HistoryLens; fit: number }
export interface JevNote { title?: string; text: string }

const lensKey = (index: number) => `lens_${index}`;

/** Jev requests in flight at once for one study, so a long list of records cannot fan out unbounded. */
export const JEV_CONCURRENCY = 4;

/** Maps items with at most `limit` calls in flight, keeping input order. After a failure no new call starts. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
	const results = new Array<R>(items.length);
	let next = 0, failed = false;
	const worker = async () => {
		try {
			while (!failed && next < items.length) { const index = next++; results[index] = await fn(items[index]); }
		} catch (cause) { failed = true; throw cause; }
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
	return results;
}

/** One yes/no question per lens goal, plus whether the note adds anything the passage does not already say. */
export const historyQuestions = (): Nouls => ({
	...Object.fromEntries(HISTORY_TOPICS.map((topic, index) => [lensKey(index),
		`Lens: ${topic.label}. Does \`note\` give the reader real insight into ${topic.goal}, for the passage in \`passage\`? Answer no if the note only mentions such things in passing.`])),
	beyond_text: 'Does `note` tell the reader something about `passage` that the passage text itself does not say, such as its setting, background or evidence? Answer no if it only retells or paraphrases the passage.'
});

/** The best lens above the floor, or null when no lens fits or the note adds nothing beyond the text. Calibration passes its own thresholds. */
export function lensVerdict(answers: Record<string, number>, thresholds: Thresholds = LENS_THRESHOLDS): LensVerdict | null {
	if ((answers.beyond_text ?? 0) < thresholds.beyondText) return null;
	let best: LensVerdict | null = null;
	HISTORY_TOPICS.forEach((topic, index) => {
		const fit = answers[lensKey(index)] ?? 0;
		if (fit >= thresholds.floor && (!best || fit > best.fit)) best = { lens: topic.label, fit };
	});
	return best;
}

/** Asks the lens questions about one note in one Jev request. */
export async function judgeHistory(passage: JevPassage, note: JevNote, signal?: AbortSignal) {
	const answers = await askNouls({ passage, note }, historyQuestions(), signal);
	return { verdict: lensVerdict(answers), answers };
}

/** Hides every historical record until Jev has checked it, so a streamed snapshot never shows one unchecked. */
export function hideUnchecked(result: StudyResult) {
	for (const source of result.sources) if (source.kind === 'historical_record') source.lens = null;
}

/** Hides every history result: history claims are dropped and records lose their lens. Returns false: no check completed. */
export function dropHistory(result: StudyResult): false {
	result.claims = result.claims.filter(claim => claim.layer !== 'history');
	for (const source of result.sources) if (source.kind === 'historical_record') { source.lens = null; delete source.fit; }
	return false;
}

/**
 * Files history claims and historical records under the lens Jev judges they serve, and drops the rest.
 * A bad answer or error for one note drops only that note. If Jev is unavailable, every unchecked
 * history result is hidden (owner decision, 2026-12-01). Returns whether the check completed.
 */
export async function checkHistory(result: StudyResult, signal?: AbortSignal): Promise<boolean> {
	const passage: JevPassage = { reference: result.reference, text: result.passageText, context: result.contextText };
	const claims = result.claims.filter(claim => claim.layer === 'history');
	const records = result.sources.filter(source => source.kind === 'historical_record');
	hideUnchecked(result);
	try {
		const notes: JevNote[] = [
			...claims.map(claim => ({ title: claim.title, text: claim.text })),
			...records.map(record => ({ title: record.title, text: record.excerpt }))
		];
		const verdicts = await mapLimit(notes, JEV_CONCURRENCY, note => judgeHistory(passage, note, signal).then(judged => judged.verdict, (cause: unknown) => {
			if (cause instanceof JevUnavailable && !(cause instanceof JevBadAnswer)) throw cause;
			searchFailed('jev-history', cause);
			return null;
		}));
		const kept = new Map(claims.map((claim, index) => [claim, verdicts[index]]));
		result.claims = result.claims.flatMap(claim => {
			if (claim.layer !== 'history') return [claim];
			const verdict = kept.get(claim);
			return verdict ? [{ ...claim, ...verdict }] : [];
		});
		records.forEach((record, index) => {
			const verdict = verdicts[claims.length + index];
			record.lens = verdict?.lens ?? null;
			if (verdict) record.fit = verdict.fit;
		});
		return true;
	} catch (cause) {
		searchFailed('jev-history', cause);
		return dropHistory(result);
	}
}
