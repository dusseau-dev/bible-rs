import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('./answer.js', () => ({ requestJson: vi.fn() }));
import { requestJson } from './answer.js';
import { quoteOccurs, reviewUnits } from './evidence-review';
import type { ResearchPacket } from './research-packet';
import type { EvidenceUnit } from '#lib/read/discoveries.js';
const unit: EvidenceUnit = { id: 'u', text: 'The inscription names the governor.', sourceIds: ['s'], basis: 'history', tradition: null };
const packet = { documents: [{ role: 'foundation', source: { id: 's', excerpt: 'The inscription names the governor.', kind: 'historical_record' } }] } as ResearchPacket;
const verdict = { unitId: 'u', supported: true, basisSupported: true, supports: [{ sourceId: 's', quote: 'names the governor' }] };
beforeEach(() => vi.clearAllMocks());
it('matches normalized actual excerpts, rejecting invented or trivial quotations', () => {
 expect(quoteOccurs('The inscription names the governor.', 'names the governor')).toBe(true);
 expect(quoteOccurs('The inscription names the governor.', 'records the trial')).toBe(false);
 expect(quoteOccurs('The inscription names the governor.', 'the')).toBe(false);
});
it('matches quotes the reviewer wrapped in quotation marks, recased or shortened with an ellipsis', () => {
 const excerpt = 'Liberty to glean behind the reapers, though common, was not a right that could be claimed. She said, “Go, my daughter.”';
 expect(quoteOccurs(excerpt, '“liberty to glean behind the reapers ... was not a right”')).toBe(true);
 expect(quoteOccurs(excerpt, 'Liberty to glean behind the reapers… could be claimed')).toBe(true);
 expect(quoteOccurs(excerpt, 'She said, "Go, my daughter."')).toBe(true);
 expect(quoteOccurs(excerpt, 'was not a right ... liberty to glean behind the reapers')).toBe(false);
 expect(quoteOccurs(excerpt, 'liberty to glean ... was a right owed to every widow')).toBe(false);
});
it('rejects an ellipsis quote stitched from fragments shorter than 8 characters', () => {
 const excerpt = 'Liberty to glean behind the reapers, though common, was not a right that could be claimed.';
 expect(quoteOccurs(excerpt, 'liberty to glean behind ... reapers,')).toBe(true);
 expect(quoteOccurs(excerpt, 'liberty to glean behind the reapers ... a right')).toBe(false);
 expect(quoteOccurs(excerpt, 'liberty to glean behind the reapers ... not')).toBe(false);
});
// Value: protects=a malformed review is a failure, not "nothing supported"; fails_when=a missing assessments array resolves to an empty set; why_new=final5 review
it('rejects a review without an assessments array, but accepts a real empty one [final5]', async () => {
 vi.mocked(requestJson).mockResolvedValue({});
 await expect(reviewUnits([{ ...unit }], packet, 'key', AbortSignal.timeout(1000))).rejects.toThrow('malformed evidence review');
 vi.mocked(requestJson).mockResolvedValue({ assessments: [] });
 expect(await reviewUnits([{ ...unit }], packet, 'key', AbortSignal.timeout(1000))).toEqual(new Set());
});
it('keeps verified support from an uncited document as a citation, and rejects an invented quote [D6]', async () => {
 const both = { ...packet, documents: [...packet.documents, { role: 'foundation', source: { id: 'other', excerpt: 'Another source also names the governor.', kind: 'academic' } }] } as ResearchPacket;
 const extra = { sourceId: 'other', quote: 'Another source also names' };
 const cited = { ...unit, sourceIds: [...unit.sourceIds] };
 vi.mocked(requestJson).mockResolvedValue({ assessments: [{ ...verdict, supports: [...verdict.supports, extra] }] });
 expect(await reviewUnits([cited], both, 'key', AbortSignal.timeout(1000))).toEqual(new Set(['u']));
 expect(cited.sourceIds).toEqual(['s', 'other']);
 expect(both.reviews).toEqual([{ unitId: 'u', supports: [...verdict.supports, extra] }]);
 vi.mocked(requestJson).mockResolvedValue({ assessments: [{ ...verdict, supports: [...verdict.supports, { ...extra, quote: 'an invented sentence about taxes' }] }] });
 expect((await reviewUnits([{ ...unit, sourceIds: [...unit.sourceIds] }], both, 'key', AbortSignal.timeout(1000))).size).toBe(0);
});
it('drops a citation the reviewer could not quote, keeping the unit when a quoted source backs it', async () => {
 const both = { ...packet, documents: [...packet.documents, { role: 'foundation', source: { id: 'other', excerpt: 'An unrelated excerpt about harvest customs.', kind: 'academic' } }, { role: 'lead', source: { id: 'forum', excerpt: 'A forum post.', kind: 'forum' } }] } as ResearchPacket;
 const citesThree = { ...unit, sourceIds: ['s', 'other', 'forum'] };
 vi.mocked(requestJson).mockResolvedValue({ assessments: [verdict] });
 expect(await reviewUnits([citesThree], both, 'key', AbortSignal.timeout(1000))).toEqual(new Set(['u']));
 expect(citesThree.sourceIds).toEqual(['s']);
 expect(both.reviews).toEqual([{ unitId: 'u', supports: verdict.supports }]);
 const citesOther = { ...unit, sourceIds: ['other'] };
 expect((await reviewUnits([citesOther], both, 'key', AbortSignal.timeout(1000))).size).toBe(1);
 expect(citesOther.sourceIds).toEqual(['s']);
});
it('tells the reviewer to judge a labelled inference by its premises, not to demand it verbatim', async () => {
 vi.mocked(requestJson).mockResolvedValue({ assessments: [verdict] });
 await reviewUnits([unit], packet, 'key', AbortSignal.timeout(1000));
 expect(vi.mocked(requestJson).mock.calls[0][1]).toMatch(/basis=inference.*premises/su);
});
it('accepts support only with an exact, complete and unique reviewer verdict', async () => {
 vi.mocked(requestJson).mockResolvedValue({ assessments: [verdict] });
 expect(await reviewUnits([unit], packet, 'key', AbortSignal.timeout(1000))).toEqual(new Set(['u']));
 for (const assessments of [[verdict, verdict], [], [{ ...verdict, supported: false }], [{ ...verdict, supports: [{ sourceId: 's', quote: 'records the trial' }] }]]) {
  vi.mocked(requestJson).mockResolvedValue({ assessments });
  expect((await reviewUnits([unit], packet, 'key', AbortSignal.timeout(1000))).size).toBe(0);
 }
});
it('rejects forum-only support and a reviewer that does not support the asserted basis', async () => {
 vi.mocked(requestJson).mockResolvedValue({ assessments: [verdict] });
 expect((await reviewUnits([unit], { ...packet, documents: [{ ...packet.documents[0], role: 'lead' }] }, 'key', AbortSignal.timeout(1000))).size).toBe(0);
 vi.mocked(requestJson).mockResolvedValue({ assessments: [{ ...verdict, basisSupported: false }] });
 expect((await reviewUnits([{ ...unit, text: 'He secretly wanted power.' }], packet, 'key', AbortSignal.timeout(1000))).size).toBe(0);
});
