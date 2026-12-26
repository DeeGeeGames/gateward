import { FORMATION_SLOTS, HULLS } from './formation';
import { build, invested, notify, sell, WEAPONS, type State, type Weapon } from './simulation';

const kits = [
	{ name: 'Screen', weapons: ['flak', 'missile'] },
	{ name: 'Lance', weapons: ['rail', 'rail'] },
	{ name: 'Guard', weapons: ['beam', 'rail'] },
] as const;

export const planFit = function (state: State, selected: number, weapons: readonly Weapon[]) {
	const mount = state.mounts[selected];
	if (!mount) return undefined;
	const owner = mount.platform;
	const group = state.mounts.flatMap(function (other, index) {
		if (other.platform !== owner || (owner === undefined && Math.sign(other.y) !== Math.sign(mount.y))) return [];
		return [{ other, index }];
	});
	const changes = group.flatMap(function ({ other, index }, i) {
		const weapon = weapons[i % weapons.length];
		return weapon && other.weapon !== weapon ? [{ index, weapon, cost: WEAPONS[weapon].cost - invested(other) }] : [];
	});
	const cost = changes.reduce(function (sum, change) { return sum + change.cost; }, 0);
	const name = owner === undefined ? (mount.y < 0 ? 'Ark port' : 'Ark starboard') : 'P' + (owner + 1);
	return { changes, cost, name };
};

export const outfit = function (state: State, selected: number, weapons: readonly Weapon[]) {
	const plan = planFit(state, selected, weapons);
	if (!plan?.changes.length || state.salvage < plan.cost || state.status !== 'fitting' || !state.focused || state.paused) return false;
	// Sell every replacement first. Unchanged guns keep their upgrades.
	for (const { index } of plan.changes) if (state.mounts[index]?.weapon) sell(state, index);
	for (const { index, weapon } of plan.changes) build(state, index, weapon);
	notify(state, plan.name + ' refitted · ' + plan.changes.length + ' guns changed.');
	return true;
};

const panels = ['Guns', 'Formation', 'Supplies'] as const;
type Panel = typeof panels[number];

export const createFleetDesk = function (host: HTMLElement, getState: () => State, selected: () => number, order: (action: () => boolean) => void, signal: AbortSignal) {
	const section = document.getElementById('fitting-desk');
	if (!(section instanceof HTMLElement)) throw new Error('Missing fitting drawer');
	const options = { signal };
	const tabs = document.createElement('div'); tabs.className = 'fit-tabs';
	const group = document.createElement('section'); group.className = 'group-fit';
	const title = document.createElement('div');
	const explanation = document.createElement('p'); explanation.textContent = 'Refit this group at full trade-in value. Matching guns keep upgrades.';
	group.append(title, explanation);
	const controls = kits.map(function (kit) {
		const button = document.createElement('button');
		const label = document.createElement('b'); label.textContent = kit.name;
		const detail = document.createElement('span');
		const price = document.createElement('strong');
		button.append(label, detail, price);
		button.addEventListener('click', function () { order(function () { return outfit(getState(), selected(), kit.weapons); }); }, options);
		group.append(button);
		return { button, detail, price, kit };
	});
	const tabsByPanel = panels.map(function (panel) {
		const tab = document.createElement('button'); tab.textContent = panel;
		tab.addEventListener('click', function () { show(panel); }, options);
		tabs.append(tab);
		return { panel, tab };
	});
	const show = function (view: Panel) {
		if (section.dataset['panel'] === view) return;
		section.dataset['panel'] = view;
		for (const { tab, panel } of tabsByPanel) tab.setAttribute('aria-pressed', String(panel === view));
		const content = section.closest('.inspector-content');
		if (content) content.scrollTop = 0;
	};
	host.append(tabs);
	const detail = section.querySelector('.weapon-details');
	detail?.before(group);
	let key = '';
	const update = function () {
		const state = getState();
		const active = state.status === 'fitting';
		host.hidden = !active;
		group.hidden = !active || !state.voyage;
		if (!active) { delete section.dataset['panel']; key = ''; return; }
		if (!section.dataset['panel'] || (section.dataset['panel'] === 'Supplies' && !state.convoy?.reports?.length)) show('Guns');
		const report = state.convoy?.reports?.at(-1);
		const supplies = tabsByPanel[2]?.tab;
		if (supplies) {
			supplies.hidden = !report;
			supplies.classList.toggle('ready', !!report && !report.support);
		}
		if (!state.voyage) { key = ''; return; }
		const index = selected();
		const mount = state.mounts[index];
		const ship = state.convoy?.platforms.find(function (p) { return p.id === mount?.platform; });
		const next = [index, ship?.slot, state.salvage, ...state.mounts.map(function (m) { return (m.weapon ?? '-') + m.level; })].join('/');
		if (next === key) return;
		key = next;
		for (const { button, detail, price, kit } of controls) {
			const plan = planFit(state, index, kit.weapons);
			if (!plan) continue;
			title.textContent = ship ? plan.name + ' · ' + HULLS[ship.hull].name + ' · ' + FORMATION_SLOTS[ship.slot].label : plan.name + ' · Four mounts';
			const count = ship ? HULLS[ship.hull].mounts : 4;
			detail.textContent = Array.from({ length: count }, function (_, i) { return WEAPONS[kit.weapons[i % 2] ?? kit.weapons[0]].name; }).join(' / ');
			price.textContent = !plan.changes.length ? 'Fitted' : plan.cost < 0 ? '+' + -plan.cost : String(plan.cost);
			button.disabled = !plan.changes.length || state.salvage < plan.cost;
		}
	};
	return {
		show, update,
		inFormation: function () { return section.dataset['panel'] === 'Formation'; },
		showsScout: function () { return section.dataset['panel'] !== 'Supplies'; },
	};
};
