import { HISTORY_TOPICS, historyTopicLabel } from './history-topics';
import type { Category } from './study-items';
import type { IconName } from './ui/icons';

/**
 * Use the lens Jev filed a history result under (story 9). Results stored before that check fall back to
 * keyword matching; an unknown lens stays general.
 */
export function studyPresentation(category: Category, text: string, lens?: string | null): { label: string; icon: IconName } {
	if (category === 'history') {
		const topic = HISTORY_TOPICS.find(topic => topic.label === (lens ?? historyTopicLabel(text)));
		return topic ? { label: topic.label, icon: topic.icon } : { label: 'Biblical history', icon: 'landmark' };
	}
	const presentations = {
		related: { label: 'Related Scripture', icon: 'link' },
		academic: { label: 'Academia', icon: 'graduation' },
		reflection: { label: 'Reflection', icon: 'note' },
		testimonials: { label: 'Testimonies', icon: 'quote' },
		videos: { label: 'Shorts', icon: 'page' }
	} satisfies Record<Exclude<Category, 'history'>, { label: string; icon: IconName }>;
	return presentations[category];
}

/** Content identity survives filters, reopening, and regenerated result IDs. */
export function studyItemKey(category: string, title: string, text: string, url = ''): string {
	return JSON.stringify([category, title.trim(), text.trim(), url]);
}
