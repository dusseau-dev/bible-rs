<script lang="ts">
	import { tick, onMount, untrack } from 'svelte';
	import { getApp, type ReaderHandle } from '../app.svelte';
	import { BOOKS, bookOf } from '../books';
	import { Icon } from '../ui';
	import { dragToDismiss } from '../ui/gesture';
	import { stillMotion } from '../../motion.svelte';
	import type { Category } from '../study-items';
	import { CHAPTERS, type VerseRef } from '../core';
	import SettingsSheet from '../settings/SettingsSheet.svelte';
	import ScholarlyFolio from '../overlays/ScholarlyFolio.svelte';
	import QuickStudy from '../overlays/QuickStudy.svelte';
	import ScriptureRuns from '../seo/Runs.svelte';
	import Toasts from '../overlays/Toasts.svelte';
	import LiveNotice from '../reader/LiveNotice.svelte';
	import './swipe-reader.css';

	let { initialChapter, initialVerse = 1 }: { initialChapter: number; initialVerse?: number } = $props();
	const app = getApp();
	const initial = untrack(() => initialChapter);
	const firstBook = bookOf(BOOKS, initial);
	let bookIndex = $state(firstBook.index);
	let mode = $state<'verses' | 'chapters'>('verses');
	let systemDark = $state(false);
	const appearance = $derived(app.settings.themeSystem ? (systemDark ? 'dark' : 'light') : app.settings.theme);
	let active = $state(0);
	let feed: HTMLElement;
	let picker: HTMLDialogElement;
	let notes: HTMLDialogElement;
	let notesExpanded = $state(false);
	let bookQuery = $state('');
	let chapterPick = $state(initial - firstBook.firstChapter + 1);
	let pickerBookIndex = $state(firstBook.index);
	const pickerBook = $derived(BOOKS[pickerBookIndex]);
	let noteText = $state('');
	let noteVerse = $state<VerseRef | null>(null);
	let noteSaveTimer: ReturnType<typeof setTimeout> | undefined;
	let showSaved = $state(false);
	let hasNavigated = $state(false);
	let pending = $state<{ chapter: number; verse: number } | null>({ chapter: initial - firstBook.firstChapter + 1, verse: untrack(() => initialVerse) });
	let surface: HTMLDivElement;
	let researchTrigger: HTMLButtonElement | null = null;
	/** Study, Ask, Save and Reflect stay folded behind one button so the verse gets the screen. */
	let actionsOpen = $state(false);
	let verseTools: HTMLDivElement | undefined = $state();
	let actionsToggle: HTMLButtonElement | undefined = $state();
	const researchActions = [
		{ category: 'history', label: 'History', icon: 'landmark' },
		{ category: 'testimonials', label: 'Testimonies', icon: 'quote' },
		{ category: 'academic', label: 'Academia', icon: 'graduation' },
		{ category: 'videos', label: 'Shorts', icon: 'video' }
	] as const;

	const book = $derived(BOOKS[bookIndex]);
	const translation = $derived(app.settings.translation);
	const ready = $derived(Boolean(app.core && app.loaded.has(translation)));
	const chapters = $derived.by(() => {
		if (!ready || !app.core) return [];
		return Array.from({ length: book.chapters }, (_, i) => {
			const index = book.firstChapter + i;
			const marks = app.marks(translation, index);
			return { number: i + 1, verses: (app.verses(translation, index) ?? []).map(v => ({
				number: v.number,
				runs: v.runs.filter(r => !r.number),
				highlights: marks.get(v.number)?.highlights ?? [],
				text: v.runs.filter(r => !r.number).map(r => r.text).join('').trim()
			})) };
		});
	});
	const cards = $derived(mode === 'verses'
		? chapters.flatMap(c => c.verses.map(v => ({ chapter: c.number, verse: v.number, text: v.text, runs: v.runs, highlights: v.highlights, total: c.verses.length })))
		: chapters.filter(c => c.verses.length).map(c => ({ chapter: c.number, verse: 1, text: c.verses[0]?.text ?? '', runs: c.verses[0]?.runs ?? [], highlights: [], total: c.verses.length })));
	const current = $derived(cards[active]);
	const reference = $derived(current ? `${book.name} ${current.chapter}${mode === 'verses' ? `:${current.verse}` : ''}` : book.name);
	const currentVerse = $derived(current ? { book: bookIndex, chapter: current.chapter, verse: current.verse } : null);
	const saved = $derived(app.studyItems('bookmarks'));
	const isSaved = $derived(Boolean(currentVerse && app.marks(translation, app.chapterIndex(currentVerse)).get(currentVerse.verse)?.bookmark));
	const hasReflection = $derived(Boolean(currentVerse && app.noteFor(currentVerse)?.body));
	const step = $derived(mode === 'verses' ? current?.verse ?? 1 : current?.chapter ?? 1);
	const stepCount = $derived(mode === 'verses' ? current?.total ?? 36 : book.chapters);
	const indexPosition = $derived(stepCount > 1 ? (step - 1) / (stepCount - 1) : 0);
	const filteredBooks = $derived(BOOKS.filter(b => b.name.toLowerCase().includes(bookQuery.toLowerCase())));
	const overlayOpen = $derived(Boolean(app.studyPassage || app.selectionAction || app.settingsTab));
	$effect(() => {
		if (overlayOpen || !researchTrigger) return;
		const trigger = researchTrigger;
		researchTrigger = null;
		void tick().then(() => { if (trigger.isConnected) trigger.focus({ preventScroll: true }); });
	});

	function position(chapter: number, verse = 1) {
		pending = { chapter, verse };
		app.here = { chapter: book.firstChapter + chapter - 1, verse };
	}

	$effect(() => {
		if (!ready || !pending || !feed || !cards.length) return;
		const target = pending;
		const index = cards.findIndex(c => c.chapter === target.chapter && (mode === 'chapters' || c.verse === target.verse));
		const fallback = cards.findIndex(c => c.chapter === target.chapter);
		if (index < 0 && fallback < 0) return;
		untrack(() => {
			active = index >= 0 ? index : fallback;
			feed.scrollTop = active * feed.clientHeight;
			pending = null;
			syncLocation();
		});
	});

	$effect(() => {
		if (!app.isLive(translation)) return;
		void app.here.chapter;
		untrack(() => { void app.ensure(translation); });
	});

	// Translation changes can change the number of cards (a live translation holds one chapter).
	// Restore the canonical verse rather than reusing an index into the previous translation.
	$effect(() => {
		void translation;
		if (!ready) return;
		untrack(() => {
			const verse = app.refAt(app.here.chapter, app.here.verse);
			bookIndex = verse.book;
			pending = { chapter: verse.chapter, verse: verse.verse };
		});
	});

	function syncLocation() {
		if (!current) return;
		const chapter = book.firstChapter + current.chapter - 1;
		if (app.here.chapter !== chapter || app.here.verse !== current.verse)
			app.here = { chapter, verse: current.verse };
	}

	function navigate(index: number, verse = 1) {
		index = Math.max(0, Math.min(CHAPTERS - 1, index));
		const target = bookOf(BOOKS, index);
		bookIndex = target.index;
		chapterPick = index - target.firstChapter + 1;
		position(chapterPick, verse);
	}

	$effect(() => {
		void appearance;
		if (!surface) return;
		const suppress = document.createElement('style');
		suppress.textContent = '.swipe-prototype *, .swipe-prototype *::before, .swipe-prototype *::after, .quick-study, .quick-study * { transition: none !important; }';
		document.head.append(suppress);
		void surface.offsetHeight;
		const frame = requestAnimationFrame(() => {
			const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
			if (meta) meta.content = getComputedStyle(surface).backgroundColor;
			suppress.remove();
		});
		return () => { cancelAnimationFrame(frame); suppress.remove(); };
	});

	// QuickStudy portals to body; carry this preview's chosen theme into its sheet.
	$effect(() => {
		void appearance;
		if (!app.selectionAction) return;
		void tick().then(() => {
			const panel = document.querySelector<HTMLElement>('.quick-study');
			if (!panel || !surface) return;
			const theme = getComputedStyle(surface);
			for (const token of ['--paper', '--surface', '--ink', '--ink-2', '--border', '--field', '--fill', '--accent', '--on-accent', '--separator', '--selection', '--shadow-popover']) panel.style.setProperty(token, theme.getPropertyValue(token));
		});
	});

	function onscroll() {
		if (pending || !feed.clientHeight) return;
		const index = Math.max(0, Math.min(cards.length - 1, Math.round(feed.scrollTop / feed.clientHeight)));
		if (index !== active) { active = index; hasNavigated = true; actionsOpen = false; syncLocation(); }
	}

	function move(step: number, smooth = true) {
		const index = Math.max(0, Math.min(cards.length - 1, active + step));
		feed.scrollTo({ top: index * feed.clientHeight, behavior: smooth && !stillMotion() ? 'smooth' : 'instant' });
	}

	async function switchMode(next: typeof mode) {
		if (mode === next) return;
		const chapter = current?.chapter ?? chapterPick;
		const verse = current?.verse ?? 1;
		mode = next;
		await tick();
		position(chapter, verse);
	}

	function select() {
		if (!current) return;
		app.setSelection({ book: bookIndex, chapter: current.chapter, verse: current.verse });
	}

	function deeper(category: Category | 'all', trigger?: HTMLButtonElement) {
		researchTrigger = trigger ?? null;
		select();
		app.dispatch({ type: 'goDeeper', category });
	}

	function ask(kind: 'ask' | 'define' = 'ask', trigger?: HTMLButtonElement) {
		researchTrigger = trigger ?? null;
		select();
		app.selectionAction = kind;
	}

	function toggleSave() {
		if (!currentVerse) return;
		app.dispatch({ type: 'toggleBookmarkAt', verse: currentVerse });
		app.saveStudyNow();
	}

	function pickChapter(chapter: number) {
		picker.close();
		showSaved = false;
		navigate(pickerBook.firstChapter + chapter - 1);
	}

	async function jumpVerse(chapter: number, verse: number) {
		mode = 'verses';
		await tick();
		position(chapter, verse);
	}

	function openPicker() {
		pickerBookIndex = bookIndex;
		chapterPick = current?.chapter ?? 1;
		bookQuery = '';
		showSaved = false;
		picker.showModal();
	}

	function openNote(trigger?: HTMLButtonElement) {
		if (!currentVerse) return;
		trigger?.focus({ preventScroll: true });
		notesExpanded = false;
		noteVerse = { ...currentVerse };
		noteText = app.noteFor(noteVerse)?.body ?? '';
		notes.showModal();
	}

	function saveReflection() {
		clearTimeout(noteSaveTimer);
		if (!noteVerse || (app.noteFor(noteVerse)?.body ?? '') === noteText) return;
		app.dispatch({ type: 'saveNote', verse: noteVerse, body: noteText });
		app.saveStudyNow();
	}

	function editReflection() {
		clearTimeout(noteSaveTimer);
		noteSaveTimer = setTimeout(saveReflection, 400);
	}

	function preferences(trigger: HTMLButtonElement) {
		researchTrigger = trigger;
		app.settingsTab = 'appearance';
	}

	function keydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && actionsOpen) { actionsOpen = false; actionsToggle?.focus(); return; }
		if (overlayOpen || picker?.open || notes?.open || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
		if (event.target instanceof HTMLElement && event.target.closest('.long-verse')) return;
		if (event.key === 'ArrowDown' || event.key === 'PageDown') { event.preventDefault(); move(1, false); }
		if (event.key === 'ArrowUp' || event.key === 'PageUp') { event.preventDefault(); move(-1, false); }
	}

	onMount(() => {
		const handle: ReaderHandle = {
			jump: navigate,
			scrollBy: dy => feed?.scrollBy({ top: dy }),
			page: () => feed?.clientHeight ?? 0,
			offsetInChapter: () => 0,
			ensureVisible: verse => navigate(app.chapterIndex(verse), verse.verse),
			selectionRect: () => null,
			markerRect: () => null
		};
		app.reader = handle;
		const media = matchMedia('(prefers-color-scheme: dark)');
		const syncTheme = () => systemDark = media.matches;
		syncTheme(); media.addEventListener('change', syncTheme);
		const visibility = () => { if (document.hidden) saveReflection(); };
		window.addEventListener('pagehide', saveReflection);
		document.addEventListener('visibilitychange', visibility);
		const resize = new ResizeObserver(() => { if (feed && current) feed.scrollTop = active * feed.clientHeight; });
		if (feed) resize.observe(feed);
		return () => { if (app.reader === handle) app.reader = null; saveReflection(); window.removeEventListener('pagehide', saveReflection); document.removeEventListener('visibilitychange', visibility); resize.disconnect(); media.removeEventListener('change', syncTheme); app.studyPassage = null; app.selectionAction = null; };
	});

	const chapterTitle = (n: number) => bookIndex === 42 ? ({ 1: 'In the beginning', 2: 'Water into wine', 3: 'A love without limit', 4: 'Living water', 5: 'Rise, and walk', 6: 'The bread of life', 7: 'Rivers of living water', 8: 'The light of the world', 9: 'Now I see', 10: 'The good shepherd', 11: 'The resurrection and the life', 12: 'A grain of wheat', 13: 'Love one another', 14: 'Let not your heart be troubled', 15: 'Abide in me', 16: 'Take heart', 17: 'That they may be one', 18: 'The garden and the trial', 19: 'It is finished', 20: 'He is risen', 21: 'Feed my sheep' } as Record<number, string>)[n] : `Chapter ${n}`;
