import { FORMATION_SLOTS } from './formation';
import { damagePlatform } from './platform-damage';
import { DECK_ALTITUDE, localPoint, worldPoint } from './space';
import { absorbShieldDamage } from './systems';
import type { Platform, Point, State } from './simulation';

interface Sortie {
	readonly ship: number;
	readonly start: number;
	readonly hit: number;
	readonly home: number;
}

export interface Battery {
	readonly id: number;
	readonly x: number;
	readonly y: number;
	readonly opens: number;
	readonly fires: number;
	readonly kind: 'lance' | 'flak';
	readonly damage: number;
	target?: number;
	sortie?: Sortie;
	outcome?: 'broken' | 'shielded' | 'hit' | 'lost';
	resolvedAt?: number;
	result?: string;
}

export interface BlockadeReport {
	broken: number;
	shielded: number;
	hits: number;
	cancelled: number;
	damage: number;
}

export interface Blockade {
	hullPlating: number;
	batteries: Battery[];
	report: BlockadeReport;
}

export const passageSpeed = 1920 / 45;
const lance = 'lance';
const flak = 'flak';
type Sequence = readonly Battery['kind'][];
// The two courses through a sector call for different reserves. On a rescue
// route it's usually the picket ships, rather than the ark, that need cover.
const lines: readonly (readonly [Sequence, Sequence?])[] = [
	[[lance, flak]],
	[[lance, lance], [flak, lance]],
	[[flak, lance], [lance, flak]],
	[[lance, flak, lance]],
	[[flak, lance, lance], [lance, flak, flak]],
	[[flak, lance, flak], [lance, lance]],
	[[lance, flak, flak], [flak, lance, lance]],
	[[flak, lance, flak]],
	[[flak, flak, lance], [lance, lance, flak]],
	[[lance, flak], [lance, flak, flak]],
	[[flak, lance, flak], [lance, flak, lance]],
	[[lance, flak, lance, flak]],
];

export const planBlockade = function (state: State, wave: number, branch = state.voyage?.path[wave] ?? 0): Battery[] {
	const voyage = state.voyage;
	// Kepler remains the short gunnery and formation exercise.
	if (!voyage && state.convoy?.operation !== 'long-wake' && state.convoy?.operation !== 'iron-crossing') return [];
	const veteran = voyage?.veteran ?? state.convoy?.operation === 'iron-crossing';
	const row = lines[wave];
	const sequence = row?.[branch] ?? row?.[0] ?? [];
	const guns: Sequence = veteran && wave >= 2 && sequence.length < 4 ? [...sequence, lance] : sequence;
	const times = guns.length === 2 ? [14, 32] : guns.length === 3 ? [11, 24, 38] : [10, 20, 30, 40];
	const firstSide = (voyage?.choices[wave]?.[branch]?.threats[0]?.y ?? (wave % 2 ? 1 : -1)) < 0 ? -1 : 1;
	return guns.map(function (kind, id) {
		const second = times[id];
		if (second === undefined) throw new Error('Missing battery position');
		const side = id % 2 ? -firstSide : firstSide;
		const strength = Math.floor(wave / 4) + Number(veteran);
		return {
			id, kind, x: state.ark.x + second * passageSpeed, y: state.ark.y + side * 790,
			opens: state.time + Math.max(1, second - (wave === 0 ? 13 : 10)),
			fires: state.time + second,
			damage: kind === lance ? 220 + strength * 45 : 155 + strength * 45,
		};
	});
};

export const chargingBattery = function (state: State) {
	return state.blockade?.batteries.find(function (gun) { return !gun.outcome && gun.opens <= state.time; });
};

export const inFlight = function (state: State, id: number, at = state.time) {
	return state.blockade?.batteries.some(function (gun) { return gun.sortie?.ship === id && at < gun.sortie.home; }) ?? false;
};

export const batteryTarget = function (state: State, gun: Battery): Point {
	const platform = state.convoy?.platforms.find(function (ship) { return ship.id === gun.target; });
	const pose = platform && sortiePose(state, platform);
	const station = pose ?? (platform ? FORMATION_SLOTS[platform.slot] : { x: 0, y: 0 });
	return worldPoint(state, { x: station.x, y: station.y, z: DECK_ALTITUDE + (pose?.lift ?? 0) });
};

export const armed = function (state: State, id: number) {
	return state.mounts.some(function (m) { return m.platform === id && m.weapon && m.integrity > 0; });
};

export const strikeTime = function (ship: Pick<Platform, 'slot' | 'hull'>, gun: Battery, arkX: number) {
	const station = FORMATION_SLOTS[ship.slot];
	const speed = ship.hull === 'corvette' ? 460 : ship.hull === 'frigate' ? 370 : 290;
	return 1.6 + Math.hypot(gun.x - arkX - station.x, gun.y - station.y) / speed;
};

export const strikeOption = function (state: State, ship: Platform, gun: Battery) {
	const seconds = strikeTime(ship, gun, state.ark.x);
	const reason = ship.hp <= 0 ? 'Disabled'
		: state.blockade?.batteries.some(function (b) { return b.sortie?.ship === ship.id; }) ? 'Spent'
		: !armed(state, ship.id) ? 'Unarmed'
		: state.time + seconds > gun.fires ? 'Too far' : '';
	return { seconds, reason };
};

