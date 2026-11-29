<!-- Preserve source formatting and optional personal word highlights without changing the text. -->
<script lang="ts">
	import type { HighlightRange, Run } from '../core';
	import { washes, type Piece } from '../reader/segments';

	let { runs, highlights = [], redLetters = true }: { runs: Run[]; highlights?: HighlightRange[]; redLetters?: boolean } = $props();

	const text = $derived(washes(runs.filter(r => !r.number), highlights, redLetters));
</script>

{#snippet piece(p: Piece)}<span class={p.cls || undefined} data-o={p.added ? undefined : p.offset}>{p.text}</span>{/snippet}

{#each text as wash}
	{#if wash.color}<mark class="word-highlight" style:background-color="var(--hl-{wash.color})">{#each wash.pieces as p}{@render piece(p)}{/each}</mark>
	{:else}{#each wash.pieces as p}{@render piece(p)}{/each}{/if}
{/each}

<style>
	.i {
		font-style: italic;
	}

	.b {
		font-weight: 600;
	}

	.sc {
		font-size: 0.75em;
		letter-spacing: 0.04em;
	}

	.red {
		color: var(--rubric);
	}

	.word-highlight {
		color: inherit;
		border-radius: 3px;
		-webkit-box-decoration-break: clone;
		box-decoration-break: clone;
	}
</style>
