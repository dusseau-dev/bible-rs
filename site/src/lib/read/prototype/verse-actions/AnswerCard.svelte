<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { Icon } from '#lib/read/ui/index.js';
	import Extra from './Extra.svelte';
	import { reducedMotion } from '../../../motion.svelte';
	import type { AnswerRequest } from './lens/Lens.svelte';
	import { STUDY_GROUPS, type DiscoveryStatus, type StudyGroup, type StudyPassage, type StudyRequest, type StudyResult, type StudySource } from '../../study';
	import { requestStudy } from '../../study-stream';

	type Asked = Pick<AnswerRequest, 'kind' | 'quote' | 'question'>;

	interface Props {
		asked: Asked;
		reference: string;
		passage: StudyPassage;
		shareSelection: boolean;
		ondelete: () => void;
	}

	let { asked, reference, passage, shareSelection, ondelete }: Props = $props();

	const LABEL: Record<Asked['kind'], string> = { ask: 'Ask', explain: 'Explain', define: 'Define', simplify: 'Simplify' };
	const PROMPT = {
		define: 'Define the selected words as this author uses them in context.',
		explain: 'Explain the selected words in the context of this passage.',
		simplify: 'Explain the selected words in plain language.'
	};
	const firstQuestion = () => asked.kind === 'ask' ? asked.question : PROMPT[asked.kind];

	interface Turn {
		question: string;
		shown: string;
		previous?: string;
		research?: boolean;
		state: 'writing' | 'done' | 'stopped' | 'error';
		error?: string;
		sources: StudySource[];
		result?: StudyResult;
		pending?: StudyGroup[];
	}

	let turns = $state<Turn[]>([]);
	let followUp = $state('');
	let copied = $state(false);
	let writing: AbortController | undefined;
	/** The card's last element, and whether it is on screen: while it is, the sheet follows the writing. */
	let end: HTMLElement;
	let atEnd = true;
	let card: HTMLElement;
	let adjustingScroll = false;

	const last = $derived(turns.at(-1));
	const busy = $derived(last?.state === 'writing');
	const follows = $derived(turns.slice(1).filter((turn) => !turn.research).length);

	async function write(turn: Turn) {
		const run = (writing = new AbortController());
		turn.shown = '';
		turn.error = undefined;
		turn.sources = [];
		turn.result = undefined;
		turn.pending = turn.research ? [...STUDY_GROUPS] : undefined;
		turn.state = 'writing';
		const show = (value: string) => {
			turn.shown = value;
			void follow();
		};
		try {
			const request: StudyRequest = {
				passage, mode: 'ask', style: asked.kind === 'simplify' ? 'simple' : 'standard',
				question: turn.question, focus: shareSelection ? asked.quote.slice(0, 800) : undefined, previous: turn.previous, research: turn.research === true
			};
			if (turn.research) {
				await requestStudy(request, run.signal, event => {
					if (run.signal.aborted || writing !== run || event.type === 'error') return;
					preserveScroll();
					turn.result = event.result;
					turn.pending = event.type === 'progress' ? event.pending : [];
					if (!turn.shown && event.result.answer) {
						turn.shown = event.result.answer.text;
						const ids = new Set(event.result.answer.sourceIds);
						turn.sources = event.result.sources.filter(source => ids.has(source.id));
					}
				});
				if (writing !== run) return;
				turn.state = run.signal.aborted ? 'stopped' : 'done';
				return;
			}
			const response = await fetch('/api/study', {
				method: 'POST', headers: { 'content-type': 'application/json' }, cache: 'no-store',
				body: JSON.stringify(request), signal: run.signal
			});
			const result = await response.json() as StudyResult & { error?: string };
			if (!response.ok) throw new Error(result.error || 'The answer could not load.');
			run.signal.throwIfAborted();
			const fallback = result.guide.filter((step) => step.answer);
			const answer = result.answer?.text ?? (asked.kind !== 'ask' && turns.length === 1
				? fallback.map((step) => step.answer).join('\n\n') : '');
			if (!answer) throw new Error(result.message || 'The sources do not support an answer yet.');
			const ids = new Set(result.answer?.sourceIds ?? fallback.flatMap((step) => step.sourceIds));
			turn.sources = result.sources.filter((source) => ids.has(source.id));
			turn.result = result;
			// Reveal complete, source-checked sentences. The study service returns structured JSON.
			const sentences = [...new Intl.Segmenter('en', { granularity: 'sentence' }).segment(answer)];
			for (const { index, segment } of sentences) {
				run.signal.throwIfAborted();
				show(answer.slice(0, index + segment.length));
				if (index + segment.length < answer.length && !reducedMotion.current && !document.documentElement.hasAttribute('data-reduce-motion'))
					await new Promise((resolve) => setTimeout(resolve, 105));
			}
			turn.state = run.signal.aborted ? 'stopped' : 'done';
		} catch (error) {
			if (writing !== run) return;
			turn.state = run.signal.aborted ? 'stopped' : 'error';
			if (!run.signal.aborted) turn.error = error instanceof Error ? error.message : 'The answer could not load.';
		}
		if (!turn.research) void follow();
	}

	function stopOrRetry() {
		if (!last) return;
		if (busy) {
			writing?.abort();
			last.state = 'stopped';
		} else {
			void write(last);
		}
	}

	/** Keep the first visible piece of content still while a streamed update changes the sheet's height. */
	function preserveScroll() {
		const scroll = card.closest<HTMLElement>('[data-answer-scroll]');
		if (!scroll || adjustingScroll) return;
		const viewport = scroll.getBoundingClientRect();
		const anchor = Array.from(card.querySelectorAll('p, summary, li')).find(element => {
			const rect = element.getBoundingClientRect();
			return rect.height > 0 && rect.bottom > viewport.top && rect.top < viewport.bottom;
		});
		if (!anchor) return;
		const top = anchor.getBoundingClientRect().top;
		adjustingScroll = true;
		void tick().then(() => {
			adjustingScroll = false;
			if (anchor.isConnected) scroll.scrollTop += anchor.getBoundingClientRect().top - top;
		});
	}

	function ask(question: string, options: { previous?: string; research?: boolean } = {}) {
		turns.push({ question, shown: '', state: 'writing', sources: [], previous: options.previous, research: options.research });
		void write(turns[turns.length - 1]);
	}

	async function follow() {
		if (!atEnd) return;
		await tick();
		end?.scrollIntoView({ block: 'nearest' });
	}

	function followOn(event: SubmitEvent) {
		event.preventDefault();
		const question = followUp.trim();
		if (!question || busy) return;
		const before = turns.findLast(turn => turn.shown && (turn.state === 'done' || turn.research));
		const previous = before ? `${firstQuestion()}\n${before.question}\n${before.shown}`.slice(0, 1400) : undefined;
		followUp = '';
		atEnd = true;
		ask(question, { previous });
	}

	async function research() {
		const turn = last;
		if (!turn || busy || turn.research) return;
		ask(turn.question, { previous: turn.previous, research: true });
		await tick();
		Array.from(card.querySelectorAll<HTMLElement>('.research-heading')).at(-1)?.focus();
	}

	/** The thread as plain text: the words it is about, then each question and answer (Gloss's copy). */
	async function copy() {
		const lines = asked.quote ? [`“${asked.quote}”`] : [];
		turns.forEach((turn, index) => {
			const question = index ? turn.question : asked.question;
			if (question) lines.push(turn.research ? `Research: ${question}` : `Q: ${question}`);
			if (turn.shown) lines.push(turn.shown);
		});
		try {
			await navigator.clipboard.writeText(lines.join('\n\n'));
		} catch {
			return; // The clipboard is closed to this page, so there is nothing to confirm.
		}
		copied = true;
		setTimeout(() => (copied = false), 1400);
	}

	interface Token {
		kind: 'text' | 'strong' | 'em' | 'cite';
		text: string;
	}

	/** **bold**, *italic* and a [reference]. A token still open as the text arrives stays as written until it closes. */
	const TOKEN = /(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|(\[[^\]]{1,40}\])/g;

	function tokens(text: string): Token[] {
		const out: Token[] = [];
		let at = 0;
		for (const match of text.matchAll(TOKEN)) {
			if (match.index > at) out.push({ kind: 'text', text: text.slice(at, match.index) });
			const [whole, strong, em] = match;
			out.push(strong ? { kind: 'strong', text: whole.slice(2, -2) } : em ? { kind: 'em', text: whole.slice(1, -1) } : { kind: 'cite', text: whole.slice(1, -1) });
			at = match.index + whole.length;
		}
		if (at < text.length) out.push({ kind: 'text', text: text.slice(at) });
		return out;
	}

	/** A paragraph as its ==key answer== and the rest. An unclosed mark runs to the end while it streams in. */
	function runs(text: string): { key: boolean; tokens: Token[] }[] {
		const out: { key: boolean; tokens: Token[] }[] = [];
		let at = 0;
		for (const match of text.matchAll(/==([^=]*?)(?:==|$)/g)) {
			if (match.index > at) out.push({ key: false, tokens: tokens(text.slice(at, match.index)) });
			if (match[1].trim()) out.push({ key: true, tokens: tokens(match[1]) });
			at = match.index + match[0].length;
		}
		if (at < text.length) out.push({ key: false, tokens: tokens(text.slice(at)) });
		return out;
	}

	onMount(() => {
		ask(firstQuestion());
		const watch = new IntersectionObserver(([entry]) => (atEnd = entry.isIntersecting));
		watch.observe(end);
		return () => {
			watch.disconnect();
			// A sheet closed mid-answer: the writing stops, and there is no card left to follow.
			atEnd = false;
			writing?.abort();
		};
	});

	function groupStatus(turn: Turn, group: StudyGroup, status: DiscoveryStatus | undefined, count: number) {
		if (turn.pending?.includes(group)) {
			if (turn.state === 'stopped') return 'Stopped';
			if (turn.state === 'writing') return 'Searching…';
			return 'Search could not finish';
		}
		if (status === 'partial') return 'Some sources could not be checked';
		if (status && status !== 'complete') return 'Search could not finish';
		return count ? '' : 'No relevant results';
	}

	function researchStatus(turn: Turn) {
		if (turn.state === 'stopped') return 'Research stopped';
		if (turn.state === 'done') return !turn.shown && turn.result?.discovery
			&& !Object.values(turn.result.discovery).some(status => status === 'complete' || status === 'partial')
			? 'Research could not finish' : 'Research complete';
		if (turn.state === 'error') return 'Research could not finish';
		const remaining = turn.pending?.length ?? 0;
		if (remaining === STUDY_GROUPS.length) return 'Research started';
		if (remaining === 1) return '1 research category still searching';
		return remaining > 1 ? `${remaining} research categories still searching` : 'Checking the research answer';
	}
