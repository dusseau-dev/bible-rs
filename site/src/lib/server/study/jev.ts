/**
 * Jev (TypeSafe System One) for judgments software consumes directly: yes/no probabilities, not prose.
 * Docs: https://docs.typesafe.ai/api/system-one.md. The key stays on the server.
 */
export const JEV_MODEL = 'jev-1.14.0'; // Pinned so tuned thresholds do not move when `jev-latest` does.
/** Story 9: a Jev check that takes longer than this counts as unavailable. */
export const JEV_TIMEOUT_MS = 5_000;
/** Proxy mode (local review runs) adds a network hop to production, so each attempt gets longer. */
export const JEV_PROXY_TIMEOUT_MS = 15_000;

export type Nouls = Record<string, string>;

export class JevUnavailable extends Error {}
/** Jev answered, but not every question: a problem with this one request, not an outage. */
export class JevBadAnswer extends JevUnavailable {}

/** After an outage (timeout, network or HTTP error), Jev is not called again for this long, so a down service is not hammered. */
export const JEV_BACKOFF_MS = 30 * 60_000;
/** Jev requests in flight at once across the server, so many studies or a long list of records cannot fan out unbounded. */
export const JEV_CONCURRENCY = 4;
let unavailableUntil = 0;
let inFlight = 0;
const waiting: Array<() => void> = [];
export function resetJevBackoff() { unavailableUntil = 0; inFlight = 0; waiting.length = 0; }
/** Waits for a free Jev slot; a caller that is aborted while waiting leaves the queue without ever calling Jev. */
async function acquire(signal?: AbortSignal) {
	if (signal?.aborted) throw new JevUnavailable('aborted');
	if (inFlight < JEV_CONCURRENCY) { inFlight++; return; }
	await new Promise<void>((resolve, reject) => {
		const go = () => { signal?.removeEventListener('abort', stop); resolve(); };
		const stop = () => { waiting.splice(waiting.indexOf(go), 1); reject(new JevUnavailable('aborted')); };
		waiting.push(go);
		signal?.addEventListener('abort', stop, { once: true });
	});
}
/** Hands the slot to the next waiter, or frees it. */
function release() { const next = waiting.shift(); if (next) next(); else inFlight--; }
/** Statuses that mean this request was refused, not that Jev is down. */
const BAD_REQUEST = new Set([400, 413, 422]);
const outage = (reason: string) => { unavailableUntil = Date.now() + JEV_BACKOFF_MS; return new JevUnavailable(reason); };

/**
 * Asks yes/no questions about one state in a single request and returns each question's probability of yes.
 * Throws `JevUnavailable` when there is no key, the request fails or times out, or an answer is missing.
 */
export async function askNouls<Q extends Nouls>(state: unknown, questions: Q, signal?: AbortSignal): Promise<Record<keyof Q, number>> {
	const key = process.env.TYPESAFE_API_KEY?.trim();
	const proxyUrl = process.env.JEV_PROXY_URL?.trim();
	const proxyToken = process.env.JEV_PROXY_TOKEN?.trim();
	const proxied = !key && !!proxyUrl && !!proxyToken;
	if (!key && !proxied) throw new JevUnavailable('no key');
	if (proxied && !secureUrl(proxyUrl!)) throw new JevUnavailable('proxy url must be https');
	const request = proxied
		? { url: proxyUrl!, token: proxyToken!, timeoutMs: JEV_PROXY_TIMEOUT_MS, body: { state, questions } }
		: { url: 'https://api.typesafe.ai/v1/systemone', token: key!, timeoutMs: JEV_TIMEOUT_MS, body: { model: JEV_MODEL, state, questions: Object.fromEntries(Object.entries(questions).map(([name, instructions]) => [name, { type: 'noul', instructions }])) } };
	if (Date.now() < unavailableUntil) throw new JevUnavailable('backoff');
	await acquire(signal);
	let data: { answers?: Record<string, { noul?: unknown } | number> } | null;
	try {
		// Checked again after the wait, so callers queued behind an outage do not call Jev.
		if (Date.now() < unavailableUntil) throw new JevUnavailable('backoff');
		const timeout = AbortSignal.timeout(request.timeoutMs);
		const response = await fetch(request.url, {
			method: 'POST',
			headers: { authorization: `Bearer ${request.token}`, 'content-type': 'application/json' },
			body: JSON.stringify(request.body),
			signal: signal ? AbortSignal.any([signal, timeout]) : timeout
		});
		if (!response.ok) {
			const reason = proxied ? await proxyFailure(response) : `http ${response.status}`;
			throw BAD_REQUEST.has(response.status) ? new JevBadAnswer(reason) : outage(reason);
		}
		data = await response.json();
	} catch (cause) {
		if (cause instanceof JevUnavailable) throw cause;
		if (signal?.aborted) throw new JevUnavailable('aborted');
		if (cause instanceof SyntaxError) throw new JevBadAnswer('malformed');
		const name = cause instanceof Error ? cause.name : '';
		throw outage(name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network');
	} finally {
		release();
	}
	const answers = {} as Record<keyof Q, number>;
	for (const name of Object.keys(questions) as (keyof Q & string)[]) {
		const answer = data?.answers?.[name];
		const value = proxied ? answer : (answer as { noul?: unknown } | undefined)?.noul;
		if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) throw new JevBadAnswer('invalid probability');
		answers[name] = value;
	}
	return answers;
}

/** The proxy token is a bearer secret, so it only travels over https, or to this machine. */
function secureUrl(url: string): boolean {
	try {
		const { protocol, hostname } = new URL(url);
		return protocol === 'https:' || (protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname));
	} catch { return false; }
}

/** The proxy route's own reason (for example 'timeout'), when it sent one, so a local run shows why. */
async function proxyFailure(response: Response): Promise<string> {
	const body = await response.json().catch(() => null) as { reason?: unknown } | null;
	return `proxy http ${response.status}${typeof body?.reason === 'string' ? ` ${body.reason.slice(0, 40)}` : ''}`;
}
