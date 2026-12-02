import { json } from '@sveltejs/kit';
import { readBody } from '#lib/server/body.js';
import { CHEAPERINFERENCE_API_KEY, OPENAI_API_KEY } from '$app/env/private';
import type { RequestHandler } from './$types';
import type { DiscoveryResult, DiscoveryStatus, StudyGroup, StudyPassage, StudyRequest, StudyResult, StudySource, StudyStreamEvent, StudyTestimonial } from '#lib/read/study.js';
import type { Discovery } from '#lib/read/discoveries.js';
import { generateStudy } from '#lib/server/study/answer.js';
import { localEvidence, passageFrom, passageLabel, passageVideos, verifiedPassageVideos } from '#lib/server/study/evidence.js';
import { allowDiscovery, allowJevStudy, allowPaperSearch, allowStudy, allowVideoRefresh } from '#lib/server/study/limits.js';
import { boundPacket, collectResearch, scriptureIds, type ResearchDocument, type ResearchPacket } from '#lib/server/study/research-packet.js';
import { selectDiscoveries } from '#lib/server/study/discoveries.js';
import { discoveryUnits } from '#lib/server/study/discovery-schema.js';
import { checkHistory, dropHistory, hideUnchecked } from '#lib/server/study/history-check.js';
import { capPerLens, rankDiscoveries, researchLenses, STUDY_RUN_MS, type LensOutcome } from '#lib/server/study/lens-research.js';
import { PROMPT_VERSION, savePacket } from '#lib/server/study/lesson-store.js';
import { searchFailed } from '#lib/server/study/search-log.js';
import { discover } from '#lib/server/study/research.js';
import { buildGuide } from '#lib/server/study/guide.js';
import { discoverTestimonials, mergeTestimonials, reviewedTestimonials } from '#lib/server/study/community.js';
import { passagePapers, reviewedPapers } from '#lib/server/study/academic.js';
import { mergeVideos } from '#lib/server/study/youtube.js';
import { discoverShorts } from '#lib/server/study/shorts.js';
import { claimShared, isComplete, isStale, readShared, refreshAfter, refreshLockSeconds, releaseShared, sharedKey, writeShared, type SharedStudy } from '#lib/server/study/shared.js';

export const prerender = false;
// Vercel reads this literal at build time; it must exceed STUDY_RUN_MS (tested in endpoint.test.ts).
export const config = { maxDuration: 180 };
/** A run's lease outlives the function, so a second reader never starts a duplicate. */
const RUN_LEASE_SECONDS = config.maxDuration + 5;

const headers = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
const fail = (status: number, error: string) => json({ error }, { status, headers });
const UNAVAILABLE = 'Study is temporarily unavailable. Try again later.';
const TOO_MANY = 'Too many study requests. Try again later.';

class StudyError extends Error {
	constructor(readonly status: number, message: string) { super(message); }
}

type Local = Awaited<ReturnType<typeof localEvidence>>;
type Progress = (result: StudyResult, pending: StudyGroup[]) => void;
type Run = { result: StudyResult; packet: ResearchPacket | null; discoveries: Discovery[]; transient: boolean };

/** One line per open study, for speed and cache review. No passage text or reader data. */
const log = (cache: 'hit' | 'miss' | 'refresh' | 'wait', started: number) =>
	console.info(JSON.stringify({ event: 'study', cache, durationMs: Date.now() - started }));

async function saveFor(owner: string, packet: ResearchPacket, items: Discovery[]) {
	try { return await savePacket(owner, packet, items); }
	catch { return savePacket('', packet, items); }
}

/** A stored study, with a lesson packet of the reader's own so full lessons keep working. */
async function served(stored: SharedStudy, owner: string): Promise<StudyResult> {
	const result: StudyResult = { ...stored.result, cachedAt: stored.cachedAt, refreshAfter: refreshAfter(stored) };
	if (stored.packet && result.discoveries) result.discoveries = await saveFor(owner, stored.packet, stored.discoveries);
	return result;
}

