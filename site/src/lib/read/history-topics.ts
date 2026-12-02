/** History lenses shared by the study server (prompts, evidence choice) and the study panel (labels). */

/**
 * The six lenses that steer history notes and the choice of book-context evidence. The study panel shows each `label` on history notes.
 * `goal` is the owner's statement of what the lens is for (docs/user-stories/study-category-goals.md). Lens research and Jev's checks both read it.
 */
export const HISTORY_TOPICS = [
	{
		label: 'Geography and environment',
		icon: 'globe',
		goal: 'the historical context of where things take place: land, climate, water, resources, disease and location, setting the scene and atmosphere of the passage',
		focus: 'land, climate, water, resources, disease, and location',
		questions: 'Where could people live? What could they grow? What made travel, trade, or defense easy or difficult?',
		keywords: ['river', 'sea', 'lake', 'desert', 'wilderness', 'mountain', 'valley', 'rain', 'drought', 'famine', 'plague', 'disease', 'leprosy', 'harvest', 'region', 'border', 'climate', 'spring', 'well']
	},
	{
		label: 'Economics',
		icon: 'coins',
		goal: 'whether the passage speaks to production, labor, trade, property, money or taxation at all; if so how and why, why that matters, and how the passage affects these',
		focus: 'production, labor, trade, property, money, and taxation',
		questions: 'How did people meet their needs? Who controlled resources? Who received the surplus?',
		keywords: ['silver', 'gold', 'money', 'coin', 'denarius', 'shekel', 'tax', 'tribute', 'tithe', 'trade', 'merchant', 'market', 'wage', 'debt', 'property', 'inheritance', 'land', 'field', 'vineyard', 'flock', 'farm']
	},
	{
		label: 'Politics and power',
		icon: 'landmark',
		goal: 'what the passage meant for politics or power and what influence it had, and how politics and power shaped the passage',
		focus: 'governments, laws, institutions, warfare, and relations between states',
		questions: 'Who could make decisions? How were rules enforced? Why did people obey or resist?',
		keywords: ['king', 'kingdom', 'empire', 'emperor', 'governor', 'ruler', 'roman', 'rome', 'assyria', 'babylon', 'persia', 'egypt', 'herod', 'army', 'war', 'battle', 'siege', 'treaty', 'law', 'court', 'council', 'sanhedrin']
	},
	{
		label: 'Society',
		icon: 'people',
		goal: 'insights most readers miss about families, classes, communities, population and everyday life',
		focus: 'families, classes, communities, population, and everyday life',
		questions: 'How were people organized? Who had status, rights, or opportunities? Whose work sustained society?',
		keywords: ['family', 'household', 'clan', 'tribe', 'marriage', 'widow', 'orphan', 'slave', 'servant', 'elder', 'village', 'shepherd', 'fisherman', 'peasant', 'poor', 'wealthy', 'status', 'honor', 'shame', 'meal']
	},
	{
		label: 'Culture and ideas',
		icon: 'book',
		goal: "insights most readers miss about religion, values, identity, philosophy, education and art, and the passage's impact on them",
		focus: 'religion, values, identity, philosophy, education, and art',
		questions: 'What did people believe? What seemed legitimate, sacred, or worth fighting for?',
		keywords: ['temple', 'priest', 'sacrifice', 'worship', 'idol', 'gods', 'synagogue', 'sabbath', 'festival', 'passover', 'purity', 'clean', 'custom', 'tradition', 'pharisee', 'sadducee', 'scribe', 'greek', 'covenant']
	},
	{
		label: 'Technology and infrastructure',
		icon: 'tools',
		goal: 'the technology or infrastructure implications of the passage, if any',
		focus: 'tools, energy, transport, communication, and practical knowledge',
		questions: 'What could people actually do? What became cheaper, faster, or newly possible?',
		keywords: ['road', 'ship', 'boat', 'chariot', 'wall', 'gate', 'tower', 'cistern', 'aqueduct', 'tool', 'iron', 'bronze', 'plow', 'writing', 'scroll', 'letter', 'seal', 'lamp', 'oven', 'building']
	}
] as const;

export type HistoryLens = (typeof HISTORY_TOPICS)[number]['label'];
export const HISTORY_LENSES = HISTORY_TOPICS.map(topic => topic.label) as HistoryLens[];

/** What Academia is for, in the owner's words (docs/user-stories/study-category-goals.md). */
export const ACADEMIA_GOAL = 'in-depth scholarship on and around the passage: white papers, theologians, articles and peer-reviewed studies';

/** Indexes of the history topics a text mentions, matched on whole words. */
export function historyTopicsIn(text: string): number[] {
	const words = new Set(text.toLowerCase().match(/[a-z]+/g) ?? []);
	return HISTORY_TOPICS.flatMap((topic, index) => (topic.keywords as readonly string[]).some((word) => words.has(word)) ? [index] : []);
}

/** The label of the history topic a text mentions most, or null unless at least two of its keywords appear. */
export function historyTopicLabel(text: string): string | null {
	const words = new Set(text.toLowerCase().match(/[a-z]+/g) ?? []);
	let best: { label: string; hits: number } | null = null;
	for (const topic of HISTORY_TOPICS) {
		const hits = (topic.keywords as readonly string[]).filter((word) => words.has(word)).length;
		if (hits >= 2 && (!best || hits > best.hits)) best = { label: topic.label, hits };
	}
	return best?.label ?? null;
}
