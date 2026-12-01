<script module lang="ts">
	/** Once the reader turns sound on, later clips in this visit try to start with it. */
	let soundPreference = false;
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { VIDEO_PLATFORMS, type StudyVideo } from '../study';
	import { videoTime } from '../study-items';
	import { Icon } from '../ui';
	import ShortPoster from './ShortPoster.svelte';
	import { embedOf, YOUTUBE_EMBED_ORIGIN } from './video-embed';
	import StudyItemActions from './StudyItemActions.svelte';
	import type { StudyReactions } from '../study-reactions.svelte';
	import { studyItemKey } from '../study-presentation';

	let { videos, start = 0, immersive = false, reactions, reference = '' }: { videos: StudyVideo[]; start?: number; immersive?: boolean; reactions?: StudyReactions; reference?: string } = $props();
	let feed: HTMLElement;
	let slides: HTMLElement[] = $state([]);
	let frames: (HTMLIFrameElement | undefined)[] = $state([]);
	/** The clip on screen plays by itself; scrolling it away unloads its player. */
	let active = $state(0);
	let loaded = $state(-1);
	let paused = $state(false);
	let sound = $state(soundPreference);

	$effect(() => { void active; paused = false; });

	/** YouTube's player takes commands by postMessage (enablejsapi=1). */
	function command(func: 'playVideo' | 'pauseVideo' | 'mute' | 'unMute') {
		if (videos[active]?.platform !== 'youtube') return;
		frames[active]?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args: [] }), YOUTUBE_EMBED_ORIGIN);
	}
	function togglePause() {
		paused = !paused;
		command(paused ? 'pauseVideo' : 'playVideo');
	}
	function toggleSound() {
		sound = !sound;
		soundPreference = sound;
		command(sound ? 'unMute' : 'mute');
		if (sound && paused) togglePause();
	}
	function ready(index: number) {
		loaded = index;
		if (index === active && sound) command('unMute');
	}

	function go(index: number, keyboard = false) {
		const target = slides[Math.max(0, Math.min(videos.length - 1, index))];
		if (!target) return;
		if (keyboard) active = slides.indexOf(target);
		const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
		feed.scrollTo({ top: target.offsetTop, behavior: keyboard || reduce ? 'instant' : 'smooth' });
	}

	function keydown(event: KeyboardEvent) {
		if (event.target !== feed) return;
		const step = event.key === 'ArrowDown' || event.key === 'PageDown' ? 1 : event.key === 'ArrowUp' || event.key === 'PageUp' ? -1 : 0;
		if (!step) return;
		event.preventDefault();
		go(Math.round(feed.scrollTop / feed.clientHeight) + step, true);
	}

	onMount(() => {
		// Each slide is one feed high, so the clip on screen follows from where the feed is scrolled now.
		// A late notice for a clip already passed (fast keyboard or flick) can't make it play again.
		const observer = new IntersectionObserver(() => {
			if (feed.clientHeight) active = Math.max(0, Math.min(videos.length - 1, Math.round(feed.scrollTop / feed.clientHeight)));
		}, { root: feed, threshold: 0.6 });
		slides.forEach((slide) => observer.observe(slide));
		if (start > 0 && slides[start]) { feed.scrollTop = slides[start].offsetTop; active = start; }
		feed.scrollIntoView({ block: 'start' });
		feed.addEventListener('keydown', keydown);
		return () => { observer.disconnect(); feed.removeEventListener('keydown', keydown); };
	});
</script>

