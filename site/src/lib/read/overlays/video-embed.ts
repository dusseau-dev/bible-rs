import type { StudyVideo } from '../study';

const VALID: Record<StudyVideo['platform'], RegExp> = {
	youtube: /^[A-Za-z0-9_-]{11}$/,
	tiktok: /^\d{15,22}$/,
	instagram: /^[\w-]{5,40}$/
};
const valid = (v: StudyVideo) => VALID[v.platform]?.test(v.id) ?? false;

/**
 * Posters to try, sharpest first. A Short's `oardefault` is its own vertical frame at full size;
 * `maxresdefault` and `hqdefault` are landscape fallbacks cropped with object-fit. Missing YouTube
 * images answer with a tiny placeholder, which the poster treats as a failure and moves on.
 */
export function posterCandidates(v: StudyVideo): string[] {
	if (!valid(v)) return [];
	if (v.platform === 'youtube') return ['oardefault', 'maxresdefault', 'hqdefault'].map((name) => `https://i.ytimg.com/vi/${v.id}/${name}.jpg`);
	return v.thumbnail?.startsWith('https://') ? [v.thumbnail] : [];
}

export const YOUTUBE_EMBED_ORIGIN = 'https://www.youtube-nocookie.com';

/**
 * The platform's own player for the clip on screen. It starts muted, because phones only autoplay
 * muted video; YouTube runs without its own controls (the feed handles tap to pause and sound) and loops.
 */
export function embedOf(v: StudyVideo): string | null {
	if (!valid(v)) return null;
	if (v.platform === 'youtube') return `${YOUTUBE_EMBED_ORIGIN}/embed/${v.id}?autoplay=1&mute=1&playsinline=1&controls=0&rel=0&loop=1&playlist=${v.id}&enablejsapi=1`;
	if (v.platform === 'tiktok') return `https://www.tiktok.com/player/v1/${v.id}?autoplay=1&loop=1&rel=0`;
	return `https://www.instagram.com/reel/${v.id}/embed/`;
}
