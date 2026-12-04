<!-- The answer sheet rides above the keyboard and closes from its grip or backdrop. -->
<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { Icon } from '#lib/read/ui/index.js';
	import { dragToDismiss } from '#lib/read/ui/gesture.js';

	interface Props {
		/** The dialog's accessible name. */
		label: string;
		onclose: () => void;
		/** The body, handed `close`, which slides the sheet away first. */
		children: Snippet<[close: () => void]>;
	}

	let { label, onclose, children }: Props = $props();

	/** How long the sheet takes to leave, in ms (the `.closing` transition below). */
	const OUT = 200;
	let sheet: HTMLElement;
	let closing = $state(false);
	let leaving: ReturnType<typeof setTimeout> | undefined;

	function close() {
		// What the keyboard closes goes at once (read.css stills motion under keyboard input).
		if (document.documentElement.dataset.input === 'keyboard') return onclose();
		if (closing) return;
		closing = true;
		leaving = setTimeout(onclose, OUT);
	}

	onMount(() => {
		// Opened from the keyboard, the sheet takes the focus; a tap leaves focus alone.
		if (document.documentElement.dataset.input === 'keyboard') sheet.querySelector('button')?.focus();
		return () => clearTimeout(leaving);
	});
</script>

<svelte:window onkeydown={(event) => { if (event.key === 'Escape') close(); }} />

<!-- Escape is the keyboard's way out (above). -->
<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div class="backdrop" onclick={close}></div>
<div class="sheet" class:closing role="dialog" aria-label={label} bind:this={sheet} {@attach dragToDismiss(onclose)}>
	<div class="top" data-sheet-handle>
		<span class="grip"></span>
		<button type="button" class="x" aria-label="Close" onclick={close}><Icon name="close" size={16} heavy /></button>
	</div>
	<div class="content" data-answer-scroll>{@render children(close)}</div>
</div>

<style>
	.backdrop { position:absolute; inset:0; z-index:65; }

	/* Gloss's sheet: 20px top corners, a hairline, up to 64% tall, rising its own height in 0.38s on Gloss's ease-out, whole from the start. It rides the keyboard. */
	.sheet {
		position:absolute; left:0; right:0; bottom:var(--keyboard-inset,0px); z-index:70;
		display:flex; flex-direction:column; max-height:min(64%,calc(100% - var(--keyboard-inset,0px) - 12px));
		border:1px solid var(--separator); border-bottom:0; border-radius:20px 20px 0 0;
		background:var(--surface); box-shadow:var(--shadow-popover);
		transition:translate calc(380ms * var(--motion-travel)) cubic-bezier(.22,1,.36,1),opacity var(--motion-base) var(--motion-easing);
	}
	/* It leaves faster than it came; Reduce Motion fades it where it stands. */
	.sheet.closing { translate:0 calc(100% * var(--motion-travel)); opacity:0; transition:translate calc(200ms * var(--motion-travel)) var(--motion-easing),opacity 200ms var(--motion-easing); }
	@starting-style {
		/* Where nothing travels (Reduce Motion), Gloss's sheet fades in instead. */
		.sheet { translate:0 calc(100% * var(--motion-travel)); opacity:var(--motion-travel); }
	}

	/* The grip's strip drags the sheet closed (ui/gesture.ts). Gloss's: 10px over a 36 by 4 grip, 4px under it, and a 32px close button that overhangs the content. */
	.top { touch-action:none; position:relative; z-index:1; flex:none; height:18px; }
	.grip { position:absolute; top:10px; left:calc(50% - 18px); width:36px; height:4px; border-radius:2px; background:var(--fill-strong); }
	.sheet .x { position:absolute; top:8px; right:12px; display:grid; place-items:center; width:32px; height:32px; border-radius:8px; color:var(--ink-2); }
	.sheet .x::after { content:''; position:absolute; inset:-6px; }
	.content { flex:1; min-height:0; overflow-y:auto; overscroll-behavior:contain; scrollbar-width:none; padding:0 12px max(12px,env(safe-area-inset-bottom,0px)); }
	.content::-webkit-scrollbar { display:none; }
	@media (hover:hover) and (pointer:fine) { .sheet .x:hover { background:var(--fill); } }
</style>
