import { defineConfig, type UserConfig } from 'vite';
import app from './vite.config.ts';

/**
 * `npm run review:lenses` and `review:calibrate`: the app's config, running only the local review runners (`*.run.ts`),
 * one file at a time. Most call real AI, search and Jev services, so the default `vitest run` never picks them up.
 */
export default defineConfig((env) => {
	const base = app(env) as UserConfig;
	return { ...base, test: { ...base.test, include: ['src/**/*.run.ts'], fileParallelism: false, testTimeout: 45 * 60_000 } };
});
