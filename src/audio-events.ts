import type { State } from './simulation';
import type { Battery } from './blockade';
import { canAcquire } from './sensors';
import { operationOutcome } from './trial-summary';

type BatterySound = 'charging' | 'urgent' | 'sortie' | 'batteryBroken' | 'deflected' | 'lanceHit' | 'flakHit';
export type Sound = BatterySound | 'beam' | 'flak' | 'rail' | 'missile' | 'escort' | 'impact' | 'explosion' | 'damage' | 'contact' | 'clear' | 'pulse' | 'repair' | 'depart' | 'won' | 'arrivalWithLosses' | 'lost' | 'order';

const batterySound = function (state: State, battery: Battery): BatterySound | undefined {
	if (battery.outcome === 'lost') return;
	if (battery.outcome === 'broken') return 'batteryBroken';
	if (battery.outcome === 'shielded') return 'deflected';
	if (battery.outcome === 'hit') return battery.kind === 'lance' ? 'lanceHit' : 'flakHit';
	if (state.status !== 'running' || state.time < battery.opens) return;
	if (battery.sortie) return 'sortie';
	const remaining = battery.fires - state.time;
	if (remaining <= state.aegisRemaining) return;
	return remaining <= 4 ? 'urgent' : 'charging';
};

// Observe presentation state after every fixed step; never mutate gameplay or queue audio.
export const createSoundObserver = function () {
	let effects = new WeakSet<State['effects'][number]>();
	const batteryCues = new WeakMap<Battery, BatterySound>();
	let previous: { state: State; hull: number; kills: number; losses: number; contacts: Set<number>; cleared: boolean; pulse: number; repair: number; status: State['status']; lastShot: number; cooldowns: number[]; escorts: Map<number, number> } | undefined;
	return function (state: State): Sound[] {
		const before = previous;
		previous = { state, hull: state.hull, kills: state.kills, losses: state.escortLosses, contacts: new Set(state.enemies.filter(function (enemy) { return enemy.hp > 0 && canAcquire(state, enemy); }).map(function (enemy) { return enemy.id; })), cleared: state.cleared, pulse: state.pulseCooldown, repair: state.repairCooldown, status: state.status, lastShot: state.nextId - 1, cooldowns: state.mounts.map(function (mount) { return mount.cooldown; }), escorts: new Map(state.escorts.map(function (craft) { return [craft.id, craft.cooldown]; })) };
		const sounds = new Set<Sound>();
		// Latch the actual phase, including commands made between simulation steps.
		for (const battery of state.blockade?.batteries ?? []) {
			const cue = batterySound(state, battery);
			if (!cue || batteryCues.get(battery) === cue) continue;
			batteryCues.set(battery, cue);
			sounds.add(cue);
		}
		if (!before || before.state !== state) { effects = new WeakSet(state.effects); return []; }
		// A close-range projectile may hit and disappear within the same fixed step.
		for (const [index, mount] of state.mounts.entries()) {
			const cooldown = before.cooldowns[index];
			if (mount.weapon && cooldown !== undefined && mount.cooldown > Math.max(0, cooldown)) sounds.add(mount.weapon);
		}
		for (const craft of state.escorts) {
			const cooldown = before.escorts.get(craft.id);
			if (cooldown !== undefined && craft.cooldown > cooldown) sounds.add('escort');
		}
		for (const effect of state.effects) {
			if (!effects.has(effect) && (effect.feedback?.kind === 'impact' || effect.radius === 10 || effect.radius === 15 || effect.radius === 85)) sounds.add('impact');
			if (!effects.has(effect) && effect.feedback?.kind === 'destruction' && effect.feedback.platform !== undefined) {
				sounds.add('explosion');
				sounds.add('damage');
			}
			effects.add(effect);
		}
		for (const shot of state.shots) {
			if (shot.id <= before.lastShot || shot.side !== 'player') continue;
			if (shot.weapon !== 'hostile' && shot.weapon !== 'beam') sounds.add(shot.weapon);
		}
		if (state.hull < before.hull) sounds.add('damage');
		if (state.kills > before.kills || state.escortLosses > before.losses) sounds.add('explosion');
		if ([...previous.contacts].some(function (id) { return !before.contacts.has(id); })) sounds.add('contact');
		if (state.cleared && !before.cleared) sounds.add('clear');
		if (state.pulseCooldown > before.pulse) sounds.add('pulse');
		if (state.repairCooldown > before.repair) sounds.add('repair');
		if (state.status !== before.status) {
			if (state.status === 'running') sounds.add('depart');
			const outcome = operationOutcome(state);
			if (outcome) sounds.add(outcome === 'intact' ? 'won' : outcome === 'arkDestroyed' ? 'lost' : 'arrivalWithLosses');
		}
		return [...sounds];
	};
};
