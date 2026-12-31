import { chargingBattery, orderStrike } from '../src/blockade';
import { expect, test } from 'bun:test';
import { chartFor, LEGS } from '../src/chart';
import { applyDoctrine } from '../src/doctrines';
import { outfit, planFit } from '../src/fleet-desk';
import { chooseRefitSupport } from '../src/refit-support';
import {
	build, craftCount, deploy, launchPassage, MAX_HULL, pulse, recallAll, replaceFighters, scrambleAll, step, upgrade, type State,
} from '../src/simulation';
import { chooseRoute, createVoyage, overdrive } from '../src/voyage';
import { createCheckpointSlot, restoreVoyage, serializeVoyage } from '../src/voyage-storage';

const reload = function (state: State) {
	const next = restoreVoyage(serializeVoyage(state) ?? '');
	if (!next) throw new Error('Invalid checkpoint at passage ' + (state.wave + 1));
	return next;
};

test('a full crossing survives reloads before and after every refit, including the last reserve line', function () {
	let state = createVoyage(201349);
	expect(applyDoctrine(state, 'broadside')).toBe(true);
	const order = [0, 4, 1, 5, 2, 6, 3, 7, 8, 9, 10, 11];
	for (let i = 0; i < LEGS; i++) {
		state = reload(state);
		expect(state.wave).toBe(i);
		expect(launchPassage(state)).toBe(false);
		expect(chooseRoute(state, 0)).toBe(true);
		if (i > 0) {
			expect(chooseRefitSupport(state, state.hull < 900 ? 'repair' : 'salvage')).toBe(true);
			for (const mount of order) if (!state.mounts[mount]?.weapon) build(state, mount, 'rail');
			for (const mount of order) upgrade(state, mount);
		}
		state = reload(state);
		expect(chooseRefitSupport(state, 'salvage')).toBe(false);
		expect(launchPassage(state)).toBe(true);
		if (i === LEGS - 1) {
			const delays = new Set(state.arrivals.map(function (entry) { return Math.round(entry.at - state.time); }));
			expect([...delays]).toEqual([18, 24, 26]);
		}
		for (let frame = 0; state.status === 'running' && frame < 2710; frame++) {
			if (frame % 60 === 0) {
				const gun = chargingBattery(state);
				if (gun && !gun.sortie && !orderStrike(state, 0) && !orderStrike(state, 1) && gun.fires - state.time < 4) pulse(state);
			}
			step(state, 1 / 60);
		}
		expect(state.convoy?.reports?.[i]?.blockade).toBeDefined();
		expect(state.status).toBe(i === LEGS - 1 ? 'won' : 'fitting');
	}
	expect(state.systems.distanceTraveled).toBe(state.systems.routeLength);
	expect(state.convoy?.reports).toHaveLength(12);
	expect(state.voyage?.modules).toEqual(['broadside', 'capacitor', 'plating']);
	expect(state.voyage?.aboard).toBe(9810);
	expect(serializeVoyage(state)).toBeUndefined();
}, 30000);

test('a changed course previews its belt immediately but only surviving earns its module', function () {
	const state = createVoyage(332771, true);
	expect(state.voyage?.choices).toEqual(chartFor(332771, true));
	expect(state.voyage?.choices).not.toEqual(chartFor(332772, true));
	expect(chooseRoute(state, 1)).toBe(false);
	expect(chooseRoute(state, 0)).toBe(true);
	expect(launchPassage(state)).toBe(false);
	expect(build(state, 0, 'flak')).toBe(true);
	expect(launchPassage(state)).toBe(true);
	state.enemies = []; state.arrivals = [];
	for (let i = 0; i < 900; i++) step(state, 0.05);
	expect(chooseRoute(state, 0)).toBe(true);
	expect(chooseRoute(state, 1)).toBe(true);
	const next = reload(state);
	expect(next.voyage?.operation.passages[1]?.name).toBe('The Outriders');
	expect(next.voyage?.belt).toEqual(state.voyage?.belt);
	expect(next.voyage?.modules).toEqual([]);
	expect(launchPassage(next)).toBe(true);
	next.hull = 0;
	step(next, 1 / 60);
	expect(next.status).toBe('lost');
	expect(next.voyage?.modules).toEqual([]);
	expect(next.convoy?.reports?.at(-1)?.survived).toBe(false);
});

