/**
 * One log line per failed outside search, naming the search and why it failed. Never the request
 * URL (it can carry a key), the response body or passage text.
 */
export function searchFailed(search: string, cause: unknown): void {
	const reason = cause instanceof Error
		? (cause.name === 'TimeoutError' || cause.name === 'AbortError' ? 'timeout' : cause.message.slice(0, 80))
		: 'error';
	console.warn(JSON.stringify({ event: 'search-failed', search, reason }));
}

/** `http 403 quotaExceeded`, from a provider's error response, without its body. */
export async function httpFailure(response: Response): Promise<Error> {
	const body = await response.json().catch(() => null) as { error?: { errors?: Array<{ reason?: string }> } } | null;
	const detail = body?.error?.errors?.[0]?.reason;
	return new Error(`http ${response.status}${typeof detail === 'string' ? ` ${detail.slice(0, 40)}` : ''}`);
}
