/**
 * Story 13 test T-7 and story 9 test T-8: compares the single discovery pass with lens research on the review
 * passages, and collects history results with Jev's raw answers for calibration. Spends real AI and Exa credit.
 * Run with `npm run review:lenses` (see site/README.md); `REVIEW_ONLY="Ruth 2:2,John 3:16"` runs a subset.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { it, vi } from 'vitest';
import { localEvidence, passageLabel } from '../evidence.js';
import { selectDiscoveries } from '../discoveries.js';
import { judgeHistory, type JevNote } from '../history-check.js';
import { discoveryNote, PERSPECTIVES, researchLenses, STUDY_RUN_MS } from '../lens-research.js';
import { collectResearch } from '../research-packet.js';
import { historyCandidates, missingEnv, outputNames, parseReference, recordNote, renderReview, researchFailures, selectPassages, type PassageReview, type ReviewSource } from './lens-review.js';

// This local run must not spend the production per-reader and daily budgets in Upstash, so every AI and
// search grant is allowed here. The AI, Exa and Jev calls themselves are real and cost credit.
vi.mock('../limits.js', () => ({
	allowAi: async () => true,
	allowVideoRefresh: async () => true,
	allowStudy: async () => 'allowed',
	allowDiscovery: async () => 'allowed',
	allowVideoSearch: async () => 'allowed',
	allowPaperSearch: async () => 'allowed',
	allowLensSearch: async () => 'allowed',
	allowLessonStatus: async () => 'allowed'
}));

// Lens research logs a failing lens and carries on, so the log is also recorded against the passage being run.
const passageFailures = vi.hoisted(() => new (process.getBuiltinModule('node:async_hooks').AsyncLocalStorage)<string[]>());
vi.mock('../search-log.js', async (original) => {
	const actual = await original<typeof import('../search-log.js')>();
	return {
		...actual,
		searchFailed: (search: string, cause: unknown) => {
			actual.searchFailed(search, cause);
			passageFailures.getStore()?.push(`${search}: ${cause instanceof Error ? cause.message : String(cause)}`);
		}
	};
});

/** Research for one passage. Jev calibration calls get their own time, so a slow research run cannot cut them off. */
const PASSAGE_MS = STUDY_RUN_MS + 5_000;
const JEV_MS = 60_000;
const ADDRESS = 'local-lens-review';
const OUT = resolve(process.cwd(), '../docs/user-stories/reviews');

interface Keys { ai: string; exa: string; openAlex?: string }

const message = (cause: unknown) => (cause instanceof Error ? `${cause.name === 'Error' ? '' : `${cause.name} `}${cause.message}` : String(cause)).slice(0, 200);

/** Local keys, when the file exists, without overriding anything already set. */
function loadLocalEnv() {
	const file = resolve(process.cwd(), '.env.development.local');
	if (!existsSync(file)) return;
	const values = parseEnv(readFileSync(file, 'utf8'));
	for (const [name, value] of Object.entries(values)) process.env[name] ??= value;
}

async function twoAtATime<T, R>(items: T[], run: (item: T) => Promise<R>): Promise<R[]> {
	const out: R[] = [];
	let next = 0;
	const worker = async () => { while (next < items.length) { const i = next++; out[i] = await run(items[i]); } };
	await Promise.all([worker(), worker()]);
	return out;
}

const uniqueSources = (sources: ReviewSource[]) => [...new Map(sources.map(s => [s.id, { id: s.id, title: s.title, url: s.url }])).values()];

