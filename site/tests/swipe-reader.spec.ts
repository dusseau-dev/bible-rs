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

test('search problems show as small badges that expand and stay closed until their status changes [story 4]', async ({ page }) => {
	let videos: 'partial' | 'failed' = 'partial';
	await page.route('**/api/study', route => route.fulfill({ json: historyStudy({
		discovery: { sources: 'complete', papers: 'disabled', testimonials: 'complete', videos },
		message: 'No discoveries could be verified from the available evidence. Source excerpts are still available.'
	}) }));
	await openSwipe(page);
	const folio = page.getByRole('dialog', { name: 'Go deeper passage study' });
	await page.getByRole('button', { name: 'History for this verse' }).click();
	const row = folio.getByRole('list', { name: 'Search status' });
	// History shows only the problems that affect it.
	await expect(row.getByRole('listitem').locator('.badge-label span')).toHaveText(['No verified discoveries']);
	await folio.getByRole('button', { name: /^All/ }).click();
	await expect(row.getByRole('listitem').locator('.badge-label span')).toHaveText(['Papers off', 'Videos: some missing', 'No verified discoveries']);
	expect(await row.evaluate(el => getComputedStyle(el).flexWrap)).toBe('nowrap');
	const videoBadge = row.getByRole('button', { name: 'Video search is incomplete. Some results may be missing.', exact: true });
	await videoBadge.click();
	await expect(row.getByText('Video search is incomplete. Some results may be missing.')).toBeVisible();
	await row.getByRole('button', { name: 'Dismiss: Video search is incomplete. Some results may be missing.' }).click();
	await expect(row.getByText(/Video/)).toHaveCount(0);
	const close = await row.getByRole('button', { name: /^Dismiss: Paper/ }).boundingBox();
	expect(close!.height).toBeGreaterThanOrEqual(28);
	// Same status after reopening: still closed.
	await folio.getByRole('button', { name: 'Back to reading' }).click();
	await page.reload();
	await expect(page.locator('.scripture-screen[aria-hidden="false"]')).toHaveAttribute('aria-label', 'John 3:16');
	await page.getByRole('button', { name: 'History for this verse' }).click();
	await folio.getByRole('button', { name: /^All/ }).click();
	await expect(row.getByRole('listitem')).toHaveCount(2);
	// A new status for that search shows again, on another verse.
	videos = 'failed';
	await folio.getByRole('button', { name: 'Back to reading' }).click();
	await page.getByRole('region', { name: 'Swipe Scripture reader', exact: true }).focus();
	await page.keyboard.press('ArrowDown');
	await expect(page.locator('.scripture-screen[aria-hidden="false"]')).toHaveAttribute('aria-label', 'John 3:17');
	await page.getByRole('button', { name: 'History for this verse' }).click();
	await folio.getByRole('button', { name: /^All/ }).click();
	await expect(row.getByText('Videos unavailable', { exact: true })).toBeVisible();
});

test('History cards carry the lens Jev chose, and a failed check hides them behind the History badge [story 9 AC-2, AC-3, AC-6]', async ({ page }) => {
	let checked = true;
	const record = historyStudy().sources[0];
	await page.route('**/api/study', route => route.fulfill({ json: checked
		? historyStudy({ sources: [{ ...record, lens: 'Economics', fit: 0.9 }, { ...record, id: 'off', title: 'Off-lens record', url: 'https://example.org/off', excerpt: 'A record Jev filed under no lens.', lens: null }], discovery: { ...historyStudy().discovery!, history: 'complete' } })
		: historyStudy({ sources: [{ ...record, lens: null }], discovery: { ...historyStudy().discovery!, history: 'failed' } }) }));
	await page.setViewportSize({ width: 390, height: 844 });
	await openSwipe(page);
	const folio = page.getByRole('dialog', { name: 'Go deeper passage study' });
	await page.getByRole('button', { name: 'History for this verse' }).click();
	// The keywords say Geography; Jev's lens wins, and the record it dropped is not shown.
	await expect(folio.locator('.card-top .lens')).toHaveText(['Economics']);
	await expect(folio.getByText('Off-lens record')).toHaveCount(0);

	checked = false;
	await folio.getByRole('button', { name: 'Back to reading' }).click();
	await page.getByRole('region', { name: 'Swipe Scripture reader', exact: true }).focus();
	await page.keyboard.press('ArrowDown');
	await expect(page.locator('.scripture-screen[aria-hidden="false"]')).toHaveAttribute('aria-label', 'John 3:17');
	await page.getByRole('button', { name: 'History for this verse' }).click();
	const row = folio.getByRole('list', { name: 'Search status' });
	await expect(row.getByRole('listitem').locator('.badge-label span')).toHaveText(['History unavailable']);
	await row.getByRole('button', { name: 'History notes could not be checked. Try again later.', exact: true }).click();
	await expect(row.getByText('History notes could not be checked. Try again later.')).toBeVisible();
	await expect(folio.locator('.card-top .lens')).toHaveCount(0);
});

