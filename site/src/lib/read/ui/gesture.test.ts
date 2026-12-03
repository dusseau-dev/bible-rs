import { expect, it } from 'vitest';
import { commits, FLICK, velocity } from './gesture';

it('commits on a fast flick or a long drag, and settles back otherwise', () => {
	expect(commits(20, FLICK + 0.01, 200)).toBe(true);
	expect(commits(20, FLICK, 200)).toBe(false);
	expect(commits(8, 2, 200)).toBe(false);
	expect(commits(200, 0, 200)).toBe(true);
	expect(commits(120, 0.05, 200)).toBe(false);
});

it('measures speed over the last 100ms only', () => {
	const speed = velocity();
	speed.add(0, 0);
	speed.add(500, 10);
	speed.add(550, 40);
	speed.add(600, 70);
	expect(speed.get()).toBeCloseTo(0.6);
});
