import { SvelteSet } from 'svelte/reactivity';

export interface ResearchReactions { liked: string[]; saved: string[] }

/** Personal choices owned by one ReadApp; persistence belongs to the browser reader. */
export class StudyReactions {
	liked = new SvelteSet<string>();
	saved = new SvelteSet<string>();

	constructor(private persist?: (choices: ResearchReactions) => boolean) {}

	restore(choices: ResearchReactions) {
		for (const kind of ['liked', 'saved'] as const) {
			this[kind].clear();
			for (const key of Array.isArray(choices?.[kind]) ? choices[kind] : [])
				if (typeof key === 'string') this[kind].add(key);
		}
	}

	toggle(kind: 'liked' | 'saved', key: string) {
		const choices = { liked: [...this.liked], saved: [...this.saved] };
		choices[kind] = this[kind].has(key) ? choices[kind].filter(value => value !== key) : [...choices[kind], key];
		if (this.persist?.(choices) === false) return;
		if (this[kind].has(key)) this[kind].delete(key);
		else this[kind].add(key);
	}
}
