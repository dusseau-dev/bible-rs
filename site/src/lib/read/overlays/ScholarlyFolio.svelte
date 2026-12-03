<script module lang="ts">
	/** Where the reader left each study during this visit: its category and scroll per category. */
	const places = new Map<string, { filter: string; scroll: Map<string, number> }>();
</script>

<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { getApp } from '../app.svelte';
	import { categories, itemsFrom, studyCounts, type Category } from '../study-items';
	import { discoveryBadges, emptyCategory } from '../discovery-status';
	import { dismissals } from '../badge-dismissals.svelte';
	import { reveal } from './reveal';
	import { STUDY_GROUPS, type DiscoveryKind, type StudyGroup, type StudyResult } from '../study';
	import { needsRefresh, studyCache, studyKey } from '../study-cache';
	import { requestStudy } from '../study-stream';
	import { Icon } from '../ui';
	import { capture, commits, dragToDismiss, FRICTION, velocity } from '../ui/gesture';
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
	/** Docked as a bottom sheet (the max-width:1240px layout) and not expanded: drag the header to close. */
	const docked = new MediaQuery('(max-width: 1240px)');
	const draggable = $derived(!expanded && docked.current);
	const place = () => {
		const key = studyKey(passage);
		if (!places.has(key)) places.set(key, { filter: 'all', scroll: new Map() });
		return places.get(key)!;
	};
	let result = $state<StudyResult | null>(null);
	let loading = $state(false);
	let error = $state('');
	// "Study" (all) returns to the category left this visit; a named category opens itself.
	let filter = $state<Category | 'all'>(untrack(() => app.studyCategory === 'all'
		? (places.get(studyKey(app.studyPassage!))?.filter as Category | 'all' | undefined) ?? 'all'
		: app.studyCategory));
	/** Groups still on their way while the study streams. */
	let pending = $state<StudyGroup[]>([]);
	/** Cards that arrived during this load, with their place in the arrival stagger. */
	let arrivals = $state(new Map<string, number>());
	let announcement = $state('');
	let controller: AbortController | null = null;
	const close = () => { controller?.abort(); app.studyPassage = null; };

	const GROUPS_FOR: Record<Category | 'all', StudyGroup[]> = {
		all: STUDY_GROUPS, history: ['discoveries'], related: ['discoveries'], reflection: ['discoveries'],
		academic: ['discoveries', 'papers'], testimonials: ['testimonials'], videos: ['videos']
	};
	const KIND_GROUP: Record<DiscoveryKind, StudyGroup> = { sources: 'discoveries', testimonials: 'testimonials', papers: 'papers', videos: 'videos', history: 'discoveries' };
	const isPending = (c: Category | 'all') => (loading && !result) || GROUPS_FOR[c].some(g => pending.includes(g));
	/** Placeholder cards for what the active category is still waiting on. */
	const placeholders = $derived(!result ? (loading ? 3 : 0) : Math.min(4, GROUPS_FOR[filter].filter(g => pending.includes(g)).length * 2));
	/** Search notices only for groups that have finished; a pending search has not failed. */
	const settled = $derived(result ? { ...result, discovery: result.discovery && Object.fromEntries(Object.entries(result.discovery).filter(([kind]) => !pending.includes(KIND_GROUP[kind as DiscoveryKind]))) as StudyResult['discovery'] } : null);
	/** Search problems as small badges; a closed one stays hidden until its status changes. */
	const badges = $derived(settled ? discoveryBadges(settled, filter).filter((badge) => !dismissals.hidden(badge)) : []);
	let openBadge = $state<string | null>(null);
	$effect(() => { if (result && !pending.length && !loading) untrack(() => dismissals.settle(result!)); });
	/** Cards revealed in this opening of the study; they don't rise again on a category switch. */
	const seen = new Set<string>();

	// A sideways swipe across the cards moves to the next or previous category (touch only). The
	// cards follow the first finger; a flick or a 48px drag commits, and past the first or last
	// category they give with friction and settle back. The cards move by transitions (CSS .content),
	// so a swipe mid-flight carries on from where they are.
	const ORDER: (Category | 'all')[] = ['all', ...categories.map((c) => c.id)];
	let swipe: { x: number; y: number; id: number; sideways: boolean; speed: ReturnType<typeof velocity> } | null = null;
	const neighbour = (dx: number) => ORDER[ORDER.indexOf(filter) + (dx < 0 ? 1 : -1)];
	function swipeStart(event: PointerEvent) {
		if (swipe || !event.isPrimary) return;
		if (!immersive || event.pointerType === 'mouse' || (event.target as Element).closest('.badges, .shelf, .feed-frame, input, textarea')) return;
		swipe = { x: event.clientX, y: event.clientY, id: event.pointerId, sideways: false, speed: velocity() };
	}
	function swipeMove(event: PointerEvent) {
		if (!swipe || event.pointerId !== swipe.id) return;
		const dx = event.clientX - swipe.x, dy = event.clientY - swipe.y;
		if (!swipe.sideways) {
			if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) { swipe = null; return; }
			if (Math.abs(dx) < 10 || Math.abs(dx) <= 2 * Math.abs(dy)) return;
			swipe.sideways = true;
			capture(content, event.pointerId);
			content.style.transition = 'none';
		}
		swipe.speed.add(event.timeStamp, dx);
		content.style.translate = `${dx * (neighbour(dx) ? 0.5 : FRICTION)}px 0`;
	}
	function swipeEnd(event: PointerEvent) {
		const start = swipe;
		if (!start || start.id !== event.pointerId) return;
		swipe = null;
		if (!start.sideways) return;
		const dx = event.clientX - start.x, speed = start.speed.get();
		const next = neighbour(dx);
		content.style.transition = '';
		if (!next || event.type !== 'pointerup' || !commits(Math.abs(dx), Math.sign(speed) === Math.sign(dx) ? Math.abs(speed) : 0, 48)) {
			content.style.translate = '';
			return;
		}
		show(next);
		// The next category enters from the side the finger came from, softened by a 2px blur.
		content.style.transition = 'none';
		Object.assign(content.style, { translate: `${dx < 0 ? 24 : -24}px 0`, opacity: '0.4', filter: 'blur(2px)' });
		void content.offsetWidth;
		Object.assign(content.style, { transition: '', translate: '', opacity: '', filter: '' });
	}
	type ShownItem = ReturnType<typeof itemsFrom>[number];
	const itemKey = (item: ShownItem) => studyItemKey(item.category, item.title || item.links[0]?.title || item.kind, item.text, item.links[0]?.url);
	const keysOf = (r: StudyResult) => [...itemsFrom(r).filter(i => !i.video).map(itemKey), ...(r.discoveries?.items.map(d => d.id) ?? [])];

	const items = $derived(result ? itemsFrom(result) : []);
	/** Shorts get their own feed and shelf, so the text list never carries them. */
	const shown = $derived(items.filter((item) => !item.video && (filter === 'all' || item.category === filter)));
	const videos = $derived(items.flatMap((item) => item.video ? [item.video] : []));
	let startAt = $state(0);
	/** The shorts feed fills the scroll area below the sticky chips, so a whole card is always in view. */
	let contentHeight = $state(0);
	let chipsHeight = $state(0);
	const show = (next: Category | 'all', at = 0) => {
		if (immersive && content) place().scroll.set(filter, content.scrollTop);
		startAt = at; filter = next; place().filter = next; arrivals = new Map();
		if (immersive) void tick().then(() => { if (content) content.scrollTop = place().scroll.get(next) ?? 0; });
	};
	const credits = $derived([...new Set(items.flatMap(item => item.attribution?.split('; ') ?? []))]);
	const counts = $derived(result ? studyCounts(result) : null);
	const count = (c: Category) => counts?.categories[c] ?? 0;
	const labelOf = (c: Category) => categories.find((x) => x.id === c)!.label;

	/** The first card still on screen, so arriving cards can't move what is being read. */
	function anchorCard() {
		if (!content || content.scrollTop <= 8) return null;
		const top = content.getBoundingClientRect().top;
		const card = [...content.querySelectorAll<HTMLElement>('[data-card]')].find(el => el.getBoundingClientRect().bottom > top + 1);
		return card ? { card, top: card.getBoundingClientRect().top } : null;
	}
	let applying = Promise.resolve();
	/** Applies updates in order. `animate` lets new cards rise in; a stored study just appears. */
	const apply = (next: StudyResult, nextPending: StudyGroup[], animate: boolean) => applying = applying.then(async () => {
		const before = new Set(result ? keysOf(result) : []);
		const anchor = anchorCard();
		// Arrival motion is for cards streaming in beside ones already shown; a first load uses the entrance.
		if (animate && result) {
			const fresh = keysOf(next).filter(key => !before.has(key));
			if (fresh.length) arrivals = new Map([...arrivals, ...fresh.map((key, i) => [key, Math.min(i, 3)] as const)]);
		}
		result = next; pending = nextPending;
		await tick();
		if (anchor?.card.isConnected && content) content.scrollTop += anchor.card.getBoundingClientRect().top - anchor.top;
	});

	async function load(force = false) {
		controller?.abort();
		const current = new AbortController();
		controller = current;
		const key = studyKey(passage);
		error = ''; arrivals = new Map(); announcement = '';
		const kept = force ? null : await studyCache.kept(key);
		if (controller !== current) return;
		if (kept) {
			result = kept; pending = []; loading = false; announcement = 'Study complete';
			await tick();
			if (content) content.scrollTop = place().scroll.get(filter) ?? 0;
			if (needsRefresh(kept)) void refresh(current, key);
			return;
		}
		loading = true; result = null; pending = [...STUDY_GROUPS];
		try {
			const finished = await requestStudy({ passage, mode: 'open', style: 'standard' }, current.signal, (event) => {
				if (controller !== current || event.type !== 'progress') return;
				void apply(event.result, event.pending, true);
				if (!announcement) announcement = 'Study ready, more loading';
			});
			if (controller !== current) return;
			await apply(finished, [], true);
			announcement = 'Study complete';
			void studyCache.keep(key, finished);
		} catch (cause) {
			if (!current.signal.aborted) { error = cause instanceof Error ? cause.message : 'The study could not load'; pending = []; }
		} finally { if (controller === current) loading = false; }
	}

	/** A kept study past its refresh time stays on screen while newer research is fetched. */
	async function refresh(current: AbortController, key: string) {
		try {
			const finished = await requestStudy({ passage, mode: 'open', style: 'standard', refresh: true }, current.signal, () => {});
			void studyCache.keep(key, finished);
			if (controller === current) await apply(finished, [], true);
		} catch { /* The kept study stays. */ }
	}

	$effect(() => { if (passage) untrack(() => void load()); });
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
		{#each categories as c}<button type="button" class:active={filter === c.id} class:none={result && !count(c.id) && !isPending(c.id)} aria-pressed={filter === c.id} onclick={() => show(c.id)}>{immersive && c.id === 'videos' ? 'Shorts' : immersive && c.id === 'testimonials' ? 'Testimonies' : c.label}{#if isPending(c.id)}<span class="pending" role="img" aria-label="loading"></span>{:else if result}<span class="count">{count(c.id)}</span>{/if}</button>{/each}
	</div>
{/snippet}

<div bind:this={folio} {@attach dragToDismiss(close)} class="folio" class:immersive class:expanded class:tiktok={immersive && expanded && filter === 'videos' && videos.length > 0} role="dialog" aria-modal="false" aria-label="Go deeper passage study" tabindex="-1">
	<p class="sr-only" role="status">{announcement}</p>
	<header class="folio-header" data-sheet-handle={draggable ? '' : undefined}>
		{#if immersive}
			<button type="button" class="icon-button" aria-label="Back to reading" onclick={close}><Icon name="chevron-left" size={20} /></button>
			<div class="selected-passage">{#if !expanded}<blockquote>{#if quoteRuns.length}<ScriptureRuns runs={quoteRuns} highlights={quoteHighlights} redLetters={app.settings.typo.redLetters} />{:else}{selectedQuote ?? result?.passageText ?? ''}{/if}</blockquote>{/if}<h2>{reference || result?.reference || 'Passage study'}</h2></div>
			<button type="button" class="icon-button" aria-label={expanded ? 'Collapse research' : 'Expand research'} aria-expanded={expanded} onclick={() => expanded = !expanded}><Icon name={expanded ? 'contract' : 'expand'} size={20} /></button>
		{:else}
			<div><h2>{result?.reference ?? 'Passage study'}</h2><p>A closer look at the words, the evidence, and what they change</p></div>
			<button type="button" class="icon-button" aria-label="Close study" onclick={close}><Icon name="close" size={18} /></button>
		{/if}
	</header>
	<!-- The sideways swipe is a touch shortcut for the category tabs, which stay the accessible control. -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="content" class:shorts={immersive && expanded && filter === 'videos'} bind:this={content} bind:clientHeight={contentHeight} onscroll={() => { if (immersive) place().scroll.set(filter, content.scrollTop); }} onpointerdown={swipeStart} onpointermove={swipeMove} onpointerup={swipeEnd} onpointercancel={swipeEnd} style:--sticky-top="{immersive ? 0 : chipsHeight}px" style:--feed-max="{Math.max(immersive ? 160 : 320, contentHeight - (immersive ? 0 : chipsHeight) - 28)}px">
		{#if !immersive}
		<div class="passage-intro">
			<blockquote class="selection-quote">{selectedQuote ?? result?.passageText ?? 'Reading the selected passage…'}</blockquote>
			<p class="translation">{selectedQuote ? 'Selected text · current translation' : 'World English Bible · public domain'}</p>
		</div>
		{@render categoryTabs()}
		{/if}
		{#if error}<p class="alert" role="alert">{error} <button type="button" onclick={() => load(true)}>Retry</button></p>{/if}
		{#if result && settled}
			{#if badges.length}
				<ul class="badges" aria-label="Search status">
					{#each badges as badge (badge.id)}
						{@const open = openBadge === badge.id}
						<li class="badge {badge.tone}" class:open>
							<button type="button" class="badge-label" aria-expanded={open} aria-label={open ? undefined : badge.sentence} onclick={() => openBadge = open ? null : badge.id}><Icon name={badge.icon} size={14} /><span>{open ? badge.sentence : badge.label}</span></button>
							<span class="badge-divider" aria-hidden="true"></span>
							<button type="button" class="badge-close" aria-label="Dismiss: {badge.sentence}" onclick={() => { dismissals.dismiss(badge); if (open) openBadge = null; }}><Icon name="close" size={12} /></button>
						</li>
					{/each}
				</ul>
			{/if}
			<p class="sr-only" role="status">{badges.map((badge) => badge.sentence).join(' ')}</p>
			{#if result.discoveries}
				<DiscoveryList bundle={result.discoveries} {passage} sources={result.sources} {filter} onrefresh={() => load(true)} cards={immersive} reactions={app.researchReactions} arrived={arrivals} {seen} />
				{#if !immersive}<p class="research-status">Research: scholarship {result.discoveries.research.scholarship.replaceAll('_', ' ')} · questions {result.discoveries.research.questions.replaceAll('_', ' ')} · news {result.discoveries.research.news.replaceAll('_', ' ')}</p>{/if}
			{/if}
			{#snippet resources()}
			{#if filter === 'videos' && videos.length}
				{#key startAt}<ShortsFeed {videos} start={startAt} immersive={immersive && expanded} reactions={immersive ? app.researchReactions : undefined} {reference} />{/key}
			{:else if shown.length || (filter === 'all' && videos.length)}
				<ol class="items" class:cards={immersive}>
					{#each shown as item (itemKey(item))}
						{@const key = itemKey(item)}
						<li data-card class:arrive={arrivals.has(key)} style:--i={arrivals.get(key)} use:reveal={{ key, seen }}>
							{#if immersive}
								{@const title = item.title || item.links[0]?.title || item.kind}
								{@const presentation = studyPresentation(item.category, `${title} ${item.text}`, item.lens)}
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
			{:else if !placeholders}<p class="loading">{emptyCategory(result!, filter)}</p>{/if}
			{/snippet}
			{#if result.discoveries?.items.length && filter !== 'videos' && filter !== 'testimonials' && (shown.length || (filter === 'all' && videos.length))}
				<details class="further"><summary>Further reading ({filter === 'all' ? counts?.resources : shown.length} resources)</summary>{@render resources()}</details>
			{:else if !result.discoveries?.items.length || filter === 'videos' || filter === 'testimonials'}{@render resources()}{/if}

		{/if}
		{#if placeholders}
			<div class="placeholders" class:cards={immersive} aria-hidden="true">
				{#each { length: placeholders }, i (i)}<div class="placeholder"><span class="bar label-bar"></span><span class="bar title-bar"></span><span class="bar title-bar short"></span><span class="bar line"></span><span class="bar line" style:width="92%"></span><span class="bar line" style:width="60%"></span></div>{/each}
			</div>
		{/if}
		{#if result}
			{#if credits.length}
				<details class="credits">
					<summary onkeydown={(event) => { if (event.key === ' ') event.stopPropagation(); }}>Source credits</summary>
					<ul>{#each credits as credit}<li>{credit}</li>{/each}</ul>
				</details>
			{/if}
		{/if}
	</div>
	{#if immersive && !(expanded && filter === 'videos' && videos.length > 0)}<footer class="category-dock">{@render categoryTabs()}</footer>{/if}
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
	.alert { margin:16px 0 0; padding:11px 12px; border-radius:8px; background:var(--fill); }
	/* Search status: one row of small closable badges that scrolls sideways rather than wrapping. */
	.badges { display:flex; gap:6px; margin:0; padding:12px 0 0; list-style:none; overflow-x:auto; overscroll-behavior-x:contain; scrollbar-width:none; }
	.badges::-webkit-scrollbar { display:none; }
	/* Alert badges in the theme's own colours: information takes the brand accent, errors the theme's danger red.
	   Both follow light, sepia and dark (tokens.css); label, a divider, then the close action. */
	.badge { flex:none; display:inline-flex; align-items:center; max-width:100%; min-height:30px; border-radius:6px; background:var(--accent); color:var(--on-accent); font:500 12px/16px var(--font-ui); }
	.badge.error { background:var(--danger); color:var(--paper); }
	/* An open badge takes its own full-width line at the front, so its sentence is never cut off. */
	.badges:has(.badge.open) { flex-wrap:wrap; }
	.badge.open { flex:1 0 100%; order:-1; }
	.badge-label { display:inline-flex; align-items:center; gap:6px; min-height:30px; padding:0 10px; border-radius:6px 0 0 6px; color:inherit; font:inherit; white-space:nowrap; text-align:left; }
	.badge-label :global(svg) { flex:none; }
	.badge.open .badge-label { flex:1; padding:6px 10px; white-space:normal; font-size:13px; font-weight:400; line-height:18px; }
	.badge-divider { flex:none; align-self:center; width:1px; height:20px; background:currentColor; opacity:.35; }
	.badge-close { position:relative; flex:none; display:grid; place-items:center; width:30px; height:30px; border-radius:0 6px 6px 0; color:inherit; }
	/* The close button looks 30px but takes a 44px touch. */
	.badge-close::after { content:''; position:absolute; inset:-7px; }
	.badge-close:active, .badge-label:active { background:rgb(0 0 0 / .14); }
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
	.loading { color:var(--ink-2); font-size:12px; }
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
	/* A scrolling row of compact pills: soft fill, a tinted active pill, edges that fade into the overflow. */
	.category-dock { flex:none; padding:6px 0 max(6px,env(safe-area-inset-bottom,0px)); background:var(--surface); box-shadow:0 -1px var(--separator); }
	.category-dock .chips { position:static; flex-wrap:nowrap; overflow-x:auto; overscroll-behavior-x:contain; scrollbar-width:none; gap:6px; border:0; padding:4px 16px; scroll-padding-inline:16px; scroll-snap-type:x proximity; mask-image:linear-gradient(90deg,transparent,#000 14px,#000 calc(100% - 28px),transparent); }
	.category-dock .chips::-webkit-scrollbar { display:none; }
	.category-dock .chips button { position:relative; flex:none; display:inline-flex; align-items:center; gap:6px; min-width:0; min-height:36px; height:36px; padding:0 14px; border:0; border-radius:999px; background:var(--fill); color:var(--ink-2); font-size:13px; font-weight:500; scroll-snap-align:start; transition:scale var(--motion-fast) var(--motion-easing); }
	/* The pill is 36px; the touch target stays 44px. */
	.category-dock .chips button::after { content:''; position:absolute; inset:-4px 0; }
	.category-dock .chips button:active { scale:var(--press-scale); }
	.category-dock .chips button.active { background:var(--accent-soft); color:var(--accent); font-weight:600; }
	.category-dock .chips button.none:not(.active) { color:var(--ink-3); }
	.category-dock .count { padding:0; background:none; color:inherit; font-size:12px; font-weight:500; opacity:.6; }
	.category-dock .active .count { opacity:.8; }
	.category-dock .pending { width:5px; height:5px; margin:0 1px; background:currentColor; opacity:.45; }
	@media (hover:hover) and (pointer:fine) { .category-dock .chips button:hover:not(.active) { background:var(--fill-strong); } }
	.folio.immersive.expanded { inset:0; width:100%; height:100dvh; max-height:none; border:0; border-radius:0; transform:none; }
	.expanded .folio-header { padding-top:max(12px,env(safe-area-inset-top,0px)); align-items:center; }
	.expanded .selected-passage h2 { color:var(--ink); font-size:14px; }
	.expanded .content { width:100%; max-width:800px; align-self:center; }
	.immersive.expanded .content.shorts { max-width:none; padding:0; overflow:hidden; }
	/* Expanded Shorts go full screen and black, like TikTok: the header floats over the video with a
	   top shade, and the category dock steps aside (Collapse brings it back). */
	.folio.tiktok { background:#000; color:#fff; }
	.tiktok .folio-header { position:absolute; inset:0 0 auto; z-index:5; align-items:center; padding:max(10px, env(safe-area-inset-top, 0px)) 8px 28px; border:0; background:linear-gradient(rgb(0 0 0 / .55), transparent); pointer-events:none; }
	.tiktok .folio-header > * { pointer-events:auto; }
	.tiktok .selected-passage { pointer-events:none; text-align:center; }
	.tiktok .selected-passage h2 { color:#fff; font:600 15px/1.3 var(--font-ui); text-shadow:0 1px 3px rgb(0 0 0 / .5); }
	.tiktok .icon-button { color:#fff; filter:drop-shadow(0 1px 3px rgb(0 0 0 / .5)); }
	.tiktok .icon-button:active { background:rgb(255 255 255 / .15); }
	.tiktok .content.shorts { height:100%; }
	.sr-only { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }
	/* Placeholder cards share StudyCard's shape so arriving cards replace them without a jump. */
	.placeholders { padding-top:12px; }
	.placeholder { display:flex; flex-direction:column; gap:9px; padding:16px; margin:0 0 12px; border:1px solid var(--separator); border-radius:14px; background:var(--surface); animation:study-pulse .9s ease-in-out infinite alternate; }
	.placeholders:not(.cards) .placeholder { border-width:0 0 1px; border-radius:0; padding:18px 0; margin:0; }
	.bar { display:block; height:10px; border-radius:5px; background:var(--fill); }
	.label-bar { width:80px; height:12px; margin-bottom:4px; }
	.title-bar { width:70%; height:16px; }
	.title-bar.short { width:45%; margin-bottom:4px; }
	.line { width:100%; }
	.pending { width:6px; height:6px; margin:0 6px; border-radius:50%; background:var(--ink-3); }
	.count { animation:study-count-in 150ms var(--motion-easing); }
	/* Cards rise in the first time they scroll into view (reveal.ts): 12px over 220ms. Cards that
	   stream in mid-study use the arrival values, 8px over 200ms, staggered 30ms for at most 3 steps so
	   the last one lands inside 300ms. Under Reduce Motion they fade in place (--motion-travel). */
	.folio :global([data-card]) { --rise:12px; --dur:220ms; transition:opacity var(--dur) var(--motion-easing), translate calc(var(--dur) * var(--motion-travel)) var(--motion-easing), scale var(--motion-fast) var(--motion-easing); }
	.folio :global([data-card].arrive) { --rise:8px; --dur:200ms; transition-delay:calc(var(--i, 0) * 30ms), calc(var(--i, 0) * 30ms), 0s; }
	.folio :global([data-card]:not(.revealed)) { opacity:0; translate:0 var(--rise); }
	/* A pressed card gives way slightly; a pressed button inside keeps its own feedback. */
	.immersive :global([data-card]:active:not(:has(button:active, a:active))) { scale:max(.98, var(--press-scale)); }
	.immersive .content { scroll-snap-type:y proximity; scroll-padding-top:12px; touch-action:pan-y; }
	.immersive .content :global([data-card]) { scroll-snap-align:start; }
	/* A category swipe moves the cards themselves (swipeMove), by transition so it can be interrupted. */
	.content { transition:translate calc(var(--motion-base) * var(--motion-travel)) var(--motion-easing), opacity var(--motion-base) var(--motion-easing), filter var(--motion-base) var(--motion-easing); }
	@keyframes -global-study-pulse { from { opacity:.5; } to { opacity:1; } }
	@keyframes -global-study-count-in { from { opacity:0; } }
	/* Reduce Motion stills the loading pulse; travel is already gone (--motion-travel), fades stay. */
	@media (prefers-reduced-motion:reduce) { .placeholder { animation:none; } }
	:global(html[data-reduce-motion]) .placeholder { animation:none; }
</style>