function reviewPassage(reference: string, keys: Keys): Promise<PassageReview> {
	const failures: string[] = [];
	return passageFailures.run(failures, async () => {
		const started = Date.now();
		const signal = AbortSignal.timeout(PASSAGE_MS);
		const review: PassageReview = {
			reference, passage: { reference, text: '', context: '' }, singlePass: [], lens: [],
			lensCounts: Object.fromEntries(PERSPECTIVES.map(p => [p.id, 0])), failures, durationMs: 0, sources: [], checks: [],
			judged: { singlePass: [], records: [] }
		};
		const step = async <T>(name: string, run: () => Promise<T>): Promise<T | undefined> => {
			try { return await run(); } catch (cause) { failures.push(`${name}: ${message(cause)}`); return undefined; }
		};
		try {
			const passage = parseReference(reference);
			const evidence = await localEvidence(passage);
			review.passage = { reference: passageLabel(passage), text: evidence.passageText, context: evidence.contextText };
			// Raw answers for calibration. Only history results are judged and kept; historyCandidates takes them as given.
			const judge = (name: string, note: JevNote, jevSignal: AbortSignal) =>
				step(`Jev ${name}`, async () => (await judgeHistory(review.passage, note, jevSignal)).answers);
			// Records need only the local evidence, so they are judged while the research runs.
			const recordSignal = AbortSignal.timeout(JEV_MS);
			const records = Promise.all(evidence.sources.filter(s => s.kind === 'historical_record')
				.map(async source => ({ source, answers: await judge(`record "${source.title}"`, recordNote(source), recordSignal) })));

			const packet = await step('research packet', () => collectResearch(passage, evidence.sources, ADDRESS, keys.exa, signal));
			if (packet) {
				failures.push(...researchFailures(packet.research));
				// Each run gets its own copy, because both record their evidence reviews on the packet.
				const [singlePass, outcome] = await Promise.all([
					step('single pass', () => selectDiscoveries({ ...packet, reviews: [] }, keys.ai, signal)),
					step('lens research', () => researchLenses({
						packet: { ...packet, reviews: [] }, passage: review.passage, aiKey: keys.ai, exaKey: keys.exa, openAlexKey: keys.openAlex, signal,
						onChecked: check => { if (check.category === 'history') review.checks.push(check); }
					}, found => { review.lensCounts[found.perspective.id] = found.discoveries.length; }))
				]);
				review.singlePass = singlePass ?? [];
				review.lens = outcome?.discoveries ?? [];
				if (outcome && !outcome.historyChecked) failures.push('lens research: Jev could not check a history lens');
				review.sources = uniqueSources([...packet.documents, ...outcome?.documents ?? []].map(d => d.source));

				const singleSignal = AbortSignal.timeout(JEV_MS);
				const single = await Promise.all(review.singlePass.filter(d => d.category === 'history')
					.map(async discovery => ({ discovery, answers: await judge(`single pass "${discovery.title.text}"`, discoveryNote(discovery), singleSignal) })));
				review.judged.singlePass = single.flatMap(({ discovery, answers }) => answers ? [{ discovery, answers }] : []);
			}
			review.judged.records = (await records).flatMap(({ source, answers }) => answers ? [{ source, answers }] : []);
		} catch (cause) {
			failures.push(`passage: ${message(cause)}`);
		}
		review.durationMs = Date.now() - started;
		console.info(`${reference}: ${review.singlePass.length} single-pass, ${review.lens.length} lens cards, ${failures.length} failures, ${Math.round(review.durationMs / 1000)} s`);
		return review;
	});
}

it('reviews lens research against the single pass', async () => {
	loadLocalEnv();
	const missing = missingEnv(process.env);
	if (missing.length) throw new Error(`Set ${missing.join(', ')} in site/.env.development.local or the environment (site/README.md).`);
	// Jev must go through the production check route, which holds the key.
	delete process.env.TYPESAFE_API_KEY;
	const keys: Keys = { ai: process.env.CHEAPERINFERENCE_API_KEY!.trim(), exa: process.env.EXA_API_KEY!.trim(), openAlex: process.env.OPENALEX_API_KEY?.trim() || undefined };

	const results = await twoAtATime(selectPassages(process.env.REVIEW_ONLY), reference => reviewPassage(reference, keys));
	const date = new Date().toISOString().slice(0, 10);
	mkdirSync(OUT, { recursive: true });
	const names = outputNames(date, name => existsSync(resolve(OUT, name)));
	const review = resolve(OUT, names.review), candidates = resolve(OUT, names.candidates);
	writeFileSync(review, renderReview(results, { date }));
	writeFileSync(candidates, `${JSON.stringify(historyCandidates(results), null, 2)}\n`);
	console.info(`Wrote ${review}\nWrote ${candidates}`);
});