test('an unarmed fitting keeps launch funds through escort purchases, replacements and saves', function () {
	const state = createVoyage(201349);
	chooseRoute(state, 0);
	for (let i = 0; i < 5; i++) expect(deploy(state, 'guardian')).toBe(true);
	expect(deploy(state, 'guardian')).toBe(false);
	const restored = reload(state);
	expect(build(restored, 0, 'flak')).toBe(true);
	expect(launchPassage(restored)).toBe(true);

	const fleet = createVoyage(314159);
	expect(deploy(fleet, 'interceptor')).toBe(true);
	const wing = fleet.wings[0];
	if (!wing) throw new Error('Missing fighter wing');
	wing.craft.pop();
	fleet.salvage = 104;
	expect(replaceFighters(fleet, wing.id)).toBe(false);
	fleet.salvage++;
	expect(replaceFighters(fleet, wing.id)).toBe(true);
	expect(build(fleet, 0, 'flak')).toBe(true);
});

test('individual fighter landings never free a bay slot that would strand the next checkpoint', function () {
	const state = createVoyage(201349);
	chooseRoute(state, 0);
	for (let i = 0; i < 3; i++) expect(deploy(state, 'interceptor')).toBe(true);
	build(state, 2, 'rail');
	build(state, 6, 'rail');
	launchPassage(state);
	scrambleAll(state);
	// Stagger landings without relying on enemy targeting or exact flight times.
	state.enemies = [];
	for (let i = 0; i < 100; i++) step(state, 0.05);
	expect(recallAll(state)).toBe(true);
	let checked = false;
	for (let i = 0; i < 810 && state.status === 'running'; i++) {
		step(state, 0.05);
		if (!checked && state.wings.some(function (wing) {
			return wing.phase === 'returning' && state.escorts.filter(function (fighter) { return fighter.wingId === wing.id; }).length < wing.craft.length;
		})) {
			expect(craftCount(state)).toBe(9);
			expect(deploy(state, 'guardian')).toBe(false);
			checked = true;
		}
	}
	expect(checked).toBe(true);
	expect(craftCount(reload(state))).toBe(9);
});

test('a stale tab cannot replace or erase a newer fitting, even after finishing its own run', function () {
	const data = new Map<string, string>();
	const storage = function () {
		return {
			getItem: function (key: string) { return data.get(key) ?? null; },
			setItem: function (key: string, value: string) { data.set(key, value); },
			removeItem: function (key: string) { data.delete(key); },
		};
	};
	const first = createCheckpointSlot(storage);
	const second = createCheckpointSlot(storage);
	const state = createVoyage(345678);
	expect(first.read()).toBeUndefined();
	expect(first.save(state)).toBe('saved');
	const next = second.read();
	if (!next) throw new Error('Missing shared checkpoint');
	chooseRoute(next, 0);
	build(next, 3, 'beam');
	expect(second.save(next)).toBe('saved');
	expect(first.save(state)).toBe('conflict');
	first.clear();
	expect(second.read()?.mounts[3]?.weapon).toBe('beam');
	second.clear();
	expect(first.save(state)).toBe('conflict');
	expect(first.read()).toBeUndefined();
	const blocked = createCheckpointSlot(function () { throw new Error('Access denied'); });
	expect(blocked.read()).toBeUndefined();
	expect(blocked.save(state)).toBe('unavailable');
});

