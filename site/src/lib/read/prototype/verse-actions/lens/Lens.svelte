<!--
	Gloss's selection lens (github.com/Nutlope/gloss, components/reader/Lens.tsx), rebuilt for a verse
	on the Swipe screen. Select words in a [data-lens-text] and it offers to ask about them, to explain,
	define or simplify them, to highlight them or to keep a note on them; tap a highlight and it comes
	back for that one. Its measures, timings and curves are Gloss's; its colours are the reader's tokens.
	It stands inside the screen it is mounted in (position:absolute), so every coordinate here is that
	screen's, not the window's.
-->
<script lang="ts" module>
	import type { Span } from './paint.svelte';

	export type Kind = 'ask' | 'explain' | 'define' | 'simplify';
	/** What the lens asks its parent to answer. `question` is empty for the one-tap kinds. */
	export interface AnswerRequest { kind: Kind; quote: string; question: string; span: Span }

	type Action = Exclude<Kind, 'ask'>;
	const LABELS: Record<Action, string> = { explain: 'Explain', define: 'Define', simplify: 'Simplify' };
	const HINTS = { define: 'The word, as this author uses it', simplify: 'The same idea in plain words' };
	/** How long a transition elsewhere on the screen may still be moving the words, in ms: the reader's slowest (280) and a frame or two. */
	const SETTLE = 320;
</script>

