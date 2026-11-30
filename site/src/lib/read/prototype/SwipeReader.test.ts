// @vitest-environment happy-dom
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { ReadApp } from '../app.svelte';
import { BOOKS } from '../books';
import { Core } from '../core';
import { translationBytes, wasmBytes } from '../node';
import { contentOptions, defaultTypography, STUDY_KEY } from '../settings';
import { initSync } from '../wasm/bible.js';
import SwipeReader from './SwipeReader.svelte';

let app: ReadApp;
let component: ReturnType<typeof mount> | undefined;
const verse = { book: 42, chapter: 3, verse: 16 };
const chapter = BOOKS[42].firstChapter + 2;
vi.mock('../app.svelte', async original => ({
	...(await original<typeof import('../app.svelte')>()),
	getApp: () => app
}));

beforeAll(() => initSync({ module: wasmBytes() }));
afterEach(async () => {
	if (component) await unmount(component);
	component = undefined;
	app?.saveStudyNow();
	localStorage.clear();
	vi.unstubAllGlobals();
	document.body.innerHTML = '';
});

async function open(note?: string) {
	const core = new Core(async id => translationBytes(id));
	const translation = await core.load('kjv');
	app = new ReadApp({ translations: [translation], sections: core.sections, translation: 'kjv', chapter,
		content: core.chapter('kjv', chapter, contentOptions(defaultTypography())), label: 'John 3', short: 'John 3' });
	app.here = { chapter, verse: 16 };
	app.core = core;
	app.loaded.add('kjv');
	if (note) core.bible.setNote(verse, note);
	component = mount(SwipeReader, { target: document.body, props: { initialChapter: chapter, initialVerse: 16 } });
	flushSync();
}

it('stores saved passages in the shared study snapshot', async () => {
	await open();
	document.querySelector<HTMLButtonElement>('[aria-label="Save passage"]')!.click();
	flushSync();
	expect(app.studyItems('bookmarks').map(item => item.verse)).toContainEqual(verse);
	app.saveStudyNow();
	const restored = new Core(async id => translationBytes(id));
	restored.bible.restore(localStorage.getItem(STUDY_KEY)!);
	expect(restored.bible.counts().bookmarks).toBe(1);
});

it('opens an existing reflection instead of an empty preview draft', async () => {
	await open('A reflection already saved in the page reader.');
	document.querySelector<HTMLButtonElement>('[aria-label="Reflect on this verse"]')!.click();
	flushSync();
	expect(document.querySelector<HTMLTextAreaElement>('#reflection')!.value).toBe('A reflection already saved in the page reader.');
});

it('stores reflections in the shared study snapshot', async () => {
	await open();
	document.querySelector<HTMLButtonElement>('[aria-label="Reflect on this verse"]')!.click();
	flushSync();
	const field = document.querySelector<HTMLTextAreaElement>('#reflection')!;
	field.value = 'A thought to keep after reopening the Bible.';
	field.dispatchEvent(new Event('input', { bubbles: true }));
	document.querySelector<HTMLButtonElement>('.note-footer button')!.click();
	flushSync();
	expect(app.noteFor(verse)?.body).toBe(field.value);
	app.saveStudyNow();
	const restored = new Core(async id => translationBytes(id));
	restored.bible.restore(localStorage.getItem(STUDY_KEY)!);
	expect(restored.bible.note(verse)?.body).toBe(field.value);
});
