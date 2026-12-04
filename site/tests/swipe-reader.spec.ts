import { test, expect, type Page } from '@playwright/test';
import { existsSync, readFileSync, mkdirSync, chmodSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { StudyRequest, StudyResult, StudyStreamEvent } from '../src/lib/read/study';

const authFile = resolve('playwright/.auth/qa-user.json');
test.use({ serviceWorkers: 'block', actionTimeout: 10_000 });

test.beforeEach(async ({ page, context }) => {
	if (existsSync(authFile)) await context.addCookies(JSON.parse(readFileSync(authFile, 'utf8')).cookies);
	await context.addInitScript(() => {
		if (!location.pathname.startsWith('/read')) return;
		const key = 'bible.read.settings';
		const settings = JSON.parse(localStorage.getItem(key) ?? '{}');
		if (!settings.onboarded) localStorage.setItem(key, JSON.stringify({ ...settings, onboarded: true }));
	});
	await page.goto('/read/kjv/john/3');
	if (new URL(page.url()).pathname === '/sign-in') {
		await page.getByLabel('Email', { exact: true }).fill('mark@dusseauand.com');
		await page.getByLabel('Password', { exact: true }).fill('local-test-password-only');
		await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	}
	await expect(page.locator('.window')).toHaveAttribute('aria-busy', 'false');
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

function verseAction(page: Page, name: string) {
	return page.getByRole('button', { name, exact: true });
}

async function openHistory(page: Page) {
	await verseAction(page, 'Go deeper').click();
	await page.getByRole('dialog', { name: 'Go deeper passage study' }).getByRole('group', { name: 'Show category' }).getByRole('button', { name: /^History/ }).click();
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
	for (const name of ['Save passage', 'Reflect on this verse']) {
		const button = verseAction(page, name);
		await expect(button).toBeVisible();
		await expect(button).toHaveText('');
		await expect(button.locator('svg')).toBeVisible();
		const target = await button.boundingBox();
		expect(target!.width).toBeGreaterThanOrEqual(48);
		expect(target!.height).toBeGreaterThanOrEqual(48);
	}
	await expect(verseAction(page, 'Go deeper')).toBeVisible();
	await expect(verseAction(page, 'Research this question')).toBeHidden();
	await expect(page.getByRole('textbox', { name: 'Your question about the selected passage' })).toBeHidden();
	await page.locator('.scripture-screen[aria-hidden="false"] blockquote').click();
	const lens = page.getByRole('toolbar', { name: 'Actions for the selection' });
	await expect(lens.getByRole('button', { name: 'Ask', exact: true })).toBeVisible();
	await expect(page.getByRole('textbox', { name: 'Your question about the selected passage' })).toBeHidden();
	await page.keyboard.press('Escape');
	await expect(lens).toBeHidden();
});

test('asks about the exact selected words and researches that question only on request', async ({ page }) => {
	const requests: StudyRequest[] = [];
	await page.route('**/api/study', async (route) => {
		const request = route.request().postDataJSON() as StudyRequest;
		requests.push(request);
		await route.fulfill({ json: {
			reference: 'John 3:16', passageText: '', contextText: '',
			sources: [{ id: 'verse', title: 'John 3:16', kind: 'scripture' }],
			claims: [], terms: [], guide: [], videos: [], papers: [], testimonials: [],
			answer: { text: request.research ? 'Here is the additional context.' : 'The verse describes how God loved.', sourceIds: ['verse'] }
		} });
	});
	await openSwipe(page);
	await selectVerseWords(page, 'so loved');
	const lens = page.getByRole('toolbar', { name: 'Actions for the selection' });
	await lens.getByRole('button', { name: 'Ask', exact: true }).click();
	await page.getByRole('textbox', { name: 'Your question about the selected passage' }).fill('What does “so” add here?');
	await page.getByRole('dialog', { name: 'Ask about the selection' }).getByRole('button', { name: 'Ask', exact: true }).click();
	const answer = page.getByRole('dialog', { name: 'Answer about John 3:16' });
	await expect(answer.getByText('The verse describes how God loved.')).toBeVisible();
	expect(requests).toHaveLength(1);
	expect(requests[0]).toMatchObject({ mode: 'ask', focus: 'so loved', question: 'What does “so” add here?' });
	await answer.getByRole('button', { name: 'Research this question' }).click();
	await expect(answer.getByText('Here is the additional context.')).toBeVisible();
	expect(requests).toHaveLength(2);
	expect(requests[1]).toMatchObject({ mode: 'ask', research: true, focus: 'so loved', question: requests[0].question });
	await answer.getByRole('button', { name: 'Close' }).click();
	await verseAction(page, 'Go deeper').click();
	await expect(page.getByRole('dialog', { name: 'Go deeper passage study' }).getByText('Prepared for this verse', { exact: false })).toBeVisible();
	await expect.poll(() => requests[2]?.mode).toBe('open');
	expect(requests[2].question).toBeUndefined();
});

interface ResearchStreams {
	requests: StudyRequest[];
	aborted: boolean[];
	send: (run: number, event: StudyStreamEvent) => void;
}
declare global { interface Window { researchStreams: ResearchStreams } }

test('shows checked question research as it arrives and keeps it visible on stop', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.addInitScript(() => {
		const fetch = window.fetch.bind(window);
		const encode = new TextEncoder();
		const controllers: ReadableStreamDefaultController<Uint8Array>[] = [];
		const requests: StudyRequest[] = [];
		const aborted: boolean[] = [];
		window.researchStreams = {
			requests, aborted,
			send(run, event) {
				controllers[run].enqueue(encode.encode(JSON.stringify(event) + '\n'));
				if (event.type === 'done') controllers[run].close();
			}
		};
		window.fetch = (input, init) => {
			if (input !== '/api/study' || typeof init?.body !== 'string') return fetch(input, init);
			const payload = JSON.parse(init.body) as StudyRequest;
			if (!payload.research) return fetch(input, init);
			const run = requests.push(payload) - 1;
			const body = new ReadableStream<Uint8Array>({ start(controller) { controllers[run] = controller; } });
			init.signal?.addEventListener('abort', () => { aborted[run] = true; }, { once: true });
			return Promise.resolve(new Response(body, { headers: { 'content-type': 'application/x-ndjson' } }));
		};
	});
	const quick: StudyResult = {
		reference: 'John 3:16', passageText: '', contextText: '',
		sources: [], claims: [], terms: [], guide: [], videos: [], papers: [], testimonials: [],
		answer: { text: 'The verse describes how God loved.', sourceIds: [] }
	};
	await page.route('**/api/study', route => route.fulfill({ json: quick }));
	await openSwipe(page);
	await selectVerseWords(page, 'so loved');
	await page.getByRole('toolbar', { name: 'Actions for the selection' }).getByRole('button', { name: 'Ask', exact: true }).click();
	await page.getByRole('textbox', { name: 'Your question about the selected passage' }).fill('What does “so” add here?');
	await page.getByRole('dialog', { name: 'Ask about the selection' }).getByRole('button', { name: 'Ask', exact: true }).click();
	const card = page.getByRole('dialog', { name: 'Answer about John 3:16' });
	await expect(card.getByText(quick.answer!.text)).toBeVisible();
	await card.getByRole('textbox', { name: 'Ask a follow-up' }).fill('How was that read later?');
	await card.getByRole('button', { name: 'Send follow-up' }).click();
	await card.getByRole('button', { name: 'Research this question' }).click();
	await expect(card.getByRole('heading', { name: 'Research for your question' })).toBeFocused();
	await expect(card.locator('.research-results summary')).toHaveText(['HistorySearching…', 'AcademiaSearching…', 'TestimoniesSearching…', 'ShortsSearching…']);
	await expect(card.locator('.writing')).toHaveCount(0);
	const requests = () => page.evaluate(() => window.researchStreams.requests);
	expect((await requests())[0]).toMatchObject({
		question: 'How was that read later?', previous: expect.stringContaining('What does “so” add here?'), research: true, stream: true
	});
	const history = card.locator('summary').filter({ hasText: 'History' });
	await history.focus();
	const checked: StudyResult = {
		...quick,
		discovery: { history: 'complete', sources: 'complete', papers: 'complete', testimonials: 'complete', videos: 'failed' },
		sources: [{ id: 'history', title: 'A checked historical source', excerpt: 'A contextual excerpt', author: 'An author', kind: 'historical_record',
			lens: 'Culture and ideas', tradition: null, scope: 'context', url: 'https://example.com/history', location: 'Excerpt', license: 'Link only' }],
		answer: { text: 'Here is the contextual reading.', sourceIds: ['history'] }
	};
	const send = (run: number, event: StudyStreamEvent) => page.evaluate(({ run, event }) => window.researchStreams.send(run, event), { run, event });
	await send(0, { type: 'progress', result: checked, pending: ['videos'] });
	await expect(card.getByText(checked.answer!.text)).toBeVisible();
	await expect(card.getByText('Shorts', { exact: false }).filter({ hasText: 'Searching…' })).toBeVisible();
	await expect(history).toBeFocused();
	await expect(card.getByRole('status')).toHaveText('1 research category still searching');
	await history.press('Enter');
	await expect(card.getByText('Culture and ideas')).toBeVisible();
	await card.getByRole('button', { name: 'Stop', exact: true }).click();
	await expect(card.getByRole('status')).toHaveText('Research stopped');
	await expect(card.getByText(checked.answer!.text)).toBeVisible();
	await expect(card.getByText('Culture and ideas')).toBeVisible();
	expect(await page.evaluate(() => window.researchStreams.aborted[0])).toBe(true);
	await card.getByRole('button', { name: 'Try again', exact: true }).click();
	await expect.poll(async () => (await requests()).length).toBe(2);
	expect((await requests())[1]).toEqual((await requests())[0]);
	await send(0, { type: 'done', result: checked });
	await expect(card.getByText(checked.answer!.text)).toHaveCount(0);
	const final = { ...checked, answer: { text: 'This is the new answer.', sourceIds: ['history'] } };
	await send(1, { type: 'done', result: final });
	await expect(card.getByText(final.answer.text)).toBeVisible();
	await expect(card.getByRole('status')).toHaveText('Research complete');
	await expect(card.locator('summary').filter({ hasText: 'Shorts' })).toContainText('Search could not finish');
	await expect(card.getByText(quick.answer!.text)).toHaveCount(2);
	await card.getByRole('button', { name: 'Try again', exact: true }).click();
	await expect.poll(async () => (await requests()).length).toBe(3);
	await card.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(card).toBeHidden();
	await expect.poll(() => page.evaluate(() => window.researchStreams.aborted[2])).toBe(true);
});

async function selectVerseWords(page: Page, phrase: string) {
	await page.locator('.scripture-screen[aria-hidden="false"] blockquote').evaluate((element, text) => {
		const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
		let node: Node | null;
		while ((node = walker.nextNode())) {
			const start = node.textContent?.indexOf(text) ?? -1;
			if (start < 0) continue;
			getSelection()!.setBaseAndExtent(node, start, node, start + text.length);
			return;
		}
		throw new Error(`Could not select "${text}"`);
	}, phrase);
}

test('keeps a selected highlight after reload and removes only those words', async ({ page }) => {
	await openSwipe(page);
	await selectVerseWords(page, 'so loved');
	await page.getByRole('button', { name: 'Highlight', exact: true }).click();
	const mark = page.locator('.scripture-screen[aria-hidden="false"] mark[data-h]');
	await expect(mark).toHaveText('so loved');
	await page.reload();
	await expect(mark).toHaveText('so loved');
	await mark.click();
	await page.getByRole('button', { name: 'Remove highlight', exact: true }).click();
	await expect(mark).toHaveCount(0);
});

test('keeps saved passages and reflections after reload and reopening', async ({ page, context }) => {
	await openSwipe(page);
	await verseAction(page, 'Save passage').click();
	await verseAction(page, 'Reflect on this verse').click();
	await page.getByRole('textbox', { name: 'What stays with you?' }).fill('A reflection kept across reader modes.');
	await page.getByRole('button', { name: 'Save reflection' }).click();
	await page.reload();
	await expect(verseAction(page, 'Unsave passage')).toHaveAttribute('aria-pressed', 'true');
	await verseAction(page, 'Reflect on this verse').click();
	await expect(page.getByRole('textbox', { name: 'What stays with you?' })).toHaveValue('A reflection kept across reader modes.');
	await page.getByRole('button', { name: 'Back to reading', exact: true }).click();
	await page.close();
	const reopened = await context.newPage();
	await reopened.goto('/read');
	await expect(verseAction(reopened, 'Unsave passage')).toHaveAttribute('aria-pressed', 'true');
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
	await openHistory(page);
	let folio = page.getByRole('dialog', { name: 'Go deeper passage study' });
	await folio.getByRole('button', { name: 'Like Water and travel', exact: true }).click();
	await folio.getByRole('button', { name: 'Save Water and travel', exact: true }).click();
	await page.reload();
	await openHistory(page);
	folio = page.getByRole('dialog', { name: 'Go deeper passage study' });
	await expect(folio.getByRole('button', { name: 'Unlike Water and travel', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await expect(folio.getByRole('button', { name: 'Unsave Water and travel', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('keeps the selected verse when changing from a live translation', async ({ page }) => {
	// Public-domain KJV text in the publisher HTML format; no licensed translation is bundled.
	await page.route('**/api/nlt?*', route => route.fulfill({ json: {
		html: '<verse_export vn="16"><p class="body"><span class="vn">16</span>For God so loved the world.</p></verse_export>'
	} }));
	let asked: StudyRequest | undefined;
	await page.route('**/api/study', route => {
		asked = route.request().postDataJSON() as StudyRequest;
		return route.fulfill({ json: { guide: [], sources: [], answer: { text: 'An answer about the passage.', sourceIds: [] } } });
	});
	await page.goto('/read/nlt/john/3?reader=swipe#v16');
	await expect(page.locator('.scripture-screen[aria-hidden="false"]')).toHaveAttribute('aria-label', 'John 3:16');
	await selectVerseWords(page, 'so loved');
	const actions = page.getByRole('toolbar', { name: 'Actions for the selection' });
	await expect(actions.getByRole('button', { name: 'Highlight', exact: true })).toHaveCount(0);
	await actions.getByRole('button', { name: 'Ask', exact: true }).click();
	await page.getByRole('textbox', { name: 'Your question about the selected passage' }).fill('What does the passage mean?');
	await page.getByRole('dialog', { name: 'Ask about the selection' }).getByRole('button', { name: 'Ask', exact: true }).click();
	const answer = page.getByRole('dialog', { name: 'Answer about John 3:16' });
	await expect(answer.getByText('An answer about the passage.')).toBeVisible();
	expect(asked?.focus).toBeUndefined();
	await answer.getByRole('button', { name: 'Close', exact: true }).click();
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
	await verseAction(page, 'Save passage').click();
	await verseAction(page, 'Unsave passage').click();
	await verseAction(page, 'Reflect on this verse').click();
	await page.getByRole('textbox', { name: 'What stays with you?' }).fill('A reflection saved when I return to reading.');
	await page.getByRole('button', { name: 'Back to reading', exact: true }).click();
	await page.reload();
	await expect(verseAction(page, 'Save passage')).toHaveAttribute('aria-pressed', 'false');
	await verseAction(page, 'Reflect on this verse').click();
	await expect(page.getByRole('textbox', { name: 'What stays with you?' })).toHaveValue('A reflection saved when I return to reading.');
	await page.getByRole('textbox', { name: 'What stays with you?' }).fill('');
	await page.getByRole('button', { name: 'Save reflection', exact: true }).click();
	await page.reload();
	await expect(verseAction(page, 'Reflect on this verse')).toHaveAttribute('aria-pressed', 'false');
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
	await openHistory(page);
	await expect(folio.getByText('Fresh water shaped routes and settlements.')).toBeVisible();
	await folio.getByRole('button', { name: 'Back to reading' }).click();
	await openHistory(page);
	await expect(folio.getByText('Fresh water shaped routes and settlements.')).toBeVisible();
	await expect(folio.locator('.placeholder')).toHaveCount(0);
	await folio.getByRole('button', { name: /^Academia/ }).click();
	expect(requests).toHaveLength(1);
	await page.reload();
	await expect(page.locator('.scripture-screen[aria-hidden="false"]')).toHaveAttribute('aria-label', 'John 3:16');
	await openHistory(page);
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
	await openHistory(page);
	await expect(folio.getByRole('alert')).toContainText('temporarily unavailable');
	await folio.getByRole('button', { name: 'Back to reading' }).click();
	await openHistory(page);
	await expect(folio.getByText('Fresh water shaped routes and settlements.')).toBeVisible();
	expect(calls).toBe(2);
});

test('a kept study past its refresh time stays on screen while it refreshes in the background [story 1 AC-1, story 2 AC-10]', async ({ page }) => {
	await page.route('**/api/study', route => route.fulfill({ json: historyStudy({ refreshAfter: Date.now() - 1 }) }));
	const requests = studyRequests(page);
	await openSwipe(page);
	const folio = page.getByRole('dialog', { name: 'Go deeper passage study' });
	await openHistory(page);
	await expect(folio.getByText('Fresh water shaped routes and settlements.')).toBeVisible();
	await folio.getByRole('button', { name: 'Back to reading' }).click();
	await openHistory(page);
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
	await openHistory(page);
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
	await openHistory(page);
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
	await openHistory(page);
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
	await openHistory(page);
	await folio.getByRole('button', { name: /^All/ }).click();
	await expect(row.getByRole('listitem')).toHaveCount(2);
	// A new status for that search shows again, on another verse.
	videos = 'failed';
	await folio.getByRole('button', { name: 'Back to reading' }).click();
	await page.getByRole('region', { name: 'Swipe Scripture reader', exact: true }).focus();
	await page.keyboard.press('ArrowDown');
	await expect(page.locator('.scripture-screen[aria-hidden="false"]')).toHaveAttribute('aria-label', 'John 3:17');
	await openHistory(page);
	await folio.getByRole('button', { name: /^All/ }).click();
	await expect(row.getByText('Videos unavailable', { exact: true })).toBeVisible();
});

const manyCards = () => historyStudy({ sources: Array.from({ length: 12 }, (_, i) => ({ id: `h${i}`, title: `Record ${i + 1}`, author: 'Museum', kind: 'historical_record' as const, scope: 'context' as const, tradition: null, url: `https://example.org/h${i}`, location: '', license: 'Link only', excerpt: `Historical detail number ${i + 1} about water, travel and settlement in the region.` })) });

test('cards rise in once, give way when pressed, and the list snaps [story 8 AC-1 to AC-3]', async ({ page }) => {
	await page.route('**/api/study', route => route.fulfill({ json: manyCards() }));
	await openSwipe(page);
	const folio = page.getByRole('dialog', { name: 'Go deeper passage study' });
	await openHistory(page);
	const first = folio.locator('[data-card]').first();
	await expect(first).toHaveClass(/revealed/);
	await expect.poll(() => first.evaluate(el => getComputedStyle(el).opacity)).toBe('1');
	const last = folio.locator('[data-card]').last();
	await expect(last).not.toHaveClass(/revealed/);
	expect(await last.evaluate(el => getComputedStyle(el).translate)).toBe('0px 12px');
	await last.scrollIntoViewIfNeeded();
	await expect(last).toHaveClass(/revealed/);
	expect(await folio.locator('.content').evaluate(el => getComputedStyle(el).scrollSnapType)).toMatch(/^y( proximity)?$/);
	const paragraph = first.locator('.item-text');
	await paragraph.scrollIntoViewIfNeeded();
	const point = await paragraph.evaluate(el => {
		const rect = el.getBoundingClientRect();
		return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
	});
	await expect.poll(() => paragraph.evaluate((el, { x, y }) => document.elementFromPoint(x, y) === el, point)).toBe(true);
	await page.mouse.move(point.x, point.y);
	await page.mouse.down();
	await expect.poll(() => first.evaluate(el => getComputedStyle(el).scale)).toBe('0.98');
	await page.mouse.up();
});

test('a sideways swipe across the cards changes category; a diagonal drag does not [story 8 AC-4, AC-5]', async ({ page }) => {
	await page.route('**/api/study', route => route.fulfill({ json: manyCards() }));
	await openSwipe(page);
	const folio = page.getByRole('dialog', { name: 'Go deeper passage study' });
	await openHistory(page);
	const content = folio.locator('.content');
	const drag = async (dx: number, dy: number) => {
		const box = (await content.boundingBox())!;
		const x = box.x + box.width / 2, y = box.y + 120;
		await content.dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 7, clientX: x, clientY: y, bubbles: true });
		await content.dispatchEvent('pointerup', { pointerType: 'touch', pointerId: 7, clientX: x + dx, clientY: y + dy, bubbles: true });
	};
	await drag(-60, -60);
	await expect(folio.getByRole('button', { name: /^History/ })).toHaveAttribute('aria-pressed', 'true');
	await drag(-100, 10);
	await expect(folio.getByRole('button', { name: /^Related/ })).toHaveAttribute('aria-pressed', 'true');
	await drag(100, 0);
	await expect(folio.getByRole('button', { name: /^History/ })).toHaveAttribute('aria-pressed', 'true');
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