test('an unreadable checkpoint needs explicit replacement and failed round trips preserve the last good save', function () {
	let raw: string | null = 'unreadable';
	const slot = createCheckpointSlot(function () {
		return {
			getItem: function () { return raw; },
			setItem: function (_, value) { raw = value; },
			removeItem: function () { raw = null; },
		};
	});
	const state = createVoyage(201349);
	expect(slot.read()).toBeUndefined();
	expect(slot.unreadable()).toBe(true);
	expect(slot.save(state)).toBe('unavailable');
	slot.clear();
	expect(raw).toBe('unreadable');
	slot.confirmReplacement();
	expect(slot.save(state)).toBe('saved');
	state.ark.x = 420;
	expect(slot.save(state)).toBe('unavailable');
	expect(slot.read()?.ark.x).toBe(0);
});

test('a corrupt path, impossible travel distance or stranded fleet cannot be resumed', function () {
	const state = createVoyage(201349);
	chooseRoute(state, 0);
	const raw = serializeVoyage(state) ?? '';
	expect(restoreVoyage(raw.replace('"path":[0]', '"path":[1]'))).toBeUndefined();
	state.ark.x = state.systems.distanceTraveled = 420;
	expect(restoreVoyage(serializeVoyage(state) ?? '')).toBeUndefined();
	state.ark.x = state.systems.distanceTraveled = 0;
	state.salvage = 74;
	expect(restoreVoyage(serializeVoyage(state) ?? '')).toBeUndefined();
});

test('a group refit trades only changed guns at full price and never half-fits an unaffordable kit', function () {
	const state = createVoyage(201349);
	build(state, 8, 'rail'); upgrade(state, 8);
	build(state, 9, 'beam'); upgrade(state, 9);
	const kit = ['rail', 'rail'] as const;
	const plan = planFit(state, 8, kit);
	expect(plan?.cost).toBe(-110);
	expect(outfit(state, 8, kit)).toBe(true);
	expect(state.mounts[8]?.level).toBe(2);
	expect(state.mounts[9]?.level).toBe(1);
	expect(state.salvage).toBe(328);
	const before = serializeVoyage(state);
	expect(outfit(state, 0, kit)).toBe(false);
	expect(serializeVoyage(state)).toBe(before);
});

test('overdrive spends shield once per passage and cannot be ordered during pause or fitting', function () {
	const state = createVoyage(201349);
	expect(overdrive(state)).toBe(false);
	chooseRoute(state, 0); build(state, 0, 'flak'); launchPassage(state);
	state.paused = true;
	expect(overdrive(state)).toBe(false);
	state.paused = false;
	state.systems.shield.charge = 99;
	expect(overdrive(state)).toBe(false);
	state.systems.shield.charge = 350;
	expect(overdrive(state)).toBe(true);
	expect(state.systems.shield.charge).toBe(250);
	expect(state.voyage?.overdriveUntil).toBe(8);
	state.enemies = [];
	for (let i = 0; i < 200; i++) step(state, 0.05);
	expect(overdrive(state)).toBe(false);
	for (let i = 0; i < 700; i++) step(state, 0.05);
	expect(state.voyage?.overdriveUntil).toBe(0);
});

test('a live lock stays fixed, discharges once through shields and yields no bounty when bypassed', function () {
	for (const protectedCrossing of [false, true]) {
		const state = createVoyage(201349);
		chooseRoute(state, 0); build(state, 0, 'flak'); launchPassage(state);
		const startingSalvage = state.salvage;
		state.enemies = [{ kind: 'lock', x: 5, y: 540, hp: 850, maxHp: 850, id: state.nextId++, cooldown: 0 }];
		state.systems.shield.charge = 50;
		state.systems.shield.rechargeDelay = 2;
		if (protectedCrossing) expect(pulse(state)).toBe(true);
		step(state, 0.05);
		expect(state.enemies[0]?.x).toBe(5);
		expect(state.hull).toBe(MAX_HULL);
		for (let frame = 0; frame < 8; frame++) step(state, 0.05);
		expect(state.enemies).toHaveLength(0);
		expect(state.systems.shield.charge).toBe(0);
		expect(state.hull).toBe(MAX_HULL - (protectedCrossing ? 18 : 290));
		expect(state.salvage).toBe(startingSalvage);
		expect(state.kills).toBe(0);
	}
});