export const orderStrike = function (state: State, id: number): boolean {
	const gun = chargingBattery(state);
	const ship = state.convoy?.platforms.find(function (platform) { return platform.id === id; });
	if (!ship || !gun || gun.sortie || state.status !== 'running' || state.paused || !state.focused || state.hull <= 0) return false;
	const { seconds, reason } = strikeOption(state, ship, gun);
	if (reason) return false;
	const hit = state.time + seconds;
	gun.sortie = { ship: id, start: state.time, hit, home: hit + seconds + 0.8 };
	state.orders++;
	return true;
};

// Ships climb out of the convoy's plane, turn across the gun and rejoin
// their own moving station. During the run the station is empty.
export const sortiePose = function (state: State, ship: Platform) {
	const gun = state.blockade?.batteries.find(function (b) { return b.sortie?.ship === ship.id; });
	const run = gun?.sortie;
	if (!gun || !run || state.time >= run.home) return undefined;
	const station = FORMATION_SLOTS[ship.slot];
	const target = localPoint(state, gun);
	const inbound = state.time > run.hit;
	const elapsed = state.time - (inbound ? run.hit : run.start);
	const duration = inbound ? run.home - run.hit : run.hit - run.start;
	const t = Math.min(1, Math.max(0, elapsed / duration));
	const fraction = t * t * (3 - 2 * t);
	const u = inbound ? 1 - fraction : fraction;
	// A continuous fly-by tangent takes the ship across the battery instead
	// of spinning it in place at the instant of impact.
	const dx = target.x - station.x;
	const dy = target.y - Math.sign(target.y) * 170 - station.y;
	const side = Math.sign(dy) || 1;
	const arc = 175 * Math.sin(Math.PI * t) * (inbound ? -1 : 1);
	const x = station.x + dx * u + arc;
	const y = station.y + dy * u + side * 84 * Math.sin(Math.PI * u);
	const lift = 145 * u + 125 * Math.sin(Math.PI * u);
	const rate = (inbound ? -1 : 1) * 6 * t * (1 - t);
	const vx = dx * rate + (inbound ? -1 : 1) * 175 * Math.PI * Math.cos(Math.PI * t) + passageSpeed * (1 - u) * duration;
	const vy = (dy + side * 84 * Math.PI * Math.cos(Math.PI * u)) * rate;
	const angle = Math.atan2(vy, vx);
	const aim = Math.atan2(target.y - y, target.x - x);
	return { x, y, lift, angle, aim, station };
};

export const strikeMount = function (pose: NonNullable<ReturnType<typeof sortiePose>>, mount: Point) {
	const x = mount.x - pose.station.x, y = mount.y - pose.station.y;
	const c = Math.cos(pose.angle), s = Math.sin(pose.angle);
	return { x: pose.x + x * c - y * s, y: pose.y + x * s + y * c };
};

const lockTarget = function (state: State, gun: Battery) {
	if (gun.kind === lance || gun.sortie) return;
	if (gun.target !== undefined) {
		if (state.convoy?.platforms.some(function (ship) { return ship.id === gun.target && ship.hp > 0; })) return;
		gun.outcome = 'lost';
		if (state.blockade) state.blockade.report.cancelled++;
		gun.resolvedAt = state.time;
		gun.result = 'Flak lost its target · shot cancelled';
		return;
	}
	let nearest = Infinity;
	for (const ship of state.convoy?.platforms ?? []) {
		if (ship.hp <= 0) continue;
		const point = worldPoint(state, FORMATION_SLOTS[ship.slot]);
		const range = Math.hypot(point.x - gun.x, point.y - gun.y);
		if (range < nearest) { nearest = range; gun.target = ship.id; }
	}
};

export const advanceBlockade = function (state: State) {
	const report = state.blockade?.report;
	if (!report) return;
	for (const battery of state.blockade?.batteries ?? []) {
		if (battery.opens <= state.time && !battery.outcome) lockTarget(state, battery);
	}
	const gun = chargingBattery(state);
	if (!gun) return;
	if (gun.sortie && state.time >= gun.sortie.hit) {
		gun.outcome = 'broken';
		gun.resolvedAt = state.time;
		report.broken++;
		gun.result = 'Returning to formation · ' + gun.damage + ' damage prevented';
		state.effects.push({ x: gun.x, y: gun.y, z: 0, radius: 140, life: 0.95, maxLife: 0.95, color: '#ffc18f', feedback: { kind: 'destruction' } });
		return;
	}
	if (state.time < gun.fires) return;
	const protectedByAegis = state.aegisRemaining > 0;
	gun.resolvedAt = state.time;
	gun.outcome = protectedByAegis ? 'shielded' : 'hit';
	if (protectedByAegis) report.shielded++;
	else report.hits++;
	const damage = Math.round(gun.damage * (protectedByAegis ? 0.2 : 1));
	const target = batteryTarget(state, gun);
	const ship = state.convoy?.platforms.find(function (p) { return p.id === gun.target; });
	const armor = ship ? damage : absorbShieldDamage(state.systems, damage);
	const hull = Math.min(ship?.hp ?? state.hull, armor);
	if (ship) damagePlatform(state, ship, damage, 'flak battery');
	else state.hull -= hull;
	report.damage += Math.round(hull);
	const loss = Math.round(hull) > 0 ? `−${Math.round(hull)} hull` : 'hull intact';
	gun.result = ship ? `P${ship.id + 1} · ${loss}` : `Ark · ${damage > armor ? '−' + Math.round(damage - armor) + ' shield · ' : ''}${loss}`;
	state.effects.push({
		...target, radius: 100, life: 0.7, maxLife: 0.7, color: protectedByAegis ? '#88f1e4' : '#ff8660',
		feedback: { kind: 'impact', shield: damage - armor, armor: 0, hull, deck: !ship },
	});
};
