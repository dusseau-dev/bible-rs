import type { HighlightColor } from '#lib/read/core.js';

/** A highlight on a verse, with the reader's note on it (empty for none). */
export interface Mark { id: number; start: number; end: number; color: HighlightColor; note: string } // offsets into the verse text
export interface Span { start: number; end: number }

/** What one verse's text shows. The lens writes it; Marked paints it. */
export class Paint {
	marks = $state<Mark[]>([]);
	pending = $state<Span | null>(null); // washed while a question about it is open
	fresh = $state<number | null>(null); // the mark just made, for the sweep-in
	active = $state<number | null>(null); // the mark whose lens is open
}
