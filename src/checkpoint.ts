import { DOCTRINE_IDS } from './doctrines';
import { INTERDICTION_CONFIG } from './interdiction';
import { REFIT_SUPPORT, REFIT_SUPPORT_IDS } from './refit-support';
import {
	ESCORTS, FORMATION, HULLS, MAX_HULL, PASSAGE_SECONDS, REPAIR_CREWS, SECTORS, WEAPONS, WING_TIMING,
	craftCount, positionPlatforms, repairTargets, type Escort, type PassageReport, type Point, type State,
	type WeaponActivity, type Wing,
} from './simulation';
import { REACTOR_UNITS, SHIELD_CONFIG, type SystemsState } from './systems';

// Store mount order and fittings. Geometry and ownership come from the hulls.
// Flying fighters are shared with their wing, so save their IDs in escort order.
const snapshot = function (state: State, convoy: NonNullable<State['convoy']>) {
	const { engines, generator, sensors, interdiction, allocation, distanceTraveled, powerChanges, shield, shieldAbsorbed } = state.systems;
	const systems = { engines, generator, sensors, interdiction, allocation, distanceTraveled, powerChanges, shield, shieldAbsorbed };
	const { wave, time, ark, hull, salvage, kills, nextId, orders, launches, escortLosses,
		pulseCooldown, aegisRemaining, repairCooldown, repairs, fightersScrambled, coverage, wings } = state;
	return {
		wave, time, ark, hull, salvage, kills, nextId, orders, launches, escortLosses,
		pulseCooldown, aegisRemaining, repairCooldown, repairs, fightersScrambled, coverage, wings, systems,
		escorts: state.escorts.map(function (craft) { return craft.kind === 'guardian' ? craft : craft.id; }),
		elapsed: convoy.elapsed, doctrine: convoy.doctrine, initialFitChanged: convoy.initialFitChanged,
		reports: convoy.reports ?? [], platforms: convoy.platforms,
		mounts: state.mounts.map(function ({ weapon, level, integrity, cooldown, aim }) {
			return { weapon, level, integrity, cooldown, aim };
		}),
	};
};
type Fleet = ReturnType<typeof snapshot>;

export const checkpointFleet = function (state: State): unknown {
	return state.convoy && state.status === 'fitting' ? structuredClone(snapshot(state, state.convoy)) : undefined;
};

type Guard<T> = (value: unknown) => value is T;
const record = function (value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;
};
const shape = function <T extends object>(fields: { [K in keyof T]-?: Guard<T[K]> }): Guard<T> {
	return function (value): value is T {
		if (!record(value) || Object.keys(value).some(function (key) { return !Object.hasOwn(fields, key); })) return false;
		for (const key in fields) if (!fields[key](value[key])) return false;
		return true;
	};
};
const optional = function <T>(check: Guard<T>): Guard<T | undefined> {
	return function (value): value is T | undefined { return value === undefined || check(value); };
};
const list = function <T>(check: Guard<T>, limit: number): Guard<T[]> {
	return function (value): value is T[] {
		if (!Array.isArray(value) || value.length > limit) return false;
		for (const item of value) if (!check(item)) return false;
		return true;
	};
};
const oneOf = function <const T>(choices: readonly T[]): Guard<T> {
	return function (value): value is T { return choices.some(function (choice) { return choice === value; }); };
};
const range = function (max: number, min = 0): Guard<number> {
	return function (value): value is number { return typeof value === 'number' && value >= min && value <= max; };
};
const integer = function (max: number, min = 0): Guard<number> {
	const bounded = range(max, min);
	return function (value): value is number { return bounded(value) && Number.isInteger(value); };
};
const count = integer(1_000_000);
const id = integer(1_000_000, 1);
const scalar = range(1_000_000, -1_000_000);
const flag = oneOf([true, false]);
const point = shape<Point>({ x: scalar, y: scalar, z: optional(scalar) });
const integrity = range(100);
const sector = oneOf(SECTORS);
const priority = oneOf(['off', 'low', 'normal', 'high']);
const direction = oneOf([-1, 1]);
const weapon = oneOf(['rail', 'flak', 'missile', 'beam']);
const maxMounts = 8 + FORMATION.length * 4;
const duration = range(PASSAGE_SECONDS + 0.051);

const systems = shape<Omit<SystemsState, 'routeLength'>>({
	engines: shape({ integrity }), generator: shape({ integrity }),
	sensors: shape({ integrity, repairCooldown: range(18), impairments: count, repairs: count }),
	interdiction: shape({
		field: optional(shape({ id, world: point, remaining: range(INTERDICTION_CONFIG.lifetime, Number.MIN_VALUE) })),
		cooldown: range(INTERDICTION_CONFIG.cooldown), placements: count, redirected: count, blockedShots: count,
	}),
	allocation: shape({ engines: oneOf([4]), weapons: integer(REACTOR_UNITS), shields: integer(REACTOR_UNITS) }),
	distanceTraveled: range(1_000_000), powerChanges: count, shieldAbsorbed: range(1_000_000),
	shield: shape({ charge: range(SHIELD_CONFIG.capacity), capacity: oneOf([SHIELD_CONFIG.capacity]),
		rechargeDelay: range(4), hitFlash: range(0.25) }),
});

