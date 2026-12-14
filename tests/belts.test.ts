import { expect, test } from 'bun:test';
import { advanceBelt, beltPending, beltStatus, createBelt, type BeltKind } from '../src/belts';
import { build, launchPassage, pulse, step, type State } from '../src/simulation';
import { chooseRoute, createVoyage } from '../src/voyage';

const passage = function (kind: BeltKind) {
	const state = createVoyage(42);
	expect(chooseRoute(state, 0)).toBe(true);
	expect(build(state, 0, 'rail')).toBe(true);
	expect(launchPassage(state)).toBe(true);
	const first = state.convoy?.platforms[0];
	const second = state.convoy?.platforms[1];
	if (!first || !second) throw new Error('Missing starting frigates');
	state.ark.x = 3840;
	if (!state.voyage) throw new Error('Missing voyage');
	state.voyage.belt = createBelt(kind, state.ark.x);
	return { state, first, second };
};

const travel = function (state: State, distance: number) {
	const previous = state.ark.x;
	state.ark.x += distance;
	advanceBelt(state, previous);
};

test('outer fore platform gets warning time, then plasma resolves independently for each crossing', function () {
	const { state, first, second } = passage('port');
	first.slot = 'middle-8';
	second.slot = 'port';
	const hp = first.hp;
	expect(beltPending(state)).toBe(true);
	travel(state, 220);
	expect(first.hp).toBe(hp);
	expect(beltStatus(state)).toContain('Aegis now');
	state.aegisRemaining = 3;
	travel(state, 110);
	expect(first.hp).toBe(hp - 24);
	expect(beltPending(state)).toBe(true);
	state.aegisRemaining = 0;
	travel(state, 1500);
	expect(first.hp).toBe(hp - 24);
	expect(second.hp).toBe(hp - 120);
	expect(beltPending(state)).toBe(false);
	expect(beltStatus(state)).toBe('');
});

test('aft and opposite-side ships avoid the bank and do not block cruise', function () {
	const { state, first, second } = passage('starboard');
	second.slot = 'middle-3';
	const hp = first.hp;
	expect(beltPending(state)).toBe(false);
	travel(state, 1920);
	expect(first.hp).toBe(hp);
	expect(second.hp).toBe(hp);
});

test('a disabled platform loses only its own guns', function () {
	const { state, first } = passage('starboard');
	first.slot = 'ahead';
	first.hp = 100;
	const gun = state.mounts.find(function (mount) { return mount.platform === first.id; });
	if (!gun) throw new Error('Missing frigate gun');
	gun.weapon = 'beam';
	gun.level = 2;
	travel(state, 1920);
	expect(first.hp).toBe(0);
	expect(gun).toMatchObject({ weapon: undefined, level: 0, integrity: 0 });
	expect(state.mounts[0]?.weapon).toBe('rail');
});

test('one salvage cache pays once and appears in passage earnings', function () {
	const { state, first, second } = passage('salvage-starboard');
	first.slot = 'ahead';
	second.slot = 'starboard';
	const initial = state.salvage;
	travel(state, 1000);
	expect(state.salvage).toBe(initial + 140);
	travel(state, 920);
	expect(state.salvage).toBe(initial + 140);
	expect(state.convoy?.departure?.salvageEarned).toBe(140);
});

test('surge uses shield charge before hull and Aegis limits the drain', function () {
	for (const protectedByAegis of [false, true]) {
		const { state } = passage('surge');
		const hull = state.hull;
		state.systems.shield.charge = 100;
		state.aegisRemaining = protectedByAegis ? 2 : 0;
		travel(state, 1080);
		travel(state, 840);
		expect(state.hull).toBe(hull - (protectedByAegis ? 0 : 140));
		expect(state.systems.shield.charge).toBe(protectedByAegis ? 52 : 0);
	}
});

test('following the live Aegis cue protects the lead ship at passage speed', function () {
	const { state, first } = passage('port');
	first.slot = 'middle-8';
	state.enemies = [];
	state.arrivals = [];
	const hp = first.hp;
	for (let tick = 0; tick < 8 * 60; tick++) {
		if (beltStatus(state).includes('Aegis now')) expect(pulse(state)).toBe(true);
		step(state, 1 / 60);
	}
	expect(first.hp).toBe(hp - 24);
	expect(beltPending(state)).toBe(false);
});
