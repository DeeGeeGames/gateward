import { armed, chargingBattery, planBlockade, strikeOption, type Battery, type BlockadeReport } from './blockade';
import { HULLS } from './formation';
import type { State } from './simulation';

const direction = function (gun: Battery) { return gun.y < 0 ? 'Port' : 'Starboard'; };
const seconds = function (time: number) { return (Math.ceil(Math.max(0, time) * 10) / 10).toFixed(1) + 's'; };
const setText = function (el: HTMLElement, text: string) { if (el.textContent !== text) el.textContent = text; };

export const batteryForecast = function (state: State, branch?: number) {
	return planBlockade(state, state.wave, branch).map(function (gun) {
		return direction(gun) + ' ' + gun.kind + ' fires at ' + Math.round(gun.fires - state.time) + 's';
	}).join('  /  ');
};

export const batterySummary = function (report: BlockadeReport) {
	return `Batteries · ${report.broken} destroyed · ${report.shielded} braced · ${report.hits} direct hit${report.hits === 1 ? '' : 's'}${report.cancelled ? ' · ' + report.cancelled + ' cancelled' : ''} · ${report.damage} fleet hull damage`;
};

const createControl = function (id: number, send: (ship: number) => void) {
	const button = document.createElement('button');
	button.dataset['strike'] = String(id);
	const name = document.createElement('b');
	const key = document.createElement('kbd');
	const status = document.createElement('span');
	const bar = document.createElement('i');
	button.append(key, name, status, bar);
	button.addEventListener('click', function () { send(id); });
	return { button, name, key, status, bar };
};

export const createStrikePanel = function (host: HTMLElement, send: (ship: number) => void) {
	const header = document.createElement('div');
	const headline = document.createElement('b');
	const timer = document.createElement('strong');
	header.append(headline, timer);
	const route = document.createElement('div'); route.className = 'battery-line';
	const hint = document.createElement('p');
	const ships = document.createElement('div'); ships.className = 'strike-ships';
	host.append(header, route, hint, ships);
	const controls = new Map<number, ReturnType<typeof createControl>>();
	let previous: State['blockade'];
	let previousGun: Battery | undefined;
	return function (state: State, pad: boolean, bumperOrders: boolean) {
		const line = state.blockade;
		const convoy = state.convoy;
		host.hidden = !line || !convoy || state.status !== 'running';
		if (host.hidden || !line || !convoy) return 'sections' as const;
		if (previous !== line) {
			previous = line;
			route.replaceChildren(...line.batteries.map(function (gun) {
				const marker = document.createElement('span');
				marker.textContent = (gun.y < 0 ? '◀ ' : '') + gun.kind + (gun.y > 0 ? ' ▶' : '');
				return marker;
			}));
			controls.clear();
			ships.replaceChildren(...convoy.platforms.map(function (ship) {
				const control = createControl(ship.id, send);
				controls.set(ship.id, control);
				return control.button;
			}));
			ships.scrollLeft = 0;
		}
		const active = chargingBattery(state);
		const next = line.batteries.find(function (gun) { return !gun.outcome; });
		const last = line.batteries[(next?.id ?? line.batteries.length) - 1];
		for (const gun of line.batteries) {
			const marker = route.children[gun.id];
			if (!(marker instanceof HTMLElement)) continue;
			const status = gun.outcome ?? (gun === active ? 'active' : 'pending');
			if (marker.dataset['status'] !== status) marker.dataset['status'] = status;
		}
		const ready = active && !active.sortie;
		let available = 0;
		let firstAvailable: HTMLButtonElement | undefined;
		for (const ship of convoy.platforms) {
			const control = controls.get(ship.id);
			if (!control) continue;
			const { button, name, status, key, bar } = control;
			const run = line.batteries.find(function (gun) { return gun.sortie?.ship === ship.id; })?.sortie;
			const option = ready ? strikeOption(state, ship, active) : undefined;
			const usable = option && !option.reason;
			if (usable) { available++; firstAvailable ??= button; }
			button.disabled = !usable;
			const cap = pad ? (bumperOrders ? ['LB', 'RB'][ship.id] : '') : ['A', 'D'][ship.id];
			key.hidden = !usable || !cap;
			setText(key, cap ?? '');
			setText(name, (usable ? 'Send P' : 'P') + (ship.id + 1));
			const detail = ship.hp <= 0 ? 'Disabled' : run && run.hit > state.time ? 'Striking' : run && run.home > state.time ? 'Returning'
				: run ? 'Spent' : !armed(state, ship.id) ? 'Unarmed' : option ? option.reason || seconds(option.seconds) : next ? 'Stand by' : 'On station';
			setText(status, detail);
			bar.style.transform = 'scaleX(' + ship.hp / HULLS[ship.hull].hp + ')';
			button.title = `P${ship.id + 1} · ${HULLS[ship.hull].name} · ${Math.ceil(ship.hp)} hull · ${detail}`;
		}
		if (previousGun !== active) {
			previousGun = active;
			if (firstAvailable) {
				const left = firstAvailable.getBoundingClientRect().left - ships.getBoundingClientRect().left;
				if (left < 0 || left + firstAvailable.offsetWidth > ships.clientWidth) ships.scrollLeft += left;
			}
		}
		const remaining = active ? active.fires - state.time : 0;
		const covered = active && state.aegisRemaining > remaining;
		const recent = last && last.resolvedAt !== undefined && state.time - last.resolvedAt < 3;
		const status = active ? active.sortie || covered ? 'safe' : remaining <= 5 ? 'urgent' : 'charging'
			: recent && last.outcome !== 'hit' ? 'safe' : 'idle';
		if (host.dataset['status'] !== status) host.dataset['status'] = status;
		if (active) {
			const target = active.target === undefined ? 'Ark' : 'P' + (active.target + 1);
			setText(headline, `${direction(active)} ${active.kind} → ${target} · ${active.damage} dmg`);
			setText(timer, seconds(remaining));
			setText(hint, active.sortie ? `P${active.sortie.ship + 1} on attack run · strike in ${seconds(active.sortie.hit - state.time)}`
				: covered ? 'Aegis covers this shot · 80% less damage'
				: remaining < 4.9 && state.pulseCooldown <= 0 ? 'Pulse Aegis now for 80% protection.'
				: available ? 'Send a ship to destroy it. One strike per ship.'
				: state.pulseCooldown < remaining ? 'No strike in reach. Use Aegis in the last 5s.'
				: 'No strike in reach · brace for impact');
		} else if (recent) {
			setText(headline, last.outcome === 'broken' && last.sortie ? `P${last.sortie.ship + 1} destroyed the ${last.kind}`
				: last.outcome === 'lost' ? 'Target lost' : last.outcome === 'shielded' ? 'Aegis softened the hit' : 'Battery hit');
			setText(timer, '');
			setText(hint, last.result ?? '');
		} else {
			setText(headline, next ? `Next · ${direction(next)} ${next.kind}` : 'Battery line cleared');
			setText(timer, next ? 'Arms in ' + seconds(next.opens - state.time) : '');
			setText(hint, next ? (next.kind === 'flak' ? 'Send on alert · flak targets the nearest ship.' : 'Send on alert · lances target the ark.') : batterySummary(line.report));
		}
		if (!bumperOrders) return 'sections' as const;
		const first = controls.get(0)?.button.disabled === false;
		const second = controls.get(1)?.button.disabled === false;
		if (first && second) return 'both' as const;
		return first ? 'first' as const : second ? 'second' as const : 'waiting' as const;
	};
};
