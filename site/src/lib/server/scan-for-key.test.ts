import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { countKeyMatches, scanPaths, secureUrl, summarize } from '../../../scripts/scan-for-key.mjs';

const KEY = `ts-${randomBytes(18).toString('hex')}`;
const fingerprint = createHash('sha256').update(KEY).digest('hex');
const count = (text: string) => countKeyMatches(text, fingerprint, KEY.length) as number;

describe('secureUrl', () => {
	it('allows https and http to this machine', () => {
		for (const url of ['https://x.example/api/study/jev', 'http://localhost:5173/api/study/jev', 'http://127.0.0.1:5173/', 'http://[::1]:5173/']) expect(secureUrl(url)).toBe(true);
	});
	it('refuses plain http to another host, and non-URLs', () => {
		for (const url of ['http://x.example/api/study/jev', 'http://localhost.x.example/', 'ftp://x.example/', 'not a url']) expect(secureUrl(url)).toBe(false);
	});
});

describe('countKeyMatches', () => {
	it('finds the key inside a longer token run', () => { expect(count(`prefix${KEY}suffix`)).toBe(1); });
	it('finds the key next to punctuation', () => {
		for (const text of [`"${KEY}"`, `key=${KEY};`, `(${KEY}),`, `\n${KEY}\n`]) expect(count(text)).toBe(1);
	});
	it('does not match a near-miss', () => { expect(count(`x ${KEY.slice(0, -1)}${KEY.endsWith('a') ? 'b' : 'a'} x`)).toBe(0); });
	it('does not match a key split by a non-token character', () => { expect(count(`${KEY.slice(0, 10)} ${KEY.slice(10)}`)).toBe(0); });
	it('counts two keys back to back in one run', () => { expect(count(`${KEY}${KEY}`)).toBe(2); });
	it('counts two occurrences', () => { expect(count(`${KEY} and again ${KEY}`)).toBe(2); });
});

describe('scanPaths', () => {
	let dir: string;
	beforeEach(() => { dir = realpathSync(mkdtempSync(join(tmpdir(), 'scan-key-'))); });
	afterEach(() => rmSync(dir, { recursive: true, force: true }));

	it('walks nested files including node_modules, skips .git and reports only matching files', () => {
		mkdirSync(join(dir, 'a/b'), { recursive: true }); mkdirSync(join(dir, 'node_modules')); mkdirSync(join(dir, '.git'));
		writeFileSync(join(dir, 'a/b/leak.js'), `var k="${KEY}";`);
		writeFileSync(join(dir, 'a/clean.txt'), 'nothing here');
		writeFileSync(join(dir, 'node_modules/dep.js'), KEY);
		writeFileSync(join(dir, '.git/config'), KEY);
		const result = scanPaths([dir], fingerprint, KEY.length);
		expect(result.matches.map((m: { file: string }) => m.file).sort()).toEqual([join(dir, 'a/b/leak.js'), join(dir, 'node_modules/dep.js')]);
		expect(result.files).toBe(3); expect(result.skipped).toEqual([]); expect(result.links).toEqual([]);
		expect(result.bytes).toBeGreaterThan(0);
	});

	it('skips symlinks, including loops, and lists them', () => {
		mkdirSync(join(dir, 'real')); writeFileSync(join(dir, 'real/leak.js'), KEY);
		symlinkSync(join(dir, 'real'), join(dir, 'linked-dir')); symlinkSync(join(dir, 'real/leak.js'), join(dir, 'linked-file.js'));
		symlinkSync(dir, join(dir, 'real/loop'));
		const result = scanPaths([dir], fingerprint, KEY.length);
		expect(result.matches).toEqual([{ file: join(dir, 'real/leak.js'), count: 1 }]);
		expect(result.files).toBe(1);
		expect(result.links.sort()).toEqual([join(dir, 'linked-dir'), join(dir, 'linked-file.js'), join(dir, 'real/loop')].sort());
	});

	it('resolves a symlinked starting path and scans its target', () => {
		mkdirSync(join(dir, 'real')); writeFileSync(join(dir, 'real/leak.js'), KEY);
		symlinkSync(join(dir, 'real'), join(dir, 'start'));
		const result = scanPaths([join(dir, 'start')], fingerprint, KEY.length);
		expect(result.files).toBe(1); expect(result.matches).toHaveLength(1); expect(result.links).toEqual([]);
	});

	it('skips files over the size limit and lists them without scanning', () => {
		writeFileSync(join(dir, 'big.txt'), KEY + 'x'.repeat(100)); writeFileSync(join(dir, 'small.txt'), KEY);
		const result = scanPaths([dir], fingerprint, KEY.length, 100);
		expect(result.skipped).toEqual([join(dir, 'big.txt')]);
		expect(result.matches).toEqual([{ file: join(dir, 'small.txt'), count: 1 }]); expect(result.files).toBe(1);
	});
});

describe('summarize', () => {
	const base = { files: 3, bytes: 10, skipped: [], links: [], matches: [] };
	it('exits 0 only for a complete clean scan', () => { expect(summarize(base)).toMatchObject({ code: 0, message: expect.stringContaining('Key not found') }); });
	it('exits 2 and says so when nothing was scanned', () => {
		const out = summarize({ ...base, files: 0, bytes: 0 });
		expect(out.code).toBe(2); expect(out.message).toContain('INCOMPLETE'); expect(out.message).not.toContain('Key not found');
	});
	it('exits 2 for empty input, such as a log command that printed nothing', () => {
		const out = summarize({ ...base, files: 1, bytes: 0 });
		expect(out.code).toBe(2); expect(out.message).toContain('INCOMPLETE'); expect(out.message).not.toContain('Key not found');
	});
	it('exits 1 when the key is found', () => { expect(summarize({ ...base, matches: [{ file: 'f', count: 1 }] }).code).toBe(1); });
});