async function runStudy(passage: StudyPassage, input: Partial<StudyRequest>, local: Local, client: string, owner: string, signal: AbortSignal, onProgress?: Progress): Promise<Run> {
	const open = input.mode === 'open';
	const youtubeKey = process.env.YOUTUBE_API_KEY?.trim();
	const reviewedVideos = passageVideos(passage);
	const refreshVideo = youtubeKey && reviewedVideos.length > 0 && await allowVideoRefresh();
	const exaKey = process.env.EXA_API_KEY?.trim();
	const exaPermission = exaKey ? await allowDiscovery(client) : 'disabled';
	const openAlexKey = process.env.OPENALEX_API_KEY?.trim();
	const searchExa = exaPermission === 'allowed';
	const discovery: NonNullable<StudyResult['discovery']> = { sources: 'failed', testimonials: 'failed', papers: 'failed', videos: 'failed', history: 'complete' };
	const result: StudyResult = {
		discovery,
		reference: passageLabel(passage),
		passageText: local.passageText,
		contextText: local.contextText,
		sources: local.sources,
		terms: local.terms,
		claims: [],
		videos: reviewedVideos,
		papers: reviewedPapers(passage),
		guide: buildGuide([], local.sources),
		testimonials: reviewedTestimonials(passage),
		answer: null
	};
	const pending = new Set<StudyGroup>(open ? ['discoveries', 'testimonials', 'papers', 'videos'] : []);
	const progress = () => onProgress?.(result, [...pending]);
	const report = (group: StudyGroup) => { pending.delete(group); progress(); };
	// History results stay hidden until Jev has checked them (story 9).
	hideUnchecked(result);
	progress();
	let historyChecked = true;
	// Lens research and the history check spend Jev: charged once per new study against a daily cap, failing closed.
	let jevGrant: Promise<boolean> | undefined;
	const jevAllowed = () => jevGrant ??= allowJevStudy().then(decision => decision === 'allowed');
	// Over the daily cap the history is dropped and reported as rate limited, so it is retried on the normal schedule, not every 30 minutes.
	const historyStatus = async (lensChecked = true): Promise<DiscoveryStatus> => {
		if (!await jevAllowed()) { dropHistory(result); return 'rate_limited'; }
		return await checkHistory(result, signal) && lensChecked ? 'complete' : 'failed';
	};
	const addSources = (documents: ResearchDocument[]) => {
		const known = new Set(result.sources.map(source => source.id));
		// A collected historical record has no lens yet, so it stays hidden like the ones Jev has not checked (story 9).
		result.sources.push(...documents.filter(d => !known.has(d.source.id)).map(d => ({
			...d.source, excerpt: d.source.excerpt.slice(0, 600),
			...(d.source.kind === 'historical_record' && d.source.lens === undefined ? { lens: null } : {})
		})));
	};

	const serverAiKey = CHEAPERINFERENCE_API_KEY?.trim() || OPENAI_API_KEY?.trim() || undefined;
	const aiKey = serverAiKey || input.aiKey?.trim() || input.openaiKey?.trim();
	let packet: ResearchPacket | null = null;
	let discoveries: Discovery[] = [];
	let transient = false;
	let paperDenied = false;
	// Each group lands in the result as soon as it settles, so a slow search holds up only itself.
	const tasks: Promise<void>[] = [
		Promise.allSettled([
			verifiedPassageVideos(passage, refreshVideo ? youtubeKey : undefined),
			discoverShorts(passage, youtubeKey, client, searchExa ? exaKey : undefined)
		]).then(([verified, videos]) => {
			if (verified.status === 'fulfilled') result.videos = verified.value;
			if (videos.status === 'fulfilled') { result.videos = mergeVideos(result.videos, videos.value.items); discovery.videos = videos.value.status; }
			report('videos');
		}),
		(exaKey ? discoverTestimonials(passage, local.passageText, exaKey, exaPermission, serverAiKey) : Promise.resolve<DiscoveryResult<StudyTestimonial>>({ items: [], status: 'disabled' }))
			.then((community) => { result.testimonials = mergeTestimonials(result.testimonials, community.items); discovery.testimonials = community.status; }, () => {})
			.then(() => report('testimonials')),
		passagePapers(passage, openAlexKey, client)
			.then((papers) => { result.papers = papers.items; discovery.papers = papers.status; }, () => {})
			.then(() => report('papers'))
	];
	if (open) tasks.push((async () => {
		try {
			const collected = await collectResearch(passage, local.sources, client, exaKey, signal);
			discovery.sources = collected.research.scholarship;
			addSources(collected.documents);
			if (aiKey) {
				// Lens research covers History and Academia (story 13); the general pass keeps Related and Reflection.
				const general: Discovery[] = [], lensFound: Discovery[] = [];
				const show = () => {
					result.discoveries = { packetId: null, items: rankDiscoveries([...general, ...capPerLens(lensFound)], result.sources), evidenceVersion: collected.evidenceVersion, promptVersion: PROMPT_VERSION, research: collected.research };
					progress();
				};
				// Checked before either task starts: awaiting it inside the list would leave an early rejection unhandled.
				const paperGrant = openAlexKey ? await allowPaperSearch(client) : 'disabled';
				const paperKey = paperGrant === 'allowed' ? openAlexKey : undefined;
				// A refused paper search leaves Academia short this run, so the study is not cached as complete.
				if (paperGrant === 'rate_limited' || paperGrant === 'failed') { transient = true; paperDenied = true; }
				const jevOk = await jevAllowed();
				if (!jevOk) searchFailed('jev-budget', new Error('jev study budget unavailable'));
				const [selected, lenses] = await Promise.allSettled([
					selectDiscoveries(collected, aiKey, AbortSignal.any([signal, AbortSignal.timeout(50_000)]), ['related', 'reflection']).then(items => { general.push(...items); show(); return items; }),
					jevOk ? researchLenses({
						packet: collected, passage: { reference: result.reference, text: result.passageText, context: result.contextText },
						aiKey, exaKey: searchExa ? exaKey : undefined, signal,
						openAlexKey: paperKey
					}, found => { addSources(found.documents); lensFound.push(...found.discoveries); show(); })
						: Promise.resolve<LensOutcome>({ discoveries: [], documents: [], historyChecked: false, failed: true })
				]);
				if (selected.status === 'rejected') { searchFailed('discoveries', selected.reason); transient = true; }
				if (lenses.status === 'rejected') { searchFailed('lens-plan', lenses.reason); transient = true; }
				const lens: LensOutcome = lenses.status === 'fulfilled' ? lenses.value : { discoveries: [], documents: [], historyChecked: false, failed: true };
				historyChecked &&= lens.historyChecked;
				transient ||= lens.failed;
				if (lens.failed && discovery.sources === 'complete') discovery.sources = 'partial';
				discoveries = rankDiscoveries([...general, ...lens.discoveries], result.sources);
				const citedIds = new Set(discoveries.flatMap(d => discoveryUnits(d).flatMap(u => u.sourceIds)));
				packet = boundPacket({ ...collected, documents: [...lens.documents, ...collected.documents] }, new Set([...citedIds, ...scriptureIds(collected)]));
			} else packet = collected;
			result.discoveries = await saveFor(owner, packet, discoveries);
			if (!discoveries.length) result.message = aiKey
				? 'No discoveries could be verified from the available evidence. Source excerpts are still available.'
				: 'AI explanations are unavailable right now. Sources and language data are still available.';
		} catch {
			result.message = 'Discoveries are unavailable right now. Source excerpts are still available.';
			transient = true;
		}
		report('discoveries');
	})());
	else tasks.push((searchExa ? discover(passage, exaKey!).then(items => ({ items, status: 'complete' as const })) : Promise.resolve<DiscoveryResult<StudySource>>({ items: [], status: exaPermission as Exclude<typeof exaPermission, 'allowed'> }))
		.then((research) => { result.sources.push(...research.items); discovery.sources = research.status; }, () => {}));
	await Promise.all(tasks);
	if (paperDenied && discovery.papers === 'complete') discovery.papers = 'partial';

	if (open) {
		// Checked after collection, so collected records get a lens or are dropped (story 9).
		discovery.history = await historyStatus(historyChecked);
		return { result, packet, discoveries, transient };
	}
	if (aiKey) {
		try {
			const generated = await generateStudy({
				passage,
				contextText: local.contextText,
				sources: result.sources,
				terms: local.terms,
				style: input.style!,
				question: input.mode === 'ask' ? input.question?.trim() : input.mode === 'explain' ? 'Explain this passage using the reading path and its cited evidence.' : undefined,
				key: aiKey
			});
			result.claims = generated.claims;
			result.answer = generated.answer;
			result.guide = generated.guide;
			if (generated.message) result.message = generated.message;
		} catch {
			result.message = 'The AI summary is unavailable right now. Sources and language data are still available.';
		}
	} else {
		result.message = input.mode === 'ask'
			? 'Answers are unavailable right now. Try again later.'
			: 'AI explanations are unavailable right now. Sources and language data are still available.';
	}
	discovery.history = await historyStatus();
	return { result, packet, discoveries, transient };
}

