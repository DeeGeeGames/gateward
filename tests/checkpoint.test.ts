import { expect, test } from 'bun:test';
import { chooseRoute, createVoyage, overdrive } from '../src/voyage';
import { checkpointFleet, restoreFleet } from '../src/checkpoint';
import { applyDoctrine } from '../src/doctrines';
import { chooseRefitSupport } from '../src/refit-support';
import {
	arrangePlatform, assignRepair, build, constructPlatform, createConvoyState, deploy, launchPassage,
	placeInterdiction, pulse, scrambleAll, setAllocation, setCoveragePriority, step, upgrade, type State,
} from '../src/simulation';

const roundTrip = function (source: State) {
	const payload: unknown = JSON.parse(JSON.stringify(checkpointFleet(source)));
	const restored = createConvoyState();
	restored.systems.routeLength = source.systems.routeLength;
	expect(restoreFleet(payload, restored)).toBe(true);
	expect(restored.mounts).toEqual(source.mounts);
	expect(JSON.stringify(checkpointFleet(restored))).toEqual(JSON.stringify(payload));
	return restored;
};

test('an initial fit preserves new hull geometry, upgrades and doctrine eligibility without owning route metadata', function () {
	const state = createConvoyState();
	expect(applyDoctrine(roundTrip(state), 'balanced')).toBe(true);
	expect(constructPlatform(state, 'middle-6', 'cruiser')).toBe(true);
	expect(build(state, 15, 'rail')).toBe(true);
	expect(upgrade(state, 15)).toBe(true);
	expect(arrangePlatform(state, 2, 'port')).toBe(true);
	const saved = checkpointFleet(state);
	const fresh = createConvoyState('iron-crossing');
	fresh.systems.routeLength = 12345;
	expect(restoreFleet(saved, fresh)).toBe(true);
	expect(fresh.convoy?.operation).toBe('iron-crossing');
	expect(fresh.systems.routeLength).toBe(12345);
	expect(fresh.mounts).toEqual(state.mounts);
	expect(roundTrip(state).convoy?.initialFitChanged).toBe(true);
	expect(launchPassage(state)).toBe(true);
	expect(checkpointFleet(state)).toBeUndefined();
});

const refit = function () {
	const state = createConvoyState();
	expect(applyDoctrine(state, 'balanced')).toBe(true);
	expect(deploy(state, 'interceptor')).toBe(true);
	expect(setCoveragePriority(state, 'ahead', 'all')).toBe(true);
	expect(setAllocation(state, { engines: 4, weapons: 5, shields: 1 })).toBe(true);
	expect(launchPassage(state)).toBe(true);
	state.enemies = [];
	state.hull = 720;
	for (let tick = 0; tick < 880; tick++) step(state, 0.05);
	expect(scrambleAll(state)).toBe(true);
	expect(pulse(state)).toBe(true);
	for (let tick = 0; tick < 20; tick++) step(state, 0.05);
	expect(state.status).toBe('fitting');
	expect(chooseRefitSupport(state, 'salvage')).toBe(true);
	expect(assignRepair(state, 'hull', 2)).toBe(true);
	expect(deploy(state, 'guardian')).toBe(true);
	expect(upgrade(state, 2)).toBe(true);
	return state;
};

test('a refit restores active fighter references and resumes the same simulation without granting support twice', function () {
	const state = refit();
	const restored = roundTrip(state);
	expect(restored.escorts[0]).toBe(restored.wings[0]?.craft[0]);
	expect(restored.escorts[0]).not.toBe(state.escorts[0]);
	expect(chooseRefitSupport(restored, 'salvage')).toBe(false);
	for (const convoy of [state, restored]) {
		expect(launchPassage(convoy)).toBe(true);
		for (let tick = 0; tick < 150; tick++) step(convoy, 0.05);
	}
	expect(restored).toEqual(state);
});

test('a still active interdiction field retains its world position and cooldown across a passage', function () {
	const state = createConvoyState();
	build(state, 0, 'flak');
	launchPassage(state);
	state.enemies = [];
	for (let tick = 0; tick < 880; tick++) step(state, 0.05);
	expect(placeInterdiction(state, { x: state.ark.x + 900, y: 0 })).toBe(true);
	for (let tick = 0; tick < 20; tick++) step(state, 0.05);
	expect(roundTrip(state).systems.interdiction).toEqual(state.systems.interdiction);
});

test('corruption cannot inject state, duplicate IDs, orphan craft, alter reactor limits or forge invalid loadouts', function () {
	const state = refit();
	const saved = checkpointFleet(state);
	if (!saved || typeof saved !== 'object') throw new Error('Expected a checkpoint');
	const wing = state.wings[0];
	const report = state.convoy?.reports?.[0];
	if (!wing || !report) throw new Error('Missing fixture');
	const mounts = state.mounts.map(function ({ weapon, level, integrity, cooldown, aim }) { return { weapon, level, integrity, cooldown, aim }; });
	const { routeLength, ...systems } = state.systems;
	for (const change of [
		{ wave: 12 }, { wave: 0 }, { time: NaN }, { hull: 0 }, { salvage: -1 }, { voyage: {} },
		{ systems: { ...systems, routeLength } }, { systems: { ...systems, allocation: { engines: 4, weapons: 4, shields: 3 } } },
		{ platforms: [state.convoy?.platforms[0], state.convoy?.platforms[0]] },
		{ mounts: mounts.slice(1) }, { mounts: [{ ...mounts[0], weapon: 'unknown', level: 1 }, ...mounts.slice(1)] },
		{ mounts: [{ ...mounts[0], level: 3 }, ...mounts.slice(1)] },
		{ repairs: { hull: 5 } }, { repairs: { 'mount:0': 2 } }, { escorts: [] }, { escorts: [wing.id] },
		{ wings: [wing, wing] }, { reports: [{ ...report, support: { ...report.support, id: 'repair' } }] },
		{ reports: [{ ...report, weaponActivity: [{ ...report.weaponActivity?.[0], mount: 999 }] }] },
	]) expect(restoreFleet({ ...saved, ...change }, createConvoyState())).toBe(false);
});

test('late voyage rewards and overdrive recharge survive without copying or overwriting campaign metadata', function () {
	const state = createVoyage(22, true);
	build(state, 0, 'rail');
	for (let leg = 0; leg < 11; leg++) {
		expect(chooseRoute(state, leg === 5 ? 1 : 0)).toBe(true);
		expect(launchPassage(state)).toBe(true);
		state.enemies = [];
		state.arrivals = [];
		delete state.blockade;
		if (leg === 5) state.hull = 500;
		for (let tick = 0; tick < 899; tick++) step(state, 0.05);
		if (leg === 10) expect(overdrive(state)).toBe(true);
		step(state, 0.05);
	}
	expect(state.convoy?.reports?.[5]?.recoveryHull).toBeGreaterThan(120);
	const fresh = createVoyage(22, true);
	const metadata = structuredClone(fresh.voyage);
	const payload: unknown = JSON.parse(JSON.stringify(checkpointFleet(state)));
	expect(restoreFleet(payload, fresh)).toBe(true);
	expect(fresh.wave).toBe(11);
	expect(fresh.voyage).toEqual(metadata);
	expect(fresh.convoy?.reports).toEqual(state.convoy?.reports);
	expect(fresh.systems.shield).toEqual(state.systems.shield);
});
