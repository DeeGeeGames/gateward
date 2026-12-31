import { expect, test } from 'bun:test';
import { chargingBattery, inFlight, orderStrike } from '../src/blockade';
import { applyDoctrine } from '../src/doctrines';
import { canCruise, STEP_SECONDS } from '../src/passage-cruise';
import { damagePlatform } from '../src/platform-damage';
import { assignRepair, launchPassage, pulse, step, type State } from '../src/simulation';
import { chooseRoute, createVoyage } from '../src/voyage';
import { restoreVoyage, serializeVoyage } from '../src/voyage-storage';

const launch = function () {
	const state = createVoyage(8199);
	applyDoctrine(state, 'spearhead');
	chooseRoute(state, 0);
	expect(launchPassage(state)).toBe(true);
	// Isolate battery orders and damage from the randomized fighter screen.
	state.enemies = [];
	state.arrivals = [];
	return state;
};
const advance = function (state: State, seconds: number) {
	for (let tick = 0; tick < Math.round(seconds / STEP_SECONDS); tick++) step(state, STEP_SECONDS);
};

test('a sortie commits one ship, costs firing time and leaves the next shot for Aegis', function () {
	const state = launch();
	expect(orderStrike(state, 0)).toBe(false);
	advance(state, 2);
	state.paused = true;
	expect(orderStrike(state, 0)).toBe(false);
	state.paused = false;
	expect(orderStrike(state, 0)).toBe(true);
	expect(orderStrike(state, 1)).toBe(false);
	advance(state, 2);
	expect(inFlight(state, 0)).toBe(true);
	expect(canCruise(state)).toBe(false);
	advance(state, 11);
	expect(inFlight(state, 0)).toBe(false);
	expect(canCruise(state)).toBe(true);
	expect(state.blockade?.report.broken).toBe(1);
	advance(state, 3.5);
	expect(canCruise(state)).toBe(false);
	advance(state, 2);
	expect(orderStrike(state, 0)).toBe(false);
	advance(state, 10);
	expect(orderStrike(state, 1)).toBe(false);
	expect(pulse(state)).toBe(true);
	advance(state, 15);
	const restored = restoreVoyage(serializeVoyage(state) ?? '');
	const report = restored?.convoy?.reports?.[0];
	expect(report?.blockade).toMatchObject({ broken: 1, shielded: 1, damage: 31, hits: 0 });
	expect(report?.weaponActivity?.find(function (gun) { return gun.platform === 0; })?.idleSeconds?.sortie).toBeGreaterThan(4);
});

test('flak that loses its ship cannot retarget the ark or damage a second ship', function () {
	const state = launch();
	advance(state, 21);
	const target = chargingBattery(state)?.target;
	const ship = state.convoy?.platforms.find(function (p) { return p.id === target; });
	if (!ship) throw new Error('Expected a flak target');
	damagePlatform(state, ship, ship.hp, 'enemy fire');
	const shield = state.systems.shield.charge;
	advance(state, 12);
	expect(state.blockade?.report).toMatchObject({ cancelled: 1, hits: 1, damage: 0 });
	expect(state.systems.shield.charge).toBeGreaterThanOrEqual(shield);
});

test('reassigning crews cannot replenish plating until the next passage', function () {
	const state = launch();
	state.hull = 600;
	expect(assignRepair(state, 'hull', 4)).toBe(true);
	advance(state, 2);
	expect(assignRepair(state, 'hull', 0)).toBe(true);
	expect(assignRepair(state, 'hull', 3)).toBe(true);
	advance(state, 6);
	expect(state.hull).toBeCloseTo(840);
	expect(state.repairs['hull']).toBeUndefined();
	expect(assignRepair(state, 'hull', 1)).toBe(false);
	advance(state, 38);
	chooseRoute(state, 0);
	expect(launchPassage(state)).toBe(true);
	expect(assignRepair(state, 'hull', 1)).toBe(true);
});
