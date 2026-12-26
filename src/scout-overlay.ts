import type { Passage } from './operations';
import { toScreen, TURRET_HEIGHT, type View } from './projection';
import { covered, type EnemyKind, type Mount, type State } from './simulation';
import { worldPoint } from './space';

export const SCOUT_MARKERS = {
	lock: { symbol: '⊗', color: '#ff8169' },
	raider: { symbol: '▲', color: '#efca92' },
	armored: { symbol: '◆', color: '#efca92' },
	bomber: { symbol: '■', color: '#ffa488' },
	flagship: { symbol: '✦', color: '#ffa488' },
	carrier: { symbol: '⬡', color: '#ffa488' },
} satisfies Record<EnemyKind, { symbol: string; color: string }>;

// Compare against the same world-space origins and altitudes that launchPassage uses.
// This describes the opening geometry, before contacts move or guns turn.
export const openingCoverage = function (state: State, passage: Passage, mounts: readonly Mount[]) {
	const starts = passage.threats.filter(function (threat) { return !threat.delay; });
	const count = starts.filter(function (threat) {
		const point = worldPoint(state, threat);
		return mounts.some(function (mount) { return mount.weapon && covered(state, mount, point); });
	}).length;
	return `${count} of ${starts.length} in reach at launch`;
};

export const drawScoutPositions = function (ctx: CanvasRenderingContext2D, passage: Passage, state: State, view: View, mounts: readonly Mount[]) {
	ctx.save();
	ctx.font = view.scale < 0.15 ? 'bold 10px system-ui, sans-serif' : 'bold 13px system-ui, sans-serif';
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	ctx.lineWidth = 3;
	ctx.lineJoin = 'round';
	ctx.strokeStyle = '#09121c';
	for (const threat of passage.threats) {
		if (threat.delay) continue;
		// Use the deployment offsets in the arc's plane so orbit and zoom keep both registered.
		const point = worldPoint(state, threat);
		const at = toScreen(point, view, TURRET_HEIGHT);
		if (mounts.some(function (mount) { return mount.weapon && covered(state, mount, point); })) {
			ctx.save();
			ctx.beginPath();
			ctx.arc(at.x, at.y, view.scale < 0.15 ? 7 : 9, 0, Math.PI * 2);
			ctx.fillStyle = '#082028e6';
			ctx.fill();
			ctx.strokeStyle = '#89fadd';
			ctx.lineWidth = 1.6;
			ctx.stroke();
			ctx.restore();
		}
		const marker = SCOUT_MARKERS[threat.kind];
		ctx.strokeText(marker.symbol, at.x, at.y);
		ctx.fillStyle = marker.color;
		ctx.fillText(marker.symbol, at.x, at.y);
	}
	ctx.restore();
};
