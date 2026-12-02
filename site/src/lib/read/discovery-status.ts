import type { IconName } from './ui/icons';
import type { DiscoveryKind, DiscoveryStatus, StudyResult } from './study';

const labels: Record<DiscoveryKind, string> = { sources: 'Additional source search', testimonials: 'Testimonial search', papers: 'Paper search', videos: 'Video search', history: 'History check' };
const shortLabels: Record<DiscoveryKind, string> = { sources: 'Sources', testimonials: 'Testimonies', papers: 'Papers', videos: 'Videos', history: 'History' };
/** Approved copy that replaces the generic sentence (story 9). */
const customSentences: Partial<Record<DiscoveryKind, Partial<Record<DiscoveryStatus, string>>>> = { history: { failed: 'History notes could not be checked. Try again later.' } };
const sentences: Record<Exclude<DiscoveryStatus, 'complete'>, string> = { disabled: 'is not enabled.', rate_limited: 'has reached its limit. Try again later.', failed: 'is temporarily unavailable.', partial: 'is incomplete. Some results may be missing.' };
const badgeLabels: Record<Exclude<DiscoveryStatus, 'complete'>, (kind: string) => string> = {
	disabled: (kind) => `${kind} off`, partial: (kind) => `${kind}: some missing`, failed: (kind) => `${kind} unavailable`, rate_limited: (kind) => `${kind}: limit reached`
};
const badgeIcons: Record<Exclude<DiscoveryStatus, 'complete'>, IconName> = { disabled: 'slash-circle', partial: 'warning', failed: 'warning', rate_limited: 'clock' };

/** A search problem as a small closable badge. `status` is what a dismissal remembers. */
export interface StatusBadge { id: string; status: string; label: string; sentence: string; icon: IconName; tone: 'error' | 'info' }
/** A search that is off is information; one that failed, hit its limit or came back short is an error. */
const badgeTones: Record<Exclude<DiscoveryStatus, 'complete'>, StatusBadge['tone']> = { disabled: 'info', partial: 'error', failed: 'error', rate_limited: 'error' };

const shownFor = (kind: DiscoveryKind, filter: string) =>
	filter === 'all' || kind === filter || (filter === 'academic' && (kind === 'sources' || kind === 'papers')) || (filter === 'history' && (kind === 'sources' || kind === 'history'));

export function discoveryBadges(result: StudyResult, filter: string): StatusBadge[] {
	const badges: StatusBadge[] = (Object.entries(result.discovery ?? {}) as [DiscoveryKind, DiscoveryStatus][])
		.filter((entry): entry is [DiscoveryKind, Exclude<DiscoveryStatus, 'complete'>] => entry[1] !== 'complete' && shownFor(entry[0], filter))
		.map(([kind, status]) => ({ id: kind, status, label: badgeLabels[status](shortLabels[kind]), sentence: customSentences[kind]?.[status] ?? `${labels[kind]} ${sentences[status]}`, icon: badgeIcons[status], tone: badgeTones[status] }));
	if (result.message) {
		const [label, icon, tone]: [string, IconName, StatusBadge['tone']] = result.message.startsWith('No discoveries could be verified') ? ['No verified discoveries', 'info', 'info']
			: /^(AI explanations|The AI summary)/.test(result.message) ? ['AI notes unavailable', 'info', 'info']
			: ['Discoveries unavailable', 'warning', 'error'];
		badges.push({ id: 'discoveries', status: label, label, sentence: result.message, icon, tone });
	}
	return badges;
}

export function discoveryNotices(result: StudyResult, filter: string): string[] {
	return discoveryBadges({ ...result, message: undefined }, filter).map((badge) => badge.sentence);
}

export function emptyCategory(result: StudyResult, filter: string): string {
	if (filter === 'videos' || filter === 'testimonials') {
		return result.discovery?.[filter] === 'complete'
			? `No ${filter} matched this passage.`
			: `No reviewed ${filter} are available for this passage.`;
	}
	return filter === 'all' ? 'No notes are available for this passage.' : `No ${filter} notes are available for this passage.`;
}
