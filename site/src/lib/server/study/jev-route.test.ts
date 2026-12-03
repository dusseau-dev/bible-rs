import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const jev = vi.hoisted(() => ({ askNouls: vi.fn() }));
vi.mock('./jev.js', async (original) => ({ ...(await original<typeof import('./jev.js')>()), askNouls: jev.askNouls }));
const limits = vi.hoisted(() => ({ allowJevCheck: vi.fn() }));
vi.mock('./limits.js', () => limits);
import { JevBadAnswer, JevUnavailable } from './jev.js';
import { POST } from '../../../routes/api/study/jev/+server';

const TOKEN = 't'.repeat(32);
const KEY = 'ts-secret-key';
const send = (body: unknown, headers: Record<string, string> = { authorization: `Bearer ${TOKEN}` }, type: string | null = 'application/json') => {
	const url = new URL('https://private.example/api/study/jev');
	const init: RequestInit = { method: 'POST', headers: { ...(type ? { 'content-type': type } : {}), ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) };
	return POST({ url, request: new Request(url, init) } as Parameters<typeof POST>[0]) as Promise<Response>;
};
const questions = { a_1: 'Is it?' };

beforeEach(() => { vi.stubEnv('JEV_CHECK_TOKEN', TOKEN); vi.stubEnv('TYPESAFE_API_KEY', KEY); jev.askNouls.mockReset(); limits.allowJevCheck.mockReset().mockResolvedValue('allowed'); });
afterEach(() => vi.unstubAllEnvs());

describe('req 1: enablement and auth', () => {
	it.each([['unset', ''], ['shorter than 32', 'x'.repeat(31)]])('404 when the token is %s', async (_n, value) => {
		vi.stubEnv('JEV_CHECK_TOKEN', value);
		const response = await send({ fingerprint: true }, { authorization: `Bearer ${value}` });
		expect(response.status).toBe(404); expect(await response.json()).toEqual({ error: 'Not found' });
		expect(response.headers.get('cache-control')).toBe('no-store');
	});
	it('401 for a missing, wrong, non-bearer or empty ("Bearer ") token', async () => {
		for (const headers of [{} as Record<string, string>, { authorization: `Bearer ${'u'.repeat(32)}` }, { authorization: TOKEN }, { authorization: 'Bearer ' }]) {
			const response = await send({ fingerprint: true }, headers);
			expect(response.status).toBe(401); expect(await response.json()).toEqual({ error: 'Unauthorized' });
			expect(response.headers.get('cache-control')).toBe('no-store');
		}
		expect(jev.askNouls).not.toHaveBeenCalled();
	});
});

describe('req 1: body checks', () => {
	it('415 without a JSON content type', async () => { expect((await send({ fingerprint: true }, undefined, 'text/plain')).status).toBe(415); });
	it('413 above 64,000 bytes', async () => { expect((await send('x'.repeat(64_001))).status).toBe(413); });
	it('400 for invalid JSON and for other shapes', async () => {
		for (const body of ['{', 'null', '[]', '{}', '{"fingerprint":false}']) expect((await send(body)).status).toBe(400);
	});
});

describe('req 1: question validation', () => {
	const invalid = (q: unknown) => send({ state: {}, questions: q });
	it.each([
		['none', {}],
		['more than 40', Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`q${i}`, 'x']))],
		['an uppercase name', { Bad: 'x' }],
		['a name starting with a digit', { '1a': 'x' }],
		['a name over 41 characters', { ['a'.repeat(42)]: 'x' }],
		['an empty instruction', { a: '' }],
		['a non-string instruction', { a: 3 }],
		['an instruction over 4000 characters', { a: 'x'.repeat(4001) }],
		['an array', ['x']],
		['a string', 'x']
	])('400 Invalid questions for %s', async (_n, q) => {
		const response = await invalid(q);
		expect(response.status).toBe(400); expect(await response.json()).toEqual({ error: 'Invalid questions' });
		expect(jev.askNouls).not.toHaveBeenCalled();
	});
	it('accepts 40 questions, a 41-character name and a 4000-character instruction', async () => {
		jev.askNouls.mockResolvedValue({});
		const q = { ['a'.repeat(41)]: 'x'.repeat(4000), ...Object.fromEntries(Array.from({ length: 39 }, (_, i) => [`q${i}`, 'x'])) };
		expect((await invalid(q)).status).toBe(200);
	});
});