const manyCards = () => historyStudy({ sources: Array.from({ length: 12 }, (_, i) => ({ id: `h${i}`, title: `Record ${i + 1}`, author: 'Museum', kind: 'historical_record' as const, scope: 'context' as const, tradition: null, url: `https://example.org/h${i}`, location: '', license: 'Link only', excerpt: `Historical detail number ${i + 1} about water, travel and settlement in the region.` })) });

test('cards rise in once, give way when pressed, and the list snaps [story 8 AC-1 to AC-3]', async ({ page }) => {
	await page.route('**/api/study', route => route.fulfill({ json: manyCards() }));
	await openSwipe(page);
	const folio = page.getByRole('dialog', { name: 'Go deeper passage study' });
	await page.getByRole('button', { name: 'History for this verse' }).click();
	const first = folio.locator('[data-card]').first();
	await expect(first).toHaveClass(/revealed/);
	await expect.poll(() => first.evaluate(el => getComputedStyle(el).opacity)).toBe('1');
	const last = folio.locator('[data-card]').last();
	await expect(last).not.toHaveClass(/revealed/);
	expect(await last.evaluate(el => getComputedStyle(el).translate)).toBe('0px 12px');
	await last.scrollIntoViewIfNeeded();
	await expect(last).toHaveClass(/revealed/);
	expect(await folio.locator('.content').evaluate(el => getComputedStyle(el).scrollSnapType)).toMatch(/^y( proximity)?$/);
	await folio.locator('.content').evaluate(el => { el.scrollTop = 0; });
	const box = await first.boundingBox();
	await page.mouse.move(box!.x + 20, box!.y + 40);
	await page.mouse.down();
	await expect.poll(() => first.evaluate(el => getComputedStyle(el).scale)).toBe('0.98');
	await page.mouse.up();
});

test('a sideways swipe across the cards changes category; a diagonal drag does not [story 8 AC-4, AC-5]', async ({ page }) => {
	await page.route('**/api/study', route => route.fulfill({ json: manyCards() }));
	await openSwipe(page);
	const folio = page.getByRole('dialog', { name: 'Go deeper passage study' });
	await page.getByRole('button', { name: 'History for this verse' }).click();
	const content = folio.locator('.content');
	const drag = async (dx: number, dy: number) => {
		const box = (await content.boundingBox())!;
		const x = box.x + box.width / 2, y = box.y + 120;
		const at = (type: string, f: number) => content.dispatchEvent(type, { pointerType: 'touch', pointerId: 7, isPrimary: true, clientX: x + dx * f, clientY: y + dy * f, bubbles: true });
		await at('pointerdown', 0);
		await at('pointermove', 0.5);
		await at('pointermove', 1);
		await at('pointerup', 1);
	};
	await drag(-60, -60);
	await expect(folio.getByRole('button', { name: /^History/ })).toHaveAttribute('aria-pressed', 'true');
	await drag(-100, 10);
	await expect(folio.getByRole('button', { name: /^Related/ })).toHaveAttribute('aria-pressed', 'true');
	await drag(100, 0);
	await expect(folio.getByRole('button', { name: /^History/ })).toHaveAttribute('aria-pressed', 'true');
});

test('the passage picker closes on a flick down its grip and settles back from a short slow drag', async ({ page }) => {
	await openSwipe(page);
	await page.getByRole('button', { name: 'Choose book and chapter' }).click();
	const picker = page.locator('dialog.swipe-picker');
	await expect(picker).toHaveAttribute('open', '');
	const grip = picker.locator('.picker-grip');
	const box = (await grip.boundingBox())!;
	const x = box.x + box.width / 2, y = box.y + box.height / 2;
	const at = (type: string, dy: number) => grip.dispatchEvent(type, { pointerType: 'touch', pointerId: 9, isPrimary: true, button: 0, clientX: x, clientY: y + dy, bubbles: true });

	await at('pointerdown', 0);
	await at('pointermove', 10);
	await page.waitForTimeout(250);
	await at('pointermove', 20);
	await page.waitForTimeout(150);
	await at('pointerup', 20);
	await page.waitForTimeout(400);
	await expect(picker).toHaveAttribute('open', '');
	expect(await picker.evaluate(el => el.style.translate)).toBe('');

	await at('pointerdown', 0);
	await at('pointermove', 40);
	await at('pointermove', 80);
	await at('pointerup', 80);
	await expect(picker).not.toHaveAttribute('open');
	await page.getByRole('button', { name: 'Choose book and chapter' }).click();
	await expect(picker).toHaveAttribute('open', '');
	expect(await picker.evaluate(el => el.style.translate)).toBe('');
});

