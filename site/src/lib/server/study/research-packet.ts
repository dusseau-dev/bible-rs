import { createHash } from 'node:crypto';
import type { Discovery, DiscoveryBundle, ResearchImage } from '#lib/read/discoveries.js';
import type { StudyPassage, StudySource } from '#lib/read/study.js';
import { passageLabel, traditionForDomain } from './evidence.js';
import { allowDiscovery, allowLensSearch } from './limits.js';
import { approvedImages } from './research-images.js';

const FOUNDATION = ['bibleodyssey.org', 'ccel.org', 'oyc.yale.edu', 'bible.usccb.org', 'oca.org', 'sefaria.org', 'metmuseum.org', 'britishmuseum.org', 'imj.org.il', 'asor.org', 'thetorah.com', 'biblicalarchaeology.org', 'penelope.uchicago.edu'];
const QUESTIONS = ['reddit.com', 'forums.crosswalk.com'];
const NEWS = ['archaeology.org', 'sciencedaily.com'];
export interface ResearchDocument {
 source: StudySource; role: 'foundation' | 'lead'; contentLevel: 'excerpt' | 'abstract' | 'full';
 publishedAt: string | null; retrievedAt: string; originalWork: string;
 reuse: { license: string; licenseUrl: string | null };
}
export interface ResearchLead { title: string; url: string; publishedAt: string | null }
export interface SupportRecord { unitId: string; supports: Array<{ sourceId: string; quote: string }> }
export interface ResearchPacket {
 reviews?: SupportRecord[];
 passage: StudyPassage; documents: ResearchDocument[]; questions: ResearchLead[]; news: ResearchLead[];
 images: ResearchImage[]; research: DiscoveryBundle['research']; retrievedAt: string; evidenceVersion: string;
}
interface Hit { doi?: string; url?: string; title?: string; author?: string; text?: string; highlights?: string[]; publishedDate?: string; }
function normalizeHit(value: unknown): Hit | null {
 if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
 const raw = value as Record<string, unknown>;
 if (typeof raw.url !== 'string') return null;
 const field = (name: string) => typeof raw[name] === 'string' ? raw[name] as string : undefined;
 return { doi: field('doi'), url: raw.url, title: field('title'), author: field('author'), text: field('text'), publishedDate: field('publishedDate'), highlights: Array.isArray(raw.highlights) ? raw.highlights.filter((v): v is string => typeof v === 'string') : [] };
}
function allowed(url: string, domains: string[]): boolean {
 try { const u = new URL(url); return u.protocol === 'https:' && !u.username && !u.password && !u.port && domains.some(d => u.hostname === d || u.hostname.endsWith(`.${d}`)); } catch { return false; }
}
export const researchHostAllowed = (url: string) => allowed(url, FOUNDATION);
function canonical(url: string): string { const u = new URL(url); u.hash = ''; for (const k of [...u.searchParams.keys()]) if (k.startsWith('utm_')) u.searchParams.delete(k); return u.href; }
/** The passage's own scripture text, which every bounded packet keeps however much the searches return. */
export const scriptureIds = (packet: ResearchPacket) => packet.documents.filter(d => d.source.kind === 'scripture').map(d => d.source.id);
const joinExcerpts = (a: string, b: string) => a.includes(b) ? a : b.includes(a) ? b : `${a}\n…\n${b}`;
/**
 * One document per source id, at its first position. Copies with different text (another search's excerpt of the same
 * source) are joined, so no copy's verified quote is lost; a copy that is part of another (a trimmed one) adds nothing.
 */
export function mergeDocuments(documents: readonly ResearchDocument[]): ResearchDocument[] {
 const byId = new Map<string, ResearchDocument>();
 for (const d of documents) {
  const kept = byId.get(d.source.id);
  byId.set(d.source.id, kept ? { ...kept, source: { ...kept.source, excerpt: joinExcerpts(kept.source.excerpt, d.source.excerpt) } } : d);
 }
 return [...byId.values()];
}
/**
 * Bounds a packet to 16 documents and 48,000 characters. Documents in `keep` (cited, or the passage's scripture) always
 * stay first with their whole merged excerpt, so no verified quote is cut. Each copy is already bounded (6,000 characters from
 * Exa, 3,000 from the foundation sources) and the number of searches is bounded. Copies of one document are merged
 * (`mergeDocuments`).
 */
