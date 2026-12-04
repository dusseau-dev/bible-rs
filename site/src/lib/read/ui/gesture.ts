import type { Attachment } from 'svelte/attachments';

/** Speed (px/ms) above which a release counts as a flick, whatever the distance. */
export const FLICK = 0.11;
/** Past a boundary, content moves this fraction of the finger's travel. */
export const FRICTION = 0.2;

/**
 * Whether a gesture released `offset` px along its axis, at `velocity` px/ms, commits: a flick of at
 * least `min` px, or a drag past `distance`.
 */
export function commits(offset: number, velocity: number, distance: number, min = 16) {
	return offset >= distance || (offset >= min && velocity > FLICK);
}

/** A pointer's speed along one axis over its last ~100ms, in px/ms. */
export function velocity() {
	let samples: [time: number, at: number][] = [];
	return {
		add(time: number, at: number) {
			samples.push([time, at]);
			samples = samples.filter(([t]) => time - t <= 100);
		},
		get() {
			if (samples.length < 2) return 0;
			const [[t0, a0], [t1, a1]] = [samples[0], samples[samples.length - 1]];
			return t1 > t0 ? (a1 - a0) / (t1 - t0) : 0;
		}
	};
}

/** The reader's motion token, as a number (0 under Reduce Motion or keyboard input). */
function travel(node: HTMLElement) {
	return Number(getComputedStyle(node).getPropertyValue('--motion-travel') || 1);
}

const EASE = 'cubic-bezier(0.23, 1, 0.32, 1)';

/** Keeps a drag's pointer on `node` even when the finger leaves it (a pointer already gone can't be). */
export function capture(node: Element, pointerId: number) {
	try {
		node.setPointerCapture(pointerId);
	} catch {
		/* Released before capture: the drag ends with its pointerup anyway. */
	}
}

/**
 * Lets a bottom sheet be dragged down to close from its `[data-sheet-handle]` parts (the grip and
 * the header; controls inside them keep their taps). The sheet follows the first finger only, with
 * friction above its resting place, and closes on a flick or past a quarter of its height;
 * otherwise it settles back (at once under Reduce Motion). A sheet that can't be dragged in its
 * current state (expanded, or not docked at the bottom) leaves `data-sheet-handle` off, which also
 * gives its header back to native panning (read.css).
 */
export function dragToDismiss(onclose: () => void): Attachment<HTMLElement> {
	return (sheet) => {
		let drag: { id: number; y: number; moved: boolean; speed: ReturnType<typeof velocity> } | null = null;
		let settling = 0;

		const reset = () => {
			clearTimeout(settling);
			sheet.style.translate = sheet.style.opacity = sheet.style.transition = '';
		};
		const settle = (to: { translate: string; opacity?: string }, ms: number, then: () => void) => {
			sheet.style.transition = `translate ${ms}ms ${EASE}, opacity ${ms}ms ${EASE}`;
			sheet.style.translate = to.translate;
			sheet.style.opacity = to.opacity ?? '';
			clearTimeout(settling);
			settling = window.setTimeout(then, ms);
		};

		function down(e: PointerEvent) {
			const target = e.target as Element;
			if (drag || !e.isPrimary || e.button !== 0) return;
			if (!target.closest('[data-sheet-handle]') || target.closest('button, a, input, textarea, select')) return;
			reset();
			drag = { id: e.pointerId, y: e.clientY, moved: false, speed: velocity() };
			drag.speed.add(e.timeStamp, 0);
			capture(sheet, e.pointerId);
			sheet.style.transition = 'none';
		}
		function move(e: PointerEvent) {
			if (!drag || e.pointerId !== drag.id) return;
			const dy = e.clientY - drag.y;
			drag.moved ||= Math.abs(dy) > 4;
			drag.speed.add(e.timeStamp, dy);
			sheet.style.translate = `0 ${dy < 0 ? dy * FRICTION : dy}px`;
		}
		function up(e: PointerEvent) {
			if (!drag || e.pointerId !== drag.id) return;
			const { moved, speed } = drag;
			const dy = e.clientY - drag.y;
			drag = null;
			// The release would otherwise click whatever is under it (a dialog closes on its own clicks).
			// Only a click inside the sheet is the drag's own; a quick tap elsewhere still goes through.
			if (moved) {
				const swallow = (c: Event) => {
					if (!sheet.contains(c.target as Node)) return;
					c.stopPropagation();
					c.preventDefault();
					removeEventListener('click', swallow, true);
				};
				addEventListener('click', swallow, true);
				setTimeout(() => removeEventListener('click', swallow, true), 300);
			}
			if (e.type === 'pointerup' && commits(dy, speed.get(), sheet.offsetHeight / 4)) {
				// Reduce Motion fades the sheet where it is instead of sliding it away.
				const out = travel(sheet) ? { translate: `0 ${sheet.offsetHeight + 24}px` } : { translate: `0 ${Math.max(0, dy)}px`, opacity: '0' };
				settle(out, 200, () => { onclose(); reset(); });
			} else if (travel(sheet)) {
				settle({ translate: '0 0' }, 240, reset);
			} else {
				reset();
			}
		}

		sheet.addEventListener('pointerdown', down);
		sheet.addEventListener('pointermove', move);
		sheet.addEventListener('pointerup', up);
		sheet.addEventListener('pointercancel', up);
		// A <dialog> closed another way (Escape) mid-drag reopens at rest.
		sheet.addEventListener('close', reset);
		return () => {
			sheet.removeEventListener('close', reset);
			reset();
			sheet.removeEventListener('pointerdown', down);
			sheet.removeEventListener('pointermove', move);
			sheet.removeEventListener('pointerup', up);
			sheet.removeEventListener('pointercancel', up);
		};
	};
}
