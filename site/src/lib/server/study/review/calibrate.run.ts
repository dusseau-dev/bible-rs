/**
 * Story 9 test T-8: chooses the history lens thresholds from a labelled candidates file. No network calls.
 * Run with `CALIBRATION_FILE=<labelled json> npm run review:calibrate` (see site/README.md).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { it } from 'vitest';
import { calibrationReport, chooseThresholds, labelledRows } from '../calibration.js';
import { LENS_THRESHOLDS } from '../history-check.js';

it('calibrates the history lens thresholds on labelled results', () => {
	const file = process.env.CALIBRATION_FILE?.trim();
	if (!file) throw new Error('Set CALIBRATION_FILE to a labelled history-candidates JSON file.');
	const path = resolve(process.cwd(), file);
	const rows = labelledRows(JSON.parse(readFileSync(path, 'utf8')));
	const out = `${path.replace(/\.json$/i, '')}-calibration.md`;
	writeFileSync(out, `# History lens calibration\n\n${rows.length} labelled results from \`${basename(path)}\`.\n\n${calibrationReport(rows, LENS_THRESHOLDS, chooseThresholds(rows))}\n`);
	console.log(`Wrote ${out}`);
});
