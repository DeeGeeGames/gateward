import { FORMATION_SLOTS, HULLS } from './formation';
import type { Platform, State } from './simulation';
import { DECK_ALTITUDE, worldPoint } from './space';

export const damagePlatform = function (state: State, platform: Platform, damage: number, cause: 'plasma' | 'enemy fire' | 'flak battery') {
	if (platform.hp <= 0) return;
	platform.hp = Math.max(0, platform.hp - damage);
	if (platform.hp > 0) return;
	let lost = 0;
	for (const mount of state.mounts) {
		if (mount.platform !== platform.id) continue;
		if (mount.weapon) lost++;
		mount.weapon = undefined;
		mount.level = 0;
		mount.integrity = 0;
	}
	const point = worldPoint(state, FORMATION_SLOTS[platform.slot]);
	state.effects.push({
		...point, z: DECK_ALTITUDE, radius: HULLS[platform.hull].radius * 2, life: 1.1, maxLife: 1.1,
		color: '#ff9969', feedback: { kind: 'destruction', platform: platform.id },
	});
	state.message = `P${platform.id + 1} disabled by ${cause}` + (lost ? ` · ${lost} ${lost === 1 ? 'gun' : 'guns'} lost` : '');
	state.messageTime = 4;
};