<div class="feed-frame" class:immersive>
	<!-- Focusable scroll region: the arrow keys step one short at a time. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div bind:this={feed} class="feed" tabindex="0" role="region" aria-roledescription="video feed" aria-label="Shorts, {videos.length} videos. Use the arrow keys to move between them.">
		{#each videos as video, i (`${video.platform}:${video.id}`)}
			{@const embed = embedOf(video)}
			{@const name = VIDEO_PLATFORMS[video.platform].name}
			{@const playing = i === active && !!embed}
			<article bind:this={slides[i]} class="slide" aria-label="{i + 1} of {videos.length}: {video.title}">
				<div class="card">
					<ShortPoster {video} bare />
					{#if playing}
						<iframe bind:this={frames[i]} class:ready={loaded === i} src={embed} title={video.title} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" onload={() => ready(i)}></iframe>
					{/if}
					<span class="shade" aria-hidden="true"></span>
					{#if playing && video.platform === 'youtube'}
						<!-- YouTube runs without its own controls, so a tap pauses and resumes, as on TikTok. -->
						<button type="button" class="tap-layer" aria-label="{paused ? 'Play' : 'Pause'} {video.title}" aria-pressed={paused} onclick={togglePause}>
							{#if paused}<span class="big-play" aria-hidden="true"><svg width="36" height="36" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg></span>{/if}
						</button>
					{:else if !playing}
						<button type="button" class="tap-layer" aria-label="Play {video.title} from {name}" onclick={() => { if (embed) go(i); else window.open(video.url, '_blank', 'noopener,noreferrer'); }}>
							<span class="big-play" aria-hidden="true"><svg width="36" height="36" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg></span>
						</button>
					{/if}
					<div class="caption" aria-hidden="true">
						<span class="channel">{video.channel}</span>
						<span class="title">{video.title}</span>
						<span class="meta">{VIDEO_PLATFORMS[video.platform].label}{video.durationSeconds ? ` · ${videoTime(video.durationSeconds)}` : ''}</span>
					</div>
				</div>
				<div class="rail">
					<span class="position" aria-hidden="true">{i + 1}<span class="of">/{videos.length}</span></span>
					<div class="rail-actions">
						{#if playing && video.platform === 'youtube'}
							<button type="button" class="rail-button" aria-label={sound ? 'Turn sound off' : 'Turn sound on'} aria-pressed={sound} onclick={toggleSound}>
								<Icon name={sound ? 'volume' : 'volume-off'} size={20} />
								<span class="rail-label" aria-hidden="true">{sound ? 'Sound' : 'Muted'}</span>
							</button>
						{/if}
						{#if reactions}<StudyItemActions {reactions} itemKey={studyItemKey('videos', video.title, video.channel, video.url)} title={video.title} text={video.channel} {reference} url={video.url} vertical />{/if}
						<a class="rail-button" href={video.url} target="_blank" rel="noopener noreferrer" aria-label="Open on {name} (opens in a new tab)">
							<Icon name="external" size={20} />
							<span class="rail-label" aria-hidden="true">{name}</span>
						</a>
					</div>
				</div>
			</article>
		{/each}
	</div>
</div>

<style>
	/* The feed is as tall as the panel allows, but never so tall that a 9:16 card plus the rail overflows its width. */
	.feed-frame { container-type:inline-size; margin-top:14px; }
	/* --sticky-top and --feed-max come from the folio: the feed lands just under the sticky chips and fits the space left. */
	.feed { --rail:52px; position:relative; height:min(640px, var(--feed-max, 72dvh), calc((100cqi - var(--rail) - 8px) * 16 / 9)); scroll-margin-top:calc(var(--sticky-top, 0px) + 14px); overflow-y:auto; overscroll-behavior-y:contain; scroll-snap-type:y mandatory; scrollbar-width:none; border-radius:16px; outline:none; }
	.feed::-webkit-scrollbar { display:none; }
	.feed:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
	.slide { display:flex; justify-content:center; align-items:stretch; gap:8px; height:100%; scroll-snap-align:start; scroll-snap-stop:always; }
	.card { position:relative; height:100%; aspect-ratio:9 / 16; border-radius:16px; overflow:hidden; background:#000; outline:1px solid oklch(0 0 0 / .1); outline-offset:-1px; }
	:global(html[data-theme='dark']) .card { outline-color:oklch(1 0 0 / .1); }
	/* The poster holds the frame until the player has loaded, then the player fades in over it. */
	iframe { position:absolute; inset:0; width:100%; height:100%; border:0; opacity:0; transition:opacity 200ms cubic-bezier(.23,1,.32,1); }
	iframe.ready { opacity:1; }
	.shade { position:absolute; inset:auto 0 0; height:45%; background:linear-gradient(transparent, rgb(0 0 0 / .7)); pointer-events:none; }
	.tap-layer { position:absolute; inset:0; display:grid; place-items:center; width:100%; padding:0; border-radius:inherit; cursor:pointer; -webkit-tap-highlight-color:transparent; }
	.big-play { display:grid; place-items:center; width:72px; height:72px; padding-left:4px; color:#fff; opacity:.9; filter:drop-shadow(0 2px 8px rgb(0 0 0 / .45)); transition:scale 120ms cubic-bezier(.23,1,.32,1); }
	.tap-layer:active .big-play { scale:.92; }
	.caption { position:absolute; left:14px; right:14px; bottom:14px; display:grid; gap:4px; color:#fff; pointer-events:none; text-shadow:0 1px 3px rgb(0 0 0 / .5); }
	.channel { font:600 14px/1.3 var(--font-ui); }
	.title { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; line-clamp:2; overflow:hidden; font:400 14px/1.35 var(--font-ui); }
	.meta { color:rgb(255 255 255 / .8); font:12px/16px var(--font-ui); }
	.rail { display:flex; flex-direction:column; justify-content:space-between; align-items:center; width:var(--rail); padding:4px 0 6px; }
	.rail-actions { display:flex; flex-direction:column; align-items:center; gap:8px; }
	.position { color:var(--ink); font:600 13px/1 var(--font-ui); font-variant-numeric:tabular-nums; }
	.of { color:var(--ink-2); font-weight:400; }
	/* Same shape as the Like / Save / Share buttons beside them (StudyItemActions, vertical). */
	.rail-button { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:5px; min-width:48px; min-height:44px; padding:8px 2px; border-radius:8px; color:var(--ink-2); text-decoration:none; transition:scale 120ms cubic-bezier(.23,1,.32,1), background-color 120ms ease; }
	.rail-button:active { scale:.92; background:var(--fill); }
	.rail-label { color:var(--ink-2); font:12px/1.2 var(--font-ui); text-align:center; }

	/* Expanded: a full-bleed, TikTok-style feed. Black edge to edge; the clip fills the screen; the caption
	   sits bottom-left clear of a rail of bare white icons, all over a shade that keeps them legible. */
	.feed-frame.immersive { height:100%; margin:0; }
	.immersive .feed { height:100%; border-radius:0; }
	.immersive .slide { position:relative; background:#000; }
	.immersive .card { width:min(100%, calc(var(--feed-max, 100dvh) * 9 / 16)); height:100%; aspect-ratio:auto; border-radius:0; outline:none; }
	.immersive .shade { height:50%; background:linear-gradient(transparent, rgb(0 0 0 / .6) 70%, rgb(0 0 0 / .75)); }
	.immersive .caption { left:16px; right:84px; bottom:calc(env(safe-area-inset-bottom, 0px) + 20px); gap:6px; }
	.immersive .channel { font-size:16px; }
	.immersive .title { font-size:15px; }
	.immersive .rail { --ink:#fff; --ink-2:#fff; --accent:#fff; --paper:#1c1c1e; --field:#1c1c1e; --fill:transparent; --border:rgb(255 255 255 / .3); position:absolute; right:max(6px, calc((100% - min(100%, var(--feed-max, 100dvh) * 9 / 16)) / 2 + 6px)); bottom:calc(env(safe-area-inset-bottom, 0px) + 16px); width:64px; padding:0; z-index:2; }
	.immersive .position { display:none; }
	.immersive .rail-actions { gap:14px; }
	.immersive .rail-button { min-height:0; padding:0; color:#fff; }
	.immersive .rail-button:active { background:none; }
	.immersive .rail-button :global(svg), .immersive .rail :global(.item-actions button svg) { width:30px; height:30px; padding:0; background:none; filter:drop-shadow(0 1px 3px rgb(0 0 0 / .55)); }
	.immersive .rail :global(.item-actions) { gap:14px; }
	.immersive .rail :global(.item-actions button) { min-height:0; padding:0; background:none; color:#fff; font:600 12px/1.2 var(--font-ui); text-shadow:0 1px 3px rgb(0 0 0 / .6); }
	.immersive .rail :global(.item-actions button:active) { background:none; scale:.92; }
	.immersive .rail :global(.item-actions button.chosen) { color:#fff; }
	.immersive .rail :global(.item-actions button.chosen svg) { color:#f07a6e; }
	.immersive .rail-label { color:#fff; font:600 12px/1.2 var(--font-ui); text-shadow:0 1px 3px rgb(0 0 0 / .6); }
	@media (orientation:landscape) and (max-height:500px) { .immersive .rail-actions, .immersive .rail :global(.item-actions) { gap:6px; } .immersive .rail :global(.vertical button span), .immersive .rail-label { display:none; } }
	@media (hover:hover) and (pointer:fine) {
		.tap-layer:hover .big-play { opacity:1; }
		.rail-button:hover { background:var(--fill); }
		.immersive .rail-button:hover { background:none; }
	}
	@media (prefers-reduced-motion:reduce) { iframe { transition:none; } .rail-button:active, .tap-layer:active .big-play { scale:1; } }
</style>
