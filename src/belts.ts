import { inFlight } from './blockade';
import { damagePlatform } from './platform-damage';
import { FORMATION_SLOTS, type Formation } from './formation';
import type { State } from './simulation';
import { DECK_ALTITUDE } from './space';
import { absorbShieldDamage } from './systems';

export type BeltKind = 'port' | 'starboard' | 'surge' | 'salvage-port' | 'salvage-starboard';

export interface Belt {
	readonly kind: BeltKind;
	readonly x: number;
	readonly endX: number;
	readonly minY: number;
	readonly maxY: number;
	readonly salvage: boolean;
	resolved: boolean;
}

const payout = 140;
const plasmaDamage = { exposed: 120, protected: 24 };
const passageLength = 1920;

export const createBelt = function (kind: BeltKind, startX: number): Belt {
	const surge = kind === 'surge';
	const port = kind.endsWith('port');
	return {
		kind, x: startX + (surge ? 1080 : 1680), endX: startX + passageLength,
		minY: surge ? -350 : port ? -1600 : 260,
		maxY: surge ? 350 : port ? -260 : 1600,
		salvage: kind.startsWith('salvage-'), resolved: false,
	};
};

export const beltHint = function (kind: BeltKind): string {
	if (kind === 'surge') return 'Ark surge · charge shields and pulse Aegis before impact.';
	const side = kind.endsWith('port') ? 'port' : 'starboard';
	return kind.startsWith('salvage-')
		? `Place a ${side} platform forward or abeam for +${payout} salvage.`
		: `${side === 'port' ? 'Port' : 'Starboard'} plasma · move platforms aft or across, or time Aegis.`;
};

// The ark advances on +X. Aft stations can finish the passage short of the bank.
const crossingX = function (belt: Belt, position: Formation): number {
	const slot = FORMATION_SLOTS[position];
	if (slot.y < belt.minY || slot.y > belt.maxY) return Infinity;
	const crossing = belt.x - (Math.abs(slot.x) < 1e-8 ? 0 : slot.x);
	return crossing <= belt.endX ? crossing : Infinity;
};

export const stationHazard = function (belt: Belt | undefined, position: Formation) {
	if (!belt || belt.kind === 'surge') return '';
	if (!Number.isFinite(crossingX(belt, position))) return belt.salvage ? 'Outside salvage lane' : 'Clear of plasma';
	return belt.salvage ? 'Salvage lane · +' + payout + ' once per passage' : `Plasma · ${plasmaDamage.exposed} damage or ${plasmaDamage.protected} with Aegis`;
};

const nextCrossing = function (state: State, belt: Belt): number {
	if (belt.resolved || state.status !== 'running') return Infinity;
	if (belt.kind === 'surge') return belt.x;
	let next = Infinity;
	for (const platform of state.convoy?.platforms ?? []) {
		if (platform.hp <= 0) continue;
		const x = crossingX(belt, platform.slot);
		const crossingTime = state.time + (x - state.ark.x) / (state.ark.speed || passageLength / 45);
		if (x > state.ark.x && x < next && !inFlight(state, platform.id, crossingTime)) next = x;
	}
	return next;
};

export const beltPending = function (state: State): boolean {
	const belt = state.voyage?.belt;
	return !!belt && Number.isFinite(nextCrossing(state, belt));
};

export const beltStatus = function (state: State): string {
	const belt = state.voyage?.belt;
	if (!belt) return '';
	const distance = nextCrossing(state, belt) - state.ark.x;
	const seconds = distance / (state.ark.speed || passageLength / 45);
	if (seconds > 10 || seconds < 0) return '';
	const event = belt.salvage ? 'Salvage' : belt.kind === 'surge' ? 'Ark surge' : 'Plasma';
	const countdown = `${event} ${seconds.toFixed(1)}s`;
	if (belt.salvage || seconds >= 4.9) return countdown;
	if (state.aegisRemaining > seconds) return `${countdown} · Covered`;
	return state.pulseCooldown <= 0 ? `${countdown} · Aegis now` : countdown;
};

const flash = function (state: State, belt: Belt, y: number, color: string) {
	state.effects.push({ x: belt.x, y, z: DECK_ALTITUDE, color, radius: 100, life: 0.7, maxLife: 0.7 });
};

export const advanceBelt = function (state: State, previousX: number): void {
	const belt = state.voyage?.belt;
	const convoy = state.convoy;
	if (!belt || !convoy || belt.resolved || state.status !== 'running' || previousX >= state.ark.x) return;
	const protectedByAegis = state.aegisRemaining > 0;
	if (belt.kind === 'surge') {
		if (previousX >= belt.x || state.ark.x < belt.x) return;
		const damage = protectedByAegis ? 48 : 240;
		const overflow = absorbShieldDamage(state.systems, damage);
		state.message = `Ark surge${protectedByAegis ? ' · Aegis held' : ''} · −${Math.round(damage - overflow)} shield · −${Math.round(overflow)} hull`;
		state.messageTime = 3;
		state.hull = Math.max(0, state.hull - overflow);
		flash(state, belt, 0, overflow > 0 ? '#ff897e' : '#88f1e4');
		belt.resolved = true;
		return;
	}
	for (const platform of convoy.platforms) {
		if (platform.hp <= 0) continue;
		const x = crossingX(belt, platform.slot);
		if (previousX >= x || x > state.ark.x || inFlight(state, platform.id)) continue;
		const y = FORMATION_SLOTS[platform.slot].y;
		if (belt.salvage) {
			state.salvage += payout;
			if (convoy.departure) convoy.departure.salvageEarned += payout;
			state.message = `Recovered +${payout} salvage`;
			state.messageTime = 3;
			flash(state, belt, y, '#ffd678');
			belt.resolved = true;
			return;
		}
		flash(state, belt, y, protectedByAegis ? '#88f1e4' : '#ff897e');
		const damage = protectedByAegis ? plasmaDamage.protected : plasmaDamage.exposed;
		state.message = `P${platform.id + 1} · Plasma hit · −${damage} hull${protectedByAegis ? ' with Aegis' : ''}`;
		state.messageTime = 3;
		damagePlatform(state, platform, damage, 'plasma');
	}
	// A safe formation may cruise immediately, but the bank remains in view.
	if (state.ark.x >= belt.x) belt.resolved = true;
};
