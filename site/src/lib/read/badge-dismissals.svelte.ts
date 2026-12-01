/**
 * Closed status badges, kept on this device. A closed badge stays hidden until that search's
 * status changes; a search that later completes forgets its dismissal, so a new problem shows.
 */
import type { StatusBadge } from './discovery-status';
import type { StudyResult } from './study';

const KEY = 'bible.read.dismissed-badges';

function load(): Record<string, string> {
	try {
		const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
		return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
	} catch {
		return {};
	}
}

class Dismissals {
	closed = $state<Record<string, string>>(typeof localStorage === 'undefined' ? {} : load());

	hidden(badge: StatusBadge) {
		return this.closed[badge.id] === badge.status;
	}
	dismiss(badge: StatusBadge) {
		this.write({ ...this.closed, [badge.id]: badge.status });
	}
	/** After a finished study: searches that completed, and discoveries without a problem, forget their dismissal. */
	settle(result: StudyResult) {
		const next = { ...this.closed };
		for (const [kind, status] of Object.entries(result.discovery ?? {})) if (status === 'complete') delete next[kind];
		if (result.discoveries && !result.message) delete next.discoveries;
		if (Object.keys(next).length !== Object.keys(this.closed).length) this.write(next);
	}
	private write(next: Record<string, string>) {
		this.closed = next;
		try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* Kept for this visit. */ }
	}
}

export const dismissals = new Dismissals();
