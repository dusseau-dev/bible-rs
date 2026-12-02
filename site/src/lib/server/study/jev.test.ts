import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { askNouls, JEV_BACKOFF_MS, JEV_MODEL, JEV_PROXY_TIMEOUT_MS, JEV_TIMEOUT_MS, JevBadAnswer, JevUnavailable, resetJevBackoff } from './jev';

beforeEach(() => resetJevBackoff());
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });

it('sends nouls to the pinned model with the server key and returns each probability [story 9 AC-1, AC-10]', async () => {
	vi.stubEnv('TYPESAFE_API_KEY', 'ts-secret');
	const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ answers: { a: { type: 'noul', noul: 0.9 }, b: { type: 'noul', noul: 1.2 } } })));
	vi.stubGlobal('fetch', fetcher);
	expect(await askNouls({ note: 'x' }, { a: 'Is it?', b: 'Or this?' })).toEqual({ a: 0.9, b: 1 });
	const [url, init] = fetcher.mock.calls[0];
	expect(url).toBe('https://api.typesafe.ai/v1/systemone');
	expect(init.headers.authorization).toBe('Bearer ts-secret');
	expect(JSON.parse(init.body)).toEqual({ model: JEV_MODEL, state: { note: 'x' }, questions: { a: { type: 'noul', instructions: 'Is it?' }, b: { type: 'noul', instructions: 'Or this?' } } });
});

it.each([
	['no key', () => { vi.stubEnv('TYPESAFE_API_KEY', ''); }, 'no key'],
	['a rejected key', () => { vi.stubEnv('TYPESAFE_API_KEY', 'k'); vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 401 }))); }, 'http 401'],
	['a timeout', () => { vi.stubEnv('TYPESAFE_API_KEY', 'k'); vi.stubGlobal('fetch', vi.fn().mockRejectedValue(Object.assign(new Error('t'), { name: 'TimeoutError' }))); }, 'timeout'],
	['a missing answer', () => { vi.stubEnv('TYPESAFE_API_KEY', 'k'); vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ answers: {} })))); }, 'missing answer']
])('reports %s as unavailable without the key in the message [story 9 AC-6, AC-9]', async (_name, setup, reason) => {
	setup();
	const error = await askNouls({}, { a: 'Is it?' }).catch((cause: unknown) => cause);
	expect(error).toBeInstanceOf(JevUnavailable);
	expect((error as Error).message).toBe(reason);
});

const proxy = () => { vi.stubEnv('TYPESAFE_API_KEY', ''); vi.stubEnv('JEV_PROXY_URL', 'https://prod.example/api/study/jev'); vi.stubEnv('JEV_PROXY_TOKEN', 'proxy-token'); };

it('proxy mode posts the plain questions to the proxy with its bearer token and clamps answers [req 3]', async () => {
	proxy();
	const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ answers: { a: 0.4, b: 3 } })));
	vi.stubGlobal('fetch', fetcher);
	expect(await askNouls({ note: 'x' }, { a: 'Is it?', b: 'Or this?' })).toEqual({ a: 0.4, b: 1 });
	const [url, init] = fetcher.mock.calls[0];
	expect(url).toBe('https://prod.example/api/study/jev');
	expect(init.headers.authorization).toBe('Bearer proxy-token');
	expect(JSON.parse(init.body)).toEqual({ state: { note: 'x' }, questions: { a: 'Is it?', b: 'Or this?' } });
});

it('proxy mode reports a non-OK proxy, a missing answer and a timeout as unavailable [req 3]', async () => {
	proxy();
	vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 503 })));
	expect(((await askNouls({}, { a: 'q' }).catch((e: unknown) => e)) as Error).message).toBe('proxy http 503');
	resetJevBackoff();
	vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ answers: {} }))));
	expect(((await askNouls({}, { a: 'q' }).catch((e: unknown) => e)) as Error).message).toBe('missing answer');
	vi.stubGlobal('fetch', vi.fn().mockRejectedValue(Object.assign(new Error('t'), { name: 'TimeoutError' })));
	expect(((await askNouls({}, { a: 'q' }).catch((e: unknown) => e)) as Error).message).toBe('timeout');
});

