<script lang="ts">
	import { pwa, updateApp } from './pwa.svelte';
	// "Later" applies to this worker, not every future release in the open app.
	let dismissed = $state<ServiceWorker | null>(null);
</script>

{#if pwa.waiting && pwa.waiting !== dismissed}
	<aside aria-label="App update" class="update">
		<p>A Bible update is ready. Finish editing before reloading.</p>
		{#if pwa.updateError}<p role="status">{pwa.updateError}</p>{/if}
		<div><button type="button" onclick={updateApp} disabled={pwa.updating}>{pwa.updating ? 'Updating…' : 'Reload to update'}</button><button type="button" class="secondary" onclick={() => dismissed = pwa.waiting} disabled={pwa.updating}>Later</button></div>
	</aside>
{/if}

<style>
	/* Rises like an iOS sheet; reader themes recolour it when their tokens are in scope. */
	.update { position:fixed; z-index:200; left:max(16px,env(safe-area-inset-left)); right:max(16px,env(safe-area-inset-right)); bottom:max(16px,env(safe-area-inset-bottom)); max-width:430px; margin:auto; padding:16px; border:1px solid var(--separator,#a7b7ac); border-radius:16px; background:var(--surface,#fffdf7); color:var(--ink,#263442); box-shadow:var(--shadow-popover,0 8px 30px #0003); font:14px/1.5 var(--font-ui,system-ui,sans-serif);
		transition:transform 260ms cubic-bezier(0.32,0.72,0,1), opacity 200ms cubic-bezier(0.23,1,0.32,1); }
	@starting-style { .update { transform:translateY(calc(100% + 24px)); opacity:0; } }
	/* Reduced motion keeps the fade and drops the slide: an untransitioned transform snaps into place. */
	@media (prefers-reduced-motion: reduce) { .update { transition:opacity 200ms cubic-bezier(0.23,1,0.32,1); } }
	:global(html[data-reduce-motion]) .update { transition:opacity 200ms cubic-bezier(0.23,1,0.32,1); }
	p { margin:0 0 8px; }
	div { display:flex; flex-wrap:wrap; gap:8px; }
	.update button { min-height:44px; padding:8px 16px; border:0; border-radius:8px; background:var(--accent,#264c46); color:var(--on-accent,#fff); font:inherit; cursor:pointer; transition:transform 160ms cubic-bezier(0.23,1,0.32,1); }
	.update .secondary { background:transparent; color:inherit; box-shadow:inset 0 0 0 1px var(--separator,#a7b7ac); }
	button:active:not(:disabled) { transform:scale(0.97); }
	button:disabled { opacity:.6; cursor:default; }
	button:focus-visible { outline:2px solid #396e61; outline-offset:3px; }
</style>
