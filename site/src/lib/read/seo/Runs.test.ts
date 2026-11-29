// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest';
import { mount, unmount } from 'svelte';
import type { Run } from '../core';
import Runs from './Runs.svelte';

let component: ReturnType<typeof mount>;
afterEach(async () => { if (component) await unmount(component); document.body.innerHTML = ''; });
const run = (text: string, offset: number, red = false): Run => ({ text, offset, red, verse: 3, number: false, italic: false, bold: false, smallCaps: false, added: false });
const runs = [run('God is mentioned. ', 0), run('Spoken words.', 18, true)];

it('colors only source-marked speech, preserving narration and exact text', () => {
	component = mount(Runs, { target: document.body, props: { runs } });
	expect(document.body.textContent).toBe('God is mentioned. Spoken words.');
	expect([...document.querySelectorAll('.red')].map(el => el.textContent).join('')).toBe('Spoken words.');
	expect(document.querySelector('.red')?.getAttribute('data-o')).toBe('18');
});

it('preserves red lettering through a partial-word highlight without coloring other words', () => {
	component = mount(Runs, { target: document.body, props: { runs, highlights: [{ start: 18, end: 24, color: 'yellow' }] } });
	expect(document.body.textContent).toBe('God is mentioned. Spoken words.');
	expect(document.querySelector('mark')?.textContent).toBe('Spoken');
	expect(document.querySelector('mark .red')?.textContent).toBe('Spoken');
	expect([...document.querySelectorAll('.red')].map(el => el.textContent).join('')).toBe('Spoken words.');
	expect(document.querySelector('mark')?.style.backgroundColor).toBe('var(--hl-yellow)');
});

it('respects the red-letter preference while retaining word highlights and source typography', () => {
	component = mount(Runs, { target: document.body, props: {
		runs: [{ ...run('SOURCE ', 0), smallCaps: true }, { ...run('Spoken', 7, true), italic: true, bold: true }],
		redLetters: false, highlights: [{ start: 7, end: 13, color: 'green' }]
	} });
	expect(document.querySelector('.red')).toBeNull();
	expect(document.querySelector('.sc')?.textContent).toBe('SOURCE ');
	expect(document.querySelector('mark .i.b')?.textContent).toBe('Spoken');
	expect(document.body.textContent).toBe('SOURCE Spoken');
});