it('proxy mode needs both proxy variables, else it is still no key [req 3]', async () => {
	vi.stubEnv('TYPESAFE_API_KEY', ''); vi.stubEnv('JEV_PROXY_URL', 'https://prod.example/x'); vi.stubEnv('JEV_PROXY_TOKEN', '');
	expect(((await askNouls({}, { a: 'q' }).catch((e: unknown) => e)) as Error).message).toBe('no key');
});

it('direct mode is unchanged when the key is set even if proxy variables are set [req 3]', async () => {
	proxy(); vi.stubEnv('TYPESAFE_API_KEY', 'ts-secret');
	const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ answers: { a: { noul: 0.2 } } })));
	vi.stubGlobal('fetch', fetcher);
	expect(await askNouls({}, { a: 'q' })).toEqual({ a: 0.2 });
	expect(fetcher.mock.calls[0][0]).toBe('https://api.typesafe.ai/v1/systemone');
	expect(fetcher.mock.calls[0][1].headers.authorization).toBe('Bearer ts-secret');
});

const reason = async (run: Promise<unknown>) => ((await run.catch((e: unknown) => e)) as Error).message;

it('reports a caller abort as aborted and only its own timeout as timeout', async () => {
	vi.stubEnv('TYPESAFE_API_KEY', 'k');
	const abort = Object.assign(new Error('a'), { name: 'AbortError' });
	vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abort));
	const controller = new AbortController(); controller.abort();
	expect(await reason(askNouls({}, { a: 'q' }, controller.signal))).toBe('aborted');
	expect(await reason(askNouls({}, { a: 'q' }, new AbortController().signal))).toBe('timeout');
	resetJevBackoff();
	vi.stubGlobal('fetch', vi.fn().mockRejectedValue(Object.assign(new Error('t'), { name: 'TimeoutError' })));
	expect(await reason(askNouls({}, { a: 'q' }, new AbortController().signal))).toBe('timeout');
});

it('reports a transport failure as network, direct and proxied', async () => {
	vi.stubEnv('TYPESAFE_API_KEY', 'k');
	vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
	expect(await reason(askNouls({}, { a: 'q' }))).toBe('network');
	resetJevBackoff();
	proxy();
	expect(await reason(askNouls({}, { a: 'q' }))).toBe('network');
});

it('gives the proxy call the longer timeout and direct calls the short one', async () => {
	const timeout = vi.spyOn(AbortSignal, 'timeout');
	vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ answers: { a: 0.5 } }))));
	proxy(); await askNouls({}, { a: 'q' });
	expect(timeout).toHaveBeenLastCalledWith(JEV_PROXY_TIMEOUT_MS); expect(JEV_PROXY_TIMEOUT_MS).toBe(15_000);
	vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ answers: { a: { noul: 0.5 } } }))));
	vi.stubEnv('TYPESAFE_API_KEY', 'k'); await askNouls({}, { a: 'q' });
	expect(timeout).toHaveBeenLastCalledWith(JEV_TIMEOUT_MS);
	timeout.mockRestore();
});

it('includes the route reason, truncated to 40 characters, in a proxy failure', async () => {
	proxy();
	vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'Jev unavailable', reason: 'timeout' }), { status: 502 })));
	expect(await reason(askNouls({}, { a: 'q' }))).toBe('proxy http 502 timeout');
	resetJevBackoff();
	vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ reason: 'r'.repeat(60) }), { status: 502 })));
	expect(await reason(askNouls({}, { a: 'q' }))).toBe(`proxy http 502 ${'r'.repeat(40)}`);
	resetJevBackoff();
	vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ reason: 5 }), { status: 502 })));
	expect(await reason(askNouls({}, { a: 'q' }))).toBe('proxy http 502');
});