const craft = shape<Escort>({
	id, kind: oneOf(['guardian', 'interceptor']), wingId: optional(id), sector: optional(sector),
	x: scalar, y: scalar, z: optional(scalar), angle: scalar, hp: range(ESCORTS.guardian.hp, Number.MIN_VALUE),
	// Escort cooldowns continue counting down while no target is in range.
	cooldown: range(ESCORTS.guardian.reload, -600),
	flight: optional(shape<NonNullable<Escort['flight']>>({
		angle: scalar, side: direction, run: direction, course: oneOf(['intercept', 'broadside']), speed: range(10_000),
		pitch: optional(scalar), vx: optional(scalar), vy: optional(scalar), vz: optional(scalar),
		angularVelocity: optional(scalar), pitchVelocity: optional(scalar),
	})),
	turretAim: optional(shape({ mount: integer(3), angle: scalar, muzzle: point, aim: point, height: scalar })),
});
const wing = shape<Wing>({
	id, assignment: sector, phase: oneOf(['ready', 'launching', 'sortie', 'returning', 'rearming']),
	timer: range(WING_TIMING.sortie), craft: list(craft, 3),
});

const idle = optional(duration);
const activity = shape<WeaponActivity>({
	mount: integer(maxMounts - 1), platform: optional(count), weapon, shots: count, beamSeconds: duration,
	idleSeconds: optional(shape<NonNullable<WeaponActivity['idleSeconds']>>({ sortie: idle, disabled: idle, offline: idle, unpowered: idle, noContacts: idle,
		range: idle, arc: idle, turning: idle, reloading: idle })),
});
const hull = range(MAX_HULL, Number.MIN_VALUE);
const report = shape<PassageReport>({
	name: function (value): value is string { return typeof value === 'string' && value.length > 0 && value.length <= 128; },
	survived: oneOf([true]), hullBefore: hull, hullAfter: hull, kills: count, salvageEarned: count,
	disabledPlatforms: list(count, FORMATION.length), escortsLost: count, weaponsLost: count,
	recoveryHull: range(MAX_HULL), recoverySalvage: integer(1_000), weaponActivity: list(activity, maxMounts),
	blockade: optional(shape({ broken: integer(4), cancelled: integer(4), shielded: integer(4), hits: integer(4), damage: count })),
	support: optional(shape({ id: oneOf(REFIT_SUPPORT_IDS), hull: range(REFIT_SUPPORT.repair.amount),
		salvage: range(REFIT_SUPPORT.salvage.amount), shield: range(SHIELD_CONFIG.capacity) })),
});

const fleet = shape<Fleet>({
	wave: integer(11), time: range(600), elapsed: duration, ark: shape<State['ark']>({ x: scalar, y: scalar, z: optional(scalar), angle: scalar, speed: oneOf([0]) }),
	hull, salvage: count, kills: count, nextId: id, orders: count, launches: count, escortLosses: count,
	pulseCooldown: range(32), aegisRemaining: range(5), repairCooldown: range(600), systems,
	repairs: function (value): value is Record<string, number> {
		return record(value) && Object.values(value).every(integer(REPAIR_CREWS, 1));
	},
	fightersScrambled: flag, coverage: shape({ enabled: flag, all: optional(sector),
		priorities: shape({ port: priority, ahead: priority, astern: priority, starboard: priority }) }),
	wings: list(wing, 1_000), escorts: list(function (value): value is Escort | number { return id(value) || craft(value); }, 9),
	doctrine: optional(oneOf(DOCTRINE_IDS)), initialFitChanged: optional(flag), reports: list(report, 11),
	platforms: list(shape({ id: count, slot: oneOf(FORMATION), hull: oneOf(['corvette', 'frigate', 'cruiser']), hp: range(400, Number.MIN_VALUE) }), FORMATION.length),
	mounts: list(shape({ weapon: optional(weapon), level: integer(3), integrity, cooldown: range(WEAPONS.rail.reload), aim: scalar }), maxMounts),
});

