import { batteryForecast, batterySummary } from './strike-panel';
import { describeCrossingLosses } from './trial-summary';
import { beltHint } from './belts';
import { LEGS, MODULES, REGIONS, regionFor, type Leg } from './chart';
import { passageHadLosses, type State } from './simulation';
import type { Voyage } from './voyage';

const node = function (id: string) {
	const target = document.getElementById(id);
	if (!target) throw new Error('Missing navigation control ' + id);
	return target;
};
const item = function (tag: string, text: string, style = '') {
	const target = document.createElement(tag);
	target.className = style; target.textContent = text;
	return target;
};
const people = function (value: number) { return value.toLocaleString('en-US'); };
const two = function (value: number) { return String(value).padStart(2, '0'); };
const reward = function (leg: Leg) {
	if (leg.module) return MODULES[leg.module].name + ' · ' + MODULES[leg.module].text;
	if (leg.cache) return '+' + leg.cache + ' salvage';
	if (leg.repair) return 'Up to ' + leg.repair + ' extra hull repaired';
	if (leg.rescue) return 'Rescue ' + people(leg.rescue) + ' civilians';
	return '';
};

// The same coordinates draw both possible routes, then trace the actual path
// through each region. The text choices contain all interactive information.
const drawMap = function (host: HTMLElement, voyage: Voyage, wave: number) {
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	svg.setAttribute('viewBox', '0 0 800 98');
	const shape = function (name: string, attrs: Record<string, string | number>) {
		const part = document.createElementNS(svg.namespaceURI, name);
		for (const [key, value] of Object.entries(attrs)) part.setAttribute(key, String(value));
		svg.append(part);
		return part;
	};
	const now = wave < LEGS;
	const coords = voyage.choices.map(function (legs, i) {
		return legs.map(function (_, j) {
			const x = 29 + i * 67;
			const y = legs.length === 1 ? 47 : j === 0 ? 24 : 70;
			const active = voyage.path[i] === j;
			return { x, y, active };
		});
	});
	for (const [i, row] of coords.entries()) {
		for (const point of row) {
			for (const from of coords[i - 1] ?? []) {
				const visited = point.active && from.active;
				shape('line', { x1: from.x, y1: from.y, x2: point.x, y2: point.y, stroke: visited ? '#a0eddb' : '#39525e', 'stroke-width': visited ? 3 : 1.3 });
			}
		}
	}
	for (const [i, row] of coords.entries()) {
		for (const point of row) {
			const { x, y } = point;
			const current = i === wave;
			const color = current ? '#f2c889' : point.active ? '#95ddcc' : '#638291';
			if (current || i % 4 === 3) shape('circle', { cx: x, cy: y, r: current ? 16 : 12, stroke: color, fill: '#102431', 'stroke-width': 1.2 });
			const marker = shape('circle', { cx: x, cy: y, r: current ? 10 : i % 4 === 3 ? 7 : 5, stroke: color, fill: point.active || current ? color : '#142b36', 'stroke-width': 2 });
			if (current) shape('text', { x, y: y + 4, 'text-anchor': 'middle', 'font-size': 12, fill: '#142530' }).textContent = row.length === 1 ? '◆' : y < 47 ? 'A' : 'B';
			else if (point.active && i % 4 === 3) marker.setAttribute('fill', '#e6bb7e');
		}
	}
	const labels = item('div', '', 'map-labels');
	for (const [i, region] of REGIONS.entries()) labels.append(item('span', region, now && i === Math.floor(wave / 4) ? 'here' : ''));
	host.replaceChildren(svg, labels);
};