</script>

<svelte:window onkeydown={keydown} onpointerdown={event => {
	if (actionsOpen && !verseTools?.contains(event.target as Node)) actionsOpen = false;
}} />

<div class="swipe-prototype" data-theme-preview={appearance} bind:this={surface}>
	<div class="swipe-device">
		<div class="prototype-reader" class:verse-mode={mode === 'verses'} inert={overlayOpen}>
			<header class="swipe-header">
				<div class="reading-mode" role="group" aria-label="Reading mode">
					<button aria-pressed={mode === 'verses'} onclick={() => switchMode('verses')}>Verse</button>
					<button aria-pressed={mode === 'chapters'} onclick={() => switchMode('chapters')}>Chapter</button>
				</div>
				<button class="reader-preferences" aria-label="Reading preferences" onclick={event => preferences(event.currentTarget)}><Icon name="ellipsis" size={21} /></button>
			</header>

			<!-- Native scrolling owns the gesture, momentum, and interruption. -->
			<!-- Keyboard users need to focus this scroll region. -->
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<div class="scripture-feed" bind:this={feed} onscroll={onscroll} role="region" aria-label="Swipe Scripture reader" tabindex="0" class:chapter-view={mode === 'chapters'}>
				{#each cards as card, index (`${mode}:${bookIndex}:${card.chapter}:${card.verse}`)}
					<article class="scripture-screen" aria-label="{book.name} {card.chapter}{mode === 'verses' ? `:${card.verse}` : ''}" aria-hidden={index !== active} inert={index !== active}>
						{#if mode === 'verses'}
							<!-- Long verses need their own keyboard-scroll target. -->
							<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
							<div class="verse-composition" class:long-verse={card.text.length > 240} class:short-verse={card.text.length < 90} role="region" aria-label="Verse text" tabindex={card.text.length > 240 && index === active ? 0 : -1}>
								<blockquote><ScriptureRuns runs={card.runs} highlights={card.highlights} redLetters={app.settings.typo.redLetters} /></blockquote>
								<button class="verse-reference" onclick={openPicker} aria-label="Choose book and chapter">{book.name} {card.chapter}:{card.verse}<Icon name="chevron-down" size={12} /></button>
								{#if app.isLive(translation)}<LiveNotice index={book.firstChapter + card.chapter - 1} />{/if}
							</div>
						{:else}
							<div class="chapter-composition"><button class="chapter-location" onclick={openPicker} aria-label="Choose book and chapter">{book.name} {card.chapter}<Icon name="chevron-down" size={12} /></button><h2>{chapterTitle(card.chapter)}</h2>
								<!-- Focusable chapter text supports keyboard scrolling. -->
								<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
								<div class="chapter-scroll" role="region" tabindex={index === active ? 0 : -1} aria-label="Read {book.name} {card.chapter}">{#each chapters[card.chapter - 1]?.verses ?? [] as verse}<p><button class="chapter-verse-number" onclick={() => jumpVerse(card.chapter, verse.number)} aria-label="Focus on verse {verse.number}">{verse.number}</button><span class="chapter-verse-text" data-verse={verse.number}><ScriptureRuns runs={verse.runs} highlights={verse.highlights} redLetters={app.settings.typo.redLetters} /></span></p>{/each}{#if app.isLive(translation)}<LiveNotice index={book.firstChapter + card.chapter - 1} />{/if}<button class="chapter-end" onclick={() => move(1)}>Continue to chapter {Math.min(book.chapters, card.chapter + 1)} <Icon name="chevron-down" size={16} /></button></div></div>
						{/if}
					</article>
				{:else}<div class="swipe-loading" role="status">Opening Scripture…</div>{/each}
			</div>
			{#if !hasNavigated && mode === 'verses'}<span class="first-swipe-cue"><Icon name="chevron-up" size={12} />Swipe to continue</span>{/if}

			{#if mode === 'verses'}
				<div class="verse-bar">
					<nav class="research-shortcuts" aria-label="Explore this verse">
						{#each researchActions as action}
							<button aria-label="{action.label} for this verse" title={action.label} onclick={event => deeper(action.category, event.currentTarget)} disabled={!current}><Icon name={action.icon} size={20} /></button>
						{/each}
					</nav>
					<div class="verse-tools" bind:this={verseTools}>
						<!-- Overlays return focus to the toggle: the action that opened them folds away. -->
						<div class="passage-actions" class:open={actionsOpen} id="passage-actions" role="group" aria-label="Passage interactions">
							<button class="primary-action" onclick={() => { actionsOpen = false; deeper('all', actionsToggle); }} aria-label="Study this verse" disabled={!current}><span>Study</span><Icon name="search" size={20} /></button>
							<button onclick={() => { actionsOpen = false; ask('ask', actionsToggle); }} aria-label="Ask about this passage" disabled={!current}><span>Ask</span><Icon name="quote" size={20} /></button>
							<button aria-label={isSaved ? 'Unsave passage' : 'Save passage'} aria-pressed={isSaved} onclick={toggleSave} disabled={!current}><span>{isSaved ? 'Saved' : 'Save'}</span><Icon name={isSaved ? 'bookmark-fill' : 'bookmark'} size={20} /></button>
							<button aria-label="Reflect on this verse" aria-pressed={hasReflection} onclick={() => { actionsOpen = false; openNote(actionsToggle); }} disabled={!current}><span>Reflect</span><Icon name="note" size={20} /></button>
						</div>
						<button class="tools-toggle" bind:this={actionsToggle} aria-label="Verse actions" aria-expanded={actionsOpen} aria-controls="passage-actions" onclick={() => actionsOpen = !actionsOpen} disabled={!current}><Icon name="plus" size={20} /></button>
					</div>
				</div>
			{:else}
				<button class="focus-verse" onclick={() => switchMode('verses')} disabled={!current}><Icon name="text-size" size={18} /><span>Focus a verse</span></button>
			{/if}
			<div class="verse-index" role="progressbar" aria-label={mode === 'verses' ? 'Chapter reading progress' : 'Book reading progress'} aria-valuenow={step} aria-valuemin={1} aria-valuemax={stepCount} style:--position={indexPosition}>
				{#if step !== 1}<span class="index-start" aria-hidden="true">1</span>{/if}<span class="index-current" aria-hidden="true">{step}</span>{#if step !== stepCount}<span class="index-end" aria-hidden="true">{stepCount}</span>{/if}
			</div>
		</div>
		{#if overlayOpen}<button class="research-scrim" aria-label="Return to reading" onclick={() => { app.studyPassage = null; app.selectionAction = null; app.settingsTab = null; }}></button>{/if}
		<div class="prototype-overlays">
			{#if app.studyPassage}<ScholarlyFolio immersive quoteRuns={current?.runs ?? []} quoteHighlights={current?.highlights ?? []} {reference} />{/if}
			{#if app.selectionAction}<QuickStudy immersive quoteRuns={current?.runs ?? []} quoteHighlights={current?.highlights ?? []} {reference} />{/if}
			{#if app.settingsTab}<SettingsSheet />{/if}
		</div>
		<Toasts />
	</div>

	<dialog class="swipe-picker" bind:this={picker} {@attach dragToDismiss(() => picker.close())} onclick={e => { if (e.target === picker) picker.close(); }} onclose={() => showSaved = false}>
		<div class="picker-grip" data-sheet-handle></div><header data-sheet-handle><div><span class="prototype-eyebrow">YOUR BIBLE</span><h2>{showSaved ? 'Saved passages' : 'Where shall we go?'}</h2></div><button class="sheet-close" aria-label="Close passage picker" onclick={() => picker.close()}><Icon name="close" size={20} /></button></header>
		<div class="picker-tabs" role="group" aria-label="Passage library"><button aria-pressed={!showSaved} onclick={() => showSaved = false}>Books</button><button aria-pressed={showSaved} onclick={() => showSaved = true}>Saved{saved.length ? ` · ${saved.length}` : ''}</button></div>
		{#if showSaved}
			{#if saved.length}<div class="saved-passages">{#each saved as item}{@const { book: b, chapter: c, verse: v } = item.verse}<button onclick={async () => { mode = 'verses'; picker.close(); navigate(BOOKS[b].firstChapter + c - 1, v); }}><Icon name="bookmark-fill" size={18} /><span>{BOOKS[b].name} {c}:{v}</span><Icon name="chevron-right" size={18} /></button>{/each}</div>{:else}<div class="saved-empty"><Icon name="bookmark" size={30} /><h3>Keep a verse close.</h3><p>Tap Save beside a passage.<br />Saved with your Bible notes on this device.</p></div>{/if}
		{:else}
			<label class="book-search"><Icon name="search" size={18} /><input aria-label="Find a book" placeholder="Find a book…" bind:value={bookQuery} /></label>
			<div class="picker-content"><div class="book-list">{#each filteredBooks as b}<button class:chosen={b.index === pickerBookIndex} onclick={() => { pickerBookIndex = b.index; }}>{b.name}{#if b.index === pickerBookIndex}<Icon name="check" size={14} />{/if}</button>{/each}</div><div class="chapter-picker"><span class="prototype-eyebrow">{pickerBook.name.toUpperCase()}</span><div>{#each Array.from({ length: pickerBook.chapters }, (_, i) => i + 1) as chapter}<button class:chosen={pickerBookIndex === bookIndex && chapter === current?.chapter} aria-label="Read {pickerBook.name} {chapter}" onclick={() => pickChapter(chapter)}>{chapter}</button>{/each}</div></div></div>
		{/if}
	</dialog>

	<dialog class="swipe-note" class:expanded={notesExpanded} bind:this={notes} {@attach dragToDismiss(() => notes.close())} onclose={() => { saveReflection(); noteVerse = null; }} onclick={e => { if (e.target === notes) notes.close(); }}><div class="picker-grip" data-sheet-handle={notesExpanded ? undefined : ''}></div><header data-sheet-handle={notesExpanded ? undefined : ''}><button class="sheet-close" aria-label="Back to reading" onclick={() => notes.close()}><Icon name="chevron-left" size={20} /></button><div class="selected-passage">{#if !notesExpanded}<blockquote><ScriptureRuns runs={current?.runs ?? []} redLetters={app.settings.typo.redLetters} /></blockquote>{/if}<h2>{reference}</h2></div><button class="sheet-close" aria-label={notesExpanded ? 'Collapse reflection' : 'Expand reflection'} aria-expanded={notesExpanded} onclick={() => notesExpanded = !notesExpanded}><Icon name={notesExpanded ? 'contract' : 'expand'} size={20} /></button></header><label for="reflection">What stays with you?</label><textarea id="reflection" placeholder="A thought, a question, a prayer…" bind:value={noteText} oninput={editReflection} rows="6"></textarea><div class="note-footer"><span>This device only</span><button onclick={() => { saveReflection(); notes.close(); }}>Save reflection <Icon name="check" size={16} /></button></div></dialog>
</div>