/** Holds the mouse down on `button` and returns its computed scale once the press has settled. */
async function pressedScale(page: Page, name: string) {
	const button = page.getByRole('button', { name });
	const box = (await button.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await page.waitForTimeout(250);
	const scale = await button.evaluate(el => getComputedStyle(el).scale);
	await page.mouse.up();
	return scale;
}

test('a pressed control gives way to 0.97', async ({ page }) => {
	await openSwipe(page);
	expect(await pressedScale(page, 'Choose book and chapter')).toBe('0.97');
});

test('Reduce Motion keeps a sheet\'s fade and drops its travel, the press shrink and the settle-back slide', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await openSwipe(page);
	expect(await pressedScale(page, 'Choose book and chapter')).toBe('1');
	const picker = page.locator('dialog.swipe-picker');
	await expect(picker).toHaveAttribute('open', '');
	const motion = await picker.evaluate(el => ({ property: getComputedStyle(el).transitionProperty, duration: getComputedStyle(el).transitionDuration }));
	expect(motion).toEqual({ property: 'translate, opacity', duration: '0s, 0.2s' });

	const grip = picker.locator('.picker-grip');
	const box = (await grip.boundingBox())!;
	const at = (type: string, dy: number) => grip.dispatchEvent(type, { pointerType: 'touch', pointerId: 12, isPrimary: true, button: 0, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 + dy, bubbles: true });
	await at('pointerdown', 0);
	await at('pointermove', 10);
	await page.waitForTimeout(250);
	await at('pointermove', 20);
	await page.waitForTimeout(150);
	await at('pointerup', 20);
	// Snapped back in the same task, not slid over 240ms.
	expect(await picker.evaluate(el => [el.style.translate, el.style.transition])).toEqual(['', '']);
	await expect(picker).toHaveAttribute('open', '');
});

test('the study sheet closes on a flick down its header', async ({ page, isMobile }) => {
	test.skip(!isMobile, 'The study docks as a bottom sheet only on narrow screens.');
	await page.route('**/api/study', route => route.fulfill({ json: historyStudy() }));
	await openSwipe(page);
	await page.getByRole('button', { name: 'History for this verse' }).click();
	const folio = page.getByRole('dialog', { name: 'Go deeper passage study' });
	const quote = folio.locator('.folio-header blockquote');
	const box = (await quote.boundingBox())!;
	const x = box.x + box.width / 2, y = box.y + box.height / 2;
	const at = (type: string, dy: number) => quote.dispatchEvent(type, { pointerType: 'touch', pointerId: 11, isPrimary: true, button: 0, clientX: x, clientY: y + dy, bubbles: true });
	await at('pointerdown', 0);
	await at('pointermove', 50);
	await at('pointermove', 100);
	await at('pointerup', 100);
	await expect(folio).toHaveCount(0);
});

test('the study header pans natively wherever it can\'t drag the sheet closed', async ({ page, isMobile }) => {
	await page.route('**/api/study', route => route.fulfill({ json: historyStudy() }));
	await openSwipe(page);
	await page.getByRole('button', { name: 'History for this verse' }).click();
	const header = page.getByRole('dialog', { name: 'Go deeper passage study' }).locator('.folio-header');
	if (isMobile) {
		await expect(header).toHaveAttribute('data-sheet-handle', '');
		expect(await header.evaluate(el => getComputedStyle(el).touchAction)).toBe('none');
		await header.getByRole('button', { name: 'Expand research' }).click();
	}
	await expect(header).not.toHaveAttribute('data-sheet-handle');
	expect(await header.evaluate(el => getComputedStyle(el).touchAction)).toBe('auto');
});

test('Reduce Motion keeps the settings sheet\'s fade and drops its rise', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await openSwipe(page);
	await page.getByRole('button', { name: 'Reading preferences' }).click();
	const sheet = page.getByRole('dialog', { name: 'Settings', exact: true });
	await expect(sheet).toBeVisible();
	const motion = await sheet.evaluate(el => ({ property: getComputedStyle(el).transitionProperty, duration: getComputedStyle(el).transitionDuration }));
	expect(motion).toEqual({ property: 'opacity, translate, scale', duration: '0.2s, 0s, 0s' });
});

test('what the keyboard opens appears at once', async ({ page }) => {
	await openSwipe(page);
	await page.getByRole('region', { name: 'Swipe Scripture reader', exact: true }).focus();
	await page.keyboard.press('ArrowDown');
	await expect(page.locator('html')).toHaveAttribute('data-input', 'keyboard');
	await page.getByRole('button', { name: 'Choose book and chapter' }).focus();
	await page.keyboard.press('Enter');
	const picker = page.locator('dialog.swipe-picker');
	await expect(picker).toHaveAttribute('open', '');
	expect(await picker.evaluate(el => getComputedStyle(el).transitionDuration)).toBe('0s, 0s');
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