export function boundPacket(packet: ResearchPacket, keep: ReadonlySet<string> = new Set()): ResearchPacket {
 let remaining = 48_000;
 const unique = mergeDocuments(packet.documents), seen = new Set<string>();
 const ordered = [...unique.filter(d => keep.has(d.source.id)), ...unique.filter(d => !keep.has(d.source.id))];
 const documents = ordered.flatMap(d => {
  const identity = d.originalWork;
  const kept = keep.has(d.source.id);
  if ((!kept && seen.has(identity)) || !d.source.excerpt.trim() || (!kept && (!remaining || seen.size >= 16))) return [];
  seen.add(identity);
  const excerpt = kept ? d.source.excerpt : d.source.excerpt.slice(0, Math.min(6000, remaining)); remaining = Math.max(0, remaining - excerpt.length);
  return [{ ...d, source: { ...d.source, excerpt } }];
 });
 const images = packet.images.filter(i => documents.some(d => d.source.id === i.sourceId));
 const evidenceVersion = createHash('sha256').update(JSON.stringify({ documents: documents.map(({ retrievedAt: _time, ...d }) => d), images })).digest('hex');
 return { ...packet, documents, images, evidenceVersion };
}
/** Exa returns pages as markdown; a line's quotation markers are not part of the text a reviewer quotes. */
const plain = (text: string) => text.replace(/^[ \t]*(?:>[ \t]?)+/gmu, '');
function documents(hits: Hit[], at: string): ResearchDocument[] {
 return hits.filter(h => typeof h.url === 'string' && researchHostAllowed(h.url)).flatMap(h => {
  const doi = h.doi?.replace(/^https:\/\/doi\.org\//i, '').trim().toLowerCase();
  const url = canonical(h.url!), excerpt = plain(h.text || h.highlights?.join(' … ') || '').trim().slice(0, 6000);
  if (!excerpt) return [];
  return [{ source: { id: `research:${createHash('sha256').update(url).digest('hex').slice(0, 20)}`, title: (h.title || new URL(url).hostname).slice(0, 200), author: (h.author || new URL(url).hostname).slice(0, 150), kind: 'academic' as const, tradition: traditionForDomain(url), scope: 'related' as const, url, location: 'Retrieved excerpt; passage relevance requires review', license: 'Link and limited excerpt', excerpt }, role: 'foundation' as const, contentLevel: 'excerpt' as const, publishedAt: h.publishedDate || null, retrievedAt: at, originalWork: doi && /^10\.\d{4,9}\/\S+$/.test(doi) ? `doi:${doi}` : url, reuse: { license: 'Link and limited excerpt', licenseUrl: null } }];
 });
}
/** Exa answers 429 when a lens study fires ~20 searches at once, so searches share a few slots. */
export const EXA_CONCURRENCY = 3;
let exaOpen = 0;
const exaWaiting: Array<() => void> = [];
async function exaSlot<T>(run: () => Promise<T>, signal: AbortSignal): Promise<T> {
 signal.throwIfAborted();
 if (exaOpen < EXA_CONCURRENCY) exaOpen++;
 // A cancelled study leaves the queue instead of waiting for a slot it no longer needs.
 else await new Promise<void>((resolve, reject) => {
  const wake = () => { signal.removeEventListener('abort', abort); resolve(); };
  const abort = () => { exaWaiting.splice(exaWaiting.indexOf(wake), 1); reject(signal.reason); };
  exaWaiting.push(wake); signal.addEventListener('abort', abort, { once: true });
 });
 try { return await run(); }
 finally { const next = exaWaiting.shift(); if (next) next(); else exaOpen--; }
}
function exaSearch(query: string, domains: string[], key: string, signal: AbortSignal, leads = false, size = { results: 6, characters: 6000 }): Promise<Hit[]> {
 return exaSlot(async () => {
 signal.throwIfAborted();
 const response = await fetch('https://api.exa.ai/search', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key }, signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]), body: JSON.stringify({ query, type: 'lite', numResults: size.results, includeDomains: domains, ...(leads ? {} : { contents: { text: { maxCharacters: size.characters, includeHtmlTags: false }, highlights: true } }) }) });
 if (!response.ok) throw new Error(`http ${response.status}`);
 const data = await response.json();
 return Array.isArray(data.results) ? data.results.slice(0, size.results).map(normalizeHit).filter((h: Hit | null): h is Hit => !!h && allowed(h.url!, domains)) : [];
 }, signal);
}
async function search(query: string, domains: string[], address: string, key: string | undefined, signal: AbortSignal, leads = false): Promise<{ hits: Hit[]; status: DiscoveryBundle['research']['scholarship'] }> {
 if (!key) return { hits: [], status: 'disabled' };
 const grant = await allowDiscovery(address);
 if (grant !== 'allowed') return { hits: [], status: grant };
 try { return { hits: await exaSearch(query, domains, key, signal, leads), status: 'complete' }; }
 catch { return { hits: [], status: 'failed' }; }
}
/**
 * Foundation documents for one research question (story 13). The study already holds a discovery grant;
 * each search is charged to a global daily cap of 600 lens searches. Three short results keep the packet small.
 */
