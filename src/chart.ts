import { beltHint, type BeltKind } from './belts';
import type { Passage } from './operations';
import type { EnemyKind } from './simulation';

export const MODULES = {
	broadside: { name: 'Linked batteries', text: 'Ark guns fire 28% faster.' },
	outrider: { name: 'Wing relays', text: 'Formation ships fire 35% faster.' },
	capacitor: { name: 'Pulse coils', text: 'Aegis recharges in 21s instead of 32s.' },
	reclaimer: { name: 'Recycler', text: 'About 50% more salvage from kills.' },
	plating: { name: 'Ceramic plating', text: 'Ships take 37% less projectile damage.' },
	bulwark: { name: 'Deflector veil', text: 'Ark takes 22% less projectile damage.' },
} as const;
export type ModuleId = keyof typeof MODULES;

export const REGIONS = ['Cinder Reach', 'The Pale', 'The Crown'] as const;
export const regionFor = function (index: number) { return REGIONS[Math.floor(index / 4)] ?? REGIONS[2]; };

export interface Leg extends Passage {
	readonly story: string;
	readonly formation: string;
	readonly belt?: BeltKind;
	readonly module?: ModuleId;
	readonly rescue?: number;
	readonly cache?: number;
	readonly repair?: number;
}
interface Route {
	readonly name: string;
	readonly story: string;
	readonly pattern: Pattern;
	readonly belt?: BeltKind;
	readonly module?: ModuleId;
	readonly rescue?: number;
	readonly cache?: number;
	readonly repair?: number;
}
type Pattern = 'pickets' | 'barrage' | 'mine' | 'convoy' | 'carrier' | 'gauntlet' | 'siege' | 'ambush' | 'warden' | 'gate';
type Threat = Passage['threats'][number];

// One row per jump. The two routes at a fork reach the same next beacon.
// Shipworks, evacuations and repair docks reward the convoy only on arrival.
const itinerary: readonly (readonly [Route, Route?])[] = [
	[{ name: 'Ember Station', pattern: 'pickets', story: 'The last ferry has docked. Four thousand people are aboard. The blockade closes behind you.' }],
	[{ name: 'Kite Foundry', pattern: 'mine', module: 'broadside', belt: 'salvage-port', story: 'Foundry crews can link every battery aboard the ark.' },
		{ name: 'The Outriders', pattern: 'barrage', module: 'outrider', belt: 'salvage-starboard', story: 'A frigate squadron offers its fire control network to your outer ships.' }],
	[{ name: 'Lantern Colony', pattern: 'convoy', rescue: 840, belt: 'starboard', story: 'There are still lights in the dormitories. Their ferries need cover.' },
		{ name: 'Ash Wharf', pattern: 'pickets', cache: 180, belt: 'salvage-port', story: 'A scuttled freighter is drifting through an abandoned loading berth.' }],
	[{ name: 'The Tollkeeper', pattern: 'warden', belt: 'surge', story: 'The first dreadnought holds the jump point. Get past it before the star flares.' }],
	[{ name: 'Argent Array', pattern: 'carrier', module: 'capacitor', belt: 'port', story: 'The array stored half a world’s power. A few intact coils could shorten Aegis recovery.' },
		{ name: 'Shipbreaker', pattern: 'mine', module: 'reclaimer', belt: 'starboard', story: 'The cutters will trade their salvage drones for a way through the ice.' }],
	[{ name: 'White Channel', pattern: 'ambush', rescue: 1250, belt: 'surge', story: 'Ice miners have sealed their children inside the last pressurized ore hauler.' },
		{ name: 'Wayfarer Dock', pattern: 'convoy', repair: 320, belt: 'salvage-starboard', story: 'A mobile drydock has enough plate to seal the deepest hull breaches.' }],
	[{ name: 'Sleet Front', pattern: 'siege', module: 'plating', belt: 'starboard', story: 'A kiln on the dark side is still firing ceramic tiles for escort hulls.' },
		{ name: 'Halo Relay', pattern: 'gauntlet', module: 'bulwark', belt: 'port', story: 'The old weather shield can stretch around the ark. Only the ark.' }],
	[{ name: 'The Quiet Fleet', pattern: 'warden', belt: 'surge', story: 'The wrecks ahead are cold. One of them just started launching fighters.' }],
	[{ name: 'Rook Anchorage', pattern: 'siege', rescue: 1620, belt: 'port', story: 'A hospital ship has lost its drive. The crew can transfer everyone in one pass.' },
		{ name: 'Broken Spire', pattern: 'ambush', cache: 300, belt: 'salvage-starboard', story: 'The blockade left a string of supply barges in the shadow of a fallen spire.' }],
	[{ name: 'Mirror Shoals', pattern: 'carrier', repair: 380, belt: 'surge', story: 'An old maintenance tug will match your speed on the far side of the shoals.' },
		{ name: 'Signal Nine', pattern: 'gauntlet', rescue: 970, belt: 'starboard', story: 'A signal from a survey ship, repeating for seventeen days. Today someone answered.' }],
	[{ name: 'Last Light', pattern: 'warden', rescue: 2100, belt: 'port', story: 'The lighthouse keeper has brought an entire settlement to the launch rail.' },
		{ name: 'Shadow Arc', pattern: 'siege', repair: 240, belt: 'salvage-port', story: 'Follow the maintenance corridor under the Crown. The gate is visible from here.' }],
	[{ name: 'Meridian Gate', pattern: 'gate', belt: 'surge', story: 'The gate is open. Two gate locks guard the channel. A third flagship jumps in at 24 seconds. Hold together for one last crossing.' }],
];
export const LEGS = itinerary.length;

