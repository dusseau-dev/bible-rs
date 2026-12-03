<script lang="ts">
	import { onMount, tick, type Snippet } from 'svelte';
	import { focusables, portal, trapTab } from './float';

	interface Props {
		label: string;
		onclose: () => void;
		width?: number;
		height?: number;
		/** A click on the scrim closes it (sheets with unsaved input don't). */
		dismissable?: boolean;
		radius?: number;
		/** Hangs the sheet this far from the top instead of centring it. */
		top?: number;
		/** Focuses the sheet itself on opening rather than its first control. */
		focusSheet?: boolean;
		class?: string;
		children: Snippet;
	}

	let {
		label,
		onclose,
		width = 560,
		height,
		dismissable = true,
		radius = 16,
		top,
		focusSheet = false,
		class: cls,
		children
	}: Props = $props();

	let panel = $state<HTMLElement>();

	onMount(() => {
		const before = document.activeElement as HTMLElement | null;
		void tick().then(() => {
			if (!panel) return;
			const target = focusSheet
				? panel
				: (panel.querySelector<HTMLElement>('[data-autofocus]') ?? focusables(panel)[0] ?? panel);
			target.focus({ preventScroll: true });
		});
		return () => {
			if (before?.isConnected) before.focus({ preventScroll: true });
		};
	});

	function keydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			onclose();
		} else if (panel) {
			trapTab(panel, e);
		}
	}
</script>

<div use:portal class="layer">
	<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
	<div class="scrim" onclick={() => dismissable && onclose()}></div>
	<div
		bind:this={panel}
		class={['sheet', cls]}
		role="dialog"
		aria-modal="true"
		aria-label={label}
		tabindex="-1"
		style:width="min({width}px, calc(100vw - 32px))"
		style:height={height ? `min(${height}px, calc(var(--visual-height, 100dvh) - 32px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)))` : undefined}
		style:border-radius="{radius}px"
		style:align-self={top === undefined ? undefined : 'start'}
		style:margin-top={top === undefined ? undefined : `${top}px`}
		style:max-height={top === undefined ? undefined : `calc(var(--visual-height, 100dvh) - ${top + 16}px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))`}
		onkeydown={keydown}
	>
		{@render children()}
	</div>
</div>

<style>
	.layer {
		position: fixed;
		inset: var(--visual-top, 0px) env(safe-area-inset-right, 0px) auto env(safe-area-inset-left, 0px);
		height: var(--visual-height, 100dvh);
		padding: env(safe-area-inset-top, 0px) 0 env(safe-area-inset-bottom, 0px);
		z-index: 80;
		display: grid;
		place-items: center;
	}

	.scrim {
		position: absolute;
		inset: 0;
		background: var(--scrim);
		transition: opacity var(--motion-base) var(--motion-easing);
		@starting-style {
			opacity: 0;
		}
	}

	.sheet {
		position: relative;
		display: flex;
		flex-direction: column;
		max-width: calc(100% - 32px);
		max-height: calc(var(--visual-height, 100dvh) - 32px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
		overflow: hidden;
		background: var(--surface);
		box-shadow: var(--shadow-modal);
		color: var(--ink);
		font: var(--type-ui);
		outline: none;
		/* Transitions rather than keyframes, so a sheet closed mid-rise doesn't restart from zero. */
		transition:
			opacity var(--motion-base) var(--motion-easing),
			translate calc(var(--motion-base) * var(--motion-travel)) var(--motion-easing),
			scale calc(var(--motion-base) * var(--motion-travel)) var(--motion-easing);
		@starting-style {
			opacity: 0;
			translate: 0 8px;
			scale: 0.98;
		}
	}
	@media (max-width:700px), (max-height:500px) {
		.sheet { margin-top:16px !important; max-height:calc(var(--visual-height,100dvh) - 32px - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px)) !important; }
	}
</style>
