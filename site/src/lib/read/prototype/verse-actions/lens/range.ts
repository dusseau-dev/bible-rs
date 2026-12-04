/*
 * Words of a verse as character offsets into its plain text, and back again: Gloss's anchors
 * (lib/anchor.ts), for one text. Marked only ever splits that text into elements, so offsets hold
 * whatever is painted on it.
 */
import type { Span } from './paint.svelte';

/** How many characters of `el`'s text come before a point in the document. */
function offsetIn(el: Element, node: Node, offset: number) {
	const range = document.createRange();
	range.selectNodeContents(el);
	range.setEnd(node, offset);
	return range.toString().length;
}

/**
 * The part of `el`'s text the selection covers, less the white space at its ends, or null when it
 * covers none. A selection that runs past the text (into the reference under it, say) is cut there.
 */
export function spanOf(selection: Selection | null, el: Element, text: string): Span | null {
	if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
	const range = selection.getRangeAt(0);
	const whole = document.createRange();
	whole.selectNodeContents(el);
	let start = range.compareBoundaryPoints(Range.START_TO_START, whole) <= 0 ? 0 : Math.min(text.length, offsetIn(el, range.startContainer, range.startOffset));
	let end = range.compareBoundaryPoints(Range.END_TO_END, whole) >= 0 ? text.length : offsetIn(el, range.endContainer, range.endOffset);
	while (start < end && /\s/.test(text[start])) start++;
	while (end > start && /\s/.test(text[end - 1])) end--;
	return end > start ? { start, end } : null;
}

export interface Line { left: number; right: number; top: number; bottom: number }

/**
 * The boxes of a range, a line at a time. Where Marked has cut a line into pieces (a highlight, a
 * note's dot, the full stop after them) the range has a box for each; they are joined here, so the
 * first and the last of these are whole lines of the words and not a stray piece of one.
 */
export function linesOf(range: Range) {
	const lines: Line[] = [];
	for (const { left, right, top, bottom, width } of range.getClientRects()) {
		if (width <= 0) continue;
		const line = lines[lines.length - 1];
		const middle = (top + bottom) / 2;
		if (line && middle > line.top && middle < line.bottom) {
			line.left = Math.min(line.left, left);
			line.right = Math.max(line.right, right);
			line.top = Math.min(line.top, top);
			line.bottom = Math.max(line.bottom, bottom);
		} else lines.push({ left, right, top, bottom });
	}
	return lines;
}

/** The text node holding the character at `offset`, and the offset within it. */
function locate(el: Element, offset: number): [Node, number] {
	const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
	let seen = 0;
	let last: Node | null = null;
	while (walker.nextNode()) {
		const node = walker.currentNode;
		const length = node.textContent?.length ?? 0;
		if (seen + length >= offset) return [node, offset - seen];
		seen += length;
		last = node;
	}
	return last ? [last, last.textContent?.length ?? 0] : [el, 0];
}

/** A live range over a span of `el`'s text, rebuilt from its offsets on demand. */
export function rangeOf(el: Element, span: Span) {
	const range = document.createRange();
	range.setStart(...locate(el, span.start));
	range.setEnd(...locate(el, span.end));
	return range;
}