</script>

{#snippet inline(list: Token[])}
	{#each list as token}{#if token.kind === 'strong'}<strong>{token.text}</strong>{:else if token.kind === 'em'}<em>{token.text}</em>{:else if token.kind === 'cite'}<span class="cite">{token.text}</span>{:else}{token.text}{/if}{/each}
{/snippet}

{#snippet sourcesFor(label: string, links: { title: string; url: string | null; lens?: string }[], status: string)}
	<details>
		<summary>{label}{#if status}<span class="group-status">{status}</span>{/if}</summary>
		{#if links.length}
			<ul>{#each links.slice(0, 5) as link}<li>{#if link.url}<a href={link.url} target="_blank" rel="noopener noreferrer">{link.title}</a>{:else}{link.title}{/if}{#if link.lens}<span class="group-status">{link.lens}</span>{/if}</li>{/each}</ul>
		{/if}
	</details>
{/snippet}

<article class="card" aria-label="{LABEL[asked.kind]} note on {reference}" bind:this={card}>
	<header>
		<span class="label">{LABEL[asked.kind]}</span>
		<span class="cite">{reference}</span>
		{#if follows > 0}<span class="count">{follows} follow-up{follows > 1 ? 's' : ''}</span>{/if}
	</header>
	{#if asked.quote}<p class="quote">{asked.quote}</p>{/if}
	{#if asked.question}<p class="question">{asked.question}</p>{/if}
	{#each turns as turn, index (index)}
		{#if turn.research}
			<h2 class="follow research-heading" tabindex="-1"><Extra name="deeper" size={14} heavy />Research for your question</h2>
			<p class="question research-question">{turn.question}</p>
		{:else if index > 0}
			<p class="follow"><Extra name="follow" size={14} heavy />{turn.question}</p>
		{/if}
		<div class="body">
			{#if turn.shown}
				{@const shown = turn.shown.replace(/^([\s\S]*?[.!?](?=\s|$)|[\s\S]+$)/, '==$1==')}
				{@const blocks = shown.split(/\n{2,}/)}
				{#each blocks as block, at (at)}
					<p>{#each runs(block) as run}{#if run.key}<mark>{@render inline(run.tokens)}</mark>{:else}{@render inline(run.tokens)}{/if}{/each}{#if !turn.research && turn.state === 'writing' && at === blocks.length - 1}<span class="caret" aria-hidden="true"></span>{/if}</p>
				{/each}
			{:else if !turn.research && turn.state === 'writing'}
				<div class="writing" aria-hidden="true"><span></span><span></span><span></span></div>
			{:else if !turn.research && turn.state === 'stopped'}
				<p class="nothing">Stopped before the first words.</p>
			{/if}
			{#if turn.error}<p class="nothing" role="alert">{turn.error}</p>{/if}
			{#if turn.research || turn.state === 'done'}
				{#if turn.sources.length}
					<div class="sources" aria-label="Answer sources">
						{#each turn.sources as source}
							{#if source.url}<a href={source.url} target="_blank" rel="noopener noreferrer">{source.title} <Icon name="external" size={12} /></a>{:else}<span>{source.title}</span>{/if}
						{/each}
					</div>
				{/if}
				{#if turn.research}
					{@const result = turn.result}
					{@const history = result?.sources.filter(source => source.kind === 'historical_record' && source.lens) ?? []}
					{@const academia = [...(result?.sources.filter(source => source.kind === 'academic' || (source.kind === 'commentary' && source.id.startsWith('research:'))) ?? []), ...(result?.papers ?? [])]}
					{@const testimonies = result?.testimonials ?? []}
					{@const videos = result?.videos ?? []}
					{#if result?.message}<p class="nothing">{result.message}</p>{/if}
					<div class="research-results">
						{@render sourcesFor('History', history, groupStatus(turn, 'discoveries', result?.discovery?.history, history.length))}
						{@render sourcesFor('Academia', academia, groupStatus(turn, 'papers', result?.discovery?.papers, academia.length))}
						{@render sourcesFor('Testimonies', testimonies, groupStatus(turn, 'testimonials', result?.discovery?.testimonials, testimonies.length))}
						{@render sourcesFor('Shorts', videos, groupStatus(turn, 'videos', result?.discovery?.videos, videos.length))}
					</div>
				{/if}
			{/if}
		</div>
	{/each}
	<footer>
		<span class="receipt">Based on the World English Bible</span>
		<button type="button" aria-label={busy ? 'Stop' : 'Try again'} title={busy ? 'Stop' : 'Try again'} onclick={stopOrRetry}>
			{#if busy}<span class="stop"></span>{:else}<Icon name="retry" size={14} heavy />{/if}
		</button>
		{#if !busy}
			<button type="button" class:copied aria-label={copied ? 'Copied' : 'Copy'} title="Copy" onclick={copy}><Icon name={copied ? 'check' : 'copy'} size={14} heavy /></button>
			<button type="button" aria-label="Delete" title="Delete" onclick={ondelete}><Icon name="trash" size={14} heavy /></button>
		{/if}
	</footer>
	{#if last && !last.research && (last.state === 'done' || last.state === 'error')}
		<button type="button" class="research-action" onclick={research}><Extra name="deeper" size={16} />Research this question</button>
	{/if}
	<form class="follow-up" bind:this={end} onsubmit={followOn}>
		<input
			bind:value={followUp}
			placeholder="Ask a follow-up"
			aria-label="Ask a follow-up"
			enterkeyhint="send"
			maxlength="500"
			autocomplete="off"
			onkeydown={(event) => {
				if (event.key !== 'Escape') return;
				// Escape leaves the field first; the sheet stays.
				event.stopPropagation();
				event.currentTarget.blur();
			}}
		/>
		<button type="submit" class="send" aria-label="Send follow-up" disabled={busy || !followUp.trim()}><Icon name="arrow-right" size={14} heavy /></button>
	</form>
	<p class="sr-only" role="status">{last?.research ? researchStatus(last)
		: busy ? 'Writing the answer' : last?.state === 'stopped' ? 'Stopped' : last?.state === 'done' ? 'Answer ready' : ''}</p>
</article>

<style>
	/* Gloss's active card: the pen's rule down the left, a raised ground, a soft drop under it. */
	.card { position:relative; padding:10px 14px 12px 15px; border-left:1.5px solid var(--accent); border-radius:0 10px 10px 0; background:var(--surface); box-shadow:var(--g-shadow-card); font-family:var(--font-ui); }
	.card header { display:flex; align-items:center; gap:8px; height:20px; margin-bottom:8px; font-size:12px; line-height:1; }
	.label { color:var(--accent); font-weight:600; }
	.count { color:var(--ink-2); }
	/* A reference, quiet as a footnote. */
	.cite { display:inline-flex; align-items:center; height:1.4em; margin:0 .04em; padding:0 .38em; border-radius:5px; background:color-mix(in oklab,var(--ink) 5%,transparent); color:var(--ink-2); font-size:.72em; font-weight:500; font-variant-numeric:tabular-nums; line-height:1; vertical-align:.1em; white-space:nowrap; }
	.card header .cite { font-size:11px; }
	.quote { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; line-clamp:2; overflow:hidden; margin-bottom:10px; padding-left:10px; border-left:2px solid var(--g-rubric-line); color:var(--ink-2); font:400 15px/1.375 var(--font-reading); }
	.question { margin-bottom:6px; color:var(--ink); font-size:14px; font-weight:500; line-height:1.375; }

	.body { color:var(--ink); font-size:14.5px; line-height:1.58; overflow-wrap:break-word; }
	.body p + p { margin-top:.6em; }
	/* With a key answer, the rest steps back. */
	.body:has(mark) { color:var(--g-ink-2); }
	.body strong { font-weight:600; }
	.body em { font-style:italic; }
	.body mark { margin:0 -.06em; padding:.05em .16em; border-radius:.22em; background:var(--g-answer-highlight); color:var(--ink); font-weight:500; -webkit-box-decoration-break:clone; box-decoration-break:clone; }
	.body mark .cite { background:transparent; }
	.nothing { color:var(--accent); font-size:13.5px; }
	.caret { display:inline-block; width:2px; height:1.05em; margin-left:3px; vertical-align:-.17em; border-radius:2px; background:var(--accent); animation:caret-pulse 1.05s ease-in-out infinite; }
	@keyframes caret-pulse { 50% { opacity:.2; } }
	/* Before the first words: three lines of the pen's wash, shimmering. */
	.writing { display:grid; gap:.55em; padding:.3em 0 .2em; }
	.writing span { display:block; height:.6em; border-radius:5px; background:linear-gradient(90deg,var(--g-rubric-wash) 0%,var(--g-rubric-wash-strong) 45%,var(--g-rubric-wash) 90%) 0 0 / 220% 100%; animation:shimmer 1.5s linear infinite; }
	.writing span:nth-child(1) { width:94%; }
	.writing span:nth-child(2) { width:82%; animation-delay:.12s; }
	.writing span:nth-child(3) { width:58%; animation-delay:.24s; }
	@keyframes shimmer { to { background-position:-200% 0; } }

	/* A follow-up: the reader's words under a rule, behind the turn of the thread. */
	.follow { display:flex; gap:6px; margin-top:14px; padding-top:12px; border-top:1px solid var(--separator); color:var(--ink); font-size:13.5px; font-weight:500; line-height:1.375; }
	.follow :global(svg) { margin-top:2px; color:var(--ink-3); }
	.follow + .body { margin-top:6px; }

	.card footer { display:flex; align-items:center; gap:2px; margin-top:12px; }
	.receipt { flex:1; min-width:0; overflow:hidden; color:var(--ink-2); font-size:11.5px; font-variant-numeric:tabular-nums; text-overflow:ellipsis; white-space:nowrap; }
	.card footer button { position:relative; flex:none; display:grid; place-items:center; width:28px; height:28px; border-radius:6px; color:var(--ink-2); }
	/* 28px to look at, 44px to hit; side by side, each takes half the gap. A pixel higher than centred, so it ends where the follow-up's send begins. */
	.card footer button::after { content:''; position:absolute; inset:-9px -1px -7px; }
	.card footer .copied { color:var(--success); }
	.stop { width:10px; height:10px; border-radius:2px; background:currentColor; }

	.follow-up { display:flex; align-items:center; gap:6px; margin-top:10px; padding:0 10px; border:1px solid var(--separator); border-radius:10px; background:var(--field); transition:border-color 150ms ease; }
	.follow-up:focus-within { border-color:var(--g-rule-strong); }
	.card .follow-up input { flex:1; min-width:0; height:36px; padding:0; border:0; background:none; color:var(--ink); font:400 13.5px/36px var(--font-ui); }
	.card form.follow-up input:focus-visible { outline:none; }
	.card .follow-up input::placeholder { color:var(--ink-2); opacity:1; }
	/* An iPhone zooms the page for a field set under 16px. */
	@supports (-webkit-touch-callout:none) { .card .follow-up input { font-size:16px; } }
	.card .follow-up .send { position:relative; flex:none; display:grid; place-items:center; width:24px; height:24px; border-radius:6px; background:var(--ink); color:var(--paper); transition:scale var(--motion-fast) var(--motion-easing),opacity 150ms ease; }
	.card .follow-up .send:disabled { opacity:.2; }
	.send::after { content:''; position:absolute; inset:-10px; }
	/* The icon set has no up arrow. */
	.send :global(svg) { rotate:-90deg; }

	.sources { display:flex; flex-wrap:wrap; gap:6px 12px; margin-top:6px; color:var(--ink-2); font-size:12px; }
	.sources a, .research-results a { color:var(--accent); text-decoration:underline; text-underline-offset:2px; }
	.card .research-action { display:flex; align-items:center; gap:8px; min-height:44px; color:var(--accent); font-weight:600; font-size:13px; }
	.research-results { margin-top:10px; }
	.research-question { margin-top:6px; }
	.research-results details { border-top:1px solid var(--separator); }
	.research-results summary { display:list-item; align-content:center; min-height:44px; cursor:pointer; font-size:13px; font-weight:600; }
	.research-results ul { padding-bottom:10px; }
	.group-status { display:inline-block; margin-inline-start:8px; color:var(--ink-2); font-size:12px; font-weight:400; }
	.card footer button::after { inset:-8px -8px; }
	.card footer button + button { margin-left:16px; }

	.sr-only { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }

	@media (hover:hover) and (pointer:fine) { .card footer button:hover { background:var(--fill); color:var(--ink); } }
	@media (prefers-reduced-motion:reduce) { .caret, .writing span { animation:none; } }
	:global(html[data-reduce-motion]) .caret, :global(html[data-reduce-motion]) .writing span { animation:none; }
</style>