<script lang="ts">
	import { flushSync, tick } from 'svelte';
	import { HIGHLIGHT_COLORS, type HighlightColor } from '#lib/read/core.js';
	import { Icon } from '#lib/read/ui/index.js';
	import Extra from '../Extra.svelte';
	import { GLYPHS } from './glyphs';
	import type { Paint } from './paint.svelte';
	import { linesOf, rangeOf, spanOf } from './range';

	interface Props {
		/** Where the verses are: a selection in one of its [data-lens-text] opens the lens, a tap on a [data-h] reopens it there. */
		scope: HTMLElement | undefined;
		/** The verse on screen, as "John 3:16". */
		reference: string;
		/** The verse on screen and what it shows. Both change when the reader swipes, and the lens closes. */
		text: string;
		paint: Paint;
		/** Questions offered under an empty question field: for a word or two, and for a longer passage (Gloss's STARTERS). */
		starters: { word: string[]; passage: string[] };
		/** True while the lens shows. */
		open?: boolean;
		/** True while it is docked at the foot of the screen, as it is on touch for a fresh selection. */
		docked?: boolean;
		/** The reader wants an answer. The lens closes and leaves the words washed (paint.pending) for the parent to clear. */
		onanswer: (request: AnswerRequest) => void;
		/** The reader wants the app's own study of the verse. */
		ondeeper: () => void;
		onhighlight?: (span: Span, color: HighlightColor | null) => void;
		allowHighlight?: boolean;
		onnote?: () => void;
	}

	let { scope, reference, text, paint, starters, open = $bindable(false), docked = $bindable(false), onanswer, ondeeper, onhighlight, allowHighlight = true, onnote }: Props = $props();

	/**
	 * An open lens: the words it is on and what it is doing. A `live` one follows the native
	 * selection; the rest stand on the span itself (a highlight, or words handed to openOn).
	 */
	interface Open { paint: Paint; span: Span; mode: 'actions' | 'ask' | 'note'; mark: number | null; live: boolean }

	let lens = $state.raw<Open | null>(null);
	let pos = $state.raw<{ x: number; y: number; below: boolean; arrow: number; docked: boolean } | null>(null);
	let draft = $state('');
	let menu = $state(false);
	let copied = $state(false);
	/** The actions did not fit the screen in one row, so their tail (the colours, the note, the eraser) stands under them. */
	let stacked = $state(false);
	/** The row has room for the highlighter's colours to slide out beside it. Where it has none they stay in, as they do on a phone. */
	let roomy = $state(false);
	/** The window's width when those two were last asked. */
	let room = $state(0);
	/** The colour the highlighter last used, kept for the next highlight. */
	let marker = $state<HighlightColor>(HIGHLIGHT_COLORS[0]);
	let box = $state<HTMLElement>();
	let ruler = $state<HTMLElement>();
	let input = $state<HTMLInputElement>();
	let note = $state<HTMLTextAreaElement>();

	const showing = $derived(lens !== null);
	const existing = $derived.by(() => {
		const on = lens;
		return on && on.mark !== null ? on.paint.marks.find((mark) => mark.id === on.mark) : undefined;
	});
	const quote = $derived(lens ? text.slice(lens.span.start, lens.span.end) : '');
	/** Four words or fewer get Define; a longer passage gets Simplify in the same place. */
	const short = $derived(quote.trim().split(/\s+/).length <= 4);
	const primary = $derived<Action[]>(['explain', short ? 'define' : 'simplify']);
	const other = $derived<'define' | 'simplify'>(short ? 'simplify' : 'define');
	const offered = $derived(short ? starters.word : starters.passage);

	/** True between a press on the text and its release: the selection is still being drawn. */
	let dragging = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	/** Where the lens last wanted to stand sideways, kept while only its size changes. */
	let lastX: number | null = null;
	let frame = 0;
	let settled = 0;
	/** What had the focus before the lens took it. */
	let opener: HTMLElement | null = null;

	/** The verse's own element: the [data-lens-text] of the scope that shows `text` and can be touched. */
	const textEl = () => scope?.querySelector<HTMLElement>('[aria-hidden="false"] [data-lens-text]');
	const named = (color: HighlightColor) => color[0].toUpperCase() + color.slice(1);

	/** Puts the lens on a span, in place of whatever it was on. */
	function show(span: Span, mark: number | null, live: boolean) {
		if (lens) lens.paint.pending = lens.paint.active = null;
		lens = { paint, span, mode: 'actions', mark, live };
		// Other words, other actions: whether they fit in one row is asked again.
		stacked = false;
		paint.active = mark;
		// With no selection and no highlight to show them, the words take the wash.
		if (!live && mark === null) paint.pending = span;
	}

	/** Closes the lens and takes what it painted off the text. `selection`: whether the native selection goes too. */
	function shut(selection = true) {
		if (!lens) return;
		const held = box?.contains(document.activeElement) ?? false;
		lens.paint.pending = lens.paint.active = null;
		lens = pos = null;
		draft = '';
		menu = copied = false;
		if (selection) getSelection()?.removeAllRanges();
		if (held) handBack();
		opener = null;
	}

	export function close() {
		shut();
	}

	/**
	 * Opens the lens on a span of the verse, standing on the words themselves as it does on a tapped
	 * highlight: no native selection is made, and the words are washed for as long as it is open.
	 */
	export function openOn(span: Span) {
		const [start, end] = [Math.max(0, span.start), Math.min(text.length, span.end)];
		if (end <= start) return;
		shut();
		getSelection()?.removeAllRanges();
		opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		show({ start, end }, null, false);
		// Opened from the keyboard, the lens takes the focus: it is far from the verse in tab order.
		if (document.documentElement.dataset.input === 'keyboard') void tick().then(() => box?.querySelector('button')?.focus({ preventScroll: true }));
	}

	/** A reader on the keyboard gets the focus back where it was before the lens took it. */
	function handBack() {
		if (document.documentElement.dataset.input !== 'keyboard') return;
		const target = opener;
		if (target) void tick().then(() => target.isConnected && target.focus({ preventScroll: true }));
	}

	/** Reads the selection: words of the verse open the lens on them; none closes a lens that was following it. */
	function evaluate() {
		// Not while a drag is still drawing the selection: a reading asked for before it began waits for its end.
		if (dragging || (lens && lens.mode !== 'actions')) return;
		const selection = getSelection();
		const el = textEl();
		const within = scope && selection && selection.rangeCount > 0 && scope.contains(selection.getRangeAt(0).commonAncestorContainer);
		const span = el && within ? spanOf(selection, el, text) : null;
		if (span) show(span, null, true);
		else if (lens?.live) shut(false);
	}

	function onDown(event: PointerEvent) {
		const target = event.target as Node;
		if (box?.contains(target)) return;
		dragging = scope?.contains(target) ?? false;
		if (!lens) return;
		// Pressing away from a note keeps it, the way paper would.
		if (lens.mode === 'note') keepNote();
		if (lens.mode !== 'actions' || !lens.live) shut(false);
	}

	/** A drag over the text has ended (or the system took the touch over): read what it selected. */
	function onUp() {
		if (!dragging) return;
		dragging = false;
		clearTimeout(timer);
		timer = setTimeout(evaluate, 10);
	}

	/** The selection changed without a drag: the keyboard, or a phone's selection handles. */
	function onSelection() {
		if (dragging) return;
		clearTimeout(timer);
		timer = setTimeout(evaluate, 140);
	}

	/** A tap on a highlight opens the lens on it. The tap is marked as taken (defaultPrevented), for a parent that listens for taps on the verse. */
	function onTap(event: MouseEvent) {
		const selection = getSelection();
		if (selection && !selection.isCollapsed) return;
		const hit = (event.target as Element).closest<HTMLElement>('[data-h]');
		if (!hit || hit.closest('[data-lens-text]') !== textEl()) return;
		// Where highlights overlap, the one made last is on top.
		const mark = paint.marks.find((mark) => mark.id === Number(hit.dataset.h?.split(' ').pop()));
		if (!mark) return;
		event.preventDefault();
		selection?.removeAllRanges();
		show({ start: mark.start, end: mark.end }, mark.id, false);
	}

	function onKey(event: KeyboardEvent) {
		if (!lens || event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
		const target = event.target as Element;
		// A field that is not the lens's keeps its own keys.
		const field = target.closest('input, textarea, [contenteditable]');
		if (field && !box?.contains(field)) return;
		if (event.key === 'Escape') {
			// Escape steps back: the menu closes, a field gives way to the actions, the actions close.
			event.preventDefault();
			if (menu) menu = false;
			else if (lens.mode === 'actions') shut();
			else back();
		} else if (event.key === 'Enter' && lens.mode === 'actions' && !target.closest('button, a, select, summary')) {
			// Enter on the page starts a question; on a control it is that control's own.
			event.preventDefault();
			enter('ask');
		}
	}

	/** In the note, Enter keeps it and Shift Enter breaks the line. */
	function onNoteKey(event: KeyboardEvent) {
		if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) keep(event);
	}

	/** A press in the lens must not take the selection the lens is about. Its fields keep their own caret. */
	function hold(event: MouseEvent) {
		if (!/^(INPUT|TEXTAREA)$/.test((event.target as Element).tagName)) event.preventDefault();
	}

	/** Remembers where the focus came in from. Focus from nowhere (the button it was on left with its row) changes nothing. */
	function took(event: FocusEvent) {
		const from = event.relatedTarget;
		if (from instanceof HTMLElement && !box?.contains(from)) opener = from;
	}

	/**
	 * Turns the lens into its question field or its note field and puts the caret there, inside the
	 * tap: a phone raises its keyboard only for a focus the tap itself makes.
	 */
	function enter(mode: 'ask' | 'note') {
		if (mode === 'note' && onnote) {
			shut();
			onnote();
			return;
		}
		const from = lens;
		if (!from) return;
		const written = mode === 'note' ? (existing?.note ?? '') : '';
		flushSync(() => {
			draft = written;
			menu = false;
			lens = { ...from, mode, live: false };
			// The native selection goes; the wash keeps the words in sight (a highlight shows itself).
			if (from.mark === null) from.paint.pending = from.span;
		});
		getSelection()?.removeAllRanges();
		const field = mode === 'ask' ? input : note;
		field?.focus({ preventScroll: true });
		field?.setSelectionRange(field.value.length, field.value.length);
	}

	/** Steps back from a field to the actions, on the same words, with the focus on the action that led to the field. What was typed is dropped. */
	function back() {
		const from = lens;
		if (!from) return;
		flushSync(() => {
			draft = '';
			lens = { ...from, mode: 'actions' };
		});
		box?.querySelector<HTMLElement>(`[data-leads="${from.mode}"]`)?.focus({ preventScroll: true });
	}

	/** Asks the parent for an answer about the words, and closes. They stay washed: the answer is about them. */
	function run(kind: Kind, question = '') {
		if (!lens) return;
		const { paint: on, span } = lens;
		onanswer({ kind, quote, question, span });
		shut();
		on.pending = span;
	}

	function ask(event: SubmitEvent) {
		event.preventDefault();
		const question = draft.trim();
		if (question) run('ask', question);
	}

	/** A new highlight on the lens's words, swept on. */
	function mark(color: HighlightColor, written: string) {
		if (!lens) return;
		const { paint: on, span } = lens;
		const id = Math.max(0, ...on.marks.map((made) => made.id)) + 1;
		on.marks.push({ id, ...span, color, note: written });
		on.fresh = id;
		setTimeout(() => { if (on.fresh === id) on.fresh = null; }, 700);
	}

	/** Highlights the words, or recolours their highlight, and remembers the colour. */
	function highlight(color: HighlightColor) {
		marker = color;
		if (onhighlight && lens) onhighlight(lens.span, color);
		else if (existing) existing.color = color;
		else mark(color, '');
		shut();
	}

	/** Keeps what the note field holds: on its highlight (an emptied note is removed), or as a new highlight in the remembered colour. */
	function keepNote() {
		const written = draft.trim();
		if (existing) existing.note = written;
		else if (written) mark(marker, written);
	}

	function keep(event: Event) {
		event.preventDefault();
		keepNote();
		shut();
	}

	function erase() {
		const on = lens;
		if (!on) return;
		if (onhighlight) onhighlight(on.span, null);
		else on.paint.marks = on.paint.marks.filter((made) => made.id !== on.mark);
		shut();
	}

	async function copy() {
		setTimeout(() => (menu = false), 700);
		try {
			await navigator.clipboard.writeText(`“${quote}” (${reference})`);
			copied = true;
			setTimeout(() => (copied = false), 1200);
		} catch {
			// No clipboard to write to: the row simply does not turn to "Copied".
		}
	}

	function deeper() {
		ondeeper();
		shut();
	}

	/**
	 * Gloss's place(), in the screen's own coordinates, and by the line where Gloss goes by the box
	 * (linesOf). A fresh selection on touch docks the lens at the foot, clear of the system's own
	 * selection menu; otherwise it floats by the words, with an arrow. `keepX`: only its size changed
	 * (the colours, the starters), so it stays put sideways.
	 */
	function place(keepX = false) {
		const host = box?.offsetParent;
		const el = textEl();
		if (!lens || !box || !ruler || !host || !el) return;
		const selection = getSelection();
		const lines = linesOf(lens.live && lens.mode === 'actions' && selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : rangeOf(el, lens.span));
		if (!lines.length) return;
		const bounds = host.getBoundingClientRect();
		const [left, top] = [bounds.left + host.clientLeft, bounds.top + host.clientTop];
		const [first, last] = [lines[0], lines[lines.length - 1]];
		const vw = host.clientWidth;
		// The ruler is what the foot of the screen gives up: the home indicator, or a raised keyboard.
		const vh = host.clientHeight - parseFloat(getComputedStyle(ruler).height);
		const [w, h] = [box.offsetWidth, box.offsetHeight];
		const centerX = (Math.min(...lines.map((line) => line.left)) + Math.max(...lines.map((line) => line.right))) / 2 - left;
		// Over words that run on, the arrow stands 40px into their first line.
		const anchorX = lines.length > 1 ? first.left - left + Math.min(40, (first.right - first.left) / 2) : centerX;
		const coarse = matchMedia('(pointer: coarse)').matches;
		if (coarse && lens.live && lens.mode === 'actions') {
			pos = { x: Math.max(12, (vw - w) / 2), y: vh - h - 16, below: false, arrow: 0, docked: true };
			return;
		}
		const above = first.top - top - h - 12;
		let below = coarse || above < 64;
		let y = below ? last.bottom - top + 12 : above;
		if (below && y + h > vh - 8) {
			below = false;
			y = Math.max(64, above);
		}
		const ideal = keepX && lastX !== null ? lastX : centerX - w / 2;
		const x = Math.max(12, Math.min(vw - w - 12, ideal));
		lastX = ideal;
		const arrowAt = below ? (last.left + last.right) / 2 - left : anchorX;
		pos = { x, y, below, arrow: Math.max(16, Math.min(w - 16, arrowAt - x)), docked: false };
	}

	// A lens that opens, moves to other words or changes mode is fitted and placed before it paints.
	// A row still too wide for the screen once its rules and icon buttons have given what they can
	// (its own CSS) sends its tail underneath; this then runs again, and places it.
	$effect(() => {
		void room;
		if (!lens || !box) return;
		const row = box.querySelector<HTMLElement>('.row');
		if (row && !stacked) {
			const clip = row.querySelector<HTMLElement>('.clip');
			const style = getComputedStyle(row);
			// The row as it rests, whatever a pointer over it has slid out.
			const width = row.scrollWidth - (clip?.offsetWidth ?? 0);
			roomy = clip !== null && width + clip.scrollWidth <= parseFloat(style.maxWidth) + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
			if (width - row.clientWidth > 1) {
				stacked = true;
				return;
			}
		}
		place();
	});

	$effect(() => {
		open = showing;
		docked = pos?.docked ?? false;
	});

	// Another verse on screen: the lens was on the last one.
	$effect(() => {
		void [reference, text, paint];
		return () => shut();
	});

	// The note field grows with what is written, up to a few lines.
	$effect(() => {
		void draft;
		if (!note) return;
		note.style.height = 'auto';
		note.style.height = `${Math.min(note.scrollHeight, 168)}px`;
	});

	// The document's presses, selections, taps and keys are heard for as long as the lens is mounted.
	// Each handler looks at the scope as it is then, so the scope may arrive after the lens does.
	$effect(() => {
		const heard = new AbortController();
		const { signal } = heard;
		document.addEventListener('pointerdown', onDown, { capture: true, signal });
		document.addEventListener('pointerup', onUp, { capture: true, signal });
		document.addEventListener('pointercancel', onUp, { capture: true, signal });
		document.addEventListener('selectionchange', onSelection, { signal });
		// Before anything on the page hears the tap, so that it can tell the lens took it.
		document.addEventListener('click', onTap, { capture: true, signal });
		addEventListener('keydown', onKey, { capture: true, signal });
		return () => {
			heard.abort();
			clearTimeout(timer);
		};
	});

	// While it shows, the lens follows its words: through scrolls and resizes, its own changes of
	// size, and whatever the root layout writes on <html> for the viewport (--keyboard-inset).
	$effect(() => {
		const el = box;
		if (!showing || !el) return;
		const again = () => {
			frame ||= requestAnimationFrame(() => {
				frame = 0;
				place(true);
			});
		};
		// Words can move with no scroll to say so (the verse re-centres above a raised keyboard), so
		// while a transition outside the lens may be running, the lens follows frame by frame.
		const follow = () => {
			place(true);
			frame = performance.now() < settled ? requestAnimationFrame(follow) : 0;
		};
		const moved = (event: TransitionEvent) => {
			if (el.contains(event.target as Node)) return;
			settled = performance.now() + SETTLE;
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(follow);
		};
		// A screen turned or made narrower: whether the row fits is asked again.
		const resize = () => {
			if (innerWidth === room) return again();
			room = innerWidth;
			stacked = false;
		};
		const heard = new AbortController();
		const { signal } = heard;
		const resized = new ResizeObserver(() => place(true));
		const restyled = new MutationObserver(again);
		resized.observe(el);
		restyled.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
		addEventListener('scroll', again, { capture: true, passive: true, signal });
		addEventListener('resize', resize, { signal });
		document.addEventListener('transitionrun', moved, { signal });
		return () => {
			heard.abort();
			resized.disconnect();
			restyled.disconnect();
			cancelAnimationFrame(frame);
			frame = 0;
		};
	});