// Value: protects=Jev not hammered during an outage; fails_when=an outage does not back off, or a bad answer does; why_new=final5 review
it.each([
	['a timeout', () => vi.fn().mockRejectedValue(Object.assign(new Error('t'), { name: 'TimeoutError' })), 'timeout'],
	['a transport failure', () => vi.fn().mockRejectedValue(new TypeError('fetch failed')), 'network'],
	['an HTTP error', () => vi.fn().mockResolvedValue(new Response('{}', { status: 503 })), 'http 503']
])('after %s, Jev is not called again until the backoff ends [final5]', async (_name, failing, first) => {
	vi.useFakeTimers();
	vi.stubEnv('TYPESAFE_API_KEY', 'k');
	vi.stubGlobal('fetch', failing());
	expect(await reason(askNouls({}, { a: 'q' }))).toBe(first);
	const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ answers: { a: { noul: 0.5 } } })));
	vi.stubGlobal('fetch', fetcher);
	vi.advanceTimersByTime(JEV_BACKOFF_MS - 1);
	const error = await askNouls({}, { a: 'q' }).catch((e: unknown) => e);
	expect(error).toBeInstanceOf(JevUnavailable);
	expect((error as Error).message).toBe('backoff');
	expect(fetcher).not.toHaveBeenCalled();
	vi.advanceTimersByTime(1);
	expect(await askNouls({}, { a: 'q' })).toEqual({ a: 0.5 });
	expect(JEV_BACKOFF_MS).toBe(30 * 60_000);
});

// Value: protects=one malformed answer drops one note, not all history; fails_when=a missing answer is an outage or starts a backoff; why_new=final5 review
it('a missing answer is a bad answer, not an outage, and starts no backoff [final5]', async () => {
	vi.stubEnv('TYPESAFE_API_KEY', 'k');
	vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ answers: {} }))));
	expect(await askNouls({}, { a: 'q' }).catch((e: unknown) => e)).toBeInstanceOf(JevBadAnswer);
	vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ answers: { a: { noul: 0.7 } } }))));
	expect(await askNouls({}, { a: 'q' })).toEqual({ a: 0.7 });
});

// Value: protects=a caller abort is not an outage; fails_when=abort starts a backoff; why_new=final5 review
it('a caller abort starts no backoff [final5]', async () => {
	vi.stubEnv('TYPESAFE_API_KEY', 'k');
	vi.stubGlobal('fetch', vi.fn().mockRejectedValue(Object.assign(new Error('a'), { name: 'AbortError' })));
	const controller = new AbortController(); controller.abort();
	expect(await reason(askNouls({}, { a: 'q' }, controller.signal))).toBe('aborted');
	vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ answers: { a: { noul: 0.1 } } }))));
	expect(await askNouls({}, { a: 'q' })).toEqual({ a: 0.1 });
});

it.each([
	['http://prod.example/api/study/jev', false],
	['https://prod.example/api/study/jev', true],
	['http://localhost:5173/api/study/jev', true],
	['http://127.0.0.1:5173/api/study/jev', true],
	['http://[::1]:5173/api/study/jev', true],
	['not a url', false]
])('proxy url %s is %s [token safety]', async (url, allowed) => {
	vi.stubEnv('TYPESAFE_API_KEY', ''); vi.stubEnv('JEV_PROXY_URL', url); vi.stubEnv('JEV_PROXY_TOKEN', 'proxy-token');
	const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ answers: { a: 0.5 } })));
	vi.stubGlobal('fetch', fetcher);
	if (allowed) { expect(await askNouls({}, { a: 'q' })).toEqual({ a: 0.5 }); return; }
	expect(((await askNouls({}, { a: 'q' }).catch((e: unknown) => e)) as Error).message).toBe('proxy url must be https');
	expect(fetcher).not.toHaveBeenCalled();
});