export async function foundationDocuments(query: string, key: string, signal: AbortSignal): Promise<ResearchDocument[]> {
 const grant = await allowLensSearch();
 if (grant !== 'allowed') throw new Error(`search ${grant}`);
 return documents(await exaSearch(query, FOUNDATION, key, signal, false, { results: 3, characters: 3000 }), new Date().toISOString());
}
export async function collectResearch(passage: StudyPassage, localSources: StudySource[], address: string, key: string | undefined, signal: AbortSignal): Promise<ResearchPacket> {
 const label = passageLabel(passage), at = new Date().toISOString(), media = approvedImages(passage);
 const [scholarship, questions, news] = await Promise.all([
  search(`${label} historical context literary structure manuscript original language scholarly evidence`, FOUNDATION, address, key, signal),
  search(`${label} questions misunderstanding interpretation`, QUESTIONS, address, key, signal, true),
  search(`${label} archaeological research manuscript discovery`, NEWS, address, key, signal, true)
 ]);
 const lead = (hits: Hit[]): ResearchLead[] => hits.map(h => ({ title: (h.title || '').slice(0, 200), url: h.url!, publishedAt: h.publishedDate || null }));
 const local = (source: StudySource): ResearchDocument => ({ source, role: 'foundation', contentLevel: 'excerpt', publishedAt: null, retrievedAt: at, originalWork: source.id, reuse: { license: source.license, licenseUrl: null } });
 const selected = localSources.filter(s => s.kind === 'scripture').slice(0, 3);
 const retained = [...selected.map(local), ...media.sources.map(local), ...documents(scholarship.hits, at), ...localSources.filter(s => !selected.includes(s)).map(local)];
 return boundPacket({ passage, documents: retained, questions: lead(questions.hits), news: lead(news.hits), images: media.images, retrievedAt: at, evidenceVersion: '', research: { scholarship: scholarship.status, questions: questions.status, news: news.status } });
}
export async function extendResearch(packet: ResearchPacket, discovery: Discovery, address: string, key: string | undefined, signal: AbortSignal): Promise<ResearchPacket> {
 const found = await search(`${passageLabel(packet.passage)} ${discovery.title.text} evidence alternative interpretation`, FOUNDATION, address, key, signal);
 // Excerpts are sufficient when supplied; contents is reserved for server-discovered records without text.
 const urls = found.hits.filter(h => !h.text && !h.highlights?.length).map(h => h.url!).slice(0, 4);
 let extra: Hit[] = [];
 if (key && urls.length && await allowDiscovery(address) === 'allowed') {
  try {
   const response = await fetch('https://api.exa.ai/contents', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key }, signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]), body: JSON.stringify({ urls, text: { maxCharacters: 6000, includeHtmlTags: false } }) });
   if (response.ok) { const data = await response.json(); extra = Array.isArray(data.results) ? data.results.slice(0, 4).map(normalizeHit).filter((h: Hit | null): h is Hit => !!h && urls.includes(h.url!)) : []; }
  } catch { /* Retain previously reviewed evidence. */ }
 }
 const cited = new Set([discovery.title, ...discovery.explanation, discovery.payoff].flatMap(u => u.sourceIds));
 return boundPacket({ ...packet, documents: [...documents([...found.hits, ...extra], new Date().toISOString()), ...packet.documents] }, cited);
}
