import { checkpointFleet, restoreFleet } from './checkpoint';
import { LEGS } from './chart';
import { launchReserve, PASSAGE_SECONDS, passageHadLosses, type State } from './simulation';
import { awardLeg, chooseRoute, createVoyage } from './voyage';

export const CHECKPOINT_KEY = 'gateward.voyage.v1.checkpoint';
const ARCHIVE = 'gateward.voyage.v1.archive';

export const serializeVoyage = function (state: State): string | undefined {
	const voyage = state.voyage;
	if (!voyage || state.status !== 'fitting') return undefined;
	const { seed, veteran, path } = voyage;
	return JSON.stringify({ seed, veteran, path, fleet: checkpointFleet(state) });
};

// Only the chart number and decisions are persisted. Rebuild the encounters,
// bonuses, hazard and passenger manifest from the same authored itinerary.
export const restoreVoyage = function (raw: string): State | undefined {
	try {
		const data: unknown = JSON.parse(raw);
		if (!data || typeof data !== 'object' || !('seed' in data) || typeof data.seed !== 'number'
			|| !Number.isInteger(data.seed) || data.seed < 0 || data.seed > 0xffffffff
			|| !('veteran' in data) || typeof data.veteran !== 'boolean'
			|| !('path' in data) || !Array.isArray(data.path) || !('fleet' in data)) return undefined;
		const state = createVoyage(data.seed, data.veteran);
		const voyage = state.voyage;
		if (!voyage || !restoreFleet(data.fleet, state) || state.wave >= LEGS) return undefined;
		const expectedTime = PASSAGE_SECONDS * state.wave;
		const speed = state.systems.routeLength / (LEGS * PASSAGE_SECONDS);
		if (state.time < expectedTime - 1e-6 || Math.abs(state.time * speed - state.ark.x) > 1e-5
			|| state.salvage < launchReserve(state)) return undefined;
		const path: readonly unknown[] = data.path;
		if (path.length < state.wave || path.length > state.wave + 1) return undefined;
		for (const [index, branch] of path.entries()) {
			if (branch !== 0 && branch !== 1) return undefined;
			const leg = voyage.choices[index]?.[branch];
			if (!leg) return undefined;
			if (index === state.wave) {
				if (!chooseRoute(state, branch)) return undefined;
				break;
			}
			if (leg.name !== state.convoy?.reports?.[index]?.name) return undefined;
			voyage.operation.passages[index] = leg;
			voyage.path.push(branch);
			awardLeg(voyage, leg);
		}
		return state;
	} catch { return undefined; }
};

type SlotStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type SaveStatus = 'saved' | 'unavailable' | 'conflict';

// Each tab can replace only the revision it read or wrote. Loading from the
// title is the explicit point at which a tab can adopt a different voyage.
export const createCheckpointSlot = function (storage: () => SlotStorage = function () { return localStorage; }) {
	let revision: string | null | undefined;
	let unreadable = false;
	const read = function () {
		unreadable = false;
		try {
			revision = storage().getItem(CHECKPOINT_KEY);
			if (revision === null) return undefined;
			const state = restoreVoyage(revision);
			unreadable = !state;
			return state;
		} catch { revision = undefined; return undefined; }
	};
	const save = function (state: State): SaveStatus {
		try {
			const raw = serializeVoyage(state);
			if (!raw || revision === undefined || unreadable) return 'unavailable';
			const slot = storage();
			if (slot.getItem(CHECKPOINT_KEY) !== revision) return 'conflict';
			if (raw !== revision) {
				// Never trade the last good checkpoint for one Continue cannot load.
				if (!restoreVoyage(raw)) return 'unavailable';
				slot.setItem(CHECKPOINT_KEY, raw);
			}
			revision = raw;
			return 'saved';
		} catch { return 'unavailable'; }
	};
	const clear = function () {
		try {
			const slot = storage();
			if (!revision || unreadable || slot.getItem(CHECKPOINT_KEY) !== revision) return false;
			slot.removeItem(CHECKPOINT_KEY);
			revision = null;
			return true;
		} catch { return false; }
	};
	return {
		read, save, clear,
		unreadable: function () { return unreadable; },
		confirmReplacement: function () { unreadable = false; },
	};
};

interface RecordBook { wins: number; intact: number; best: number; veteran: number; furthest: number }
const readBook = function (): RecordBook {
	const blank = { wins: 0, intact: 0, best: 0, veteran: 0, furthest: 0 };
	const count = function (value: unknown) { return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0; };
	try {
		const data: unknown = JSON.parse(localStorage.getItem(ARCHIVE) ?? 'null');
		if (!data || typeof data !== 'object') return blank;
		return {
			wins: count('wins' in data && data.wins), intact: count('intact' in data && data.intact),
			best: count('best' in data && data.best), veteran: count('veteran' in data && data.veteran),
			furthest: Math.min(LEGS, count('furthest' in data && data.furthest)),
		};
	} catch { return blank; }
};

export const archiveVoyage = function (state: State) {
	const voyage = state.voyage;
	if (!voyage || (state.status !== 'won' && state.status !== 'lost')) return;
	const book = readBook();
	book.furthest = Math.max(book.furthest, state.wave);
	if (state.status === 'won') {
		book.wins++;
		if (voyage.veteran) book.veteran++;
		if (!state.convoy?.reports?.some(passageHadLosses)) book.intact++;
		book.best = Math.max(book.best, voyage.aboard);
	}
	try {
		localStorage.setItem(ARCHIVE, JSON.stringify(book));
		return true;
	} catch { return false; }
};

export const voyageRecord = function () {
	const book = readBook();
	if (book.wins) return `${book.wins} arrival${book.wins === 1 ? '' : 's'}  ·  ${book.intact} intact  ·  ${book.veteran} veteran  ·  Best rescue ${book.best.toLocaleString('en-US')}`;
	return book.furthest ? `Furthest passage reached  ·  ${book.furthest} / ${LEGS}` : '';
};
