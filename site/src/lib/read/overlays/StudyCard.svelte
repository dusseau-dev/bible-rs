<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Icon, type IconName } from '../ui';
	import type { EvidenceScope } from '../study';
	import type { StudyReactions } from '../study-reactions.svelte';
	import StudyItemActions from './StudyItemActions.svelte';
	let { title, label, icon, scope = 'direct', reactions, itemKey, shareText, reference = '', url = '', heading, children }: { title: string; label: string; icon: IconName; scope?: EvidenceScope; reactions: StudyReactions; itemKey: string; shareText: string; reference?: string; url?: string; heading?: Snippet; children: Snippet } = $props();
</script>

<article class="study-card" aria-label={title}>
	<div class="card-top"><span class="lens"><Icon name={icon} size={17} /><span>{label}</span></span><span class="scope">{scope === 'direct' ? 'Verse' : scope === 'context' ? 'Chapter' : 'Related'}</span></div>
	<h3>{#if heading}{@render heading()}{:else}{title}{/if}</h3>
	<div class="card-content">{@render children()}</div>
	<footer><StudyItemActions {reactions} {itemKey} {title} text={shareText} {reference} {url} /></footer>
</article>

<style>
	.study-card { min-width:0; padding:16px; margin:0 0 12px; background:var(--surface); border:1px solid var(--separator); border-radius:14px; box-shadow:0 2px 6px rgb(0 0 0 / .02); }
	.card-top { display:flex; align-items:start; justify-content:space-between; gap:10px; margin-bottom:10px; }
	.lens { display:flex; align-items:center; gap:7px; min-width:0; color:var(--ink-2); font:12px/1.5 var(--font-ui); }
	.scope { flex:none; padding:2px 7px; border-radius:7px; background:var(--fill); color:var(--ink-2); font:12px/1.5 var(--font-ui); }
	h3 { margin:0 0 9px; color:var(--ink); font:600 18px/1.4 var(--font-reading); overflow-wrap:anywhere; }
	.card-content { min-width:0; }
	footer { display:flex; justify-content:flex-end; margin:12px -5px -6px; }
</style>
