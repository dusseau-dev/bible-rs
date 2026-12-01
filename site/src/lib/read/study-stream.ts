import type { StudyRequest, StudyResult, StudyStreamEvent } from './study';

/**
 * Runs an open study, reporting each progress snapshot as it arrives. A plain JSON reply (a stored
 * study, or an older server) is treated as the finished study.
 */
export async function requestStudy(body: StudyRequest, signal: AbortSignal, onEvent: (event: StudyStreamEvent) => void): Promise<StudyResult> {
	const response = await fetch('/api/study', {
		method: 'POST', headers: { 'content-type': 'application/json' }, cache: 'no-store', signal,
		body: JSON.stringify({ ...body, stream: true })
	});
	if (!response.ok) {
		const data = await response.json().catch(() => ({})) as { error?: string };
		throw new Error(data.error || 'The study could not load');
	}
	if (!response.body || !response.headers.get('content-type')?.includes('ndjson')) {
		const result = await response.json() as StudyResult;
		onEvent({ type: 'done', result });
		return result;
	}
	const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
	let buffer = '';
	let finished: StudyResult | null = null;
	const take = (line: string) => {
		if (!line.trim()) return;
		const event = JSON.parse(line) as StudyStreamEvent;
		if (event.type === 'error') throw new Error(event.error);
		if (event.type === 'done') finished = event.result;
		onEvent(event);
	};
	for (;;) {
		const { value, done } = await reader.read();
		if (value) buffer += value;
		let end: number;
		while ((end = buffer.indexOf('\n')) >= 0) { take(buffer.slice(0, end)); buffer = buffer.slice(end + 1); }
		if (done) break;
	}
	take(buffer);
	if (!finished) throw new Error('The study could not load');
	return finished;
}
