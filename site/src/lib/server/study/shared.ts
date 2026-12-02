import { redis } from '#lib/redis.js';
import type { Discovery } from '#lib/read/discoveries.js';
import type { StudyPassage, StudyResult } from '#lib/read/study.js';
import type { ResearchPacket } from './research-packet.js';

/**
 * Open-mode studies shared by every reader for 30 days. Entries hold passage research only:
 * never a reader's question, notes, keys or address. The discovery packet is kept so each reader
 * can be given their own lesson packet when a stored study is served.
 * Version 2 added lens research and Jev history checks (stories 9 and 13); earlier studies are not reused.
 */
const VERSION = 2;
/** What a study reads around the passage. Bump it when that changes so old results are not reused. */
export const CONTEXT_VERSION = 'chapter-so-far-1';
export const KEEP_SECONDS = 30 * 86_400;
export const PARTIAL_SECONDS = 3_600;
const REFRESH_COMPLETE_MS = 86_400_000;
const REFRESH_PARTIAL_MS = 3_600_000;

export interface SharedStudy {
	result: StudyResult;
	packet: ResearchPacket | null;
	discoveries: Discovery[];
	cachedAt: number;
	complete: boolean;
}

export const sharedKey = (p: StudyPassage, style: string) =>
	`bible:study:shared:${VERSION}:${CONTEXT_VERSION}:${style}:${p.book}:${p.chapter}:${p.firstVerse}:${p.lastVerse}`;

/** Complete means every search finished or was switched off, and nothing failed along the way. */
export const isComplete = (result: StudyResult, transient: boolean) =>
	!transient && Object.values(result.discovery ?? {}).every((status) => status === 'complete' || status === 'disabled');

/**
 * A failed history check (story 9 AC-7) is retried 30 minutes later. A retry reruns the whole study, so a
 * Jev outage costs each passage at most one rerun per half hour.
 */
const HISTORY_RETRY_MS = 1_800_000;
const refreshMs = (study: Pick<SharedStudy, 'complete' | 'result'>) =>
	study.complete ? REFRESH_COMPLETE_MS : study.result?.discovery?.history === 'failed' ? HISTORY_RETRY_MS : REFRESH_PARTIAL_MS;
export const refreshAfter = (study: Pick<SharedStudy, 'cachedAt' | 'complete' | 'result'>) => study.cachedAt + refreshMs(study);
export const isStale = (study: SharedStudy, now = Date.now()) => now > refreshAfter(study);
/** One refresh per passage per refresh interval, across all readers. */
export const refreshLockSeconds = (study: SharedStudy) => refreshMs(study) / 1000;

export async function readShared(key: string): Promise<SharedStudy | null> {
	if (!redis) return null;
	try {
		const stored = await redis.get<SharedStudy>(key);
		return stored?.result && typeof stored.cachedAt === 'number' ? stored : null;
	} catch {
		return null; // A study can still run without the shared store.
	}
}

export async function writeShared(key: string, study: SharedStudy): Promise<void> {
	if (!redis) return;
	try {
		await redis.set(key, study, { ex: study.complete ? KEEP_SECONDS : PARTIAL_SECONDS });
	} catch {
		/* The reader still gets the study; the next one runs it again. */
	}
}

const RELEASE = `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end; return 0`;

/** A lease for `key:suffix`. Without a working store every caller gets one, so studies still run. */
export async function claimShared(key: string, suffix: string, seconds: number): Promise<string | null> {
	const token = crypto.randomUUID();
	if (!redis) return token;
	try {
		return (await redis.set(`${key}:${suffix}`, token, { nx: true, ex: Math.max(1, Math.round(seconds)) })) === 'OK' ? token : null;
	} catch {
		return token;
	}
}

export async function releaseShared(key: string, suffix: string, token: string): Promise<void> {
	if (!redis) return;
	try {
		await redis.eval(RELEASE, [`${key}:${suffix}`], [token]);
	} catch {
		/* The lease expires on its own. */
	}
}
