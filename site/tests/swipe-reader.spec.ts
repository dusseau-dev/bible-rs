import { test, expect, type Page } from '@playwright/test';
import { existsSync, readFileSync, mkdirSync, chmodSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { StudyResult } from '../src/lib/read/study';

const authFile = resolve('playwright/.auth/qa-user.json');
test.use({ serviceWorkers: 'block', actionTimeout: 10_000 });

test.beforeEach(async ({ page, context }) => {
	if (existsSync(authFile)) await context.addCookies(JSON.parse(readFileSync(authFile, 'utf8')).cookies);
	await page.goto('/read/kjv/john/3');
	if (new URL(page.url()).pathname === '/sign-in') {
		await page.getByLabel('Email', { exact: true }).fill('mark@dusseauand.com');
		await page.getByLabel('Password', { exact: true }).fill('local-test-password-only');
		await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	}
	await expect(page.locator('.window')).toHaveAttribute('aria-busy', 'false');
	await page.goto('/read');
	await expect(page.locator('.window')).toHaveAttribute('aria-busy', 'false');
	const welcome = page.getByRole('dialog', { name: 'Welcome to Bible' });
	if (await welcome.isVisible()) {
		await welcome.getByRole('button', { name: 'Continue', exact: true }).click();
		await welcome.getByRole('button', { name: 'Continue', exact: true }).click();
	}
	await page.goto('/read/kjv/john/3');
	await expect(page.locator('.window')).toHaveAttribute('aria-busy', 'false');
	mkdirSync(resolve('playwright/.auth'), { recursive: true, mode: 0o700 });
	const state = await context.storageState();
	// Share only the dedicated fixture login. Each test starts with a fresh local library.
	writeFileSync(authFile, JSON.stringify({ cookies: state.cookies, origins: [] }));
	chmodSync(authFile, 0o600);
});

async function openSwipe(page: Page) {
	await page.goto('/read/kjv/john/3?reader=swipe#v16');
	await expect(page.getByRole('region', { name: 'Swipe Scripture reader', exact: true })).toBeVisible();
	await expect(page.locator('.scripture-screen[aria-hidden="false"]')).toHaveAttribute('aria-label', 'John 3:16');
}

/** Study, Ask, Save and Reflect sit behind the verse-actions button; this opens it if it's closed. */
async function verseAction(page: Page, name: string) {
	const toggle = page.getByRole('button', { name: 'Verse actions', exact: true });
	if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
	return page.getByRole('button', { name, exact: true });
}

test('opens in the swipe reader by default, even over a save from when Page was the default', async ({ page }) => {
	await page.evaluate(() => {
		const saved = JSON.parse(localStorage.getItem('bible.read.settings') ?? '{}');
		localStorage.setItem('bible.read.settings', JSON.stringify({ ...saved, reader: undefined, readerMode: 'page' }));
	});
	await page.goto('/read/kjv/john/3');
	await expect(page.getByRole('region', { name: 'Swipe Scripture reader', exact: true })).toBeVisible();
	await expect(page).toHaveURL(/reader=swipe/);
});

test('opens the production swipe reader at a linked verse', async ({ page }) => {
	await openSwipe(page);
	const toggle = page.getByRole('button', { name: 'Verse actions', exact: true });
	const save = page.getByRole('button', { name: 'Save passage', exact: true });
	await expect(toggle).toHaveAttribute('aria-expanded', 'false');
	await expect(save).toBeHidden();
	await toggle.click();
	await expect(save).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(toggle).toHaveAttribute('aria-expanded', 'false');
	await expect(save).toBeHidden();
	await expect(page.getByRole('button', { name: 'Shorts for this verse', exact: true })).toBeVisible();
});

test('keeps saved passages and reflections after reload and reopening', async ({ page, context }) => {
	await openSwipe(page);
	await (await verseAction(page, 'Save passage')).click();
	await (await verseAction(page, 'Reflect on this verse')).click();
	await page.getByRole('textbox', { name: 'What stays with you?' }).fill('A reflection kept across reader modes.');
	await page.getByRole('button', { name: 'Save reflection' }).click();
	await page.reload();
	await expect(await verseAction(page, 'Unsave passage')).toHaveAttribute('aria-pressed', 'true');
	await (await verseAction(page, 'Reflect on this verse')).click();
	await expect(page.getByRole('textbox', { name: 'What stays with you?' })).toHaveValue('A reflection kept across reader modes.');
	await page.getByRole('button', { name: 'Back to reading', exact: true }).click();
	await page.close();
	const reopened = await context.newPage();
	await reopened.goto('/read');
	await expect(await verseAction(reopened, 'Unsave passage')).toHaveAttribute('aria-pressed', 'true');
	await expect(reopened.locator('.scripture-screen[aria-hidden="false"]')).toHaveAttribute('aria-label', 'John 3:16');
	await reopened.goto('/read/kjv/john/3?reader=page#v16');
	await expect(reopened.locator('#v16 [data-marker="bookmark"]')).toBeVisible();
	await reopened.locator('#v16 [data-note-marker]').click();
	await expect(reopened.getByRole('textbox', { name: 'Note', exact: true })).toHaveValue('A reflection kept across reader modes.');
});

test('lets readers choose Swipe in reading settings and return to Page', async ({ page, isMobile }) => {
	await page.goto('/read/kjv/john/3?reader=page');
	await expect(page.locator('#v1 .v').first()).toBeVisible();
	if (isMobile) {
		await page.getByRole('button', { name: 'More', exact: true }).click();
		await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
	} else await page.keyboard.press('ControlOrMeta+,');
	const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
	await settings.getByRole('radiogroup', { name: 'Reader', exact: true }).getByRole('radio', { name: 'Swipe', exact: true }).click();
	await expect(page.getByRole('region', { name: 'Swipe Scripture reader', exact: true })).toBeVisible();
	await page.reload();
	await expect(page.getByRole('region', { name: 'Swipe Scripture reader', exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Reading preferences' }).click();
	await settings.getByRole('tab', { name: 'Reading', exact: true }).click();
	await settings.getByRole('radiogroup', { name: 'Reader', exact: true }).getByRole('radio', { name: 'Page', exact: true }).click();
	await expect(page.locator('.swipe-prototype')).toHaveCount(0);
	await page.reload();
	await expect(page.locator('#v1 .v').first()).toBeVisible();
});

test('keeps research-item likes and saves after reloading', async ({ page }) => {
	const result: StudyResult = {
		reference: 'John 3:16', passageText: 'For God so loved the world.', contextText: '',
		sources: [{ id: 'history', title: 'Water and travel', author: 'Museum', kind: 'historical_record', scope: 'context', tradition: null, url: 'https://example.org/history', location: '', license: 'Link only', excerpt: '' }],
		claims: [{ layer: 'history', title: 'Water and travel', text: 'Fresh water shaped routes and settlements.', sourceIds: ['history'], tradition: null }],
		terms: [], guide: [], videos: [], papers: [], testimonials: [], answer: null
	};
	await page.route('**/api/study', route => route.fulfill({ json: result }));
	await openSwipe(page);
	await page.getByRole('button', { name: 'History for this verse' }).click();
	let folio = page.getByRole('dialog', { name: 'Go deeper passage study' });
	await folio.getByRole('button', { name: 'Like Water and travel', exact: true }).click();
	await folio.getByRole('button', { name: 'Save Water and travel', exact: true }).click();
	await page.reload();
	await page.getByRole('button', { name: 'History for this verse' }).click();
	folio = page.getByRole('dialog', { name: 'Go deeper passage study' });
	await expect(folio.getByRole('button', { name: 'Unlike Water and travel', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await expect(folio.getByRole('button', { name: 'Unsave Water and travel', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('keeps the selected verse when changing from a live translation', async ({ page }) => {
	// Public-domain KJV text in the publisher HTML format; no licensed translation is bundled.
	await page.route('**/api/nlt?*', route => route.fulfill({ json: {
		html: '<verse_export vn="16"><p class="body"><span class="vn">16</span>For God so loved the world.</p></verse_export>'
	} }));
	await page.goto('/read/nlt/john/3?reader=swipe#v16');
	await expect(page.locator('.scripture-screen[aria-hidden="false"]')).toHaveAttribute('aria-label', 'John 3:16');
	await page.getByRole('button', { name: 'Reading preferences' }).click();
	const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
	await settings.getByRole('tab', { name: 'Translations', exact: true }).click();
	await settings.getByLabel('Default translation', { exact: true }).selectOption('asv');
	await settings.getByRole('button', { name: 'Close Settings', exact: true }).click();
	const active = page.locator('.scripture-screen[aria-hidden="false"]');
	await expect(active).toHaveAttribute('aria-label', 'John 3:16');
});

test('remembers a swiped verse and navigating to another book', async ({ page }) => {
	await openSwipe(page);
	await page.getByRole('region', { name: 'Swipe Scripture reader', exact: true }).focus();
	await page.keyboard.press('ArrowDown');
	await expect(page.locator('.scripture-screen[aria-hidden="false"]')).toHaveAttribute('aria-label', 'John 3:17');
	await expect(page).toHaveURL(/reader=swipe#v17$/);
	await page.reload();
	await expect(page.locator('.scripture-screen[aria-hidden="false"]')).toHaveAttribute('aria-label', 'John 3:17');
	await page.getByRole('button', { name: 'Choose book and chapter' }).click();
	await page.locator('.book-list').getByRole('button', { name: 'Exodus', exact: true }).click();
	await page.getByRole('button', { name: 'Close passage picker' }).click();
	await expect(page.locator('.scripture-screen[aria-hidden="false"]')).toHaveAttribute('aria-label', 'John 3:17');
	await page.getByRole('button', { name: 'Choose book and chapter' }).click();
	await page.locator('.book-list').getByRole('button', { name: 'Exodus', exact: true }).click();
	await page.getByRole('button', { name: 'Read Exodus 2', exact: true }).click();
	await expect(page.locator('.scripture-screen[aria-hidden="false"]')).toHaveAttribute('aria-label', 'Exodus 2:1');
	await page.goto('/read');
	await expect(page.locator('.scripture-screen[aria-hidden="false"]')).toHaveAttribute('aria-label', 'Exodus 2:1');
});

test('persists reflection edits on closing and removes saved data deliberately', async ({ page }) => {
	await openSwipe(page);
	await (await verseAction(page, 'Save passage')).click();
	await (await verseAction(page, 'Unsave passage')).click();
	await (await verseAction(page, 'Reflect on this verse')).click();
	await page.getByRole('textbox', { name: 'What stays with you?' }).fill('A reflection saved when I return to reading.');
	await page.getByRole('button', { name: 'Back to reading', exact: true }).click();
	await page.reload();
	await expect(await verseAction(page, 'Save passage')).toHaveAttribute('aria-pressed', 'false');
	await (await verseAction(page, 'Reflect on this verse')).click();
	await expect(page.getByRole('textbox', { name: 'What stays with you?' })).toHaveValue('A reflection saved when I return to reading.');
	await page.getByRole('textbox', { name: 'What stays with you?' }).fill('');
	await page.getByRole('button', { name: 'Save reflection', exact: true }).click();
	await page.reload();
	await expect(await verseAction(page, 'Reflect on this verse')).toHaveAttribute('aria-pressed', 'false');
});


const historyStudy = (extra: Partial<StudyResult> = {}): StudyResult => ({
	reference: 'John 3:16', passageText: 'For God so loved the world.', contextText: '',
	sources: [{ id: 'history', title: 'Water and travel', author: 'Museum', kind: 'historical_record', scope: 'context', tradition: null, url: 'https://example.org/history', location: '', license: 'Link only', excerpt: 'Fresh water shaped routes and settlements.' }],
	claims: [], terms: [], guide: [], videos: [], papers: [], testimonials: [], answer: null,
	discovery: { sources: 'complete', papers: 'complete', testimonials: 'complete', videos: 'complete' }, ...extra
});
const studyRequests = (page: Page) => {
	const bodies: Record<string, unknown>[] = [];
	page.on('request', request => { if (request.url().endsWith('/api/study')) bodies.push(request.postDataJSON()); });
	return bodies;
};

test('reopening a study shows it at once without fetching again, also after a reload [story 1]', async ({ page }) => {
	await page.route('**/api/study', route => route.fulfill({ json: historyStudy({ refreshAfter: Date.now() + 86_400_000 }) }));
	const requests = studyRequests(page);
	await openSwipe(page);
	const folio = page.getByRole('dialog', { name: 'Go deeper passage study' });
	await page.getByRole('button', { name: 'History for this verse' }).click();
	await expect(folio.getByText('Fresh water shaped routes and settlements.')).toBeVisible();
	await folio.getByRole('button', { name: 'Back to reading' }).click();
	await page.getByRole('button', { name: 'History for this verse' }).click();
	await expect(folio.getByText('Fresh water shaped routes and settlements.')).toBeVisible();
	await expect(folio.locator('.placeholder')).toHaveCount(0);
	await folio.getByRole('button', { name: /^Academia/ }).click();
	expect(requests).toHaveLength(1);
	await page.reload();
	await expect(page.locator('.scripture-screen[aria-hidden="false"]')).toHaveAttribute('aria-label', 'John 3:16');
	await page.getByRole('button', { name: 'History for this verse' }).click();
	await expect(folio.getByText('Fresh water shaped routes and settlements.')).toBeVisible();
	expect(requests).toHaveLength(1);
});

test('a failed study is fetched again when reopened [story 1 AC-5]', async ({ page }) => {
	let calls = 0;
	await page.route('**/api/study', route => ++calls === 1
		? route.fulfill({ status: 503, json: { error: 'Study is temporarily unavailable. Try again later.' } })
		: route.fulfill({ json: historyStudy() }));
	await openSwipe(page);
	const folio = page.getByRole('dialog', { name: 'Go deeper passage study' });
	await page.getByRole('button', { name: 'History for this verse' }).click();
	await expect(folio.getByRole('alert')).toContainText('temporarily unavailable');
	await folio.getByRole('button', { name: 'Back to reading' }).click();
	await page.getByRole('button', { name: 'History for this verse' }).click();
	await expect(folio.getByText('Fresh water shaped routes and settlements.')).toBeVisible();
	expect(calls).toBe(2);
});

test('a kept study past its refresh time stays on screen while it refreshes in the background [story 1 AC-1, story 2 AC-10]', async ({ page }) => {
	await page.route('**/api/study', route => route.fulfill({ json: historyStudy({ refreshAfter: Date.now() - 1 }) }));
	const requests = studyRequests(page);
	await openSwipe(page);
	const folio = page.getByRole('dialog', { name: 'Go deeper passage study' });
	await page.getByRole('button', { name: 'History for this verse' }).click();
	await expect(folio.getByText('Fresh water shaped routes and settlements.')).toBeVisible();
	await folio.getByRole('button', { name: 'Back to reading' }).click();
	await page.getByRole('button', { name: 'History for this verse' }).click();
	await expect(folio.getByText('Fresh water shaped routes and settlements.')).toBeVisible();
	await expect(folio.locator('.placeholder')).toHaveCount(0);
	await expect.poll(() => requests.length).toBe(2);
	expect(requests[1]).toMatchObject({ refresh: true, stream: true });
});

test('while a study loads, placeholder cards and pending tabs replace "Reading the sources" [story 3]', async ({ page }) => {
	let release!: () => void;
	const held = new Promise<void>(resolve => { release = resolve; });
	const local = historyStudy({ discovery: { sources: 'failed', papers: 'failed', testimonials: 'failed', videos: 'failed' } });
	await page.route('**/api/study', async route => {
		await held;
		await route.fulfill({ contentType: 'application/x-ndjson', body: [
			{ type: 'progress', result: local, pending: ['discoveries', 'papers', 'testimonials', 'videos'] },
			{ type: 'progress', result: { ...local, discovery: { ...local.discovery!, testimonials: 'complete' } }, pending: ['discoveries', 'papers', 'videos'] },
			{ type: 'done', result: historyStudy() }
		].map(event => JSON.stringify(event)).join('\n') + '\n' });
	});
	await openSwipe(page);
	const folio = page.getByRole('dialog', { name: 'Go deeper passage study' });
	await page.getByRole('button', { name: 'History for this verse' }).click();
	await expect(folio.locator('.placeholder')).toHaveCount(3);
	await expect(folio.getByText('Reading the sources')).toHaveCount(0);
	await expect(folio.getByRole('button', { name: /^History/ }).locator('.pending')).toBeVisible();
	release();
	await expect(folio.getByText('Fresh water shaped routes and settlements.')).toBeVisible();
	await expect(folio.locator('.placeholder')).toHaveCount(0);
	await expect(folio.getByRole('button', { name: /^History/ }).locator('.count')).toBeVisible();
	await expect(folio.getByText(/temporarily unavailable/)).toHaveCount(0);
	await expect(folio.getByRole('status').filter({ hasText: 'Study complete' })).toHaveCount(1);
});

test('placeholders do not pulse with reduced motion [story 3 AC-9]', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.route('**/api/study', () => { /* Held open: the study stays loading. */ });
	await openSwipe(page);
	await page.getByRole('button', { name: 'History for this verse' }).click();
	const placeholder = page.getByRole('dialog', { name: 'Go deeper passage study' }).locator('.placeholder').first();
	await expect(placeholder).toBeVisible();
	expect(await placeholder.evaluate(el => getComputedStyle(el).animationName)).toBe('none');
});

test('shows publisher attribution for live passages', async ({ page }) => {
	// Public-domain KJV fixture, not licensed NLT text.
	await page.route('**/api/nlt?*', route => route.fulfill({ json: {
		html: '<verse_export vn="16"><p class="body"><span class="vn">16</span>For God so loved the world.</p></verse_export>'
	} }));
	await page.goto('/read/nlt/john/3?reader=swipe#v16');
	const active = page.locator('.scripture-screen[aria-hidden="false"]');
	await expect(active).toHaveAttribute('aria-label', 'John 3:16');
	await expect(active.locator('.live .credit')).toContainText('Tyndale');
});
