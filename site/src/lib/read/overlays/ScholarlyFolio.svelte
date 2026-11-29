<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { getApp } from '../app.svelte';
	import { categories, itemsFrom, studyCounts, type Category } from '../study-items';
	import { discoveryNotices, emptyCategory } from '../discovery-status';
	import type { StudyResult } from '../study';
	import { Icon } from '../ui';
	import DiscoveryList from './DiscoveryList.svelte';
	import ShortsFeed from './ShortsFeed.svelte';
	import ShortsShelf from './ShortsShelf.svelte';
	import ScriptureRuns from '../seo/Runs.svelte';
	import type { Run, HighlightRange } from '../core';
	import StudyCard from './StudyCard.svelte';
	import { studyItemKey, studyPresentation } from '../study-presentation';

	let { immersive = false, quoteRuns = [], quoteHighlights = [], reference = '' }: { immersive?: boolean; quoteRuns?: Run[]; quoteHighlights?: HighlightRange[]; reference?: string } = $props();

	const app = getApp();
	const passage = $derived(app.studyPassage!);
	const quoteWords = $derived(app.wordSpan());
	const selectedQuote = $derived(quoteWords ? app.core?.copySpan(quoteWords.translation, quoteWords.span, 'plain') : null);
	let folio: HTMLElement;
	let categoryBar: HTMLDivElement;
	let content: HTMLDivElement;
	let expanded = $state(false);
	const scrollPositions = new Map<Category | 'all', number>();
	let result = $state<StudyResult | null>(null);
	let loading = $state(false);
	let error = $state('');
	let filter = $state<Category | 'all'>(app.studyCategory);
	let controller: AbortController | null = null;
	const close = () => { controller?.abort(); app.studyPassage = null; };

	const items = $derived(result ? itemsFrom(result) : []);
	/** Shorts get their own feed and shelf, so the text list never carries them. */
	const shown = $derived(items.filter((item) => !item.video && (filter === 'all' || item.category === filter)));
	const videos = $derived(items.flatMap((item) => item.video ? [item.video] : []));
	let startAt = $state(0);
	/** The shorts feed fills the scroll area below the sticky chips, so a whole card is always in view. */
	let contentHeight = $state(0);
	let chipsHeight = $state(0);
	const show = (next: Category | 'all', at = 0) => {
		if (immersive && content) scrollPositions.set(filter, content.scrollTop);
		startAt = at; filter = next;
		if (immersive) void tick().then(() => { if (content) content.scrollTop = scrollPositions.get(next) ?? 0; });
	};
	const credits = $derived([...new Set(items.flatMap(item => item.attribution?.split('; ') ?? []))]);
	const counts = $derived(result ? studyCounts(result) : null);
	const count = (c: Category) => counts?.categories[c] ?? 0;
	const labelOf = (c: Category) => categories.find((x) => x.id === c)!.label;

	async function load() {
		controller?.abort();
		const current = new AbortController();
		controller = current;
		loading = true; error = ''; result = null;
		try {
			const response = await fetch('/api/study', {
				method: 'POST', headers: { 'content-type': 'application/json' }, cache: 'no-store', signal: current.signal,
				body: JSON.stringify({ passage, mode: 'open', style: 'standard' })
			});
			const data = await response.json();
			if (!response.ok) throw new Error(data.error || 'The study could not load');
			if (controller !== current) return;
			result = data as StudyResult;
		} catch (cause) {
			if (!current.signal.aborted) error = cause instanceof Error ? cause.message : 'The study could not load';
		} finally { if (controller === current) loading = false; }
	}

	$effect(() => { if (passage) void load(); });
	// A category can open from the verse directly. Keep it visible when tabs scroll on mobile.
	$effect(() => {
		void filter; void result;
		if (!categoryBar) return;
		void tick().then(() => {
			const selected = categoryBar.querySelector<HTMLElement>('button.active');
			if (selected) categoryBar.scrollLeft = Math.max(0, selected.offsetLeft - (categoryBar.clientWidth - selected.offsetWidth) / 2);
		});
	});

	function keydown(event: KeyboardEvent) { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); close(); } }
	onMount(() => {
		const before = document.activeElement as HTMLElement | null;
		folio?.focus({ preventScroll: true });
		return () => { controller?.abort(); if (before?.isConnected) before.focus({ preventScroll: true }); };
	});
</script>

<svelte:window onkeydown={keydown} />

