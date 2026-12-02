import { describe, expect, it } from 'vitest';
import { historyTopicLabel } from './history-topics';
import { studyPresentation } from './study-presentation';

it('shows the lens Jev stored over the keyword match, falling back for older results [story 9 AC-2]', () => {
	expect(studyPresentation('history', 'king army law', 'Economics')).toEqual({ label: 'Economics', icon: 'coins' });
	expect(studyPresentation('history', 'king army law', undefined)).toEqual({ label: 'Politics and power', icon: 'landmark' });
});

describe('historyTopicLabel', () => {
	it('names the topic with the most keyword hits', () => {
		expect(historyTopicLabel('Roman governors collected tax and tribute in silver coin')).toBe('Economics');
	});

	it('does not label a text from one incidental word', () => {
		expect(historyTopicLabel('Jewish believers knew the law as well as anyone')).toBeNull();
	});
	it.each([
		['river valley climate', 'Geography and environment', 'globe'],
		['silver coin tax', 'Economics', 'coins'],
		['king army law', 'Politics and power', 'landmark'],
		['family household marriage', 'Society', 'people'],
		['temple priest sacrifice', 'Culture and ideas', 'book'],
		['road boat tool', 'Technology and infrastructure', 'tools']
	])('gives %s its biblical-history lens and icon', (text, label, icon) => {
		expect(studyPresentation('history', text)).toEqual({ label, icon });
	});
});
