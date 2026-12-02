import { afterEach, expect, it, vi } from 'vitest';
vi.mock('./limits.js', () => ({ allowDiscovery: vi.fn().mockResolvedValue('allowed'), allowLensSearch: vi.fn().mockResolvedValue('allowed') }));
import { allowDiscovery, allowLensSearch } from './limits.js';
import { boundPacket, collectResearch, EXA_CONCURRENCY, extendResearch, foundationDocuments, researchHostAllowed } from './research-packet';
import { fixturePacket } from './discovery-fixtures';
const passage = { book: 18, chapter: 82, firstVerse: 1, lastVerse: 8 };
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
it('rejects spoofed hosts, credentials and non-HTTPS evidence locations', () => {
 expect(researchHostAllowed('https://www.metmuseum.org/art/1')).toBe(true);
 for (const url of ['https://metmuseum.org.evil.test/item', 'http://127.0.0.1/', 'https://user:pass@metmuseum.org/']) expect(researchHostAllowed(url)).toBe(false);
});
it('strips markdown quotation markers from excerpts, so a quote of the page matches its text', async () => {
 vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ results: [{ title: 'Ruth 2', url: 'https://bibleodyssey.org/ruth', text: '> The chapter begins at the time of the\n> barley harvest.\n>\n> > Nested line.' }] }))));
 const [doc] = await foundationDocuments('Ruth 2:2', 'fixture', AbortSignal.timeout(1000));
 expect(doc.source.excerpt).toBe('The chapter begins at the time of the\nbarley harvest.\n\nNested line.');
});
it('keeps forum questions and news leads out of factual evidence and charges every search', async () => {
 const fetcher = vi.fn().mockImplementation(async (_url, options) => {
  const body = JSON.parse(options.body);
  const host = body.includeDomains.includes('reddit.com') ? 'reddit.com' : body.includeDomains.includes('sciencedaily.com') ? 'sciencedaily.com' : 'bibleodyssey.org';
  return new Response(JSON.stringify({ results: [{ title: 'A related question', url: `https://${host}/example`, text: 'Evidence concerning an ancient assembly and its literary setting.' }] }));
 });
 vi.stubGlobal('fetch', fetcher);
 const result = await collectResearch(passage, [], 'test', 'fixture', AbortSignal.timeout(1000));
 expect(result.documents).toHaveLength(1);
 expect(result.questions).toHaveLength(1);
 expect(result.news).toHaveLength(1);
 expect(result.research).toEqual({ scholarship: 'complete', questions: 'complete', news: 'complete' });
 expect(allowDiscovery).toHaveBeenCalledTimes(3);
});
it('keeps Exa searches under its rate limit by running only a few at once', async () => {
 let open = 0, most = 0;
 vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => {
  open++; most = Math.max(most, open);
  await new Promise(resolve => setTimeout(resolve, 5));
  open--;
  return new Response(JSON.stringify({ results: [] }));
 }));
 await Promise.all(Array.from({ length: 10 }, (_, i) => foundationDocuments(`question ${i}`, 'key', AbortSignal.timeout(1000))));
 expect(EXA_CONCURRENCY).toBe(3);
 expect(most).toBe(EXA_CONCURRENCY);
});
it('reports disabled research without making external calls', async () => {
 const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
 const packet = await collectResearch(passage, [], 'test', undefined, AbortSignal.timeout(1000));
 expect(packet.research.scholarship).toBe('disabled');
 expect(fetcher).not.toHaveBeenCalled();
});
it('reserves room for external evidence even when many local notes exist', async () => {
 const source = { id: 'local', title: 'Local', author: 'Fixture', kind: 'study_note' as const, tradition: null, scope: 'related' as const, url: '/read', location: 'Fixture', license: 'Original', excerpt: 'local '.repeat(1000) };
 vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ results: [{ url: 'https://bibleodyssey.org/new', title: 'New evidence', text: 'New evidence '.repeat(1000) }] }))));
 const packet = await collectResearch(passage, Array.from({ length: 30 }, (_, i) => ({ ...source, id: `local${i}` })), 'test', 'key', AbortSignal.timeout(1000));
 expect(packet.documents.some(d => d.source.url === 'https://bibleodyssey.org/new')).toBe(true);
 expect(packet.documents.length).toBeLessThanOrEqual(16);
 expect(packet.documents.reduce((n, d) => n + d.source.excerpt.length, 0)).toBeLessThanOrEqual(48000);
});
it('ignores malformed provider fields instead of losing the local evidence', async () => {
 vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify({ results: [null, { url: 'https://bibleodyssey.org/example', title: {}, author: [], text: 12, highlights: [null, 'A usable evidence excerpt.'] }] }))));
 const packet = await collectResearch(passage, [], 'reader', 'key', AbortSignal.timeout(1000));
 expect(packet.documents[0].source.excerpt).toBe('A usable evidence excerpt.');
 expect(packet.documents[0].source.title).toBe('bibleodyssey.org');
});
it('groups records that report the same DOI without inventing identifiers', async () => {
 vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify({ results: [
  { url: 'https://bibleodyssey.org/first', text: 'A scholarly source excerpt.', doi: '10.1234/Example' },
  { url: 'https://asor.org/second', text: 'Another copy of the same work.', doi: 'https://doi.org/10.1234/example' }
 ] }))));
 const packet = await collectResearch(passage, [], 'reader', 'key', AbortSignal.timeout(1000));
 expect(packet.documents).toHaveLength(1);
 expect(packet.documents[0].originalWork).toBe('doi:10.1234/example');
});

