import { createBelt, type Belt } from './belts';
import { chartFor, LEGS, type Leg, type ModuleId } from './chart';
import type { Operation } from './operations';
import { createConvoyState, MAX_HULL, notify, PASSAGES, ROUTE_LENGTH, type Mount, type PassageReport, type State } from './simulation';

export interface Voyage {
	readonly seed: number;
	readonly veteran: boolean;
	readonly choices: readonly (readonly Leg[])[];
	readonly operation: Omit<Operation, 'passages'> & { passages: Leg[] };
	readonly path: number[];
	readonly modules: ModuleId[];
	aboard: number;
	overdriveUntil: number;
	belt?: Belt;
}

export const createVoyage = function (seed: number, veteran = false): State {
	const state = createConvoyState();
	const choices = chartFor(seed, veteran);
	const passages = choices.map(function (row) {
		const first = row[0];
		if (!first) throw new Error('Missing voyage passage');
		return first;
	});
	state.systems.routeLength = ROUTE_LENGTH / PASSAGES.length * LEGS;
	state.voyage = {
		seed, veteran, choices, path: [], aboard: 4000, modules: [], overdriveUntil: 0,
		operation: { name: 'The Last Crossing', description: 'Lead the evacuation through three sectors.', difficulty: veteran ? 'Veteran' : 'Standard', destination: 'Meridian Gate', passages },
	};
	return state;
};

export const hasModule = function (state: State, id: ModuleId) { return state.voyage?.modules.includes(id) ?? false; };

export const voyageFireRate = function (state: State, mount: Mount) {
	const voyage = state.voyage;
	if (!voyage) return 1;
	const bonus = mount.platform === undefined
		? (hasModule(state, 'broadside') ? 1.28 : 1)
		: (hasModule(state, 'outrider') ? 1.35 : 1);
	return bonus * (voyage.overdriveUntil > state.time ? 1.8 : 1);
};

export const chooseRoute = function (state: State, branch: number): boolean {
	const voyage = state.voyage;
	const leg = voyage?.choices[state.wave]?.[branch];
	if (!voyage || !leg || state.status !== 'fitting' || state.paused || !state.focused) return false;
	voyage.path[state.wave] = branch;
	voyage.operation.passages[state.wave] = leg;
	if (leg.belt) voyage.belt = createBelt(leg.belt, state.ark.x);
	else delete voyage.belt;
	return true;
};

export const awardLeg = function (voyage: Voyage, leg: Leg) {
	if (leg.module) voyage.modules.push(leg.module);
	voyage.aboard += leg.rescue ?? 0;
};

export const completeLeg = function (state: State, voyage: Voyage, report: PassageReport) {
	const leg = voyage.operation.passages[state.wave - 1];
	if (!leg) return;
	awardLeg(voyage, leg);
	if (state.wave < LEGS) {
		report.recoveryHull = Math.min(MAX_HULL - state.hull, (voyage.veteran ? 45 : 80) + (leg.repair ?? 0));
		report.recoverySalvage = (voyage.veteran ? 140 : 175) + (leg.cache ?? 0);
	}
	voyage.overdriveUntil = 0;
	delete voyage.belt;
};

export const overdrive = function (state: State) {
	const voyage = state.voyage;
	const shield = state.systems.shield;
	if (!voyage || state.status !== 'running' || state.paused || !state.focused || voyage.overdriveUntil || shield.charge < 100) return false;
	shield.charge -= 100;
	shield.rechargeDelay = 4;
	voyage.overdriveUntil = state.time + 8;
	notify(state, 'Overdrive · 8s of accelerated fire');
	return true;
};
