import { describe, expect, it } from 'vitest';
import { historyTopicLabel } from './history-topics';
import { studyPresentation } from './study-presentation';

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
