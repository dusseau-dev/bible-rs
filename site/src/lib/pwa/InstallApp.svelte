<script lang="ts">
	import { installApp, pwa } from './pwa.svelte';
</script>

{#if !pwa.installed}
	<div class="install">
		{#if pwa.prompt}<button type="button" onclick={() => void installApp()}>Install Bible</button>{/if}
		<section aria-labelledby="install-title">
			<h3 id="install-title">Add Bible to your Home Screen</h3>
			<p>On iPhone, open this site in Safari, tap <b>Share</b>, then <b>Add to Home Screen</b>. Leave <b>Open as Web App</b> on if shown, then tap <b>Add</b>.</p>
			<p>In other browsers, choose <b>Install app</b> or <b>Add to Home Screen</b> from the browser menu.</p>
			<p class="note">Sign in inside the app with your existing account. Reading and study require an internet connection. Notes and highlights are saved on this device; export a backup before switching browsers or devices.</p>
		</section>
		{#if pwa.error}<p role="status">{pwa.error}</p>{/if}
	</div>
{/if}

<style>
	.install { font:14px/1.6 system-ui,sans-serif; color:inherit; margin-top:16px; }
	h3 { margin:16px 0 4px; font:inherit; font-weight:600; }
	.install button { min-height:44px; padding:8px 16px; border:1px solid currentColor; border-radius:8px; color:inherit; background:transparent; font:inherit; cursor:pointer; touch-action:manipulation; transition:transform 160ms cubic-bezier(0.23,1,0.32,1); }
	p { margin:6px 0; }
	.note { font-size:13px; opacity:.75; }
	button:active { transform:scale(0.97); }
	:focus-visible { outline:2px solid currentColor; outline-offset:3px; }
</style>
