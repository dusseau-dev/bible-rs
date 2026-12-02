import { HISTORY_TOPICS, type HistoryLens } from '#lib/read/history-topics.js';
import type { StudyResult } from '#lib/read/study.js';
import { askNouls, type Nouls } from './jev.js';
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

/**
 * Files history claims and historical records under the lens Jev judges they serve, and drops the rest.
 * If Jev is unavailable, every unchecked history result is hidden (owner decision, 2026-12-01).
 * Returns whether the check completed.
 */
export async function checkHistory(result: StudyResult, signal?: AbortSignal): Promise<boolean> {
	const passage: JevPassage = { reference: result.reference, text: result.passageText, context: result.contextText };
	const claims = result.claims.filter(claim => claim.layer === 'history');
	const records = result.sources.filter(source => source.kind === 'historical_record');
	hideUnchecked(result);
	try {
		const [claimVerdicts, recordVerdicts] = await Promise.all([
			Promise.all(claims.map(claim => judgeHistory(passage, { title: claim.title, text: claim.text }, signal))),
			Promise.all(records.map(record => judgeHistory(passage, { title: record.title, text: record.excerpt }, signal)))
		]);
		const kept = new Map(claims.map((claim, index) => [claim, claimVerdicts[index].verdict]));
		result.claims = result.claims.flatMap(claim => {
			if (claim.layer !== 'history') return [claim];
			const verdict = kept.get(claim);
			return verdict ? [{ ...claim, ...verdict }] : [];
		});
		records.forEach((record, index) => {
			const verdict = recordVerdicts[index].verdict;
			record.lens = verdict?.lens ?? null;
			if (verdict) record.fit = verdict.fit;
		});
		return true;
	} catch (cause) {
		searchFailed('jev-history', cause);
		result.claims = result.claims.filter(claim => claim.layer !== 'history');
		for (const record of records) { record.lens = null; delete record.fit; }
		return false;
	}
}
