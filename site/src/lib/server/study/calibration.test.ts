import { expect, it } from 'vitest';
import { HISTORY_TOPICS } from '#lib/read/history-topics.js';
import { calibrationReport, chooseThresholds, evaluate, GRID, labelledRows, type JudgedNote } from './calibration';
import { LENS_THRESHOLDS } from './history-check';

const answers = (lens: number, fit: number, beyond = 0.9) => Object.fromEntries([...HISTORY_TOPICS.map((_, i) => [`lens_${i}`, i === lens ? fit : 0.05]), ['beyond_text', beyond]]);
const row = (id: string, expected: JudgedNote['expected'], got: Record<string, number>): JudgedNote => ({
	id, origin: 'record', passage: { reference: 'Ruth 2:2', text: 't', context: 'c' }, note: { text: 'n' }, expected, reason: 'because', answers: got
});
const current = { floor: LENS_THRESHOLDS.floor, beyondText: LENS_THRESHOLDS.beyondText };

it('counts keep and lens accuracy, listing should-drop kept, should-keep dropped and wrong-lens rows', () => {
	const rows = [
		row('good', { lens: 'Economics', beyondText: true }, answers(1, 0.9)),
		row('dropped-ok', { lens: null, beyondText: true }, answers(1, 0.05)),
		row('drop-kept', { lens: null, beyondText: true }, answers(1, 0.9)),
		row('keep-dropped', { lens: 'Economics', beyondText: true }, answers(1, 0.1)),
		row('wrong-lens', { lens: 'Economics', beyondText: true }, answers(2, 0.9)),
		row('retold', { lens: 'Economics', beyondText: false }, answers(1, 0.9, 0.1))
	];
	expect(evaluate(rows, current)).toEqual({
		keep: { correct: 4, total: 6 },
		lens: { correct: 1, total: 2 },
		mistakes: [
			{ id: 'drop-kept', expected: 'drop', got: 'Economics' },
			{ id: 'keep-dropped', expected: 'Economics', got: 'drop' },
			{ id: 'wrong-lens', expected: 'Economics', got: 'Politics and power' }
		]
	});
});

const labelled = [
	row('a', { lens: 'Economics', beyondText: true }, answers(1, 0.45)),
	row('b', { lens: 'Economics', beyondText: true }, answers(1, 0.6)),
	row('c', { lens: null, beyondText: true }, answers(1, 0.3)),
	row('d', { lens: null, beyondText: true }, answers(1, 0.25))
];

it('finds the floor that fixes a mis-set one', () => {
	expect(evaluate(labelled, current).keep.correct).toBe(2);
	const { thresholds, result } = chooseThresholds(labelled);
	expect(result.keep).toEqual({ correct: 4, total: 4 });
	expect(thresholds.floor).toBeGreaterThan(0.3);
	expect(thresholds.floor).toBeLessThanOrEqual(0.45);
});

it('breaks ties by closeness to the current thresholds, then by the lower floor', () => {
	const easy = [row('a', { lens: 'Economics', beyondText: true }, answers(1, 0.9))];
	expect(chooseThresholds(easy).thresholds).toEqual(current);
	expect(chooseThresholds(easy, [0.1, 0.8]).thresholds).toEqual({ floor: 0.1, beyondText: 0.1 });
	// Floor 0.1 and 0.3 are equally far from 0.2; the lower wins. Same for beyondText 0.3 and 0.5 around 0.4.
	expect(chooseThresholds(easy, [0.1, 0.3, 0.5]).thresholds).toEqual({ floor: 0.1, beyondText: 0.3 });
	expect(chooseThresholds(easy, [0.1, 0.8], { floor: 0.9, beyondText: 0.9 }).thresholds).toEqual({ floor: 0.8, beyondText: 0.8 });
});

it('throws on an empty row list', () => {
	expect(() => chooseThresholds([])).toThrow();
});

it('reports both threshold sets and lists the chosen mistakes', () => {
	const chosen = { thresholds: { floor: 0.5, beyondText: 0.4 }, result: evaluate(labelled, { floor: 0.5, beyondText: 0.4 }) };
	const wrong = chooseThresholds([row('x', { lens: null, beyondText: true }, answers(1, 0.9))]);
	const report = calibrationReport(labelled, current, wrong);
	expect(report).toContain('| Floor | 0.2 |');
	expect(report).toContain('| Beyond text | 0.4 |');
	expect(report).toMatch(/Keep \| 2\/4 \|/);
	const withMistakes = calibrationReport(labelled, current, chosen);
	expect(withMistakes).toContain('| Floor | 0.2 | 0.5 |');
	expect(withMistakes).toContain('Mistakes');
	expect(withMistakes).toContain('- a: expected Economics, got drop');
});

it('searches an exact grid from 0.05 to 0.9', () => {
	expect(GRID).toHaveLength(18);
	expect(GRID).toContain(0.15);
	expect(GRID).toContain(0.3);
	expect(GRID.every(v => v === Number(v.toFixed(2)))).toBe(true);
});

const raw = (id: string, changes: Record<string, unknown> = {}) => ({ id, origin: 'lens', category: 'Economics', passage: { reference: 'Ruth 2:2', text: 't', context: 'c' }, note: { title: 'T', text: 'n' }, kept: true,
	answers: answers(1, 0.9), expected: { lens: 'Economics', beyondText: true }, reason: 'because', ...changes });

it('accepts labelled review rows, with a null lens for no fit', () => {
	const rows = labelledRows([raw('a'), raw('b', { expected: { lens: null, beyondText: false } })]);
	expect(rows.map(r => r.id)).toEqual(['a', 'b']);
	expect(rows[1].expected.lens).toBeNull();
});

it.each([
	['not an array', 'nope', /array/],
	['no expected label', { expected: undefined }, /"bad"/],
	['a missing id, named by position', { id: undefined }, /row 1 /],
	['an unknown lens', { expected: { lens: 'Sports', beyondText: true } }, /"bad"/],
	['a non-boolean beyondText', { expected: { lens: null, beyondText: 'yes' } }, /"bad"/],
	['an empty reason', { reason: '  ' }, /"bad"/],
	['a missing answer', { answers: { lens_0: 0.5 } }, /"bad"/],
	['a non-numeric answer', { answers: { ...answers(1, 0.9), beyond_text: 'high' } }, /"bad"/]
])('rejects %s, naming the first invalid row', (_name, changes, message) => {
	const rows = typeof changes === 'string' ? changes : [raw('good'), raw('bad', changes as Record<string, unknown>), raw('worse', { reason: '' })];
	expect(() => labelledRows(rows)).toThrow(message);
	if (typeof rows !== 'string') expect(() => labelledRows(rows)).not.toThrow(/worse/);
});