{#snippet categoryTabs()}
	<div class="chips" role="group" aria-label="Show category" bind:this={categoryBar} bind:clientHeight={chipsHeight}>
		<button type="button" class:active={filter === 'all'} aria-pressed={filter === 'all'} onclick={() => show('all')}>All{#if result}<span class="count">{#if immersive}{(counts?.discoveries ?? 0) + (counts?.resources ?? 0)}{:else if result.discoveries}{counts?.discoveries} discoveries · {counts?.resources} resources{:else}{items.length}{/if}</span>{/if}</button>
		{#each categories as c}<button type="button" class:active={filter === c.id} class:none={result && !count(c.id)} aria-pressed={filter === c.id} onclick={() => show(c.id)}>{immersive && c.id === 'videos' ? 'Shorts' : immersive && c.id === 'testimonials' ? 'Testimonies' : c.label}{#if result}<span class="count">{count(c.id)}</span>{/if}</button>{/each}
	</div>
{/snippet}

<div bind:this={folio} class="folio" class:immersive class:expanded role="dialog" aria-modal="false" aria-label="Go deeper passage study" tabindex="-1">
	<header class="folio-header">
		{#if immersive}
			<button type="button" class="icon-button" aria-label="Back to reading" onclick={close}><Icon name="chevron-left" size={20} /></button>
			<div class="selected-passage">{#if !expanded}<blockquote>{#if quoteRuns.length}<ScriptureRuns runs={quoteRuns} highlights={quoteHighlights} redLetters={app.settings.typo.redLetters} />{:else}{selectedQuote ?? result?.passageText ?? ''}{/if}</blockquote>{/if}<h2>{reference || result?.reference || 'Passage study'}</h2></div>
			<button type="button" class="icon-button" aria-label={expanded ? 'Collapse research' : 'Expand research'} aria-expanded={expanded} onclick={() => expanded = !expanded}><Icon name={expanded ? 'contract' : 'expand'} size={20} /></button>
		{:else}
			<div><h2>{result?.reference ?? 'Passage study'}</h2><p>A closer look at the words, the evidence, and what they change</p></div>
			<button type="button" class="icon-button" aria-label="Close study" onclick={close}><Icon name="close" size={18} /></button>
		{/if}
	</header>
	<div class="content" class:shorts={immersive && expanded && filter === 'videos'} bind:this={content} bind:clientHeight={contentHeight} style:--sticky-top="{immersive ? 0 : chipsHeight}px" style:--feed-max="{Math.max(immersive ? 160 : 320, contentHeight - (immersive ? 0 : chipsHeight) - 28)}px">
		{#if !immersive}
		<div class="passage-intro">
			<blockquote class="selection-quote">{selectedQuote ?? result?.passageText ?? 'Reading the selected passage…'}</blockquote>
			<p class="translation">{selectedQuote ? 'Selected text · current translation' : 'World English Bible · public domain'}</p>
		</div>
		{@render categoryTabs()}
		{/if}
		{#if error}<p class="alert" role="alert">{error} <button type="button" onclick={() => load()}>Retry</button></p>{/if}
		{#if loading}<p class="loading" role="status">Reading the sources…</p>{/if}
		{#if result}
			{#each discoveryNotices(result, filter) as notice}<p class="notice" role="status">{notice}</p>{/each}
			{#if result.message}<p class="notice">{result.message}</p>{/if}
			{#if result.discoveries}
				<DiscoveryList bundle={result.discoveries} {passage} sources={result.sources} {filter} onrefresh={load} cards={immersive} reactions={app.researchReactions} />
				{#if !immersive}<p class="research-status">Research: scholarship {result.discoveries.research.scholarship.replaceAll('_', ' ')} · questions {result.discoveries.research.questions.replaceAll('_', ' ')} · news {result.discoveries.research.news.replaceAll('_', ' ')}</p>{/if}
			{/if}
			{#snippet resources()}
			{#if filter === 'videos' && videos.length}
				{#key startAt}<ShortsFeed {videos} start={startAt} immersive={immersive && expanded} reactions={immersive ? app.researchReactions : undefined} {reference} />{/key}
			{:else if shown.length || (filter === 'all' && videos.length)}
				<ol class="items" class:cards={immersive}>
					{#each shown as item}
						<li>
							{#if immersive}
								{@const title = item.title || item.links[0]?.title || item.kind}
								{@const presentation = studyPresentation(item.category, `${title} ${item.text}`)}
								<StudyCard {title} label={presentation.label} icon={presentation.icon} scope={item.scope} reactions={app.researchReactions} itemKey={studyItemKey(item.category, title, item.text, item.links[0]?.url)} shareText={item.text} {reference} url={item.links[0]?.url}>
									{#if item.text !== title}<p class="item-text">{item.text}</p>{/if}
									{#if item.meta}<p class="meta">{item.meta}</p>{/if}
									{#if item.links.length}<div class="links">{#each item.links as link}<a href={link.url} target="_blank" rel="noopener noreferrer">{link.title} <Icon name="external" size={12} /></a>{/each}</div>{/if}
								</StudyCard>
							{:else}
							{#if !immersive || filter === 'all'}<span class="label">{labelOf(item.category)}<span class="kind">{' · '}{item.kind}</span></span>{/if}
							{#if item.title}<h3 class="item-title">{item.title}</h3>{/if}
							<p class="item-text">{item.text}</p>
							{#if item.meta}<p class="meta">{item.meta}</p>{/if}
							{#if item.links.length}<div class="links">{#each item.links as link}<a href={link.url} target="_blank" rel="noopener noreferrer">{link.title} <Icon name="external" size={12} /></a>{/each}</div>{/if}
							{/if}
						</li>
					{/each}
				</ol>
				{#if filter === 'all' && videos.length}<ShortsShelf {videos} onopen={(i) => show('videos', i)} />{/if}
			{:else}<p class="loading">{emptyCategory(result!, filter)}</p>{/if}
			{/snippet}
			{#if result.discoveries?.items.length && filter !== 'videos' && filter !== 'testimonials' && (shown.length || (filter === 'all' && videos.length))}
				<details class="further"><summary>Further reading ({filter === 'all' ? counts?.resources : shown.length} resources)</summary>{@render resources()}</details>
			{:else if !result.discoveries?.items.length || filter === 'videos' || filter === 'testimonials'}{@render resources()}{/if}

			{#if credits.length}
				<details class="credits">
					<summary onkeydown={(event) => { if (event.key === ' ') event.stopPropagation(); }}>Source credits</summary>
					<ul>{#each credits as credit}<li>{credit}</li>{/each}</ul>
				</details>
			{/if}
		{/if}
	</div>
	{#if immersive}<footer class="category-dock">{@render categoryTabs()}</footer>{/if}
</div>

<style>
	.folio { position:fixed; z-index:70; right:16px; top:68px; bottom:16px; width:480px; display:flex; flex-direction:column; background:var(--surface); color:var(--ink); border:1px solid var(--border); border-radius:16px; box-shadow:var(--shadow-modal); outline:none; font:13px/1.5 var(--font-ui); }
	.folio :global(::selection) { background:var(--selection); color:var(--ink); }
	.folio-header { display:flex; align-items:start; justify-content:space-between; gap:16px; padding:23px 28px 19px; border-bottom:1px solid var(--separator); }
	.folio-header h2 { margin:0; font:25px/1.2 var(--font-reading); letter-spacing:-.02em; }
	.folio-header p { margin:5px 0 0; color:var(--ink-2); font-size:12px; }
	.icon-button { display:grid; place-items:center; flex:none; width:32px; height:32px; margin:-3px -8px 0 0; border-radius:8px; color:var(--ink-2); }
	.icon-button:active { background:var(--fill); }
	.content { flex:1; min-height:0; overflow:auto; padding:0 28px 24px; scrollbar-color:var(--ink-2) transparent; scrollbar-width:thin; }
	.passage-intro { padding:22px 0 14px; }
	.selection-quote { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:3; line-clamp:3; margin:0; overflow:hidden; font:16px/1.5 var(--font-reading); }
	.translation { margin:9px 0 0; color:var(--ink-2); font-size:11px; }
	.notice,.alert { margin:16px 0 0; padding:11px 12px; border-radius:8px; background:var(--fill); }
	.alert { color:var(--danger); font-size:12px; }
	.alert button { margin-left:6px; color:inherit; font-weight:700; text-decoration:underline; }
	.loading { margin:13px 0 0; }
	.chips { display:flex; flex-wrap:wrap; gap:6px; position:sticky; top:0; z-index:2; padding:12px 0; background:var(--surface); border-top:1px solid var(--separator); border-bottom:1px solid var(--separator); }
	.chips button { display:inline-flex; align-items:center; gap:6px; min-height:30px; padding:5px 11px; border:1px solid var(--border); border-radius:999px; color:var(--ink-2); font-size:12px; }
	.chips button:active:not(.active) { background:var(--fill); }
	.chips button.active { background:var(--accent); border-color:var(--accent); color:var(--on-accent); }
	.chips button.none:not(.active) { color:var(--ink-2); border-style:dashed; }
	.count { font-size:11px; font-variant-numeric:tabular-nums; opacity:.75; }
	.kind { color:var(--ink-2); font-weight:400; letter-spacing:.04em; }
	.items { margin:0; padding:0; list-style:none; }
	.items li { padding:18px 0 19px; border-bottom:1px solid var(--separator); }
	.items li:last-child { border-bottom:0; }
	.items.cards { padding-top:12px; }
	.items.cards li { padding:0; border:0; }
	.cards .item-text { margin:0; font-size:16px; }
	.cards .links a { min-height:44px; }
	.label { color:var(--accent); font-size:10px; font-weight:700; letter-spacing:.08em; text-transform:uppercase; }
	.item-title { margin:7px 0 0; font:600 19px/1.35 var(--font-reading); letter-spacing:-.015em; }
	.item-text { margin:5px 0 0; font:15px/1.55 var(--font-reading); }
	.meta { margin:5px 0 0; color:var(--ink-2); font-size:12px; }
	.research-status { color:var(--ink-2); font-size:11px; margin-top:16px; }
	.further { margin-top:16px; border-top:1px solid var(--separator); }
	.further summary { min-height:44px; padding:12px 0; cursor:pointer; color:var(--ink-2); }
	.further summary:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
	.credits { margin-top:16px; border-top:1px solid var(--separator); color:var(--ink-2); font-size:12px; }
	.credits summary { min-height:44px; padding:12px 0; cursor:pointer; }
	.credits summary:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
	.credits ul { margin:0; padding:0 0 0 18px; }
	.credits li { margin:0 0 8px; overflow-wrap:anywhere; }
	.links { display:flex; flex-wrap:wrap; gap:5px 12px; margin-top:8px; }
	.links a { display:inline-flex; align-items:center; gap:3px; color:var(--accent); font-size:12px; text-decoration:underline; text-decoration-color:currentColor; text-underline-offset:2px; }
	@media (hover:hover) and (pointer:fine) { .links a:hover { text-decoration-color:currentColor; } .icon-button:hover { background:var(--fill); } .chips button:hover:not(.active) { background:var(--fill); } }
	.loading,.notice { color:var(--ink-2); font-size:12px; }
	.folio :global(button:focus-visible),.folio :global(input:focus-visible),.folio :global(a:focus-visible) { outline:2px solid var(--accent); outline-offset:2px; }
	@media (max-width:1240px) { .folio { top:auto; left:0; right:0; bottom:0; width:100%; height:min(84dvh,760px); border-radius:16px 16px 0 0; } }
	@media (max-width:600px) { .folio-header { padding:16px 20px 14px; } .folio-header h2 { font-size:22px; } .folio-header p { font-size:11px; } .content { padding:0 20px max(18px,env(safe-area-inset-bottom)); } .passage-intro { padding-top:16px; } .selection-quote { font-size:15px; -webkit-line-clamp:2; line-clamp:2; } }
	.content { overscroll-behavior:contain; }
	@media (pointer:coarse) { .icon-button, .chips button { min-width:44px; min-height:44px; } }
	@media (max-width:1240px) { .folio { left:env(safe-area-inset-left,0px); right:env(safe-area-inset-right,0px); width:auto; } }
	.folio.immersive { width:min(680px,100%); height:min(76dvh,760px); border:0; }
	.immersive .folio-header { align-items:start; gap:10px; padding:26px 16px 16px; }
	.immersive .icon-button { min-width:44px; min-height:44px; margin:0; border-radius:50%; }
	.selected-passage { flex:1; min-width:0; }
	.selected-passage blockquote { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; line-clamp:2; overflow:hidden; margin:0 0 10px; font:19px/1.5 var(--font-reading); }
	.selected-passage h2 { margin:0; color:var(--ink-2); font:12px/1.6 var(--font-ui); }
	.immersive .content { padding:0 24px 20px; }
	.category-dock { flex:none; padding:6px 12px max(8px,env(safe-area-inset-bottom,0px)); background:var(--surface); box-shadow:0 -1px var(--separator); }
	.category-dock .chips { position:static; flex-wrap:nowrap; overflow-x:auto; overscroll-behavior-x:contain; scrollbar-width:none; gap:4px; border:0; padding:0; }
	.category-dock .chips button { flex:none; min-height:48px; min-width:44px; padding:0 9px; border:0; border-radius:10px; font-size:12px; gap:6px; }
	.category-dock .chips button.none:not(.active) { color:var(--ink-2); }
	.category-dock .count { display:grid; place-items:center; min-width:19px; height:19px; border-radius:999px; padding:0 4px; background:var(--fill); color:var(--ink-2); font-size:12px; opacity:1; }
	.category-dock .active .count { background:color-mix(in srgb,currentColor 10%,transparent); color:inherit; }
	.folio.immersive.expanded { inset:0; width:100%; height:100dvh; max-height:none; border:0; border-radius:0; transform:none; }
	.expanded .folio-header { padding-top:max(12px,env(safe-area-inset-top,0px)); align-items:center; }
	.expanded .selected-passage h2 { color:var(--ink); font-size:14px; }
	.expanded .content { width:100%; max-width:800px; align-self:center; }
	.immersive.expanded .content.shorts { max-width:none; padding:0; overflow:hidden; }
	@media (prefers-reduced-motion:reduce) { .folio :global(button) { transition:none; } }
</style>