it('keeps every cited document even when two report the same work', () => {
 const packet = fixturePacket();
 const [first] = packet.documents;
 const copy = { ...first, source: { ...first.source, id: `${first.source.id}-copy` } };
 const bounded = boundPacket({ ...packet, documents: [first, copy] }, new Set([first.source.id, copy.source.id]));
 expect(bounded.documents.map(d => d.source.id)).toEqual([first.source.id, copy.source.id]);
});

it('keeps a discovery\'s cited documents when it extends research, even two copies of one work', async () => {
 const packet = fixturePacket();
 const [first] = packet.documents;
 const copy = { ...first, source: { ...first.source, id: `${first.source.id}-copy` } };
 const unit = (id: string) => ({ id, text: 'A claim.', basis: 'history' as const, sourceIds: [first.source.id, copy.source.id] });
 const discovery = { id: 'd', category: 'history' as const, title: unit('t'), explanation: [unit('e')], payoff: unit('p') } as unknown as Parameters<typeof extendResearch>[1];
 const extended = await extendResearch({ ...packet, documents: [first, copy] }, discovery, 'reader', undefined, AbortSignal.timeout(1000));
 expect(extended.documents.map(d => d.source.id)).toEqual([first.source.id, copy.source.id]);
});

it('charges each lens search against the global search budget, and skips Exa when it is spent [D6]', async () => {
 const fetcher = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ results: [] })));
 vi.stubGlobal('fetch', fetcher);
 vi.mocked(allowLensSearch).mockResolvedValueOnce('rate_limited');
 await expect(foundationDocuments('Psalm 82 courts', 'key', AbortSignal.timeout(1000))).rejects.toThrow('search rate_limited');
 expect(fetcher).not.toHaveBeenCalled();
 expect(await foundationDocuments('Psalm 82 courts', 'key', AbortSignal.timeout(1000))).toEqual([]);
 expect(allowLensSearch).toHaveBeenCalledTimes(2);
 expect(fetcher).toHaveBeenCalledOnce();
});

