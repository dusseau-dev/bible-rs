import { HISTORY_LENSES, type HistoryLens } from '#lib/read/history-topics.js';
import { historyQuestions, lensVerdict, LENS_THRESHOLDS, type JevNote, type JevPassage, type Thresholds } from './history-check.js';

/** Story 9 test T-8: a real history result a person has labelled. `expected.lens` null means it fits no lens. */
export interface LabelledNote {
	id: string;
	origin: 'record' | 'lens' | 'single-pass';
	passage: JevPassage;
	note: JevNote;
	expected: { lens: HistoryLens | null; beyondText: boolean };
	reason: string;
}
/** A labelled note with Jev's raw answers to `historyQuestions()`. */
export interface JudgedNote extends LabelledNote { answers: Record<string, number> }

/**
 * The review run's candidates file once a person has added `expected` and `reason` to each row. Throws on the
 * first row that is not ready, naming it, so a half-labelled file never yields thresholds.
 */
export function labelledRows(raw: unknown): JudgedNote[] {
	if (!Array.isArray(raw)) throw new Error('labelled file must be a JSON array of rows');
	const names = Object.keys(historyQuestions());
	for (const [index, row] of raw.entries()) {
		const r = row as Partial<JudgedNote> | null;
		const lens = r?.expected?.lens;
		const ready = typeof r?.id === 'string'
			&& (lens === null || HISTORY_LENSES.includes(lens as HistoryLens))
			&& typeof r.expected?.beyondText === 'boolean'
			&& typeof r.reason === 'string' && r.reason.trim() !== ''
			&& names.every(name => typeof r.answers?.[name] === 'number' && Number.isFinite(r.answers[name]));
		if (!ready) throw new Error(`row ${JSON.stringify(r?.id ?? index)} needs a string id, expected.lens (a lens or null), boolean expected.beyondText, a reason, and Jev's answers`);
	}
	return raw as JudgedNote[];
}

export interface Evaluation {
	keep: { correct: number; total: number };
	lens: { correct: number; total: number };
	mistakes: Array<{ id: string; expected: string; got: string }>;
}

/** How well the thresholds reproduce the labels: keep or drop for every row, and the lens for rows rightly kept. */
export function evaluate(rows: JudgedNote[], thresholds: Thresholds): Evaluation {
	const out: Evaluation = { keep: { correct: 0, total: rows.length }, lens: { correct: 0, total: 0 }, mistakes: [] };
	for (const row of rows) {
		const shouldKeep = row.expected.lens !== null && row.expected.beyondText;
		const verdict = lensVerdict(row.answers, thresholds);
		const expected = shouldKeep ? row.expected.lens! : 'drop';
		if ((verdict !== null) !== shouldKeep) { out.mistakes.push({ id: row.id, expected, got: verdict?.lens ?? 'drop' }); continue; }
		out.keep.correct++;
		if (!verdict) continue;
		out.lens.total++;
		if (verdict.lens === expected) out.lens.correct++;
		else out.mistakes.push({ id: row.id, expected, got: verdict.lens });
	}
	return out;
}

/** 0.05 to 0.9; integer steps divided by 100 keep the values exact. */
export const GRID = Array.from({ length: 18 }, (_, i) => (i + 1) * 5 / 100);
/** Distances are rounded so 0.1 and 0.3 around 0.2 really tie despite float error. */
const distance = (t: Thresholds, current: Thresholds) => Math.round((Math.abs(t.floor - current.floor) + Math.abs(t.beyondText - current.beyondText)) * 1e6);

/** The grid pair that best reproduces the labels: keep accuracy, then lens accuracy, then nearest the current values, then lowest floor. */
export function chooseThresholds(rows: JudgedNote[], grid: number[] = GRID, current: Thresholds = LENS_THRESHOLDS): { thresholds: Thresholds; result: Evaluation } {
	if (!rows.length) throw new Error('cannot calibrate without labelled rows');
	const better = (a: { thresholds: Thresholds; result: Evaluation }, b: { thresholds: Thresholds; result: Evaluation }) =>
		a.result.keep.correct - b.result.keep.correct || a.result.lens.correct - b.result.lens.correct
		|| distance(b.thresholds, current) - distance(a.thresholds, current) || b.thresholds.floor - a.thresholds.floor || b.thresholds.beyondText - a.thresholds.beyondText;
	let best: { thresholds: Thresholds; result: Evaluation } | null = null;
	for (const floor of grid) for (const beyondText of grid) {
		const thresholds = { floor, beyondText };
		const candidate = { thresholds, result: evaluate(rows, thresholds) };
		if (!best || better(candidate, best) > 0) best = candidate;
	}
	return best!;
}

/** Markdown for the story's test record: current against chosen thresholds, and what the chosen ones still get wrong. */
export function calibrationReport(rows: JudgedNote[], current: Thresholds, chosen: ReturnType<typeof chooseThresholds>): string {
	const now = evaluate(rows, current);
	const fraction = ({ correct, total }: { correct: number; total: number }) => `${correct}/${total}`;
	const mistakes = chosen.result.mistakes.map(m => `- ${m.id}: expected ${m.expected}, got ${m.got}`);
	return [
		'| | Current | Chosen |', '| --- | --- | --- |',
		`| Floor | ${current.floor} | ${chosen.thresholds.floor} |`,
		`| Beyond text | ${current.beyondText} | ${chosen.thresholds.beyondText} |`,
		`| Keep | ${fraction(now.keep)} | ${fraction(chosen.result.keep)} |`,
		`| Lens | ${fraction(now.lens)} | ${fraction(chosen.result.lens)} |`,
		'', 'Mistakes at the chosen thresholds:', '', ...(mistakes.length ? mistakes : ['None.'])
	].join('\n');
}
