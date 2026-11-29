<script lang="ts">
	import { tick } from 'svelte';
	import { Icon } from '../ui';
	import type { StudyReactions } from '../study-reactions.svelte';
	let { reactions, itemKey, title, text, reference = '', url = '', vertical = false }: { reactions: StudyReactions; itemKey: string; title: string; text: string; reference?: string; url?: string; vertical?: boolean } = $props();
	let message = $state('');
	let fallback = $state(false);
	let copyField = $state<HTMLTextAreaElement>();
	let shareButton = $state<HTMLButtonElement>();
	const safeUrl = $derived(/^https?:\/\//i.test(url) ? url : '');
	const shareText = $derived([title, text === title ? '' : text, reference, safeUrl].filter(Boolean).join('\n\n'));
	async function share() {
		message = ''; fallback = false;
		if (typeof navigator.share === 'function') {
			try {
				await navigator.share({ title, text: [text, reference].filter(Boolean).join('\n\n'), ...(safeUrl ? { url: safeUrl } : {}) });
				return;
			} catch (error) { if (typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError') return; }
		}
		try { await navigator.clipboard.writeText(shareText); message = 'Item copied for sharing.'; }
		catch { fallback = true; message = 'Select and copy this item to share it.'; await tick(); copyField?.focus(); copyField?.select(); }
	}
</script>

<div class="study-item-control" class:vertical-control={vertical}>
<div class="item-actions" class:vertical role="group" aria-label="Actions for {title}">
	<button class:chosen={reactions.liked.has(itemKey)} aria-label="{reactions.liked.has(itemKey) ? 'Unlike' : 'Like'} {title}" aria-pressed={reactions.liked.has(itemKey)} onclick={() => reactions.toggle('liked', itemKey)}><Icon name={reactions.liked.has(itemKey) ? 'heart-fill' : 'heart'} size={18} /><span>Like</span></button>
	<button class:chosen={reactions.saved.has(itemKey)} aria-label="{reactions.saved.has(itemKey) ? 'Unsave' : 'Save'} {title}" aria-pressed={reactions.saved.has(itemKey)} onclick={() => reactions.toggle('saved', itemKey)}><Icon name={reactions.saved.has(itemKey) ? 'bookmark-fill' : 'bookmark'} size={18} /><span>{reactions.saved.has(itemKey) ? 'Saved' : 'Save'}</span></button>
	<button aria-label="Share {title}" bind:this={shareButton} onclick={share}><Icon name="share" size={18} /><span>Share</span></button>
</div>
{#if message}<p class="share-message" role="status">{message}</p>{/if}
{#if fallback}<div class="share-fallback" class:vertical-fallback={vertical}><button aria-label="Close share text" onclick={() => { fallback = false; message = ''; void tick().then(() => shareButton?.focus({ preventScroll: true })); }}>Close</button><textarea class="share-text" aria-label="Share text for {title}" bind:this={copyField} readonly value={shareText} rows="3"></textarea></div>{/if}
</div>

<style>
	.study-item-control { position:relative; width:100%; min-width:0; }
	.item-actions { display:flex; align-items:center; justify-content:flex-end; gap:2px; }
	button { display:flex; align-items:center; justify-content:center; gap:6px; min-height:44px; min-width:44px; padding:0 9px; border-radius:8px; color:var(--ink-2); font:12px var(--font-ui); touch-action:manipulation; user-select:none; -webkit-user-select:none; transition:scale 120ms cubic-bezier(.2,0,0,1),background-color 120ms ease; }
	button:active { scale:.96; background:var(--fill); }
	button.chosen { color:var(--accent); }
	button:focus-visible,.share-text:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
	.vertical { flex-direction:column; gap:8px; }
	.vertical button { flex-direction:column; gap:5px; min-width:48px; padding:8px 2px; }
	.share-message { margin:8px 0 0; color:var(--ink-2); font:12px/1.5 var(--font-ui); }
	.share-text { width:100%; max-height:160px; margin-top:8px; padding:10px; resize:vertical; border:1px solid var(--border); border-radius:8px; background:var(--field); color:var(--ink); font:16px/1.5 var(--font-ui); }
	.share-fallback > button { margin-left:auto; }
	.vertical-fallback { position:absolute; right:0; bottom:0; width:min(260px,calc(100vw - 32px)); padding:10px; border-radius:10px; background:var(--paper); z-index:4; }
	.vertical-control .share-message { position:absolute; right:0; bottom:100%; width:min(260px,calc(100vw - 32px)); padding:8px; border-radius:8px; background:var(--paper); color:var(--ink); z-index:4; }
	@media (hover:hover) and (pointer:fine) { button:hover { background:var(--fill); } }
	@media (prefers-reduced-motion:reduce) { button { transition:none; } button:active { scale:1; } }
</style>