it('puts new evidence ahead of old uncited documents when it extends research [D6]', async () => {
 const packet = fixturePacket();
 const [first] = packet.documents;
 const old = Array.from({ length: 15 }, (_, i) => ({ ...first, source: { ...first.source, id: `old${i}`, excerpt: 'Old evidence.' }, originalWork: `old${i}` }));
 const unit = (id: string) => ({ id, text: 'A claim.', basis: 'history' as const, sourceIds: [first.source.id] });
 const discovery = { id: 'd', category: 'history' as const, title: unit('t'), explanation: [unit('e')], payoff: unit('p') } as unknown as Parameters<typeof extendResearch>[1];
 vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify({ results: [{ url: 'https://bibleodyssey.org/new', title: 'New', text: 'New evidence.' }] }))));
 const extended = await extendResearch({ ...packet, documents: [first, ...old] }, discovery, 'reader', 'key', AbortSignal.timeout(1000));
 expect(extended.documents.some(d => d.source.url === 'https://bibleodyssey.org/new')).toBe(true);
 expect(extended.documents[0].source.id).toBe(first.source.id);
});

it('keeps one copy of a document listed twice, cited or not [D6]', () => {
 const packet = fixturePacket();
 const [first] = packet.documents;
 expect(boundPacket({ ...packet, documents: [first, first] }).documents).toHaveLength(1);
 expect(boundPacket({ ...packet, documents: [first, first] }, new Set([first.source.id])).documents).toHaveLength(1);
});

it('keeps the full copy of a document listed twice over its earlier trimmed copy, at its first position [pass 3]', () => {
 const packet = fixturePacket();
 const [first] = packet.documents;
 const long = { ...first, source: { ...first.source, excerpt: 'ab'.repeat(3000) } };
 const short = { ...first, source: { ...first.source, excerpt: long.source.excerpt.slice(0, 3000) } };
 for (const keep of [new Set<string>(), new Set([first.source.id])]) {
  const [doc] = boundPacket({ ...packet, documents: [short, long] }, keep).documents;
  expect(doc.source.excerpt).toBe(long.source.excerpt);
 }
});

it('keeps both excerpts of a cited document listed twice with different text [final2]', () => {
 const packet = fixturePacket();
 const [first] = packet.documents;
 const one = { ...first, source: { ...first.source, excerpt: 'Law and custom: a gleaner kept what she gathered.' } };
 const two = { ...first, source: { ...first.source, excerpt: 'Labor: harvest households hired day laborers.' } };
 const [doc] = boundPacket({ ...packet, documents: [one, two] }, new Set([first.source.id])).documents;
 expect(doc.source.excerpt).toContain(one.source.excerpt);
 expect(doc.source.excerpt).toContain(two.source.excerpt);
});

it('keeps every joined excerpt of a cited document, however long, so no verified quote is cut [final3]', () => {
 const packet = fixturePacket();
 const [first] = packet.documents;
 const copies = ['a', 'b', 'c'].map(c => ({ ...first, source: { ...first.source, excerpt: `${c.repeat(5990)} quote ${c}` } }));
 const [doc] = boundPacket({ ...packet, documents: copies }, new Set([first.source.id])).documents;
 for (const copy of copies) expect(doc.source.excerpt).toContain(copy.source.excerpt);
});

it('lets a cancelled search leave the Exa queue without waiting for a slot [D6]', async () => {
 const held: ((response: Response) => void)[] = [];
 const fetcher = vi.fn().mockImplementation(() => new Promise<Response>(resolve => held.push(resolve)));
 vi.stubGlobal('fetch', fetcher);
 const running = Array.from({ length: EXA_CONCURRENCY }, (_, i) => foundationDocuments(`held ${i}`, 'key', AbortSignal.timeout(5000)));
 await vi.waitFor(() => expect(held).toHaveLength(EXA_CONCURRENCY));
 const controller = new AbortController();
 const queued = foundationDocuments('queued', 'key', controller.signal);
 await new Promise(resolve => setTimeout(resolve, 0));
 controller.abort(new Error('cancelled'));
 await expect(queued).rejects.toThrow('cancelled');
 expect(held).toHaveLength(EXA_CONCURRENCY);
 for (const resolve of held) resolve(new Response(JSON.stringify({ results: [] })));
 await Promise.all(running);
 fetcher.mockImplementation(async () => new Response(JSON.stringify({ results: [] })));
 expect(await foundationDocuments('later', 'key', AbortSignal.timeout(1000))).toEqual([]);
 expect(fetcher).toHaveBeenCalledTimes(EXA_CONCURRENCY + 1);
});
