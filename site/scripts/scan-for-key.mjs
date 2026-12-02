import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_FILE = 50 * 1024 * 1024;
const RUN = /[A-Za-z0-9._~+/=-]+/g;
const SKIP_DIRS = new Set(['.git']);

// Assumes the key is made only of [A-Za-z0-9._~+/=-]. Copies that are percent-encoded (%2F) or
// JSON-escaped (\/) are broken by other characters and would NOT be found.

/**
 * Counts substrings of `length` characters, inside token-like runs, whose SHA-256 equals `fingerprint`.
 * @param {string} text @param {string} fingerprint @param {number} length
 */
export function countKeyMatches(text, fingerprint, length) {
	let count = 0;
	for (const [run] of text.matchAll(RUN)) {
		for (let i = 0; i + length <= run.length; i++) {
			if (createHash('sha256').update(run.slice(i, i + length)).digest('hex') === fingerprint) count++;
		}
	}
	return count;
}

/**
 * Yields files and symlinks (never followed, so loops and repeated .func targets are harmless).
 * @param {string} path @returns {Generator<{ file: string, stat: import('node:fs').Stats }>}
 */
function* walk(path) {
	const stat = lstatSync(path);
	if (stat.isDirectory()) {
		for (const entry of readdirSync(path)) {
			if (!SKIP_DIRS.has(entry)) yield* walk(join(path, entry));
		}
	} else yield { file: path, stat };
}

/**
 * @param {string[]} paths @param {string} fingerprint @param {number} length @param {number} [maxFileBytes]
 * @returns {{ files: number, bytes: number, skipped: string[], links: string[], matches: Array<{ file: string, count: number }> }}
 */
export function scanPaths(paths, fingerprint, length, maxFileBytes = MAX_FILE) {
	/** @type {ReturnType<typeof scanPaths>} */
	const result = { files: 0, bytes: 0, skipped: [], links: [], matches: [] };
	for (const root of paths) {
		for (const { file, stat } of walk(realpathSync(root))) { // links inside the tree stay skipped
			if (stat.isSymbolicLink()) { result.links.push(file); continue; }
			if (stat.size > maxFileBytes) { result.skipped.push(file); continue; }
			const count = countKeyMatches(readFileSync(file, 'latin1'), fingerprint, length);
			result.files++; result.bytes += stat.size;
			if (count) result.matches.push({ file, count });
		}
	}
	return result;
}

/**
 * The proxy token is a bearer secret, so it only travels over https or to this machine (same rule as jev.ts).
 * @param {string} url
 */
export function secureUrl(url) {
	try {
		const { protocol, hostname } = new URL(url);
		return protocol === 'https:' || (protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname));
	} catch { return false; }
}

/** @param {string} url @param {string} token */
async function fetchFingerprint(url, token) {
	if (!secureUrl(url)) throw new Error('JEV_PROXY_URL must be https (or http to localhost)');
	const response = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ fingerprint: true }) });
	if (!response.ok) throw new Error(`fingerprint request failed (HTTP ${response.status})`);
	const { fingerprint, length } = await response.json();
	if (typeof fingerprint !== 'string' || !Number.isInteger(length) || length < 1) throw new Error('fingerprint response was malformed');
	return { fingerprint, length };
}

/**
 * Summary text and exit code: 0 = clean, 1 = key found, 2 = incomplete scan (0 bytes scanned, or files skipped for size).
 * @param {ReturnType<typeof scanPaths>} result
 */
export function summarize(result) {
	const notes = [];
	if (result.links.length) notes.push(`Skipped ${result.links.length} symlink(s).`);
	if (!result.bytes) notes.push('INCOMPLETE: nothing was scanned (0 bytes).');
	if (result.skipped.length) notes.push(`INCOMPLETE: ${result.skipped.length} file(s) over 50 MB were NOT scanned: ${result.skipped.join(', ')}.`);
	const incomplete = !result.bytes || result.skipped.length > 0;
	const verdict = result.matches.length ? `KEY FOUND in ${result.matches.map(m => `${m.file} (${m.count})`).join(', ')}.` : incomplete ? 'No match in scanned files, but the scan is incomplete.' : 'Key not found.';
	return { message: `Scanned ${result.files} file(s), ${result.bytes} bytes. ${[...notes, verdict].join(' ')}`, code: result.matches.length ? 1 : incomplete ? 2 : 0 };
}

/** @param {string[]} args */
async function main(args) {
	// process.loadEnvFile never overrides variables already set in the environment.
	if (existsSync('.env.development.local')) process.loadEnvFile('.env.development.local');
	const missing = ['JEV_PROXY_URL', 'JEV_PROXY_TOKEN'].filter(name => !process.env[name]);
	if (missing.length) throw new Error(`Missing ${missing.join(' and ')} (set in .env.development.local)`);
	const useStdin = args.includes('-');
	const paths = args.filter(arg => arg !== '-');
	if (!paths.length && !useStdin) throw new Error('Usage: node scripts/scan-for-key.mjs <path...> [-]');
	const { fingerprint, length } = await fetchFingerprint(String(process.env.JEV_PROXY_URL), String(process.env.JEV_PROXY_TOKEN));
	const result = scanPaths(paths, fingerprint, length);
	if (useStdin) {
		const text = readFileSync(0, 'latin1');
		const count = countKeyMatches(text, fingerprint, length);
		result.files++; result.bytes += text.length;
		if (count) result.matches.push({ file: '<stdin>', count });
	}
	const { message, code } = summarize(result);
	console.log(message);
	return code;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
	main(process.argv.slice(2)).then(code => { process.exitCode = code; }, error => { console.error(error.message); process.exitCode = 2; });
}
