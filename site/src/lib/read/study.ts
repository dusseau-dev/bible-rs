import type { DiscoveryBundle } from './discoveries';
import type { HistoryLens } from './history-topics';
/** The web study panel's public request and response contract. */
export interface StudyPassage {
	book: number;
	chapter: number;
	firstVerse: number;
	lastVerse: number;
}

export type StudyLayer = 'text' | 'history' | 'language' | 'interpretation' | 'uncertainty';
export type StudyStepId = 'observe' | 'contextualize' | 'trace' | 'christ' | 'apply';
export type Tradition = 'protestant' | 'catholic' | 'orthodox' | 'jewish' | null;
export type EvidenceScope = 'direct' | 'context' | 'related';

export interface StudySource {
	id: string;
	title: string;
	author: string;
	kind: 'scripture' | 'study_note' | 'language_data' | 'academic' | 'commentary' | 'historical_record';
	tradition: Tradition;
	scope: EvidenceScope;
	url: string;
	location: string;
	license: string;
	excerpt: string;
	/** Historical records only: the lens Jev filed it under, or null when it is hidden (unchecked or off-lens). Absent on results from before the check. */
	lens?: HistoryLens | null;
	/** Jev's probability that it serves `lens`, for ranking. */
	fit?: number;
}

export interface StudyTerm {
	verse: number;
	original: string;
	transliteration: string;
	gloss: string;
	lemma: string;
	sourceId: string;
}

export interface StudyClaim {
	layer: StudyLayer;
	/** A source-grounded question or finding; optional for older responses. */
	title?: string;
	text: string;
	sourceIds: string[];
	tradition: Tradition;
	/** History claims: the lens Jev filed it under, with its fit for ranking. */
	lens?: HistoryLens;
	fit?: number;
}

/** Short-form vertical video platforms the Videos tab plays. */
export const VIDEO_PLATFORMS = {
	youtube: { name: 'YouTube', label: 'YouTube Shorts' },
	tiktok: { name: 'TikTok', label: 'TikTok' },
	instagram: { name: 'Instagram', label: 'Instagram Reels' }
} as const;
export type VideoPlatform = keyof typeof VIDEO_PLATFORMS;

/** A vertical short of three minutes or less. */
export interface StudyVideo {
	id: string;
	platform: VideoPlatform;
	title: string;
	channel: string;
	url: string;
	scope: EvidenceScope;
	verification: 'video link only';
	durationSeconds?: number;
	/** Poster image when the platform publishes one (TikTok oEmbed); YouTube posters derive from the ID. */
	thumbnail?: string;
	reviewed?: boolean;
}

export interface StudyPaper {
	id: string;
	title: string;
	authors: string;
	venue: string;
	year: number | null;
	type: string;
	doi: string | null;
	url: string;
	scope: 'direct' | 'context';
	openAccess: boolean;
}

export interface StudyGuideStep {
	id: StudyStepId;
	question: string;
	title?: string;
	answer: string | null;
	sourceIds: string[];
	connection?: 'explicit' | 'allusion' | 'theme';
}

export const TESTIMONIAL_PLATFORMS = {
	x: 'X', reddit: 'Reddit', facebook: 'Facebook', linkedin: 'LinkedIn', threads: 'Threads',
	instagram: 'Instagram', youtube: 'YouTube Shorts', crosswalk: 'Crosswalk Forums'
} as const;
export type TestimonialPlatform = keyof typeof TESTIMONIAL_PLATFORMS;

export interface StudyTestimonial {
	id: string;
	title: string;
	author: string;
	url: string;
	scope: 'direct' | 'related';
	theme?: string;
	/** Optional for responses cached before social platforms were searched (all Crosswalk). */
	platform?: TestimonialPlatform;
	/** The person's own words, at most 280 characters. */
	excerpt?: string;
}

export interface StudyResult {
	discoveries?: DiscoveryBundle;
	/** Additive for older clients; completed with no results differs from not searched. `history` is absent on results from before story 9. */
	discovery?: Record<Exclude<DiscoveryKind, 'history'>, DiscoveryStatus> & { history?: DiscoveryStatus };
	reference: string;
	passageText: string;
	contextText: string;
	sources: StudySource[];
	terms: StudyTerm[];
	claims: StudyClaim[];
	videos: StudyVideo[];
	papers: StudyPaper[];
	guide: StudyGuideStep[];
	testimonials: StudyTestimonial[];
	answer: { text: string; sourceIds: string[] } | null;
	message?: string;
	/** When the shared study was researched (ms since epoch); open mode only. */
	cachedAt?: number;
	/** After this time an open study is refreshed in the background (ms since epoch). */
	refreshAfter?: number;
}

/** The parts of an open study that arrive separately while it streams. */
export type StudyGroup = 'discoveries' | 'testimonials' | 'papers' | 'videos';
export const STUDY_GROUPS: StudyGroup[] = ['discoveries', 'testimonials', 'papers', 'videos'];
export type StudyStreamEvent =
	| { type: 'progress'; result: StudyResult; pending: StudyGroup[] }
	| { type: 'done'; result: StudyResult }
	| { type: 'error'; error: string };

/** `history` is Jev's check of history results: `failed` hides them all (story 9). */
export type DiscoveryKind = 'sources' | 'testimonials' | 'papers' | 'videos' | 'history';
export type DiscoveryStatus = 'complete' | 'disabled' | 'rate_limited' | 'failed' | 'partial';
export interface DiscoveryResult<T> { items: T[]; status: DiscoveryStatus }

export interface StudyRequest {
	passage: StudyPassage;
	mode: 'open' | 'ask' | 'explain';
	question?: string;
	style: 'standard' | 'simple';
	aiKey?: string;
	/** Kept for clients using the original request shape. */
	openaiKey?: string;
	/** Open mode: answer as newline-delimited JSON events while the study runs. */
	stream?: boolean;
	/** Open mode: rerun a stored study that is due for refresh. */
	refresh?: boolean;
}