// A chart number fixes local bearings, formation spacing and the reserve line.
// Mirror the actual positions along with the scouting advice.
export const chartFor = function (seed: number, veteran: boolean): readonly (readonly Leg[])[] {
	let bits = seed;
	const random = function () {
		bits = (Math.imul(bits, 1664525) + 1013904223) >>> 0;
		return bits / 4294967296;
	};
	return itinerary.map(function (row, index) {
		const region = Math.floor(index / 4);
		const primary = random() < 0.5 ? 1 : -1;
		return row.flatMap(function (route, branch): Leg[] {
			if (!route) return [];
			const side = branch === 0 ? primary : -primary;
			const flank = side < 0 ? 'port' : 'starboard';
			const other = side < 0 ? 'starboard' : 'port';
			const threats: Threat[] = [];
			const locks = route.pattern === 'gate' ? 2 : route.pattern === 'warden' || route.pattern === 'siege' ? 1 : 0;
			if (locks) threats.push({ kind: 'lock', x: locks === 2 ? 680 : 870, y: -side * 540 });
			if (locks === 2) threats.push({ kind: 'lock', x: 1580, y: side * 540 });
			const line = function (kind: EnemyKind, count: number, x: number, y: number, delay = 0) {
				for (let n = 0; n < count; n++) {
					const spread = n - (count - 1) / 2;
					threats.push({ kind, x: x + Math.round(random() * 90) + n % 2 * 150,
						y: side * (y + Math.round(spread * (kind === 'raider' ? 165 : 212))), ...(delay ? { delay } : {}) });
				}
			};
			let formation: string;
			switch (route.pattern) {
				case 'pickets':
					formation = 'Fighter screen · cover the bow';
					if (index === 0 && !veteran) {
						// A second approach meets the frigate on its way home.
						line('raider', 3, 1180, 0);
						line('raider', 3, 840, -620, 10);
					} else line('raider', 6, 1180, 0);
					line('armored', 1, 1000, 800); break;
				case 'mine':
					formation = 'Armor column to ' + flank + ' · favor railguns';
					line('armored', 3 + region, 900, 650); line('raider', 4, 1120, -730); break;
				case 'barrage':
					formation = 'Bomber group to ' + flank + ' · cover the flank';
					line('bomber', 4, 1000, 670); line('raider', 5, 1150, -440); break;
				case 'convoy':
					formation = 'Split attack · bombers to ' + other;
					line('armored', 2 + region, 800, 690); line('bomber', 4, 860, -950); line('raider', 4, 1280, 50); break;
				case 'carrier':
					formation = 'Carrier to ' + flank + ' · focus it in battle to cut fighter launches';
					line('carrier', 1, 1440, 630); line('armored', 2, 900, -630); line('bomber', 3, 730, 800); break;
				case 'ambush':
					formation = 'Rear intercept · guard the stern';
					line('raider', 5, -480, -310); line('bomber', 4, -580, 600); line('armored', 3, 1050, -630); break;
				case 'siege':
					formation = 'Broadside siege · armor on both sides';
					line('armored', 4, 750, 860); line('armored', 4, 970, -870); line('bomber', 3, 1400, 0); break;
				case 'gauntlet':
					formation = 'Dense bomber packs · use splash damage';
					line('bomber', 5, 850, 800); line('bomber', 5, 1030, -800); line('raider', 5, 1130, 0); break;
				case 'warden':
					formation = 'Flagship to ' + flank + ' · protect exposed ships';
					line('flagship', 1, 1200, 370); line('bomber', 3 + region, 1100, -500);
					line('armored', 2 + region, 810, 830);
					if (region > 0) line('carrier', 1, 1700, -800);
					break;
				case 'gate':
					formation = 'Twin flagships · survive to the gate';
					line('flagship', 1, 900, 550); line('flagship', 1, 1150, -510);
					line('bomber', 5, 900, -850); line('armored', 4, 1350, 920);
					line('flagship', 1, 780, 210, 24); break;
			}
			if (index >= 2 || veteran) {
				const kind = index < 4 ? 'raider' : random() < 0.5 ? 'bomber' : 'armored';
				line(kind, 3 + region + Number(veteran), 620, -820, 18);
				if (region === 2 || veteran) line('bomber', 3 + region, 570, 690, 26);
			}
			const scoutCue = route.belt ? beltHint(route.belt) : 'Try a forward frigate for early fire. Exposed ships can lose their guns.';
			const reserve = threats.filter(function (t) { return t.delay; });
			if (locks) formation += locks === 2 ? ' · Two gate locks' : ' · Gate lock on ' + other;
			const scout = [formation + '.', scoutCue, locks ? 'Break locks before crossing or use Aegis.' : '', reserve.length ? 'Reserves at ' + (index === 0 && !veteran ? 10 : 18) + 's on ' + other + (route.pattern === 'gate' ? ', flagship at 24s' : '') + (region === 2 || veteran ? ', then 26s on ' + flank : '') + '.' : ''].join(' ').trim();
			return [{ ...route, formation, threats, scout, scoutCue }];
		});
	});
};
