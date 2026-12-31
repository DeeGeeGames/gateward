import { passageSpeed, planBlockade, strikeTime } from './blockade';
import { stationHazard } from './belts';
import { openingCoverage } from './scout-overlay';
import { arrangePlatform, passagesFor, constructPlatform, constructionCostRequirement, type Mount, type State } from './simulation';
import { FORMATION, FORMATION_SLOTS, HULLS, mountStation, type Formation } from './formation';

export const createShipyardPanel = function (root: HTMLElement, getState: () => State, active: () => boolean, order: (action: () => boolean) => void, selectMount: (index: number) => void, signal: AbortSignal) {
	let selected: Formation = 'ahead';
	// Keep the source fixed while previewing destinations. Only Confirm issues an order.
	let destination: Formation | undefined;
	const select = function (slot: Formation) { selected = slot; destination = undefined; };
	const occupant = function (slot: Formation) { return getState().convoy?.platforms.find(function (p) { return p.slot === slot; }); };
	const button = function (label: string, run: () => void) {
		const control = document.createElement('button'); control.type = 'button'; control.textContent = label;
		control.addEventListener('click', run, { signal });
		return control;
	};
	const picker = document.createElement('div');
	picker.setAttribute('role', 'group');
	const stations = new Map<Formation, HTMLButtonElement>();
	for (const ring of ['inner', 'middle'] as const) {
		const row = document.createElement('div'); row.className = 'station-row ' + ring;
		const title = document.createElement('h4'); title.textContent = ring === 'inner' ? 'Inner ring' : 'Middle ring';
		picker.append(title, row);
		const slots = FORMATION.filter(function (slot) { return FORMATION_SLOTS[slot].ring === ring; });
		for (const [index, slot] of slots.entries()) {
			const control = button(String(index + 1), function () {
				if (!active() || getState().status !== 'fitting') return;
				if (destination === undefined) select(slot);
				else destination = slot;
				update();
				if (!confirm.disabled) confirm.focus();
				else if (!control.matches(':focus-visible') && !root.closest('[data-input=pad]')) summary.scrollIntoView({ block: 'nearest' });
			});
			control.append(document.createElement('span'));
			stations.set(slot, control); row.append(control);
		}
	}

	const summary = document.createElement('div'); summary.className = 'station-summary'; summary.setAttribute('role', 'status');
	const location = document.createElement('b'); const description = document.createElement('span');
	const forecast = document.createElement('span');
	forecast.className = 'station-forecast';
	summary.append(location, description, forecast);
	const choices = document.createElement('div'); choices.className = 'hull-choices';
	const note = document.createElement('p'); note.className = 'note';
	choices.append(note);
	const hullButtons = (['corvette', 'frigate', 'cruiser'] as const).map(function (kind) {
		const hull = HULLS[kind];
		const control = button(`${hull.name} · ${hull.mounts} turret${hull.mounts === 1 ? '' : 's'}`, function () {
			order(function () {
				const state = getState(); const index = state.mounts.length;
				if (!constructPlatform(state, selected, kind)) return false;
				selectMount(index); return true;
			});
		});
		const price = document.createElement('strong'); price.textContent = String(hull.cost); control.append(price);
		choices.append(control); return { control, kind };
	});

	const actions = document.createElement('div'); actions.className = 'station-actions';
	const fit = button('Fit this ship', function () {
		const platform = occupant(selected);
		if (!active() || !platform) return;
		const index = getState().mounts.findIndex(function (mount) { return mount.platform === platform.id; });
		if (index >= 0) selectMount(index);
	});
	const focusMove = function (slot: Formation) {
		if (!active() || getState().status !== 'fitting' || !occupant(slot)) return;
		selected = slot; destination = slot;
		update();
		stations.get(slot)?.focus();
	};
	const move = button('Move / swap ship', function () { focusMove(selected); });
	const cancelMove = function () {
		if (destination === undefined) return false;
		select(selected); update(); stations.get(selected)?.focus();
		return true;
	};
	const cancel = button('Cancel', cancelMove);
	const confirm = button('Choose destination', function () {
		const target = destination;
		const platform = occupant(selected);
		if (!target || !platform || target === selected) return;
		order(function () {
			if (!arrangePlatform(getState(), platform.id, target)) return false;
			select(target);
			return true;
		});
		update(); stations.get(selected)?.focus();
	});
	confirm.className = 'primary';
	actions.append(move, fit, cancel, confirm);
	root.append(picker, summary, actions, choices);

	let proposed: readonly Mount[] = [];
	let previous = '';
	const update = function () {
		const state = getState();
		const playing = active();
		const enabled = playing && state.status === 'fitting';
		const platform = occupant(selected);
		if (!enabled || !platform || root.closest('[hidden], [data-panel]:not([data-panel="Formation"])')) destination = undefined;
		const reserve = constructionCostRequirement(state, 'corvette') - HULLS.corvette.cost;
		const layout = state.convoy?.platforms.map(function (ship) { return ship.id + ship.slot + ship.hull; }).join('/');
		const passage = enabled ? passagesFor(state)[state.wave] : undefined;
		const mounts = platform && enabled ? state.mounts.filter(function (mount) { return mount.platform === platform.id; }) : [];
		const kit = mounts.map(function (mount) { return (mount.weapon ?? '-') + mount.level; }).join('/');
		const key = [playing, enabled, passage?.name, state.voyage?.seed, kit, selected, destination, Math.floor(state.salvage), reserve, Math.ceil(platform?.hp ?? 0), layout].join('/');
		if (previous === key) return;
		previous = key;
		const moving = destination !== undefined;
		const current = destination ?? selected;
		picker.setAttribute('aria-label', moving ? 'Move ship to position' : 'Construction position');
		for (const [slot, control] of stations) {
			const ship = occupant(slot);
			const station = FORMATION_SLOTS[slot];
			const badge = control.querySelector('span');
			if (badge) badge.textContent = ship ? 'P' + (ship.id + 1) : '+';
			control.title = `${station.label} · ${ship ? 'P' + (ship.id + 1) + ' ' + HULLS[ship.hull].name : 'empty'}`;
			control.setAttribute('aria-label', control.title);
			control.setAttribute('aria-pressed', String(slot === current));
			control.classList.toggle('occupied', !!ship);
			control.classList.toggle('origin', moving && slot === selected);
			control.disabled = !enabled;
		}
		choices.hidden = !!platform;
		actions.hidden = !platform;
		move.hidden = fit.hidden = moving;
		cancel.hidden = confirm.hidden = !moving;
		confirm.disabled = !enabled || !moving || selected === destination;
		move.disabled = !enabled;
		fit.disabled = !playing || !platform || platform.hp <= 0;
		location.textContent = FORMATION_SLOTS[current].label;
		proposed = mounts.map(function (mount, index) {
			return { ...mount, ...mountStation(current, mounts.length, index) };
		});
		const reach = passage && proposed.some(function (mount) { return mount.weapon; })
			? openingCoverage(state, passage, proposed) : '';
		const strikes = platform ? planBlockade(state, state.wave).map(function (gun) {
			const time = strikeTime({ slot: current, hull: platform.hull }, gun, state.ark.x + (gun.opens - state.time) * passageSpeed);
			return time.toFixed(1) + 's';
		}) : [];
		const intercept = strikes.length ? 'Strike times at first alert · ' + strikes.join(' / ') : '';
		forecast.textContent = [reach, stationHazard(state.voyage?.belt, current), intercept].filter(Boolean).join(' · ');
		if (platform) {
			const name = 'P' + (platform.id + 1);
			const hull = HULLS[platform.hull];
			if (!moving) {
				description.textContent = `${name} ${hull.name} · ${Math.ceil(platform.hp)}/${hull.hp} hull · ${hull.mounts} turret${hull.mounts === 1 ? '' : 's'}`;
				return;
			}
			const other = occupant(current);
			description.textContent = current === selected ? `Choose a destination for ${name}. Occupied stations swap ships.`
				: other ? `Swap ${name} with P${other.id + 1} ${HULLS[other.hull].name}.` : `Move ${name} ${hull.name} here.`;
			confirm.textContent = current === selected ? 'Choose destination' : other ? 'Confirm swap' : 'Confirm move';
			return;
		}
		description.textContent = 'Empty position · Build a hull, then fit its guns.';
		note.textContent = 'Hull purchases are permanent. Weapons cost extra.' + (reserve ? ` Keep ${reserve} salvage for your first gun.` : '');
		for (const { control, kind } of hullButtons) {
			const required = constructionCostRequirement(state, kind);
			control.disabled = !enabled || state.salvage < required;
			control.title = state.salvage < required ? `Need ${required} salvage` : 'Build hull; weapons cost extra';
		}
	};
	const preview = function (slot: Formation) {
		if (destination === undefined) return false;
		stations.get(slot)?.click();
		return true;
	};
	return { select, preview, previewMounts: function () { return proposed; }, selected: function () { return destination ?? selected; }, focusMove, cancelMove, update };
};
