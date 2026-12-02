import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('$app/env/private', () => ({ CHEAPERINFERENCE_API_KEY: 'fixture-server-key', OPENAI_API_KEY: '' }));
vi.mock('#lib/redis.js', () => ({ redis: null }));
vi.mock('./limits.js', () => ({ allowStudy: vi.fn(async () => 'allowed'), allowDiscovery: vi.fn(async () => 'disabled'), allowVideoRefresh: vi.fn(async () => false), allowPaperSearch: vi.fn(async () => 'disabled'), allowJevStudy: vi.fn(async () => 'allowed') }));
vi.mock('./research-packet.js', async (actual) => ({ ...await actual<typeof import('./research-packet.js')>(), collectResearch: vi.fn(), boundPacket: vi.fn((packet: unknown) => packet) }));
vi.mock('./discoveries.js', () => ({ selectDiscoveries: vi.fn() }));
vi.mock('./lens-research.js', async (actual) => ({ ...await actual<typeof import('./lens-research.js')>(), researchLenses: vi.fn(async () => ({ discoveries: [], documents: [], historyChecked: true, failed: false })), rankDiscoveries: (items: unknown) => items }));
vi.mock('./history-check.js', () => ({ checkHistory: vi.fn(async () => true), hideUnchecked: vi.fn(), dropHistory: vi.fn(() => false) }));
vi.mock('./academic.js', async (actual) => ({ ...await actual<typeof import('./academic.js')>(), passagePapers: vi.fn(async () => ({ items: [], status: 'disabled' })) }));
vi.mock('./lesson-store.js', () => ({ savePacket: vi.fn(), PROMPT_VERSION: 'test' }));
vi.mock('./answer.js', () => ({ generateStudy: vi.fn() }));
import { boundPacket, collectResearch } from './research-packet.js';
import { selectDiscoveries } from './discoveries.js';
import { savePacket } from './lesson-store.js';
import { generateStudy } from './answer.js';
import { LENS_LIMITS, researchLenses } from './lens-research.js';
import { allowJevStudy, allowPaperSearch } from './limits.js';
import { checkHistory } from './history-check.js';
import { passagePapers } from './academic.js';
import { POST } from '../../../routes/api/study/+server';
import { fixturePacket, fixtureDiscovery } from './discovery-fixtures';
const send = (mode: string, extra: Record<string, unknown> = {}) => {
 const url = new URL('https://test.example/api/study');
 return POST({ url, locals: { ownerEmail: 'reader@example.test' }, getClientAddress: () => 'test', request: new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ passage: fixturePacket().passage, mode, style: 'standard', ...(mode === 'ask' ? { question: 'What does this mean?' } : {}), ...extra }) }) } as Parameters<typeof POST>[0]) as Promise<Response>;
};
beforeEach(() => {
 vi.clearAllMocks(); for (const key of ['EXA_API_KEY', 'YOUTUBE_API_KEY', 'OPENALEX_API_KEY']) vi.stubEnv(key, '');
 vi.mocked(collectResearch).mockResolvedValue(fixturePacket()); vi.mocked(selectDiscoveries).mockResolvedValue([fixtureDiscovery()]);
 vi.mocked(savePacket).mockImplementation(async (owner, packet, items) => ({ packetId: owner ? 'packet' : null, evidenceVersion: packet.evidenceVersion, promptVersion: '1', research: packet.research, items }));
 vi.mocked(generateStudy).mockResolvedValue({ claims: [], guide: [], answer: { text: 'Answer', sourceIds: ['bible:web'] } });
});
afterEach(() => vi.unstubAllEnvs());
it('opens reviewed discoveries and owner-scoped expansion without duplicate legacy generation', async () => {
 const response = await send('open'), body = await response.json();
 expect(response.status).toBe(200); expect(body.discoveries.items).toHaveLength(1);
 expect(body.sources.some((s: { id: string }) => s.id === 's1')).toBe(true);
 expect(savePacket).toHaveBeenCalledWith('reader@example.test', expect.anything(), expect.anything());
 expect(generateStudy).not.toHaveBeenCalled();
});
it('preserves Ask and source-only fallback when discovery review fails', async () => {
 expect((await (await send('ask')).json()).answer.text).toBe('Answer'); expect(collectResearch).not.toHaveBeenCalled();
 vi.mocked(selectDiscoveries).mockRejectedValueOnce(new Error('provider private details'));
 const body = await (await send('open')).json(); expect(body.sources.length).toBeGreaterThan(0); expect(body.claims).toEqual([]);
 expect(body.message).toContain('Source excerpts'); expect(JSON.stringify(body)).not.toContain('private details');
 expect(generateStudy).toHaveBeenCalledOnce();
});
it('gives lens research the OpenAlex key only within the paper search quota', async () => {
 vi.stubEnv('OPENALEX_API_KEY', 'oa-key');
 vi.mocked(allowPaperSearch).mockResolvedValueOnce('rate_limited');
 await send('open');
 expect(vi.mocked(researchLenses).mock.calls[0][0].openAlexKey).toBeUndefined();
 vi.mocked(allowPaperSearch).mockResolvedValueOnce('allowed');
 await send('open');
 expect(vi.mocked(researchLenses).mock.calls[1][0].openAlexKey).toBe('oa-key');
});
it('leaves no rejection unhandled when the general pass fails while the paper budget check is still running [pass 3]', async () => {
 vi.stubEnv('OPENALEX_API_KEY', 'oa-key');
 const unhandled: unknown[] = [], record = (reason: unknown) => unhandled.push(reason);
 process.on('unhandledRejection', record);
 try {
  vi.mocked(allowPaperSearch).mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve('allowed'), 20)));
  vi.mocked(selectDiscoveries).mockRejectedValueOnce(new Error('provider down'));
  const response = await send('open');
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(response.status).toBe(200);
  expect((await response.json()).sources.length).toBeGreaterThan(0);
  expect(vi.mocked(researchLenses).mock.calls[0][0].openAlexKey).toBe('oa-key');
  expect(unhandled).toEqual([]);
 } finally { process.off('unhandledRejection', record); }
});
it('caps each lens in streamed snapshots, not only in the finished study', async () => {
 const cards = Array.from({ length: LENS_LIMITS.cardsPerLens + 2 }, (_, i) => ({ ...fixtureDiscovery(), id: `econ${i}`, category: 'history' as const, lens: 'Economics' as const, fit: i / 10 }));
 vi.mocked(researchLenses).mockImplementationOnce(async (_input, onLens) => { onLens?.({ discoveries: cards, documents: [], failed: false } as unknown as Parameters<NonNullable<typeof onLens>>[0]); return { discoveries: cards.slice(-LENS_LIMITS.cardsPerLens), documents: [], historyChecked: true, failed: false }; });
 const events = (await (await send('open', { stream: true })).text()).trim().split('\n').map(line => JSON.parse(line));
 const snapshots = events.filter(e => e.type === 'progress' && e.result.discoveries);
 expect(snapshots.length).toBeGreaterThan(0);
 for (const s of snapshots) expect(s.result.discoveries.items.filter((d: { lens?: string }) => d.lens === 'Economics').length).toBeLessThanOrEqual(LENS_LIMITS.cardsPerLens);
});
it('keeps the passage scripture in the bounded packet even when no discovery cites it [final2]', async () => {
 vi.mocked(selectDiscoveries).mockResolvedValueOnce([]);
 await send('open');
 const keep = vi.mocked(boundPacket).mock.calls[0][1];
 expect(keep?.has('s1')).toBe(true);
});
const scholarly = () => ({ ...fixturePacket(), research: { ...fixturePacket().research, scholarship: 'complete' as const } });
// Value: protects=Jev daily budget gate fails_when=a denied budget still runs lens research or reports History as checked why_new=final5 review
it('skips lens research and hides History when the Jev study budget is spent [final5]', async () => {
 vi.mocked(allowJevStudy).mockResolvedValueOnce('rate_limited');
 vi.mocked(collectResearch).mockResolvedValueOnce(scholarly());
 const body = await (await send('open')).json();
 expect(researchLenses).not.toHaveBeenCalled(); expect(checkHistory).not.toHaveBeenCalled(); expect(allowJevStudy).toHaveBeenCalledOnce();
 expect(body.discovery.history).toBe('rate_limited'); expect(body.discovery.sources).toBe('partial');
});
// Value: protects=Academia status honesty fails_when=a refused paper search still reports papers as complete why_new=final5 review
it('reports papers as partial when the paper search budget refused this run [final5]', async () => {
 vi.stubEnv('OPENALEX_API_KEY', 'oa-key');
 vi.mocked(allowPaperSearch).mockResolvedValueOnce('rate_limited');
 vi.mocked(passagePapers).mockResolvedValueOnce({ items: [], status: 'complete' });
 expect((await (await send('open')).json()).discovery.papers).toBe('partial');
});
// Value: protects=Sources status honesty fails_when=a failed lens search still reports sources as complete why_new=final5 review
it('reports sources as partial when a lens search failed [final5]', async () => {
 vi.mocked(collectResearch).mockResolvedValueOnce(scholarly());
 vi.mocked(researchLenses).mockResolvedValueOnce({ discoveries: [], documents: [], historyChecked: true, failed: true });
 expect((await (await send('open')).json()).discovery.sources).toBe('partial');
});
it('retains validated previews without expansion when storage is unavailable', async () => {
 vi.mocked(savePacket).mockRejectedValueOnce(new Error('storage unavailable'));
 const body = await (await send('open')).json(); expect(body.discoveries.packetId).toBeNull(); expect(body.discoveries.items).toHaveLength(1);
});
