<!-- Glyphs the app's set (ui/icons.ts) doesn't have yet, drawn on its grid: 20 units, 1.5-unit round strokes (1.75 when heavy). -->
<script lang="ts" module>
	const GLYPHS = {
		/** Asking: a speech bubble. */
		ask: '<path d="M5 3.75H15A2.25 2.25 0 0 1 17.25 6V11.5A2.25 2.25 0 0 1 15 13.75H9.75L6.25 16.75V13.75H5A2.25 2.25 0 0 1 2.75 11.5V6A2.25 2.25 0 0 1 5 3.75Z"/>',
		/** Go deeper: what lies under the surface, layer by layer. */
		deeper: '<path d="M10 2.75 17.25 6.5 10 10.25 2.75 6.5Z"/><path d="M2.75 10 10 13.75 17.25 10"/><path d="M2.75 13.5 10 17.25 17.25 13.5"/>',
		/** A follow-up: the turn of a thread. */
		follow: '<path d="M12.5 8.5 16.5 12.5 12.5 16.5"/><path d="M3.5 3.5V9.5A3 3 0 0 0 6.5 12.5H16.5"/>'
	};

	export type ExtraName = keyof typeof GLYPHS;
</script>

<script lang="ts">
	interface Props {
		name: ExtraName;
		/** The box, in px. */
		size?: number;
		heavy?: boolean;
	}

	let { name, size = 20, heavy = false }: Props = $props();
</script>

<svg class="extra" width={size} height={size} viewBox="0 0 20 20" stroke-width={heavy ? 1.75 : 1.5} aria-hidden="true">
	<!-- eslint-disable-next-line svelte/no-at-html-tags -- constant markup from GLYPHS -->
	{@html GLYPHS[name]}
</svg>

<style>
	.extra { flex-shrink:0; display:block; fill:none; stroke:currentColor; stroke-linecap:round; stroke-linejoin:round; overflow:visible; }
</style>
