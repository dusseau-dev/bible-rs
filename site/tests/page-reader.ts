import type { BrowserContext } from '@playwright/test';

/** The reader's settings (src/lib/read/settings.ts SETTINGS_KEY; that module would bring the core along). */
const SETTINGS_KEY = 'bible.read.settings';

/** Swipe is the default reader. Specs that cover the Page reader pin it unless a test has chosen. */
export const usePageReader = (context: BrowserContext) =>
	context.addInitScript(key => {
		try {
			const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
			if (!('reader' in saved)) localStorage.setItem(key, JSON.stringify({ ...saved, reader: 'page' }));
		} catch {
			// Storage is unreadable: the app falls back to its defaults.
		}
	}, SETTINGS_KEY);
