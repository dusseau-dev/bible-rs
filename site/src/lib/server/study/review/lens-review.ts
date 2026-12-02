import { createHash } from 'node:crypto';
import { BOOKS } from '#lib/read/books.js';
import type { Discovery, DiscoveryBundle } from '#lib/read/discoveries.js';
import type { StudyPassage, StudySource } from '#lib/read/study.js';
import type { JevNote, JevPassage } from '../history-check.js';
import { discoveryNote, type LensCheck } from '../lens-research.js';

/**
 * Story 13 test T-7 and story 9 test T-8: a local run that compares the single discovery pass with lens
 * research, and collects history results with Jev's raw answers for threshold calibration. Pure parts only;
 * the runner is `lens-review.run.ts`.
 */
export const REVIEW_PASSAGES = ['Ruth 2:2', 'Luke 2:1', 'Nehemiah 3:1', 'Genesis 3:7', 'Genesis 1:1', 'Psalm 23:1', 'Isaiah 53:5',
	'Jeremiah 29:11', 'Matthew 5:3', 'John 3:16', 'Romans 8:28', 'Philippians 4:13', 'Hebrews 11:1', 'Leviticus 20:10'];

/** AI and Exa use the local keys; Jev goes through the production check route. `OPENALEX_API_KEY` is optional. */
export const REQUIRED_ENV = ['CHEAPERINFERENCE_API_KEY', 'EXA_API_KEY', 'JEV_PROXY_URL', 'JEV_PROXY_TOKEN'] as const;

export const missingEnv = (env: Record<string, string | undefined>) => REQUIRED_ENV.filter(name => !env[name]?.trim());

/** Every review passage, or only those `only` names (comma-separated, any case). */
export function selectPassages(only: string | undefined): string[] {
	const wanted = only?.split(',').map(r => r.trim()).filter(Boolean) ?? [];
	if (!wanted.length) return REVIEW_PASSAGES;
	return wanted.map(r => {
		const found = REVIEW_PASSAGES.find(p => p.toLowerCase() === r.toLowerCase());
		if (!found) throw new Error(`REVIEW_ONLY names a passage that is not in the review: ${r}`);
		return found;
	});
}

/** Research searches that ran but did not complete; switched-off searches are not failures. */
export const researchFailures = (research: DiscoveryBundle['research']) =>
	Object.entries(research).filter(([, status]) => status !== 'complete' && status !== 'disabled').map(([search, status]) => `research ${search}: ${status}`);

/** Dated output names, suffixed `-2`, `-3`… so an earlier run is never overwritten. Both files share the suffix. */
export function outputNames(date: string, exists: (name: string) => boolean): { review: string; candidates: string } {
	for (let n = 1; ; n++) {
		const suffix = n === 1 ? '' : `-${n}`;
		const names = { review: `${date}-lens-research-review${suffix}.md`, candidates: `${date}-history-candidates${suffix}.json` };
		if (!exists(names.review) && !exists(names.candidates)) return names;
	}
}

/** 'Psalm 23:1' or 'Genesis 1:1-3' as a study passage. */
export function parseReference(reference: string): StudyPassage {
	const match = /^(.+?)\s+(\d+):(\d+)(?:[-–](\d+))?$/.exec(reference.trim());
	if (!match) throw new Error(`Not a reference: ${reference}`);
	const name = match[1].toLowerCase();
	const book = BOOKS.findIndex(b => b.name.toLowerCase() === name || (b.name === 'Psalms' && name === 'psalm'));
	if (book < 0) throw new Error(`Unknown book in ${reference}`);
	const firstVerse = Number(match[3]);
	return { book, chapter: Number(match[2]), firstVerse, lastVerse: Number(match[4] ?? firstVerse) };
}

/** The note Jev judges for a historical record, as the study's history check does. */
export const recordNote = (s: StudySource): JevNote => ({ title: s.title, text: s.excerpt });

export interface ReviewSource { id: string; title: string; url: string }

/** One passage's run. */
export interface PassageReview {
	reference: string;
	passage: JevPassage;
	singlePass: Discovery[];
	lens: Discovery[];
	/** Cards each lens research perspective produced, by perspective. */
	lensCounts: Record<string, number>;
	failures: string[];
	durationMs: number;
	/** Every document either run could cite, for titles and links. */
	sources: ReviewSource[];
	/** The history answers Jev checked during lens research. */
	checks: LensCheck[];
	/** Jev's raw answers to the lens questions for the single pass's history cards and the historical records. The runner keeps only history results. */
	judged: {
		singlePass: Array<{ discovery: Discovery; answers: Record<string, number> }>;
		records: Array<{ source: StudySource; answers: Record<string, number> }>;
	};
}

const CATEGORY_LABELS: Record<Discovery['category'], string> = { history: 'History', related: 'Related', academic: 'Academia', reflection: 'Reflection' };
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();
const linkText = (text: string) => oneLine(text).replace(/[[\]]/g, m => `\\${m}`);
const count = (items: Discovery[], category: Discovery['category']) => items.filter(d => d.category === category).length;

