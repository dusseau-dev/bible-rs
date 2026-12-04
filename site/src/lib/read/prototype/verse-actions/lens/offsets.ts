import type { Run } from '../../../core';
import type { Span } from './paint.svelte';

/** Display offsets include spaces inserted by Scripture layout. Saved highlights use source offsets. */
export function verseParts(runs: Run[]) {
	let start = 0;
	return runs.map((run) => {
		const part = { run, start, end: start + run.text.length };
		start = part.end;
		return part;
	});
}

export function sourceSpan(parts: ReturnType<typeof verseParts>, span: Span): Span | null {
	const selected = parts.filter(({ run, start, end }) => !run.added && start < span.end && end > span.start);
	const first = selected[0];
	const last = selected.at(-1);
	return first && last ? {
		start: first.run.offset + Math.max(0, span.start - first.start),
		end: last.run.offset + Math.min(last.run.text.length, span.end - last.start)
	} : null;
}

export function displaySpan(parts: ReturnType<typeof verseParts>, span: Span): Span | null {
	const visible = parts.filter(({ run }) => !run.added && run.offset < span.end && run.offset + run.text.length > span.start);
	const first = visible[0];
	const last = visible.at(-1);
	return first && last ? {
		start: first.start + Math.max(0, span.start - first.run.offset),
		end: last.start + Math.min(last.run.text.length, span.end - last.run.offset)
	} : null;
}