</script>

{#snippet glyph(name: keyof typeof GLYPHS, size: number, stroke: number)}
	<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={stroke} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={GLYPHS[name]} /></svg>
{/snippet}

{#snippet tones(on: HighlightColor, radio: boolean)}
	{#each HIGHLIGHT_COLORS as color (color)}
		<button
			type="button"
			class="lens-dot"
			class:on={color === on}
			role={radio ? 'radio' : undefined}
			aria-checked={radio ? color === on : undefined}
			aria-label={radio ? `${named(color)} highlight` : `Highlight in ${color}`}
			style:background="var(--swatch-{color})"
			onclick={() => highlight(color)}
		></button>
	{/each}
{/snippet}

<!-- What follows the actions: the colours, the note and the eraser of a highlight, or the highlighter and a note for fresh words. -->
{#snippet tail()}
	{#if !allowHighlight}
		<button type="button" class="lens-btn icon dim" data-leads="note" aria-label="Reflect on this verse" onclick={() => enter('note')}>{@render glyph('note', 15, 2)}</button>
	{:else if existing}
		<div class="tones" role="radiogroup" aria-label="Highlight colour">{@render tones(existing.color, true)}</div>
		<button type="button" class="lens-btn icon dim" data-leads="note" aria-label={onnote ? 'Reflect on this verse' : existing.note ? 'Edit note' : 'Add a note'} onclick={() => enter('note')}>{@render glyph('note', 15, 2)}</button>
		<button type="button" class="lens-btn icon dim" aria-label="Remove highlight" onclick={erase}>{@render glyph('erase', 15, 2)}</button>
	{:else}
		<div class="marker" class:roomy>
			<button type="button" class="lens-btn icon dim" aria-label="Highlight" onclick={() => highlight(marker)}>
				<span class="pen"><Icon name="highlighter" size={15} /><span class="ink" style:background="var(--swatch-{marker})"></span></span>
			</button>
			<!-- The rings need room: the clip is padded, and opens to the padded width. -->
			<div class="clip"><div class="tones">{@render tones(marker, false)}</div></div>
		</div>
		<!-- Beside Highlight but outside its hover group, so reaching for it does not open the colours. -->
		<button type="button" class="lens-btn icon dim" data-leads="note" aria-label={onnote ? 'Reflect on this verse' : 'Add a note'} onclick={() => enter('note')}>{@render glyph('note', 15, 2)}</button>
	{/if}
{/snippet}

{#if lens}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		bind:this={box}
		class="lens"
		role={lens.mode === 'actions' ? 'toolbar' : 'dialog'}
		aria-label={lens.mode === 'ask' ? 'Ask about the selection' : lens.mode === 'note' ? 'A note on the selection' : 'Actions for the selection'}
		style:left="{pos?.x ?? -9999}px"
		style:top="{pos?.y ?? -9999}px"
		style:--origin={pos?.below ? 'top center' : 'bottom center'}
		style:--tones={HIGHLIGHT_COLORS.length}
		onmousedown={hold}
		onfocusin={took}
	>
		<div class="box">
			{#if lens.mode === 'actions' && existing?.note}
				<button type="button" class="preview" aria-label="Edit note: {existing.note}" onclick={() => enter('note')}><span>{existing.note}</span></button>
			{/if}
			{#if lens.mode === 'note'}
				<form class="lens-morph noting" onsubmit={keep}>
					<textarea
						bind:this={note}
						bind:value={draft}
						rows="1"
						enterkeyhint="done"
						placeholder={existing ? 'A note on this highlight' : 'A note, in your own words'}
						aria-label="Your note on the selected passage"
						onkeydown={onNoteKey}
					></textarea>
					<div class="foot">
						<span class="hint">↵ to keep <span>·</span> Shift ↵ new line</span>
						<button type="submit" class="send keep" aria-label="Keep note"><Icon name="check" size={15} /></button>
					</div>
				</form>
			{:else if lens.mode === 'actions'}
				<div class="row">
					<button type="button" class="lens-btn ask" data-leads="ask" onclick={() => enter('ask')}>Ask<span class="lens-caret" aria-hidden="true"></span></button>
					<span class="sep" aria-hidden="true"></span>
					{#each primary as kind (kind)}
						<button type="button" class="lens-btn act" onclick={() => run(kind)}>{@render glyph(kind, 15, 1.9)}{LABELS[kind]}</button>
					{/each}
					<button type="button" class="lens-btn icon" class:on={menu} aria-label="More actions" aria-expanded={menu} onclick={() => (menu = !menu)}><Icon name="ellipsis" size={16} /></button>
					{#if !stacked}<span class="sep" aria-hidden="true"></span>{@render tail()}{/if}
				</div>
				{#if stacked}<div class="tail">{@render tail()}</div>{/if}
			{:else}
				<form class="lens-morph asking" onsubmit={ask}>
					<div class="line">
						<input
							bind:this={input}
							bind:value={draft}
							enterkeyhint="send"
							maxlength="500"
							autocomplete="off"
							placeholder={short ? 'Ask about this word' : 'Ask about this passage'}
							aria-label="Your question about the selected passage"
						/>
						<button type="submit" class="send" disabled={!draft.trim()} aria-label="Ask"><Icon name="arrow-right" size={16} heavy class="up" /></button>
					</div>
					{#if !draft}
						<div class="starters">
							{#each offered as question, index (question)}
								<button type="button" class="lens-starter" style:animation-delay="{60 + index * 40}ms" onclick={() => run('ask', question)}>{question}</button>
							{/each}
						</div>
					{/if}
				</form>
			{/if}
			{#if pos && !pos.docked}<span class="arrow" class:below={pos.below} style:left="{pos.arrow - 5}px" aria-hidden="true"></span>{/if}

			<!-- The menu opens on the side away from the words. -->
			{#if menu && lens.mode === 'actions'}
				<div class="lens-menu" class:below={pos?.below} role="group" aria-label="More actions">
					<button type="button" class="lens-item" onclick={() => run(other)}>
						{@render glyph(other, 16, 1.9)}
						<span><span class="name">{LABELS[other]}</span><span class="what">{HINTS[other]}</span></span>
					</button>
					<button type="button" class="lens-item" class:copied style:animation-delay="30ms" onclick={copy}>
						<Icon name={copied ? 'check' : 'copy'} size={16} />
						<span><span class="name">{copied ? 'Copied' : 'Copy quote'}</span><span class="what">With its reference</span></span>
					</button>
					<span class="rule" aria-hidden="true"></span>
					<button type="button" class="lens-item" style:animation-delay="60ms" onclick={deeper}>
						<Extra name="deeper" size={16} />
						<span><span class="name">Go deeper</span><span class="what">The prepared study of {reference}</span></span>
					</button>
				</div>
			{/if}
			<span class="ruler" bind:this={ruler} aria-hidden="true"></span>
		</div>
	</div>
{/if}

<style>
	.lens {
		--lens-bg:var(--ink);
		--lens-fg:var(--paper);
		/* Gloss's mute and hover tones stand a little over half way, and a ninth of the way, from the lens's ground to its ink. */
		--lens-mute:color-mix(in oklab, var(--lens-fg) 55%, var(--lens-bg));
		--lens-hover:color-mix(in oklab, var(--lens-fg) 11%, var(--lens-bg));
		/* Gloss's pen is the reader's accent. The lens is the page inverted, where the accent alone can
		   all but vanish (a pale accent on a pale lens, in the dark theme), so it is pulled half way to the lens's ink. */
		--pen:color-mix(in oklab, var(--accent), var(--lens-fg));
		--ease-out:cubic-bezier(.22, 1, .36, 1);
		--ease-spring:cubic-bezier(.34, 1.36, .64, 1);
		--ease-tw:cubic-bezier(.4, 0, .2, 1);
		/* Reduce Motion and keyboard input take the travel out of every move here and leave the fades. */
		--travel:var(--motion-travel, 1);
		/* The screen's width: the frame's where the lens is in one (a container), else the window's. */
		--screen:100cqw;
		position:absolute; z-index:50; width:max-content; font:15px/1.5 var(--font-ui); -webkit-user-select:none; user-select:none;
		transform-origin:var(--origin, bottom center); animation:lens-in .24s var(--ease-spring);
	}
	.box { position:relative; border-radius:14px; padding:4px; background:var(--lens-bg); color:var(--lens-fg); box-shadow:var(--shadow-popover); }
	.ruler { position:absolute; left:0; top:0; width:0; height:max(env(safe-area-inset-bottom, 0px), var(--keyboard-inset, 0px)); visibility:hidden; pointer-events:none; }
	.arrow { position:absolute; bottom:-4px; width:10px; height:10px; background:var(--lens-bg); transform:rotate(45deg); }
	.arrow.below { top:-4px; bottom:auto; }

	/* The actions. The row is 32px of buttons; its padding (taken back by the margin) is room for their touch targets.
	   The lens keeps 12px from each side of the screen, its own 4px of padding counted (Gloss's does not count it). On a
	   screen a little too narrow for the row, its rules give up their margins first, then its icon buttons some width. */
	.lens .row { box-sizing:content-box; display:flex; align-items:center; gap:2px; max-width:calc(var(--screen) - 32px); margin:-6px -1px; padding:6px 1px; overflow-x:auto; scrollbar-width:none; }
	.lens .row :is(.icon, .marker) { flex:0 1 auto; min-width:24px; }
	.row::-webkit-scrollbar { display:none; }
	.lens .lens-btn { position:relative; display:inline-flex; flex:none; align-items:center; height:32px; border-radius:10px; font-size:13px; line-height:1; white-space:nowrap; transition:background-color .15s, color .15s, transform .15s var(--ease-out); }
	.lens .lens-btn::before { content:''; position:absolute; inset:-6px -1px; }
	.lens .lens-btn:active { transform:scale(calc(1 - .05 * var(--travel))); }
	.lens .ask { gap:8px; padding:0 10px 0 12px; font-weight:500; }
	.lens .act { gap:6px; padding:0 12px 0 10px; }
	.lens .act :global(svg) { color:var(--lens-mute); transition:color .15s var(--ease-tw); }
	.lens .icon { width:32px; justify-content:center; }
	.lens .icon.on { background:var(--lens-hover); }
	.lens .dim { color:color-mix(in oklab, var(--lens-fg) 85%, transparent); }
	/* A 1px rule with 3px each side of it: the room is the rule's own, so that it can give way. */
	.sep { --rule:color-mix(in oklab, var(--lens-mute) 30%, transparent); flex:0 1000 auto; width:7px; min-width:1px; height:16px; background:linear-gradient(var(--rule), var(--rule)) center / 1px 100% no-repeat; }
	.lens-caret { width:1.5px; height:14px; border-radius:2px; background:var(--pen); animation:caret-pulse 1.05s ease-in-out infinite; }
	.marker { display:flex; align-items:center; }
	.pen { position:relative; }
	.ink { position:absolute; right:-3px; bottom:-3px; width:7px; height:7px; border-radius:99px; box-shadow:0 0 0 2px var(--lens-bg); }
	/* A dot is 14px and the next is 8px on: 22px each, less the 2px the last one's padding gives up to the clip, as Gloss's 94px for four. */
	.clip { width:0; height:32px; overflow:hidden; transition:width calc(.3s * var(--travel)) var(--ease-out); }
	/* The colours slide out where the row has room for them. Where it has none they stay in, out of the keyboard's reach too. */
	.marker:not(.roomy) .clip { visibility:hidden; }
	.marker.roomy:focus-within .clip { width:calc(var(--tones) * 22px + 6px); }
	.tones { display:flex; align-items:center; gap:8px; padding:0 8px; }
	.clip .tones { width:calc(var(--tones) * 22px + 6px); height:100%; }
	.lens .lens-dot { position:relative; flex:none; width:14px; height:14px; border-radius:99px; box-shadow:inset 0 0 0 1px rgb(0 0 0 / .12); transition:transform .18s var(--ease-spring), box-shadow .15s; }
	.lens .lens-dot::before { content:''; position:absolute; inset:-15px -4px; }
	.lens .lens-dot.on { box-shadow:0 0 0 2px var(--lens-bg), 0 0 0 3.5px var(--lens-fg); }

	/* A row too wide for the screen is not left to scroll: its tail stands under it, across a hairline,
	   with the colours out (there is no hover on a phone to bring them) and a finger's room between them. */
	.tail { position:relative; display:flex; align-items:center; gap:2px; margin-top:13px; }
	.tail::before { content:''; position:absolute; inset:-7px 0 auto; height:1px; background:color-mix(in oklab, var(--lens-mute) 15%, transparent); }
	.tail .tones { gap:18px; padding:0 10px; }
	.lens .tail .lens-dot::before { inset:-15px -9px; }
	.lens .tail .marker .clip, .lens .tail .marker .clip .tones { width:auto; }
	.lens .tail .marker .clip { overflow:visible; visibility:visible; }
	.lens .tail [data-leads='note'] { margin-left:auto; }

	/* A note already on the highlight, above its actions. */
	/* 6px over the actions, where Gloss leaves 4px: their touch targets reach that far up. */
	.lens .preview { position:relative; z-index:1; display:block; width:100%; max-width:min(420px, calc(var(--screen) - 32px)); margin-bottom:6px; border-radius:10px; padding:6px 12px 8px; text-align:left; font:14.5px/1.45 var(--font-reading); color:color-mix(in oklab, var(--lens-fg) 90%, transparent); transition:background-color .15s var(--ease-tw); }
	.lens .preview::before { content:''; position:absolute; inset:-9px 0 0; }
	.preview span { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:3; line-clamp:3; overflow:hidden; white-space:pre-line; }

	/* The question and the note. */
	.lens-morph { animation:lens-morph .24s var(--ease-out); }
	.asking { width:min(500px, calc(var(--screen) - 32px)); }
	.noting { width:min(420px, calc(var(--screen) - 32px)); }
	.line { display:flex; align-items:center; gap:6px; padding-left:12px; }
	.lens :is(input, textarea) { margin:0; border:0; border-radius:0; background:transparent; color:var(--lens-fg); -webkit-user-select:text; user-select:text; }
	.lens :is(input, textarea)::placeholder { color:var(--lens-mute); opacity:1; }
	.lens input { flex:1; min-width:0; height:32px; padding:0; font-size:14px; }
	.lens textarea { display:block; width:100%; min-height:32px; max-height:168px; padding:7px 12px 0; resize:none; font:15px/1.45 var(--font-reading); }
	/* An iPhone zooms the page for a field set under 16px, whatever it calls its pointer. */
	@supports (-webkit-touch-callout:none) { .lens input, .lens textarea { font-size:16px; } }
	.lens .send { position:relative; display:grid; flex:none; place-items:center; width:32px; height:32px; border-radius:10px; background:var(--pen); color:var(--lens-bg); transition:opacity .15s var(--ease-tw), transform .15s var(--ease-tw); }
	.lens .send::before { content:''; position:absolute; inset:-6px; }
	.lens .send:disabled { opacity:.3; }
	.lens .send:active:not(:disabled) { transform:scale(calc(1 - .1 * var(--travel))); }
	.lens .send :global(.up) { rotate:-90deg; }
	.lens .keep { width:28px; height:28px; border-radius:9px; }
	.lens .keep::before { inset:-4px -8px -12px; }
	.foot { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:4px 2px 2px 12px; }
	.hint { font-size:11.5px; color:var(--lens-mute); }
	.hint span { opacity:.6; }
	.starters { display:flex; flex-wrap:wrap; gap:4px; margin-top:4px; border-top:1px solid color-mix(in oklab, var(--lens-mute) 15%, transparent); padding:6px 4px 2px; }
	.lens .lens-starter { position:relative; height:28px; padding:0 10px; border-radius:99px; font-size:12.5px; color:var(--lens-mute); transition:background-color .15s, color .15s; animation:rise .35s var(--ease-out) both; }
	.lens .lens-starter::before { content:''; position:absolute; inset:-2px; }

	/* More. */
	.lens-menu { position:absolute; right:0; bottom:calc(100% + 8px); width:264px; border-radius:14px; padding:4px; background:var(--lens-bg); color:var(--lens-fg); box-shadow:var(--shadow-popover); transform-origin:top right; animation:menu-in .2s var(--ease-out); }
	.lens-menu.below { top:calc(100% + 8px); bottom:auto; }
	.lens .lens-item { display:flex; align-items:flex-start; gap:12px; width:100%; border-radius:10px; padding:8px 10px; text-align:left; transition:background-color .15s var(--ease-tw); animation:fade .25s var(--ease-out) both; }
	.lens .lens-item :global(svg) { flex:none; margin-top:1px; color:var(--lens-mute); transition:color .15s var(--ease-tw); }
	.lens .lens-item.copied :global(svg) { color:var(--pen); }
	.lens-item > span { min-width:0; }
	.name { display:block; font-size:13px; font-weight:500; line-height:1.25; }
	.what { display:block; margin-top:2px; font-size:12px; line-height:1.375; color:var(--lens-mute); }
	.rule { display:block; height:1px; margin:4px 10px; background:color-mix(in oklab, var(--lens-mute) 15%, transparent); }

	/* Under the lens's own: the reader fades a pressed button and the Swipe screen shrinks it and draws its own focus ring. */
	.lens .box button:active:not(:disabled) { opacity:1; scale:none; }
	.lens .box :is(.lens-btn, .lens-dot, .lens-starter, .lens-item, .send, .preview):focus-visible { outline:2px solid var(--pen); outline-offset:2px; }
	.lens .box .lens-btn:focus-visible { outline-offset:-2px; }
	.lens .box form :is(input, textarea):focus-visible { outline:none; }

	@media (hover:hover) and (pointer:fine) {
		.lens :is(.lens-btn, .preview, .lens-item, .lens-starter):hover { background:var(--lens-hover); }
		.lens .act:hover :global(svg), .lens :is(.dim, .lens-starter):hover { color:var(--lens-fg); }
		.lens .lens-item:hover :global(svg) { color:var(--pen); }
		.lens .lens-dot:hover { transform:scale(calc(1 + .18 * var(--travel))); }
		.marker.roomy:hover .clip { width:calc(var(--tones) * 22px + 6px); }
	}

	@keyframes lens-in { from { opacity:0; transform:scale(calc(1 - .06 * var(--travel))) translateY(calc(4px * var(--travel))); } }
	@keyframes lens-morph { from { opacity:0; transform:scaleX(calc(1 - .04 * var(--travel))); } }
	@keyframes menu-in { from { opacity:0; transform:translateY(calc(-4px * var(--travel))) scale(calc(1 - .02 * var(--travel))); } }
	@keyframes rise { from { opacity:0; transform:translateY(calc(10px * var(--travel))); } }
	@keyframes fade { from { opacity:0; } }
	@keyframes caret-pulse { 50% { opacity:.2; } }
	@media (prefers-reduced-motion:reduce) { .lens-caret { animation:none; } }
	:global(html[data-reduce-motion]) .lens-caret { animation:none; }
</style>