const restoreEscorts = function (saved: Fleet, state: State): boolean {
	const active = new Set<number>();
	const fighters = new Map<number, Escort>();
	const ids = new Set<number>();
	const register = function (value: number) {
		if (value >= saved.nextId || ids.has(value)) return false;
		ids.add(value);
		return true;
	};
	const field = saved.systems.interdiction.field;
	if (field && !register(field.id)) return false;
	for (const group of saved.wings) {
		if (!register(group.id)) return false;
		const timers = { ready: 0, launching: WING_TIMING.launch, sortie: WING_TIMING.sortie, returning: WING_TIMING.sortie, rearming: WING_TIMING.rearm };
		if (group.timer > timers[group.phase]) return false;
		for (const fighter of group.craft) {
			if (fighter.kind !== 'interceptor' || fighter.wingId !== group.id || !register(fighter.id)
				|| fighter.hp > ESCORTS.interceptor.hp || fighter.cooldown > ESCORTS.interceptor.reload || fighter.turretAim) return false;
			if (group.phase === 'ready' || group.phase === 'rearming') continue;
			fighters.set(fighter.id, fighter);
			if (group.phase !== 'returning') active.add(fighter.id);
		}
	}
	for (const entry of saved.escorts) {
		if (typeof entry === 'number') {
			const fighter = fighters.get(entry);
			if (!fighter?.flight) return false;
			state.escorts.push(fighter);
			fighters.delete(entry);
			active.delete(entry);
		} else {
			if (entry.kind !== 'guardian' || entry.wingId !== undefined || !register(entry.id)) return false;
			state.escorts.push(entry);
		}
	}
	// Preserve the v1 read limit for saves made mid-recall. Only individually
	// docked members of returning wings remain in fighters at this point.
	return active.size === 0 && craftCount(state) - fighters.size <= 9;
};

const validReports = function (saved: Fleet, state: State): boolean {
	if (saved.reports.length !== saved.wave) return false;
	let kills = 0;
	let losses = 0;
	for (const entry of saved.reports) {
		kills += entry.kills;
		losses += entry.escortsLost;
		if (entry.hullAfter + entry.recoveryHull > MAX_HULL || entry.disabledPlatforms.some(function (index) { return !saved.platforms[index]; })
			|| new Set(entry.disabledPlatforms).size !== entry.disabledPlatforms.length) return false;
		const activity = entry.weaponActivity;
		if (!activity?.length || entry.weaponsLost > activity.length || new Set(activity.map(function (a) { return a.mount; })).size !== activity.length) return false;
		for (const item of activity) {
			const mount = state.mounts[item.mount];
			if (!mount || item.platform !== mount.platform) return false;
		}
		const receipt = entry.support;
		if (receipt && ((receipt.id === 'shield') !== (receipt.shield > 0)
			|| (receipt.id === 'repair') !== (receipt.hull > 0)
			|| receipt.salvage !== (receipt.id === 'salvage' ? REFIT_SUPPORT.salvage.amount : 0))) return false;
	}
	return kills === saved.kills && losses === saved.escortLosses;
};

// The caller supplies a fresh convoy and discards it on failure. Its route,
// operation and voyage remain authoritative, even for a malformed checkpoint.
export const restoreFleet = function (payload: unknown, state: State): boolean {
	const convoy = state.convoy;
	if (!convoy || state.status !== 'fitting' || !fleet(payload)) return false;
	const saved = structuredClone(payload);
	const { systems, platforms, mounts, doctrine, initialFitChanged, reports, elapsed, escorts, ...values } = saved;
	const { engines, weapons, shields } = systems.allocation;
	if (engines + weapons + shields !== REACTOR_UNITS || systems.distanceTraveled > state.systems.routeLength
		|| saved.ark.x !== systems.distanceTraveled || saved.ark.y !== 0 || saved.ark.angle !== 0
		|| saved.time > saved.wave * (PASSAGE_SECONDS + 0.051) || elapsed > saved.time
		|| (saved.wave > 0 && elapsed < PASSAGE_SECONDS - 1e-8)) return false;
	if (platforms.length < 2 || new Set(platforms.map(function (ship) { return ship.slot; })).size !== platforms.length) return false;
	state.mounts = state.mounts.filter(function (mount) { return mount.platform === undefined; });
	for (const [index, ship] of platforms.entries()) {
		const config = HULLS[ship.hull];
		if (ship.id !== index || ship.hp > config.hp || (index < 2 && ship.hull !== 'frigate')) return false;
		for (let i = 0; i < config.mounts; i++) {
			state.mounts.push({ platform: index, x: 0, y: 0, aim: 0, integrity: 100, weapon: undefined, level: 0, cooldown: 0 });
		}
	}
	if (mounts.length !== state.mounts.length) return false;
	convoy.platforms = platforms;
	positionPlatforms(state);
	for (const [index, mount] of state.mounts.entries()) {
		const fit = mounts[index];
		if (!fit || (fit.weapon === undefined) !== (fit.level === 0) || (fit.weapon && fit.cooldown > WEAPONS[fit.weapon].reload)) return false;
		Object.assign(mount, fit);
	}
	if (!validReports(saved, state)) return false;
	convoy.elapsed = elapsed;
	if (reports.length) convoy.reports = reports;
	if (doctrine) convoy.doctrine = doctrine;
	if (initialFitChanged !== undefined) convoy.initialFitChanged = initialFitChanged;
	Object.assign(state.systems, systems);
	Object.assign(state, values);
	const targets = repairTargets(state);
	let crews = 0;
	for (const [target, count] of Object.entries(saved.repairs)) {
		if (!targets.some(function (item) { return item.id === target; })) return false;
		crews += count;
	}
	return crews <= REPAIR_CREWS && restoreEscorts(saved, state);
};