export const renderChart = function (state: State, choose: (branch: number) => void) {
	const v = state.voyage;
	if (!v) return;
	const wave = state.wave;
	const legs = v.choices[wave] ?? [];
	drawMap(node('star-chart'), v, wave);
	node('chart-kicker').textContent = 'Passage ' + two(wave + 1) + ' / ' + LEGS + '   ·   ' + regionFor(wave);
	node('chart-title').textContent = legs.length > 1 ? 'Choose a course' : legs[0]?.name ?? 'Course chart';
	node('manifest').textContent = people(v.aboard) + ' aboard';
	node('chart-hull').textContent = Math.ceil(state.hull) + ' hull';
	node('chart-salvage').textContent = state.salvage + ' salvage';
	node('chart-number').textContent = v.operation.difficulty + '   /   Chart ' + v.seed;
	const report = state.convoy?.reports?.at(-1);
	const previous = v.operation.passages[wave - 1];
	const log = node('arrival-log');
	if (report && previous) {
		const losses = passageHadLosses(report);
		const loss = [report.disabledPlatforms.length ? report.disabledPlatforms.map(function (i) { return 'P' + (i + 1); }).join(', ') + ' disabled' : '', report.weaponsLost ? report.weaponsLost + (report.weaponsLost === 1 ? ' gun lost' : ' guns lost') : '', report.escortsLost ? report.escortsLost + (report.escortsLost === 1 ? ' escort lost' : ' escorts lost') : ''].filter(Boolean).join(' · ');
		const crossingLosses = describeCrossingLosses(state.convoy?.reports ?? []);
		const rescue = previous.rescue ? people(previous.rescue) + ' boarded' : '';
		log.replaceChildren(item('strong', previous.name + (losses ? ' · ' + loss : ' · Intact'), losses ? 'loss' : ''), item('span', [
			rescue, '+' + (report.recoverySalvage + report.salvageEarned) + ' salvage', '+' + Math.ceil(report.recoveryHull) + ' hull',
		].filter(Boolean).join('  /  ')));
		if (report.blockade) log.append(item('small', batterySummary(report.blockade)));
		if (crossingLosses) log.append(item('small', 'Voyage so far · ' + crossingLosses, 'loss'));
	} else {
		log.replaceChildren(item('span', 'Your crew steers and fires. Send a frigate to destroy a charging battery or time Aegis to take the hit. Each armed ship can strike once per passage.'));
	}
	const branches = node('branches');
	branches.replaceChildren(...legs.map(function (leg, i) {
		const route = document.createElement('button');
		route.className = 'branch'; route.dataset['branch'] = String(i);
		if (v.path[wave] === i) route.classList.add('plotted');
		if (legs.length > 1) route.append(item('b', (i === 0 ? 'A   /   ' : 'B   /   ') + leg.name));
		route.append(item('span', leg.story, 'dispatch'), item('span', leg.formation, 'forecast'));
		if (leg.belt) route.append(item('span', beltHint(leg.belt), 'forecast'));
		route.append(item('span', batteryForecast(state, i), 'battery-plan'));
		const prize = reward(leg);
		if (prize) route.append(item('span', 'On arrival   ·   ' + prize, 'reward'));
		route.append(item('strong', wave === 0 ? 'Prepare the fleet  →' : 'Refit for this course  →', 'plot'));
		route.addEventListener('click', function () { choose(i); });
		return route;
	}));
	node('installed').replaceChildren(...v.modules.map(function (id) { return item('span', MODULES[id].name + '   /   ' + MODULES[id].text); }));
};

export const renderLogbook = function (state: State) {
	const host = node('logbook');
	const v = state.voyage;
	host.hidden = !v;
	if (!v) return;
	const won = state.status === 'won';
	const rescued = v.aboard - 4000;
	const intact = !state.convoy?.reports?.some(passageHadLosses);
	const rescues = v.operation.passages.filter(function (leg, index) { return leg.rescue && state.convoy?.reports?.[index]?.survived; });
	const caption = !won ? 'The last signal came from ' + (state.convoy?.reports?.at(-1)?.name ?? 'the convoy') + '. A new attempt follows the same chart.'
		: rescued === 6780 ? 'Every distress call answered. The last ferry clears the ring as the gate folds shut.'
			: rescued > 0 ? 'The airlock opens. The people you picked up along the way step onto their new world alongside the original four thousand.'
				: 'The original four thousand step ashore. Beyond the gate, unanswered beacons go silent.';
	const map = item('div', '', 'final-map');
	drawMap(map, v, won ? LEGS : state.wave - 1);
	host.replaceChildren(item('h3', people(v.aboard) + (won ? ' brought home' : ' aboard at last contact')), item('p', caption),
		map, item('p', [v.operation.difficulty, 'Chart ' + v.seed, rescues.length + ' / 5 rescues', state.kills + ' hostiles destroyed', won && intact ? 'Intact convoy' : ''].filter(Boolean).join('  ·  ')),
		item('p', v.modules.map(function (id) { return MODULES[id].name; }).join('   /   ')));
};
