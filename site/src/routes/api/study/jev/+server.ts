import { createHash, timingSafeEqual } from 'node:crypto';
import { json } from '@sveltejs/kit';
import { readBody } from '#lib/server/body.js';
import { askNouls, JevBadAnswer, JevUnavailable } from '#lib/server/study/jev.js';
import { allowJevCheck } from '#lib/server/study/limits.js';
import type { RequestHandler } from './$types';

export const prerender = false;

const MIN_TOKEN = 32;
const MAX_BODY = 64_000;
const MAX_QUESTIONS = 40;
const MAX_INSTRUCTION = 4000;
const NAME = /^[a-z][a-z0-9_]{0,40}$/;
const headers = { 'cache-control': 'no-store' };
const fail = (status: number, error: string, extra: object = {}) => json({ error, ...extra }, { status, headers });
const sha256 = (value: string) => createHash('sha256').update(value).digest();

/** Owner-only Jev check route for calibration and review runs. Never logs the body, token or key. */
export const POST: RequestHandler = async ({ request }) => {
	const expected = process.env.JEV_CHECK_TOKEN?.trim() ?? '';
	if (expected.length < MIN_TOKEN) return fail(404, 'Not found');
	const presented = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
	if (!timingSafeEqual(sha256(presented), sha256(expected))) return fail(401, 'Unauthorized');
	if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return fail(415, 'Send JSON');
	const text = await readBody(request, MAX_BODY);
	if (text === null) return fail(413, 'Request too large');
	let body: { fingerprint?: unknown; state?: unknown; questions?: unknown } | null;
	try { body = JSON.parse(text); } catch { return fail(400, 'Invalid JSON'); }
	if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400, 'Invalid request');
	// This route always uses its own key: without one, askNouls could fall into proxy mode and call itself.
	const key = process.env.TYPESAFE_API_KEY?.trim();
	if (!key) return fail(503, 'Jev key missing');
	if (body.fingerprint === true) return json({ fingerprint: sha256(key).toString('hex'), length: key.length }, { headers });
	if (!('questions' in body)) return fail(400, 'Invalid request');
	const questions = validQuestions(body.questions);
	if (!questions) return fail(400, 'Invalid questions');
	const allowed = await allowJevCheck();
	if (allowed === 'rate_limited') return fail(429, 'Daily Jev check limit reached');
	if (allowed !== 'allowed') return fail(503, 'Jev check limit unavailable');
	try {
		return json({ answers: await askNouls(body.state, questions, request.signal) }, { headers });
	} catch (cause) {
		if (cause instanceof JevBadAnswer) return fail(422, 'Jev bad answer', { reason: cause.message });
		if (cause instanceof JevUnavailable) return fail(502, 'Jev unavailable', { reason: cause.message });
		throw cause;
	}
};

function validQuestions(value: unknown): Record<string, string> | null {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	const entries = Object.entries(value);
	if (entries.length < 1 || entries.length > MAX_QUESTIONS) return null;
	for (const [name, instruction] of entries) {
		if (!NAME.test(name) || typeof instruction !== 'string' || instruction.length < 1 || instruction.length > MAX_INSTRUCTION) return null;
	}
	return Object.fromEntries(entries) as Record<string, string>;
}