function lensSummary(counts: Record<string, number>): string {
	const parts = Object.entries(counts).filter(([, n]) => n > 0).map(([lens, n]) => `${lens} ${n}`);
	return parts.length ? parts.join(', ') : 'None';
}

function bullet(d: Discovery, label: string, sources: Map<string, ReviewSource>): string {
	const ids = [...new Set([d.title, ...d.explanation, d.payoff].flatMap(u => u.sourceIds))];
	// Site-relative links (the Bible text) would not resolve from the docs folder, so they stay plain titles.
	const cited = ids.map(id => {
		const source = sources.get(id);
		if (!source) return id;
		// Angle brackets keep spaces and parentheses inside the link; < and > are the only characters they cannot hold.
		return /^https?:\/\//.test(source.url) ? `[${linkText(source.title)}](<${source.url.replace(/</g, '%3C').replace(/>/g, '%3E')}>)` : oneLine(source.title);
	});
	return `- ${label}: **${oneLine(d.title.text)}** ${oneLine(discoveryNote(d).text)}${cited.length ? ` Sources: ${cited.join(', ')}` : ''}`;
}

const section = (lines: string[]) => (lines.length ? lines.join('\n') : 'None.');

/** Markdown for the owner's review of depth and lens fit. */
export function renderReview(results: PassageReview[], meta: { date: string }): string {
	const out = [
		'# Lens research review', '', meta.date, '',
		'Produced by a local run of `npm run review:lenses`. For each passage it ran the single discovery pass used before story 13 and the new per-lens research on the same research packet. AI and Exa calls used the local keys, Jev was reached through the production check route, and the AI rate limits were bypassed for this run. When reading, look for depth beyond the text (does a card tell you something the passage does not already say?), whether each lens card fits its lens, and any claim that is wrong or not supported by its sources.',
		'', '## Summary', '',
		'| Passage | Single-pass history | Single-pass academia | Lens cards | Failures |', '| --- | --- | --- | --- | --- |',
		...results.map(r => `| ${r.reference} | ${count(r.singlePass, 'history')} | ${count(r.singlePass, 'academic')} | ${lensSummary(r.lensCounts)} | ${r.failures.length} |`)
	];
	for (const r of results) {
		const sources = new Map(r.sources.map(s => [s.id, s]));
		out.push('', `## ${r.reference}`, '', `Took ${Math.round(r.durationMs / 1000)} s.`);
		if (r.failures.length) out.push('', 'Failures:', '', ...r.failures.map(f => `- ${oneLine(f)}`));
		out.push('', '### Single pass', '', section(r.singlePass.map(d => bullet(d, CATEGORY_LABELS[d.category], sources))));
		out.push('', '### Lens research', '', section(r.lens.map(d => {
			const label = d.lens ?? CATEGORY_LABELS[d.category];
			return bullet(d, d.fit === undefined ? label : `${label} (fit ${d.fit.toFixed(2)})`, sources);
		})));
	}
	return `${out.join('\n')}\n`;
}

/** A history result with Jev's raw answers, for a person to label (story 9, T-8). */
export interface HistoryCandidate {
	id: string;
	origin: 'record' | 'lens' | 'single-pass';
	/** `historical_record` for records, `history` for single-pass cards, the researching perspective for lens cards. */
	category: string;
	passage: JevPassage;
	note: JevNote;
	answers: Record<string, number>;
	/** Lens cards only: whether lens research kept it. */
	kept?: boolean;
}

const slug = (reference: string) => reference.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const noteHash = (note: JevNote) => createHash('sha256').update(`${note.title ?? ''}\n${note.text}`).digest('hex').slice(0, 10);

/**
 * Calibration rows for the history results a run collected. Ids come from the passage, origin and note, so the
 * same note keeps its id across runs; a repeat within the file gets `-2`, `-3`…
 */
export function historyCandidates(results: PassageReview[]): HistoryCandidate[] {
	const seen = new Map<string, number>();
	const unique = (id: string) => { const n = (seen.get(id) ?? 0) + 1; seen.set(id, n); return n === 1 ? id : `${id}-${n}`; };
	return results.flatMap(r => {
		const passage = { ...r.passage, context: r.passage.context.slice(0, 1500) };
		const rows = (origin: HistoryCandidate['origin'], items: Array<Omit<HistoryCandidate, 'id' | 'origin' | 'passage'>>) =>
			items.map((item): HistoryCandidate => ({ id: unique(`${slug(r.reference)}:${origin}:${noteHash(item.note)}`), origin, passage, ...item }));
		return [
			...rows('record', r.judged.records.map(j => ({ category: 'historical_record', note: recordNote(j.source), answers: j.answers }))),
			...rows('single-pass', r.judged.singlePass.map(j => ({ category: 'history', note: discoveryNote(j.discovery), answers: j.answers }))),
			...rows('lens', r.checks.map(c => ({ category: c.perspective, note: discoveryNote(c.discovery), answers: c.answers, kept: c.kept })))
		];
	});
}