export const POST: RequestHandler = async ({ request, getClientAddress, url, locals }) => {
	const started = Date.now();
	const origin = request.headers.get('origin');
	if (origin && origin !== url.origin) return fail(403, 'Cross-site study requests are not allowed');
	if (!request.headers.get('content-type')?.startsWith('application/json')) return fail(415, 'Expected JSON');
	const body = await readBody(request, 8_000);
	if (body === null) return fail(413, 'The request is too large');
	let input: Partial<StudyRequest>;
	try {
		input = JSON.parse(body) as Partial<StudyRequest>;
	} catch {
		return fail(400, 'Invalid request');
	}
	const passage = passageFrom(input?.passage);
	if (!passage || !['open', 'ask', 'explain'].includes(input.mode ?? '') || !['standard', 'simple'].includes(input.style ?? ''))
		return fail(400, 'Invalid passage or study option');
	if ([input.aiKey, input.openaiKey].some((key) => key !== undefined && (typeof key !== 'string' || key.length > 256)))
		return fail(400, 'Invalid API key');
	if (input.question !== undefined && (typeof input.question !== 'string' || input.question.length > 500))
		return fail(400, 'Question is too long');
	if (input.mode === 'ask' && !input.question?.trim()) return fail(400, 'Enter a question');
	const owner = locals?.ownerEmail || '';
	const open = input.mode === 'open';
	const stream = open && input.stream === true;

	// A study someone has already run is served without searching or using the reader's limits.
	const key = open ? sharedKey(passage, input.style!) : null;
	const stored = key ? await readShared(key) : null;
	let cache: 'miss' | 'refresh' | 'wait' = 'miss';
	if (stored) {
		const due = input.refresh === true && isStale(stored) && await claimShared(key!, 'refresh', refreshLockSeconds(stored));
		if (!due) {
			const result = await served(stored, owner);
			log('hit', started);
			return stream ? streamed(async () => result) : json(result, { headers });
		}
		cache = 'refresh';
	}

	// Readers asking for the same new passage at once share one run.
	let lease = key && !stored ? await claimShared(key, 'run', RUN_LEASE_SECONDS) : null;
	if (key && !stored && !lease) cache = 'wait';
	if (lease) {
		// Another run may have finished between the first look and taking the lease.
		const late = await readShared(key!);
		if (late) {
			await releaseShared(key!, 'run', lease);
			const result = await served(late, owner);
			log('hit', started);
			return stream ? streamed(async () => result) : json(result, { headers });
		}
	}
	let client = 'unknown';
	try { client = getClientAddress(); } catch { /* local preview */ }
	let local: Local;
	try {
		local = await localEvidence(passage);
	} catch {
		if (lease) await releaseShared(key!, 'run', lease);
		return fail(400, 'That passage could not be loaded');
	}
	const permit = async () => {
		const permission = await allowStudy(client);
		if (permission === 'rate_limited') throw new StudyError(429, TOO_MANY);
		if (permission !== 'allowed') throw new StudyError(503, UNAVAILABLE);
	};
	if (cache !== 'wait') {
		try { await permit(); }
		catch (cause) {
			if (lease) await releaseShared(key!, 'run', lease);
			return fail((cause as StudyError).status, (cause as StudyError).message);
		}
	}

	// A shared run finishes even if this reader leaves, so the next reader finds it ready.
	const signal = open ? AbortSignal.timeout(STUDY_RUN_MS) : AbortSignal.any([request.signal, AbortSignal.timeout(STUDY_RUN_MS)]);
	const execute = async (onProgress?: Progress): Promise<StudyResult> => {
		try {
			const run = await runStudy(passage, input, local, client, owner, signal, onProgress);
			if (!key) return run.result;
			const complete = isComplete(run.result, run.transient);
			// A refresh that comes back worse never replaces a complete study.
			if (!complete && stored?.complete) return served(stored, owner);
			const entry: SharedStudy = {
				result: { ...run.result, discoveries: run.result.discoveries && { ...run.result.discoveries, packetId: null } },
				packet: run.packet, discoveries: run.discoveries, cachedAt: Date.now(), complete
			};
			await writeShared(key, entry);
			return { ...run.result, cachedAt: entry.cachedAt, refreshAfter: refreshAfter(entry) };
		} finally {
			if (lease) await releaseShared(key!, 'run', lease);
		}
	};
	const wait = async (onProgress?: Progress): Promise<StudyResult> => {
		const until = Date.now() + STUDY_RUN_MS;
		while (Date.now() < until) {
			await new Promise((resolve) => setTimeout(resolve, 750));
			const found = await readShared(key!);
			if (found) return served(found, owner);
			lease = await claimShared(key!, 'run', RUN_LEASE_SECONDS);
			if (lease) {
				try { await permit(); } catch (cause) { await releaseShared(key!, 'run', lease); lease = null; throw cause; }
				return execute(onProgress);
			}
		}
		throw new StudyError(503, UNAVAILABLE);
	};
	const produce = (onProgress?: Progress) => (cache === 'wait' ? wait(onProgress) : execute(onProgress));

	if (stream) return streamed(produce, () => log(cache, started));
	try {
		const result = await produce();
		if (open) log(cache, started);
		return json(result, { headers });
	} catch (cause) {
		if (cause instanceof StudyError) return fail(cause.status, cause.message);
		throw cause;
	}
};

/** Newline-delimited JSON: progress snapshots as each group lands, then the finished study. */
function streamed(produce: (onProgress: Progress) => Promise<StudyResult>, finished?: () => void): Response {
	const encoder = new TextEncoder();
	const body = new ReadableStream<Uint8Array>({
		async start(controller) {
			const send = (event: StudyStreamEvent) => {
				try { controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)); } catch { /* The reader left; the run still completes. */ }
			};
			try {
				const result = await produce((snapshot, pending) => send({ type: 'progress', result: snapshot, pending }));
				send({ type: 'done', result });
				finished?.();
			} catch (cause) {
				send({ type: 'error', error: cause instanceof StudyError ? cause.message : 'The study could not load' });
			} finally {
				try { controller.close(); } catch { /* Already closed by the reader. */ }
			}
		}
	});
	return new Response(body, { headers: { ...headers, 'content-type': 'application/x-ndjson; charset=utf-8' } });
}
