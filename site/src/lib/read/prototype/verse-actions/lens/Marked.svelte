<!--
	A verse's text with what the lens has put on it: highlights, the wash over words a question is
	about, and a dot after a highlight that carries a note (Gloss's Block.tsx marks). Inline content
	only, and its text is exactly `text`, so offsets into one are offsets into the other.
-->
<script lang="ts">
	import type { Paint, Span } from './paint.svelte';
	import { runClass } from '../../../reader/segments';
	import { verseParts } from './offsets';

	let { text, paint, parts = [], redLetters = true }: {
		text: string;
		paint: Paint;
		parts?: ReturnType<typeof verseParts>;
		redLetters?: boolean;
	} = $props();

	/** The text cut at every edge of a mark or of the wash, each piece with what covers it. */
	const pieces = $derived.by(() => {
		const edge = (at: number) => Math.max(0, Math.min(text.length, at));
		const cuts = new Set([0, text.length]);
		for (const { start, end } of paint.pending ? [...paint.marks, paint.pending] : paint.marks) cuts.add(edge(start)).add(edge(end));
		for (const part of parts) cuts.add(part.end);
		const sorted = [...cuts].sort((a, b) => a - b);
		return sorted.slice(0, -1).map((from, index) => {
			const to = sorted[index + 1];
			const covers = (span: Span) => span.start <= from && span.end >= to;
			const marks = paint.marks.filter(covers);
			const run = parts.find((part) => part.end > from)?.run;
			return {
				from,
				format: run ? runClass(run, redLetters) : '',
				text: text.slice(from, to),
				marks,
				pending: paint.pending !== null && covers(paint.pending),
				// The dot stands where the noted highlight ends.
				noted: marks.find((mark) => mark.note !== '' && mark.end === to)
			};
		});
	});
</script>

{#snippet formatted(piece: (typeof pieces)[number])}{#if piece.format}<span class={piece.format}>{piece.text}</span>{:else}{piece.text}{/if}{/snippet}

{#each pieces as piece (piece.from)}{#if piece.marks.length}{@const top = piece.marks[piece.marks.length - 1]}<mark
			data-h={piece.marks.map((mark) => mark.id).join(' ')}
			data-c={top.color}
			class:pending={piece.pending}
			class:active={piece.marks.some((mark) => mark.id === paint.active)}
			class:fresh={piece.marks.some((mark) => mark.id === paint.fresh)}
			style:--hl="var(--hl-{top.color})"
			style:--mk="var(--swatch-{top.color})">{@render formatted(piece)}</mark
		>{#if piece.noted}<span class="note-dot" data-h={piece.noted.id} aria-hidden="true"></span>{/if}{:else if piece.pending}<span class="pending">{@render formatted(piece)}</span>{:else}{@render formatted(piece)}{/if}{/each}

<style>
	.i { font-style:italic; }
	.b { font-weight:600; }
	.sc { font-size:.75em; letter-spacing:.04em; }
	.red { color:var(--rubric); }
	/* The reader's own highlight tones at rest (--hl-*). The one whose lens is open takes more of its
	   ink (--swatch-*), by the step Gloss's marker takes: 46% to 70% of the ink on light, 24% to 38% on dark. */
	mark { --step:44%; color:inherit; background-color:var(--hl); border-radius:2px; -webkit-box-decoration-break:clone; box-decoration-break:clone; cursor:pointer; transition:background-color .2s; }
	:global([data-theme-preview='dark']) mark { --step:20%; }
	mark.active { background-color:color-mix(in oklab, var(--mk) var(--step), var(--hl)); }
	/* A new highlight is swept on, left to right, like a real marker: a wash of its tone grows across it,
	   over a ground kept clear until the wash has crossed (hl-ground). The ground is then the tone it
	   rests in, so nothing blinks when the sweep is done with (Gloss's fades back in from nothing). */
	mark.fresh { background-image:linear-gradient(var(--hl), var(--hl)); background-repeat:no-repeat; animation:hl-sweep .5s cubic-bezier(.22, 1, .36, 1) both, hl-ground .5s step-end both; }
	/* Words a question is about, while the native selection is gone. */
	.pending { background:color-mix(in oklab, var(--accent) 17%, transparent); border-radius:2px; -webkit-box-decoration-break:clone; box-decoration-break:clone; }
	.note-dot { display:inline-block; width:6px; height:6px; margin:0 0 .12em 3px; border-radius:99px; background:var(--accent); vertical-align:middle; cursor:pointer; }
	@keyframes hl-sweep { from { background-size:0% 100%; } to { background-size:100% 100%; } }
	@keyframes hl-ground { from { background-color:transparent; } }
	@media (prefers-reduced-motion:reduce) { mark.fresh { animation:none; } }
	:global(html[data-reduce-motion]) mark.fresh { animation:none; }
</style>