describe('req 1: answers and fingerprint', () => {
	it('200 passes state, questions and the abort signal to askNouls', async () => {
		jev.askNouls.mockResolvedValue({ a_1: 0.7 });
		const response = await send({ state: { note: 'x' }, questions });
		expect(response.status).toBe(200); expect(await response.json()).toEqual({ answers: { a_1: 0.7 } });
		expect(jev.askNouls).toHaveBeenCalledWith({ note: 'x' }, questions, expect.any(AbortSignal));
		expect(response.headers.get('cache-control')).toBe('no-store');
	});
	it('502 with the reason when Jev is unavailable', async () => {
		jev.askNouls.mockRejectedValue(new JevUnavailable('http 401'));
		const response = await send({ state: {}, questions });
		expect(response.status).toBe(502); expect(await response.json()).toEqual({ error: 'Jev unavailable', reason: 'http 401' });
		expect(response.headers.get('cache-control')).toBe('no-store');
	});
	// Value: protects=one bad Jev answer does not stop proxied checks for 30 minutes; fails_when=the route maps JevBadAnswer to 502, which the proxy client reads as an outage; why_new=final7 review
	it('422 with the reason when Jev gives a bad answer [final7]', async () => {
		jev.askNouls.mockRejectedValue(new JevBadAnswer('missing answer'));
		const response = await send({ state: {}, questions });
		expect(response.status).toBe(422); expect(await response.json()).toEqual({ error: 'Jev bad answer', reason: 'missing answer' });
		expect(response.headers.get('cache-control')).toBe('no-store');
	});
	it('fingerprint is the SHA-256 hex of the trimmed key, with its length, and never the key', async () => {
		vi.stubEnv('TYPESAFE_API_KEY', `  ${KEY}\n`);
		const response = await send({ fingerprint: true });
		const text = await response.text();
		expect(response.status).toBe(200);
		expect(JSON.parse(text)).toEqual({ fingerprint: createHash('sha256').update(KEY).digest('hex'), length: KEY.length });
		expect(text).not.toContain(KEY); expect(response.headers.get('cache-control')).toBe('no-store');
	});
	it('503 for a questions request without a key, never reaching askNouls (no proxy self-loop)', async () => {
		vi.stubEnv('TYPESAFE_API_KEY', ''); vi.stubEnv('JEV_PROXY_URL', 'https://prod.example/api/study/jev'); vi.stubEnv('JEV_PROXY_TOKEN', 'p');
		const response = await send({ state: {}, questions });
		expect(response.status).toBe(503); expect(await response.json()).toEqual({ error: 'Jev key missing' });
		expect(jev.askNouls).not.toHaveBeenCalled();
	});
	// Value: protects=a leaked owner token cannot spend Jev without limit; fails_when=the route calls askNouls
	// without charging the daily cap, or runs it when the cap is spent or unavailable; why_new=final2 review
	// found the route uncapped; seam=allowJevCheck mocked; no_claim=real Upstash counting (limits.test.ts)
	it.each([['rate_limited', 429, 'Daily Jev check limit reached'], ['disabled', 503, 'Jev check limit unavailable'], ['failed', 503, 'Jev check limit unavailable']] as const)(
		'charges each questions request to the daily cap: %s gives %i and never reaches askNouls [final2]', async (decision, status, error) => {
			limits.allowJevCheck.mockResolvedValue(decision);
			const response = await send({ state: {}, questions });
			expect(response.status).toBe(status); expect(await response.json()).toEqual({ error });
			expect(response.headers.get('cache-control')).toBe('no-store');
			expect(jev.askNouls).not.toHaveBeenCalled();
		});
	it('charges the cap once per questions request and not for a fingerprint [final2]', async () => {
		jev.askNouls.mockResolvedValue({});
		await send({ fingerprint: true });
		expect(limits.allowJevCheck).not.toHaveBeenCalled();
		await send({ state: {}, questions });
		expect(limits.allowJevCheck).toHaveBeenCalledTimes(1);
	});
	it('503 fingerprint without a key', async () => {
		vi.stubEnv('TYPESAFE_API_KEY', '');
		const response = await send({ fingerprint: true });
		expect(response.status).toBe(503); expect(await response.json()).toEqual({ error: 'Jev key missing' });
	});
});
