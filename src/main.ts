import { orderStrike, chargingBattery, passageSpeed } from './blockade';
import { createStrikePanel } from './strike-panel';
import ECSpresso from 'ecspresso';
import { openingCoverage } from './scout-overlay';
import { enemyName } from './enemy-config';
import { createPrompts } from './prompts';
import { beltStatus } from './belts';
import { createFleetDesk } from './fleet-desk';
import { renderChart, renderLogbook } from './navigation';
import { chooseRoute, createVoyage, overdrive, voyageFireRate } from './voyage';
import { archiveVoyage, CHECKPOINT_KEY, createCheckpointSlot, voyageRecord, type SaveStatus } from './voyage-storage';
import { createDemoUI } from './demo-ui';
import { applyDoctrine } from './doctrines';
import { readPreferences, savePreferences } from './preferences';
import { OPERATION_IDS, OPERATIONS, type OperationId } from './operations';
import { recordOperation } from './operation-record';
import { renderPassageReports } from './passage-report';
import { createContextActions } from './context-actions';
import { createShipyardPanel } from './shipyard-panel';
import { createFleetPanel } from './fleet-panel';
import type { FleetFocus } from './fleet-focus';
import type { Formation } from './formation';
import { createControllerUI, visibleControl } from './controller-ui';
import { createRadarCoverage } from './radar-coverage';
import { tactical } from './combat-scale';
import { createRadar } from './radar';
import { createAudio } from './audio';
import { createSoundObserver } from './audio-events';
import { defenseHint } from './bomber-cue';
import { advanceCruise, canCruise, CRUISE_SPEED, STEP_SECONDS } from './passage-cruise';
import { createEscortPanel } from './escort-panel';
import { attachFullscreen } from './fullscreen';
import { mountGame } from '../shared/lifecycle';
import { launchPassage, operationFor, passageHadLosses, passagesFor, PASSAGE_SECONDS, createConvoyState, build, contactWarning, craftCount, deploy, escortFundsReason, interdictionReason, placeInterdiction, ESCORTS, invested, MAX_HULL, notify, pulse, REPAIR_CREWS, repair, repairSensors, setPriority, sell, step, upgrade, upgradeCost, WEAPONS, type Point, type State, type Weapon } from './simulation';
import { worldPoint } from './space';
import { createPresentation } from './presentation';
import { journeyFor } from './journey';
import { createEngineeringPanel } from './engineering-panel';
import { effectiveOutputs, conditionMultiplier } from './systems';
import { contactDescription, inspectorName, presetFor, priorityCoverage, type Inspector } from './play-screen';
import { canAcquire, contactIntel, SENSOR_CONFIG, sensorRanges } from './sensors';
import { createInterdictionPanel } from './interdiction-panel';
import { describeCrossingLosses, operationOutcome, systemsResultMessage, systemsSummary } from './trial-summary';

const element = function (id: string): HTMLElement {
	const found = document.getElementById(id); if (!found) throw new Error(`Missing element: ${id}`); return found;
};
const button = function (id: string): HTMLButtonElement {
	const found = element(id); if (!(found instanceof HTMLButtonElement)) throw new Error(`Missing button: ${id}`); return found;
};
const label = function (target: HTMLElement, value: string) { if (target.textContent !== value) target.textContent = value; };
const clockTime = function (seconds: number): string { const total = Math.max(0, Math.floor(seconds + 1e-8)); return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`; };
const shutdown = await mountGame('game', async function (container) {
	const canvas = container.querySelector('canvas'); const meter = element('hull-meter');
	if (!canvas || !(meter instanceof HTMLMeterElement)) throw new Error('Missing tactical display');
	const abort = new AbortController(); const options = { signal: abort.signal };
	const ui = {
		hull: element('hull'), salvage: element('salvage'), route: element('route-progress'), routeLabel: element('route-label'), distance: element('distance'),
		wave: element('wave-label'), waveInfo: element('wave-info'), mountTitle: element('mount-title'), mountInfo: element('mount-info'),
		build: element('build-options'), upgradeOptions: element('upgrade-options'), upgrade: button('upgrade'), sell: button('sell'),
		escorts: element('escort-count'), depart: button('depart'), cruise: button('cruise'), combatHint: element('combat-hint'), pause: button('pause'), speed: button('speed'), coverage: button('escort-coverage'),
		pulse: button('pulse'), pulseInfo: element('pulse-info'), pulseState: element('pulse-state'), repair: button('repair'), repairInfo: element('repair-info'),
		chart: element('chart'), brief: element('brief'), pausePanel: element('pause-panel'), result: element('result'), message: element('message'), hint: element('field-hint'), clear: button('clear-target'),
	};
	const sector = container.querySelector('.sector');
	const cluster = container.querySelector('.command-cluster');
	if (!sector || !cluster) throw new Error('Missing tactical HUD');
	const prompts = createPrompts(element('prompts'));
	container.dataset['input'] = matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse';
	let showMountActions = false;
	const mountButtons: HTMLButtonElement[] = [];
	const syncMountButtons = function () {
		while (mountButtons.length > state.mounts.length) mountButtons.pop()?.remove();
		while (mountButtons.length < state.mounts.length) {
			const i = mountButtons.length;
			const control = document.createElement('button'); control.type = 'button';
			control.addEventListener('click', function () {
				if (!available()) return;
				selectMount(i); inspectedContact = undefined; openInspector('mounts'); placement = undefined;
				if (state.status === 'fitting') showMountActions = true;
			}, options);
			element('mounts').append(control); mountButtons.push(control);
		}
	};
	const buildButtons = [...container.querySelectorAll<HTMLButtonElement>('[data-build]')];
	const deployButtons = [...container.querySelectorAll<HTMLButtonElement>('[data-deploy]')];
	const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
	let preferences = readPreferences();
	let restartIntent: 'restart' | 'menu' | undefined;
	let selectedOperation: OperationId = 'kepler';
	let voyageMode = true;
	let chartOpen = false;
	const slot = createCheckpointSlot();
	let saveStatus: SaveStatus = 'unavailable';
	let resumeState = slot.read();
	const difficulty = element('difficulty');
	if (!(difficulty instanceof HTMLSelectElement)) throw new Error('Missing difficulty selector');
	const showSaveStatus = function (status: SaveStatus) {
		saveStatus = status;
		const message = status === 'saved' ? 'Local checkpoint saved' : status === 'conflict' ? 'Checkpoint changed in another tab · saving suspended' : 'Cannot save locally · keep this tab open';
		const chart = element('chart-saved');
		chart.classList.toggle('warning', status !== 'saved');
		label(chart, message);
		label(element('fit-save-warning'), message);
	};
	const saveFit = function () {
		if (state.voyage && !briefing && state.status === 'fitting') showSaveStatus(slot.save(state));
	};
	const modalRoot = function () {
		if (paused) return ui.pausePanel;
		if (briefing) return ui.brief;
		if (chartOpen) return ui.chart;
		if (!ui.result.hidden) return ui.result;
		return radarOpen ? radarHost : undefined;
	};
	const newState = function () { return createConvoyState(selectedOperation); };
	let state = newState(); let selected = 0; let paused = false; let briefing = true; let speed = 1; let cruising = false;
	let placement: Point | undefined;
	let frame = 0; let previous = 0; let cruiseRemainder = 0; let contextAvailable = true;
	const pointers = new Map<number, { x: number; y: number; moved: boolean }>();
	let multiTouch = false;
	let inspector: Inspector | undefined;
	let lastInspector: Inspector = 'mounts';
	let inspectedContact: number | undefined;
	let radarOpen = false;
	const stopCruise = function () {
		if (!cruising) return;
		cruising = false; cruiseRemainder = 0;
	};
	const radarHost = element('radar');
	const setRadar = function (open: boolean) {
		if (open && !available()) return;
		if (open) stopCruise();
		radarOpen = open;
		radarHost.hidden = !open; container.dataset['radarOpen'] = String(open);
		button('open-radar').setAttribute('aria-expanded', String(open));
		pointers.clear(); multiTouch = false; placement = undefined; presentation.cancelInteraction();
		for (const child of container.children) if (child instanceof HTMLElement && child !== radarHost && child !== ui.pausePanel && child !== ui.result && child !== ui.brief) child.inert = open;
		if (open) { contextActions.close(); closeInspector(); radarHost.scrollTop = 0; radar.update(); radar.focus(); }
		else button('open-radar').focus({ preventScroll: true });
	};
	const openInspector = function (view: Inspector) {
		if (!available()) return;
		stopCruise();
		contextActions.close();
		pointers.clear(); multiTouch = false; presentation.cancelInteraction();
		if (inspector !== view) { const content = container.querySelector('.inspector-content'); if (content instanceof HTMLElement) content.scrollTop = 0; }
		inspector = view; lastInspector = view; element('inspector').hidden = false; container.dataset['inspectorOpen'] = 'true';
		for (const section of container.querySelectorAll<HTMLElement>('[data-inspector-content]')) section.hidden = section.dataset['inspectorContent'] !== view;
		for (const control of container.querySelectorAll<HTMLButtonElement>('[data-inspector]')) { control.setAttribute('aria-pressed', String(control.dataset['inspector'] === view)); control.setAttribute('aria-expanded', String(control.dataset['inspector'] === view)); control.setAttribute('aria-controls', 'inspector'); }
		label(element('inspector-title'), view === 'coverage' ? 'Escort coverage' : view === 'fleet' ? 'Fleet camera' : view === 'mounts' ? state.status === 'fitting' ? 'Outfit fleet' : 'Gun status' : view === 'contact' ? 'Contact' : view === 'field' ? 'Interdiction field' : view === 'reactor' ? 'Reactor allocation' : view === 'escorts' ? 'Escort bay' : 'Sensor array');
		button('open-systems').setAttribute('aria-expanded', 'true'); button('open-reactor').setAttribute('aria-expanded', String(view === 'reactor')); button('field-entry').setAttribute('aria-expanded', String(view === 'field'));
	};
	const closeInspector = function () {
		const tab = container.querySelector<HTMLButtonElement>('.edge-tabs [aria-pressed=true]');
		for (const control of container.querySelectorAll<HTMLButtonElement>('[data-inspector]')) { control.setAttribute('aria-pressed', 'false'); control.setAttribute('aria-expanded', 'false'); }
		inspector = undefined; element('inspector').hidden = true; container.dataset['inspectorOpen'] = 'false';
		button('open-systems').setAttribute('aria-expanded', 'false'); button('open-reactor').setAttribute('aria-expanded', 'false'); button('field-entry').setAttribute('aria-expanded', 'false');
		const target = tab?.dataset['inspector'] === 'field' ? button('field-entry') : tab;
		if (target?.getClientRects().length) {
			target.focus({ preventScroll: true });
			target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		}
	};
	const available = function () { return contextAvailable && state.focused && !briefing && !paused && !chartOpen && (state.status === 'fitting' || state.status === 'running'); };
	const focusCanvas = function () { for (const child of container.children) if (child instanceof HTMLElement) child.inert = false; if (radarOpen) { for (const child of container.children) if (child instanceof HTMLElement && child !== radarHost && child !== ui.pausePanel && child !== ui.result && child !== ui.brief) child.inert = true; radar.focus(); } else canvas.focus({ preventScroll: true }); };
	let beforePause: HTMLElement | undefined;
	let restoreFocus: HTMLElement | undefined;
	const titleSettings = function (open: boolean) {
		if (!briefing) return;
		paused = open;
		ui.brief.hidden = open;
		ui.pausePanel.hidden = !open;
		label(element('pause-title'), open ? 'Settings' : 'Paused');
		label(button('resume'), open ? 'Back to title' : 'Resume →');
		if (open) {
			element('replace-warning').hidden = true;
			ui.pausePanel.scrollTop = 0;
		}
		const panel = open ? ui.pausePanel : ui.brief;
		panel.inert = false;
		button(open ? 'resume' : 'settings').focus();
	};
	button('settings').addEventListener('click', function () { titleSettings(true); }, options);
	const setPause = function (value: boolean) {
		if (briefing && !value && paused) { titleSettings(false); return; }
		restartIntent = undefined; element('restart-warning').hidden = true;
		if (briefing || state.status === 'won' || state.status === 'lost') return;
		if (!value && !contextAvailable) return;
		if (value) {
			if (!paused && document.activeElement instanceof HTMLElement) beforePause = document.activeElement;
			label(button('resume'), contextAvailable ? 'Resume →' : 'Waiting for graphics…');
			saveFit();
			label(element('pause-intro'), !state.voyage ? 'The convoy is safe while paused.' : saveStatus === 'saved' ? 'Saved on this device. Continue from the last fitting stop.' : saveStatus === 'conflict' ? 'Another tab changed the checkpoint. This tab will continue without saving.' : 'Local saving unavailable. Keep this tab open to continue.');
			stopCruise(); contextActions.close(); pointers.clear(); multiTouch = false; presentation.cancelInteraction(); }
		audio.setActive(!value && state.focused && !document.hidden && contextAvailable);
		ui.pausePanel.inert = false; radarHost.inert = value;
		paused = value; state.paused = value; placement = undefined; cruiseRemainder = 0; ui.pausePanel.hidden = !paused;
		ui.chart.hidden = !chartOpen || paused;
		if (paused) {
			ui.pausePanel.scrollTop = 0;
			button('resume').focus({ preventScroll: true });
		}
		else if (chartOpen) { ui.chart.inert = false; focusChart(); }
		else {
			focusCanvas();
			restoreFocus = beforePause === ui.pause ? undefined : beforePause;
		}
	};
	const presentation = await createPresentation(canvas);
	const focusShip = function (id: FleetFocus) {
		if (!available()) return;
		placement = undefined; pointers.clear(); multiTouch = false; presentation.cancelInteraction();
		presentation.focusShip(id);
	};
	const fleetPanel = createFleetPanel(element('fleet-panel'), function () { return state; }, available, presentation.getFocus, focusShip, abort.signal);
	const audio = createAudio(); const observeSounds = createSoundObserver();
	let muted = preferences.muted;
	let tensionUntil = 0;
	const syncAudio = function () {
		audio.setActive(!briefing && !paused && state.focused && !document.hidden && contextAvailable);
		if (state.status === 'running' && (chargingBattery(state) || state.shots.some(function (shot) { return shot.side === 'enemy'; }))) tensionUntil = state.time + 6;
		const outcome = operationOutcome(state);
		const resultScene = outcome === 'intact' ? 'victory' : outcome === 'arkDestroyed' ? 'defeat' : outcome;
		audio.setScene(resultScene ?? (state.status === 'fitting' ? 'fitting' : state.hull < MAX_HULL * 0.45 || state.time < tensionUntil ? 'tension' : 'transit'));
		for (const sound of observeSounds(state)) audio.play(sound);
	};
	const unlockAudio = function () { void audio.unlock(); };
	container.addEventListener('pointerdown', unlockAudio, { ...options, capture: true });
	container.addEventListener('pointerup', unlockAudio, { ...options, capture: true });
	container.addEventListener('click', unlockAudio, { ...options, capture: true });
	container.addEventListener('keydown', unlockAudio, { ...options, capture: true });
	const refreshPreferences = function () {
		audio.setMix({ music: preferences.music, effects: preferences.effects }); audio.setMuted(preferences.muted);
		button('mute').setAttribute('aria-pressed', String(preferences.muted)); label(button('mute'), preferences.muted ? 'Audio off' : 'Audio on');
		button('motion').setAttribute('aria-pressed', String(preferences.reducedMotion)); label(button('motion'), preferences.reducedMotion ? 'Reduced motion on' : 'Reduced motion off');
		container.dataset['reducedMotion'] = String(preferences.reducedMotion || reducedMotion.matches);
		for (const kind of ['music', 'effects'] as const) {
			const input = element(`${kind}-volume`); if (input instanceof HTMLInputElement) input.value = String(Math.round(preferences[kind] * 100));
			label(element(`${kind}-value`), `${Math.round(preferences[kind] * 100)}%`);
		}
	};
	refreshPreferences();
	const applyPreferences = function () {
		refreshPreferences();
		element('preference-warning').hidden = savePreferences(preferences);
	};
	button('mute').addEventListener('click', function () { muted = !muted; preferences = { ...preferences, muted }; applyPreferences(); }, options);
	button('motion').addEventListener('click', function () { preferences = { ...preferences, reducedMotion: !preferences.reducedMotion }; applyPreferences(); }, options);
	for (const kind of ['music', 'effects'] as const) element(`${kind}-volume`).addEventListener('input', function (event) {
		const input = event.target; if (!(input instanceof HTMLInputElement)) return;
		const value = Number(input.value); if (!Number.isFinite(value)) return;
		preferences = { ...preferences, [kind]: Math.max(0, Math.min(1, value / 100)) }; applyPreferences();
	}, options);
	const detachFullscreen = attachFullscreen(container, button('fullscreen'), element('fullscreen-status'));
	canvas.addEventListener('webglcontextlost', function () {
		contextAvailable = false;
		setPause(true);
	}, options);
	canvas.addEventListener('webglcontextrestored', function () {
		contextAvailable = true;
		if (paused && !briefing) label(button('resume'), 'Display restored · Resume →');
	}, options);
	button('reset-camera').addEventListener('click', function () { presentation.resetCamera(); if (!paused) focusCanvas(); }, options);
	const focusChart = function () {
		const route = ui.chart.querySelector<HTMLButtonElement>('.plotted') ?? ui.chart.querySelector<HTMLButtonElement>('.branch');
		route?.focus({ preventScroll: true });
	};
	const openChart = function () {
		if (!state.voyage || !available() || state.status !== 'fitting') return;
		setRadar(false); closeInspector(); contextActions.close(); cancelPlacement();
		chartOpen = true; ui.chart.hidden = false; ui.chart.inert = false;
		saveFit();
		renderChart(state, function (branch) {
			if (!chartOpen || !chooseRoute(state, branch)) return;
			chartOpen = false; ui.chart.hidden = true;
			audio.play('order'); saveFit(); presentation.resetCamera();
			openInspector('mounts');
			const report = state.convoy?.reports?.at(-1);
			desk.show(report && !report.support ? 'Supplies' : 'Guns');
			focusCanvas();
			notify(state, state.wave ? report?.support ? 'Support received. Refit before launch.' : 'Refit before launch. Supplies are available for this stop.' : 'Check gun arcs in Fit. Use Formation to move ships.');
		});
		ui.chart.scrollTop = 0; focusChart();
	};
	const start = function (next: State) {
		stopCruise();
		contextActions.close(); audio.reset(); tensionUntil = 0;
		setRadar(false); radar.reset();
		pointers.clear(); multiTouch = false;
		placement = undefined; state = next; selected = 0; paused = false; briefing = false; speed = 1; cruiseRemainder = 0;
		// The title hides the other panels via CSS. Reveal the chart before
		// assigning initial keyboard and gamepad focus, ahead of the next frame.
		container.dataset['screen'] = state.status;
		chartOpen = false; ui.chart.hidden = true;
		// Open fitted convoys on a frigate's outward arc in the fleet overview.
		selectMount(Math.max(0, state.mounts.findIndex(function (mount) { return mount.platform !== undefined && !!mount.weapon; })));
		restartIntent = undefined; element('restart-warning').hidden = true;
		ui.pausePanel.hidden = true; ui.result.hidden = true; ui.brief.hidden = true; inspectedContact = undefined; openInspector('mounts'); focusCanvas();
		presentation.resetCamera();
		saveFit();
		if (state.voyage && state.voyage.path.length === state.wave) openChart();
		else desk.show('Guns');
	};
	const restart = function (reroll = false) {
		const previous = !briefing ? state.voyage : undefined;
		const doctrine = previous ? state.convoy?.doctrine : demoUI.doctrine();
		const seed = previous && !reroll ? previous.seed : Math.floor(Math.random() * 900000) + 100000;
		const next = voyageMode ? createVoyage(seed, previous?.veteran ?? difficulty.value === 'veteran') : newState();
		if (doctrine) applyDoctrine(next, doctrine);
		start(next);
	};
	const order = function (action: () => boolean) {
		if (!available()) return;
		stopCruise();
		if (!action()) notify(state, 'Order unavailable. Check salvage, capacity, or cooldown.');
		else { saveFit(); syncAudio(); audio.play('order'); }
	};
	const selectMount = function (index: number, follow = state.status !== 'fitting') {
		selected = index;
		if (state.status === 'fitting') desk.show('Guns');
		const mount = state.mounts[index];
		if (mount && follow) focusShip(mount.platform === undefined ? 'ark' : `platform:${mount.platform}`);
		const platform = state.convoy?.platforms.find(function (platform) { return platform.id === mount?.platform; });
		if (platform) shipyard.select(platform.slot);
	};
	const desk = createFleetDesk(element('quick-yard'), function () { return state; }, function () { return selected; }, order, abort.signal);
	const shipyard = createShipyardPanel(element('platform-formation'), function () { return state; }, available, order, function (index) { selectMount(index); inspectedContact = undefined; placement = undefined; openInspector('mounts'); showMountActions = true; }, abort.signal);
	const moveShip = function (slot: Formation) {
		if (!available() || state.status !== 'fitting') return;
		openInspector('mounts');
		desk.show('Formation');
		presentation.resetCamera();
		shipyard.focusMove(slot);
	};
	const moveSelected = button('position-frigate');
	moveSelected.addEventListener('click', function () {
		if (!available() || state.status !== 'fitting') return;
		const platform = state.convoy?.platforms.find(function (ship) { return ship.id === state.mounts[selected]?.platform; });
		if (platform) moveShip(platform.slot);
	}, options);
	const contextActions = createContextActions(container, { state: function () { return state; }, active: available, order, move: moveShip, mount: function (index) { selectMount(index, true); }, slot: function (slot) { shipyard.select(slot); if (state.status === 'fitting') desk.show('Formation'); }, inspect: openInspector, follow: focusShip, focus: focusCanvas }, abort.signal);
	const canDispatch = function () {
		return available() && !radarOpen && state.status === 'running' && !!state.blockade;
	};
	const dispatch = function (ship: number) {
		if (!canDispatch() || !orderStrike(state, ship)) return;
		contextActions.close(); cancelPlacement();
		syncAudio();
		if (cluster.contains(document.activeElement)) focusCanvas();
	};
	const strikePanel = createStrikePanel(element('strike'), dispatch);
	const cruiseAvailable = function () {
		return available() && !document.hidden && !radarOpen && !placement && !contextActions.isOpen() && canCruise(state);
	};
	const toggleCruise = function () {
		if (cruising) stopCruise();
		else if (cruiseAvailable()) {
			if (inspector) { closeInspector(); ui.cruise.focus({ preventScroll: true }); }
			cruising = true; cruiseRemainder = 0;
		}
	};
	ui.cruise.addEventListener('click', toggleCruise, options);
	const cancelPlacement = function () { placement = undefined; pointers.clear(); multiTouch = false; presentation.cancelInteraction(); };
	const aimPlacement = function (point: Point) {
		if (!available()) return;
		const reason = interdictionReason(state); if (reason) { notify(state, reason); return; }
		pointers.clear(); multiTouch = false; presentation.cancelInteraction();
		placement = { ...point }; openInspector('field'); focusCanvas();
	};
	const confirmPlacement = function () {
		if (!available() || !placement) return;
		const reason = interdictionReason(state, placement); if (reason) { notify(state, reason); return; }
		if (placeInterdiction(state, placement)) { cancelPlacement(); syncAudio(); audio.play('order'); }
	};
	const doBuild = function (weapon: Weapon) { order(function () { return build(state, selected, weapon); }); };
	for (const control of buildButtons) control.addEventListener('click', function () {
		const kind = control.dataset['build']; if (kind === 'flak' || kind === 'rail' || kind === 'missile' || kind === 'beam') doBuild(kind);
	}, options);
	for (const control of deployButtons) control.addEventListener('click', function () {
		const kind = control.dataset['deploy']; if (kind === 'interceptor' || kind === 'guardian') order(function () { return deploy(state, kind); });
	}, options);
	ui.upgrade.addEventListener('click', function () { order(function () { return upgrade(state, selected); }); }, options);
	ui.sell.addEventListener('click', function () { order(function () { return sell(state, selected); }); }, options);
	ui.pulse.addEventListener('click', function () { order(function () { return pulse(state); }); }, options);
	ui.repair.addEventListener('click', function () { order(function () { return repair(state); }); }, options);
	button('repair-sensors').addEventListener('click', function () { order(function () { return repairSensors(state); }); }, options);
	ui.depart.addEventListener('click', function () {
		if (!available() || state.status !== 'fitting') return;
		saveFit();
		if (launchPassage(state)) { contextActions.close(); closeInspector(); cruiseRemainder = 0; focusCanvas(); }
	}, options);
	const operationSelect = element('operation-select');
	if (!(operationSelect instanceof HTMLSelectElement)) throw new Error('Missing operation selector');
	for (const id of OPERATION_IDS) {
		const option = document.createElement('option'); option.value = id;
		option.textContent = `${OPERATIONS[id].name} · ${OPERATIONS[id].passages.length} passages`;
		operationSelect.append(option);
	}
	const demoUI = createDemoUI(function () { return state; }, function (id) {
		if (!briefing) return; selectedOperation = id; operationSelect.value = id; describeOperation();
	}, order, abort.signal);
	const describeOperation = function () { demoUI.selectOperation(selectedOperation); };
	operationSelect.addEventListener('change', function () {
		const id = OPERATION_IDS.find(function (id) { return id === operationSelect.value; });
		if (!briefing || !id) return; selectedOperation = id; describeOperation();
	}, options);
	describeOperation();
	const setMode = function (campaign: boolean) {
		voyageMode = campaign;
		element('story').hidden = !campaign; element('short-ops').hidden = campaign;
		button('story-tab').setAttribute('aria-pressed', String(campaign));
		button('operations-tab').setAttribute('aria-pressed', String(!campaign));
		const veteran = difficulty.value === 'veteran';
		label(element('difficulty-info'), veteran ? 'Stronger defenders, extra reserves and fewer refit supplies.' : 'Three sectors · Save at every stop. Resume between battles.');
		label(element('voyage-record'), voyageRecord());
		const warning = element('save-warning');
		warning.hidden = !slot.unreadable();
		label(warning, 'Saved voyage could not be read. Starting a new voyage replaces it. Short operations keep it safe.');
		element('replace-warning').hidden = true;
		const resume = button('continue-voyage');
		resume.hidden = !resumeState;
		if (resumeState?.voyage) label(resume, 'Continue · Passage ' + (resumeState.wave + 1) + ' / 12  →');
		button('prepare').classList.toggle('primary', !resumeState || !campaign);
	};
	setMode(true);
	button('story-tab').addEventListener('click', function () { setMode(true); }, options);
	button('operations-tab').addEventListener('click', function () { setMode(false); }, options);
	difficulty.addEventListener('change', function () { setMode(true); }, options);
	button('prepare').addEventListener('click', function () {
		if (!briefing || paused) return;
		const warning = element('replace-warning');
		if (voyageMode && (resumeState || slot.unreadable())) {
			if (warning.hidden) { warning.hidden = false; warning.scrollIntoView({ block: 'nearest' }); return; }
			slot.confirmReplacement();
		}
		restart();
	}, options);
	button('continue-voyage').addEventListener('click', function () { if (briefing && resumeState) start(resumeState); }, options);
	button('show-chart').addEventListener('click', openChart, options);
	button('chart-menu').addEventListener('click', function () { setPause(true); }, options);
	const cycleTarget = button('cycle-target');
	cycleTarget.addEventListener('click', function () {
		if (!available() || state.status !== 'running' || radarOpen) return;
		const contacts = state.enemies.filter(function (enemy) { return enemy.hp > 0 && canAcquire(state, enemy); });
		const index = contacts.findIndex(function (enemy) { return enemy.id === state.priority; });
		const next = contacts[index + 1];
		if (setPriority(state, next?.id)) {
			inspectedContact = next?.id;
			notify(state, next ? contactDescription(state, next.id) : 'Automatic targeting restored.');
		}
	}, options);
	const nextLock = function () {
		return state.enemies.find(function (e) { return e.kind === 'lock' && e.hp > 0 && e.x > state.ark.x; });
	};
	button('focus-lock').addEventListener('click', function () {
		const lock = nextLock();
		if (lock) order(function () { return setPriority(state, state.priority === lock.id ? undefined : lock.id); });
	}, options);
	button('overdrive').addEventListener('click', function () { order(function () { return overdrive(state); }); }, options);
	button('pace').addEventListener('click', function () { if (available()) speed = speed === 1 ? 2 : 1; }, options);
	window.addEventListener('pagehide', saveFit, options);
	window.addEventListener('storage', function (event) {
		if (event.key !== CHECKPOINT_KEY && event.key !== null) return;
		if (briefing) { resumeState = slot.read(); setMode(voyageMode); return; }
		if (!state.voyage) return;
		showSaveStatus('conflict');
		label(element('pause-intro'), 'Another tab changed the checkpoint. This tab will continue without saving.');
	}, options);
	container.addEventListener('change', saveFit, options);
	const showOperations = function () {
		stopCruise();
		contextActions.close(); setRadar(false); closeInspector(); audio.reset();
		ui.result.hidden = true; ui.pausePanel.hidden = true; paused = false; state.paused = true;
		briefing = true; ui.brief.hidden = false; ui.brief.inert = false; restartIntent = undefined;
		chartOpen = false; ui.chart.hidden = true; state = newState(); selected = 0; presentation.resetCamera();
		resumeState = slot.read(); setMode(voyageMode);
		describeOperation(); ui.brief.scrollTop = 0;
		if (voyageMode) button(resumeState ? 'continue-voyage' : 'prepare').focus({ preventScroll: true });
		else demoUI.focusOperation(selectedOperation);
	};
	button('choose-operation').addEventListener('click', showOperations, options);
	button('prepare').disabled = false;
	button('settings').disabled = false;
	button(resumeState ? 'continue-voyage' : 'prepare').focus({ preventScroll: true });

	const radar = createRadar(radarHost, function () { return state; }, available, { close: function () { setRadar(false); }, pause: function () { setPause(true); }, repair: function () { order(function () { return repairSensors(state); }); }, selectedMount: function () { return selected; } }, abort.signal);
	button('open-radar').addEventListener('click', function () { setRadar(!radarOpen); }, options);
	const drawerCoverage = createRadarCoverage(element('drawer-coverage'), undefined, function () { return state; }, available, function () {}, abort.signal);
	const escortPanel = createEscortPanel(element('escort-orders'), function () { return state; }, available, abort.signal);
	const engineeringPanel = createEngineeringPanel(element('engineering'), function () { return state; }, available, abort.signal);
	const interdictionPanel = createInterdictionPanel(element('interdiction-panel'), function () { return state; }, available, { get: function () { return placement; }, aim: aimPlacement, cancel: cancelPlacement, confirm: confirmPlacement }, abort.signal);
	button('close-inspector').addEventListener('click', closeInspector, options);
	button('open-systems').addEventListener('click', function () { if (inspector) closeInspector(); else openInspector(lastInspector); }, options);
	button('open-reactor').addEventListener('click', function () { openInspector('reactor'); }, options);
	for (const control of container.querySelectorAll<HTMLButtonElement>('[data-inspector]')) control.addEventListener('click', function () {
		const view = inspectorName(control.dataset['inspector']); if (view) { if (inspector === view) closeInspector(); else { openInspector(view); focusInspector(); } }
	}, options);
	button('field-entry').addEventListener('click', function () {
		if (placement || interdictionReason(state)) openInspector('field'); else aimPlacement(worldPoint(state, { x: tactical(300), y: 0 }));
	}, options);
	ui.pause.addEventListener('click', function () { setPause(!paused); }, options);
	button('resume').addEventListener('click', function () { setPause(false); }, options);
	button('restart').addEventListener('click', function () { restart(); }, options);
	button('new-chart').addEventListener('click', function () { restart(true); }, options);
	const confirmDeparture = function (intent: 'restart' | 'menu') {
		if (intent === 'menu' && state.voyage && saveStatus === 'saved') { showOperations(); return; }
		if (restartIntent === intent) { if (intent === 'restart') restart(); else showOperations(); return; }
		restartIntent = intent; element('restart-warning').hidden = false;
		label(element('restart-warning'), state.voyage ? 'This discards the current voyage. Select again to confirm.' : `Current operation progress will be lost. Select ${intent === 'restart' ? 'Restart operation' : 'Main menu'} again to confirm, or return to command to keep playing.`);
		element('restart-warning').scrollIntoView({ block: 'nearest' });
	};
	button('restart-pause').addEventListener('click', function () { confirmDeparture('restart'); }, options);
	button('return-menu').addEventListener('click', function () { confirmDeparture('menu'); }, options);
	ui.speed.addEventListener('click', function () { if (!briefing && contextAvailable && state.focused && (state.status === 'fitting' || state.status === 'running')) speed = speed === 1 ? 2 : 1; }, options);
	ui.coverage.addEventListener('click', function () { openInspector('coverage'); }, options);
	ui.clear.addEventListener('click', function () { if (available()) setPriority(state, undefined); }, options);
	canvas.addEventListener('pointerdown', function (event) {
		if (event.button !== 0 || radarOpen) return;
		pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, moved: false });
		if (pointers.size > 1) multiTouch = true;
	}, options);
	canvas.addEventListener('pointermove', function (event) {
		const start = pointers.get(event.pointerId);
		if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) start.moved = true;
	}, options);
	const releasePointer = function (event: PointerEvent, cancelled: boolean) {
		const start = pointers.get(event.pointerId);
		const gesture = multiTouch;
		pointers.delete(event.pointerId);
		if (pointers.size === 0) multiTouch = false;
		if (document.elementFromPoint(event.clientX, event.clientY) !== canvas) return;
		if (!start || start.moved || gesture || cancelled || event.button !== 0 || !available()) return;
		const rect = canvas.getBoundingClientRect();
		if (placement) {
			const point = presentation.placementPoint({ x: event.clientX - rect.left, y: event.clientY - rect.top });
			if (point) { placement = point; notify(state, 'Field preview updated. Enter or Place field confirms; Esc cancels.'); }
			focusCanvas(); return;
		}
		const { mount, enemy, slot, fleet } = presentation.pick({ x: event.clientX - rect.left, y: event.clientY - rect.top }, state);
		const x = event.clientX - rect.left; const y = event.clientY - rect.top;
		const pickedPlatform = state.convoy?.platforms.find(function (p) { return fleet === `platform:${p.id}` || mount >= 0 && state.mounts[mount]?.platform === p.id; });
		const destination = slot ?? pickedPlatform?.slot;
		if (destination && shipyard.preview(destination)) return;
		if (slot) { closeInspector(); inspectedContact = undefined; contextActions.show({ kind: 'slot', slot }, x, y); }
		else if (mount >= 0) { closeInspector(); inspectedContact = undefined; contextActions.show({ kind: 'mount', index: mount }, x, y); }
		else if (enemy) {
			if (setPriority(state, enemy.id)) { closeInspector(); inspectedContact = enemy.id; contextActions.show({ kind: 'enemy', id: enemy.id }, x, y); notify(state, `Priority target: ${contactIntel(state, enemy) === 'classified' ? enemyName(enemy.kind) : 'unclassified contact'}. Eligible weapons in range and coverage will focus fire.`); }
			else { contextActions.close(); notify(state, 'Contact outside sensor range. Nearby defense remains automatic.'); }
		}
		else if (fleet) {
			closeInspector();
			const platform = state.convoy?.platforms.find(function (p) { return fleet === `platform:${p.id}`; });
			if (platform) contextActions.show({ kind: 'slot', slot: platform.slot }, x, y);
			else contextActions.show({ kind: 'fleet', id: fleet }, x, y);
		}
		else contextActions.close();
		focusCanvas();
	};
	canvas.addEventListener('pointerup', function (event) { releasePointer(event, false); }, options);
	canvas.addEventListener('pointercancel', function (event) { releasePointer(event, true); pointers.clear(); multiTouch = false; presentation.cancelInteraction(); }, options);
	window.addEventListener('pointerup', function (event) { pointers.delete(event.pointerId); if (pointers.size === 0) multiTouch = false; }, options);
	const cancelNewVoyage = function () {
		if (!briefing || element('replace-warning').hidden) return false;
		element('replace-warning').hidden = true;
		button(resumeState ? 'continue-voyage' : 'prepare').focus();
		return true;
	};
	const collapseDetail = function () {
		const detail = document.activeElement?.closest('details[open]');
		if (!(detail instanceof HTMLDetailsElement)) return false;
		detail.open = false;
		detail.querySelector('summary')?.focus();
		return true;
	};
	const leaveChart = function () {
		if (!ui.chart.querySelector('.plotted')) { setPause(true); return; }
		chartOpen = false; ui.chart.hidden = true;
		focusCanvas(); openInspector('mounts');
	};
	window.addEventListener('keydown', function (event) {
		// A held Enter must not also confirm replacement of a saved voyage.
		if (event.repeat && event.key === 'Enter' && event.target instanceof HTMLButtonElement) event.preventDefault();
		if (event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
		if (event.code === 'Escape' && (collapseDetail() || cancelNewVoyage() || (available() && shipyard.cancelMove()))) { event.preventDefault(); return; }
		if (event.code === 'Tab') {
			const modal = modalRoot();
			if (modal) {
				const controls = [...modal.querySelectorAll<HTMLElement>('button:enabled, a[href], summary, select:enabled, input:enabled')].filter(visibleControl);
				const first = controls.at(0); const last = controls.at(-1);
				if (!modal.contains(document.activeElement) && first) { event.preventDefault(); first.focus(); }
				else if (event.shiftKey && document.activeElement === first && last) { event.preventDefault(); last.focus(); }
				else if (!event.shiftKey && document.activeElement === last && first) { event.preventDefault(); first.focus(); }
			}
			return;
		}
		// A/D must never change a sector priority while issuing a strike.
		// Keep arrows and native activation in lists and sliders.
		if (event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement) {
			const shortcut = available() && (event.code.startsWith('Key') || event.code.startsWith('Digit')) && !(event.target instanceof HTMLInputElement && event.target.type !== 'range');
			if (event.code !== 'Escape' && !shortcut) return;
		}
		// Preserve native keyboard activation when navigating DOM controls.
		if (event.code === 'Space' && (event.target instanceof HTMLButtonElement || event.target instanceof HTMLElement && event.target.tagName === 'SUMMARY')) return;
		if (chartOpen && !paused) {
			if (event.code === 'Escape') { event.preventDefault(); leaveChart(); }
			return;
		}
		if (event.code === 'Escape' && radarOpen && !paused) { event.preventDefault(); setRadar(false); return; }
		if (event.code === 'KeyT' && available()) { event.preventDefault(); setRadar(!radarOpen); return; }
		if (event.code === 'Escape' && placement) { event.preventDefault(); cancelPlacement(); return; }
		if (event.code === 'Escape' && contextActions.isOpen() && !paused) { event.preventDefault(); contextActions.close(); focusCanvas(); return; }
		if (event.code === 'Escape' && inspector && !paused) { event.preventDefault(); closeInspector(); return; }
		if (event.code === 'Escape' && cruising) { event.preventDefault(); stopCruise(); return; }
		if (event.code === 'Escape' || event.code === 'Space') { event.preventDefault(); setPause(!paused); return; }
		if (!available()) return;
		if (radarOpen && event.code !== 'KeyS' && event.code !== 'KeyQ' && event.code !== 'KeyE') return;
		if ((event.code === 'KeyA' || event.code === 'KeyD') && canDispatch()) {
			event.preventDefault(); dispatch(event.code === 'KeyA' ? 0 : 1); return;
		}
		if (event.code === 'KeyM' && state.voyage && state.status === 'fitting') { event.preventDefault(); openChart(); return; }
		if (event.code === 'KeyN') { event.preventDefault(); cycleTarget.click(); return; }
		if (event.code === 'KeyP' && nextLock()) { event.preventDefault(); button('focus-lock').click(); return; }
		if (event.code === 'KeyX' && state.voyage && state.status === 'running') { event.preventDefault(); order(function () { return overdrive(state); }); return; }
		if (event.code === 'KeyV' && cruiseAvailable()) { event.preventDefault(); toggleCruise(); return; }
		if (event.code === 'KeyF') { event.preventDefault(); if (inspector === 'mounts') closeInspector(); else { openInspector('mounts'); focusInspector(); } return; }
		if (event.code === 'KeyL') { event.preventDefault(); if (state.status === 'fitting') ui.depart.click(); return; }
		if (event.code === 'KeyC') { event.preventDefault(); if (inspector === 'coverage') closeInspector(); else { openInspector('coverage'); focusInspector(); } return; }
		if (event.code === 'KeyI') { event.preventDefault(); if (placement) cancelPlacement(); else aimPlacement(worldPoint(state, { x: tactical(300), y: 0 })); return; }
		if (placement && event.target === canvas) {
			const adjustment = event.code === 'ArrowUp' ? { x: tactical(20), y: 0 } : event.code === 'ArrowDown' ? { x: -tactical(20), y: 0 } : event.code === 'ArrowLeft' ? { x: 0, y: -tactical(20) } : event.code === 'ArrowRight' ? { x: 0, y: tactical(20) } : undefined;
			if (adjustment) { event.preventDefault(); const offset = worldPoint(state, adjustment); placement = { x: placement.x + offset.x - state.ark.x, y: placement.y + offset.y - state.ark.y }; return; }
			if (event.code === 'Enter') { event.preventDefault(); confirmPlacement(); return; }
		}
		const index = ['Digit1','Digit2','Digit3','Digit4','Digit5','Digit6','Digit7','Digit8'].indexOf(event.code);
		if (index >= 0) { selectMount(index); showMountActions = state.status === 'fitting'; inspectedContact = undefined; openInspector('mounts'); cancelPlacement(); event.preventDefault(); }
		if (event.code === 'KeyQ') { event.preventDefault(); order(function () { return pulse(state); }); }
		if (event.code === 'KeyE') { event.preventDefault(); order(function () { return repair(state); }); }
		if (event.code === 'KeyS') { event.preventDefault(); order(function () { return repairSensors(state); }); }
		if (event.code === 'KeyR') { event.preventDefault(); setRadar(true); }
	}, options);
	window.addEventListener('blur', function () { pointers.clear(); multiTouch = false; presentation.cancelInteraction(); state.focused = false; audio.setActive(false); setPause(true); }, options);
	document.addEventListener('visibilitychange', function () { if (document.hidden) { pointers.clear(); multiTouch = false; presentation.cancelInteraction(); state.focused = false; audio.setActive(false); setPause(true); } }, options);
	window.addEventListener('focus', function () { state.focused = true; }, options);
	document.addEventListener('visibilitychange', function () { if (!document.hidden) state.focused = true; }, options);
	const promptSurface = function () {
		if (paused) return 'paused';
		if (briefing) return 'home';
		if (chartOpen) return state.voyage?.path[state.wave] === undefined ? 'chart' : 'plotted';
		if (radarOpen) return 'radar';
		if (!ui.result.hidden) return 'result';
		if (contextActions.isOpen()) return 'context';
		return state.status === 'fitting' ? 'fit' : 'battle';
	};
	const hud = function () {
		container.dataset['fitting'] = String(state.status === 'fitting');
		container.dataset['screen'] = briefing ? 'briefing' : paused ? 'paused' : state.status;
		ui.cruise.hidden = !cruiseAvailable();
		if (ui.cruise.hidden && document.activeElement === ui.cruise && available()) focusCanvas();
		const batteryAhead = state.blockade?.batteries.some(function (gun) { return !gun.outcome; });
		const cruiseLabel = batteryAhead ? 'Cruise to next battery' : 'Cruise to exit';
		label(ui.cruise, cruising ? 'Stop cruise' : cruiseLabel);
		ui.cruise.title = cruising ? 'Return to normal travel (V)' : cruiseLabel + ' (V)';
		ui.combatHint.hidden = !available() || state.status !== 'running' || canCruise(state);
		const voyage = state.voyage;
		const belt = beltStatus(state);
		const lock = nextLock();
		cycleTarget.hidden = state.status !== 'running' || canCruise(state);
		cycleTarget.disabled = !state.enemies.some(function (enemy) { return enemy.hp > 0 && canAcquire(state, enemy); });
		const bumperOrders = canDispatch() && !inspector;
		const shortcuts = strikePanel(state, container.dataset['input'] === 'pad', bumperOrders);
		prompts(promptSurface(), container.dataset['input'] === 'pad', !!inspector, !!voyage, !!lock, !ui.cruise.hidden, !cycleTarget.disabled, shortcuts);
		label(cycleTarget, state.priority === undefined ? 'Focus target' : 'Next target');
		const focusLock = button('focus-lock');
		focusLock.hidden = !lock || state.status !== 'running';
		const crossing = lock ? (lock.x - state.ark.x) / (state.ark.speed || passageSpeed) : Infinity;
		if (lock) {
			const focused = state.priority === lock.id;
			focusLock.setAttribute('aria-pressed', String(focused));
			label(focusLock, (focused ? 'Focusing' : 'Focus') + ' lock · ' + Math.ceil(100 * lock.hp / lock.maxHp) + '% · ' + crossing.toFixed(1) + 's');
		}
		const lockHint = crossing < 4.9 && state.pulseCooldown <= 0 ? 'Gate lock · Aegis now' : '';
		focusLock.disabled = !!lock && contactIntel(state, lock) === 'unseen';
		const lockAdvice = focusLock.disabled ? 'Repair sensors to focus this lock.' : lock ? 'Break the lock before crossing or pulse Aegis.' : '';
		const reserve = state.arrivals[0];
		const warning = voyage && reserve && reserve.at - state.time <= 7 ? 'Reserves in ' + Math.ceil(reserve.at - state.time) + 's · ' + (reserve.y < 0 ? 'port' : 'starboard') : '';
		if (state.blockade && !belt && !lock && !warning && !defenseHint(state)) ui.combatHint.hidden = true;
		label(ui.combatHint, ui.combatHint.hidden ? '' : lockHint || belt || warning || lockAdvice || defenseHint(state) || (state.arrivals.length && !state.enemies.length ? 'Reserve wave inbound. Save Aegis for their attack.' : 'Guns fire automatically. Select a hostile to focus fire.'));
		ui.combatHint.classList.toggle('alert', !!(belt || lockHint || warning));
		button('show-chart').hidden = !voyage || state.status !== 'fitting';
		element('drive-strip').hidden = !voyage || state.status !== 'running';
		if (voyage) {
			const remaining = voyage.overdriveUntil - state.time;
			const active = remaining > 0;
			const drive = button('overdrive');
			drive.disabled = !available() || !!voyage.overdriveUntil || state.systems.shield.charge < 100;
			label(drive, active ? 'Overdrive · ' + Math.ceil(remaining) + 's' : voyage.overdriveUntil ? 'Overdrive spent' : 'Overdrive · 100 shield');
			drive.classList.toggle('engaged', active);
			drive.title = 'X · Fire 80% faster for 8 seconds, once per passage';
			label(button('pace'), speed + '×');
		}
		desk.update();
		demoUI.update(inspector === 'mounts' && desk.showsScout());
		const height = Math.ceil(cluster.getBoundingClientRect().height) + 'px';
		if (container.style.getPropertyValue('--command-height') !== height) container.style.setProperty('--command-height', height);
		contextActions.update();
		drawerCoverage.update(); fleetPanel(); escortPanel(); engineeringPanel(); interdictionPanel(); canvas.classList.toggle('placing-field', !!placement);
		const modal = modalRoot();
		for (const child of container.children) if (child instanceof HTMLElement) child.inert = !!modal && child !== modal;
		const active = available();
		const allocation = state.systems.allocation; const preset = presetFor(allocation);
		label(element('reactor-current'), `Power · ${preset ?? 'Custom'}`);
		label(element('reactor-split'), `${allocation.engines}E / ${allocation.weapons}W / ${allocation.shields}S`);
		label(element('contact-info'), `${contactDescription(state, inspectedContact ?? state.priority)} ${priorityCoverage(state, selected)}`.trim());
		button('open-systems').disabled = !active; button('open-reactor').disabled = !active;
		const field = state.systems.interdiction.field;
		const fieldReason = interdictionReason(state);
		button('field-entry').disabled = !active;
		label(element('field-state'), placement ? 'Aiming · 90' : field ? `Active ${Math.ceil(field.remaining)}s` : state.systems.interdiction.cooldown > 0 ? `${Math.ceil(state.systems.interdiction.cooldown)}s` : state.status === 'fitting' ? 'Depart first' : '90 salvage');
		button('field-entry').title = fieldReason || 'Preview field (I), then aim and confirm';
		for (const control of container.querySelectorAll<HTMLButtonElement>('[data-inspector]')) {
			const view = control.dataset['inspector'];
			if (view === 'field') control.hidden = inspector !== 'field';
			if (view === 'contact') control.hidden = inspectedContact === undefined && state.priority === undefined && inspector !== 'contact';
		}
		const systems = state.systems; const energyShield = systems.shield;
		const sensors = systems.sensors; const ranges = sensorRanges(state);
		const sensorMeter = element('sensor-meter');
		if (sensorMeter instanceof HTMLMeterElement) { sensorMeter.max = SENSOR_CONFIG.maxIntegrity; sensorMeter.value = sensors.integrity; }
		label(element('sensor-integrity'), `${Math.ceil(sensors.integrity)} / ${SENSOR_CONFIG.maxIntegrity}`);
		label(element('sensor-status'), sensors.integrity <= 0 ? 'OFFLINE · nearby defense available' : sensors.integrity < SENSOR_CONFIG.healthyThreshold ? 'IMPAIRED · late and uncertain warnings' : 'HEALTHY · advance warning and acquisition');
		label(element('sensor-range'), `Detect ${ranges.detection}m · classify ${ranges.classification}m`);
		label(element('ring-info'), `Bearing ring · ${sensors.integrity <= 0 ? 'local only' : sensors.integrity < SENSOR_CONFIG.healthyThreshold ? 'impaired' : 'detection'} ${ranges.detection}m`);
		const usedCrews = Object.values(state.repairs).reduce(function (sum, crews) { return sum + crews; }, 0);
		const sensorCrews = state.repairs['sensors'] ?? 0;
		const why = !active ? 'Commands held' : sensorCrews > 0 ? `${sensorCrews} crews working · S releases crews` : sensors.integrity >= SENSOR_CONFIG.maxIntegrity ? 'Array at full integrity' : 'S assigns one free crew · split crews in Reactor';
		button('repair-sensors').disabled = !active || (sensorCrews === 0 && (sensors.integrity >= SENSOR_CONFIG.maxIntegrity || usedCrews >= REPAIR_CREWS));
		label(element('sensor-repair-info'), why);

		const chargeMeter = element('shield-meter');
		if (chargeMeter instanceof HTMLMeterElement) { chargeMeter.max = energyShield.capacity; chargeMeter.value = energyShield.charge; }
		label(element('shield-charge'), `${Math.ceil(energyShield.charge)} / ${energyShield.capacity}`);
		const held = briefing || paused || !state.focused || state.status !== 'running';
		const recharge = effectiveOutputs(systems).shieldRecharge;
		label(element('shield-status'), `${energyShield.charge === 0 ? 'DEPLETED · ' : ''}${held ? 'Recharge held' : energyShield.charge >= energyShield.capacity ? 'Fully charged' : energyShield.rechargeDelay > 0 ? `Recharge in ${Math.ceil(energyShield.rechargeDelay)}s` : recharge > 0 ? `Recharging · +${recharge} / s` : 'Recharge stopped · generator offline or no power'}`);
		label(element('purchase-reason'), !active ? 'Commands held' : craftCount(state) >= 9 ? 'Bay full: nine craft slots' : escortFundsReason(state, ESCORTS.interceptor.cost) || 'Buy wing 85 · docked in bay / Guardian 105');
		const mount = state.mounts[selected]; if (!mount) return;
		moveSelected.hidden = state.status !== 'fitting' || mount.platform === undefined;
		if (mount.platform !== undefined) label(moveSelected, `Move / swap P${mount.platform + 1}`);
		label(ui.hull, `${Math.ceil(state.hull)} / ${MAX_HULL}`); meter.value = state.hull;
		const journey = journeyFor(state);
		label(ui.salvage, String(Math.floor(state.salvage))); ui.route.style.width = `${journey.progress * 100}%`;
		label(ui.distance, `${Math.floor(journey.progress * 100)}%`);
		label(ui.routeLabel, journey.remaining > 0 ? `${operationFor(state).destination.toUpperCase()} · ${(journey.remaining / 1000).toFixed(2)} KM` : `${operationFor(state).destination.toUpperCase()} · ARRIVED`);
		label(element('travel-eta'), journey.eta === Infinity ? 'TRAVEL STALLED' : `Travel ETA ${clockTime(Math.ceil(journey.eta))} · route only`);
		label(button('prepare'), voyageMode ? !element('replace-warning').hidden ? 'Confirm new voyage  →' : resumeState ? 'New voyage' : 'Begin voyage  →' : `Prepare ${OPERATIONS[selectedOperation].name} →`);
		label(ui.wave, `PASSAGE ${Math.min(passagesFor(state).length, state.wave + (state.status === 'fitting' ? 1 : 0))} / ${passagesFor(state).length} · ${state.status === 'fitting' ? 'BUILD' : 'UNDERWAY'}`);
		const travelStatus = state.status === 'running'
			? `${Math.max(0, Math.ceil(PASSAGE_SECONDS - (state.convoy?.elapsed ?? 0)))}s to exit · ${canCruise(state) ? batteryAhead ? 'Battery ahead' : 'Passage clear' : contactWarning(state)}` : '';
		label(element('passage-scout'), state.status === 'fitting' ? (passagesFor(state)[state.wave]?.scout ?? 'Destination reached') : travelStatus);
		const refitReports = state.status === 'fitting' ? state.convoy?.reports ?? [] : [];
		const lastReport = refitReports.at(-1);
		const refitOutcome = element('refit-outcome');
		refitOutcome.hidden = !lastReport;
		if (lastReport) {
			const withLosses = passageHadLosses(lastReport);
			refitOutcome.dataset['outcome'] = withLosses ? 'arrivalWithLosses' : 'intact';
			label(element('refit-title'), withLosses ? 'Passage cleared with losses' : 'Passage cleared intact');
			const disablements = describeCrossingLosses(refitReports);
			const recovery = lastReport.disabledPlatforms.length > 0
				? `Chassis recovered.${lastReport.weaponsLost > 0 ? ` Replace ${lastReport.weaponsLost} lost ${lastReport.weaponsLost === 1 ? 'gun' : 'guns'}.` : ''}`
				: '';
			label(element('refit-copy'), [recovery, disablements ? `Crossing losses · ${disablements}.` : 'All convoy ships remain operational.'].filter(Boolean).join(' '));
		}
		renderPassageReports(element('passage-report'), lastReport ? [lastReport] : []);
		shipyard.update(); syncMountButtons();
		element('fit-save-warning').hidden = !state.voyage || state.status !== 'fitting' || saveStatus === 'saved';
		const losses = element('battle-losses');
		const disabled = state.convoy?.platforms.filter(function (ship) { return ship.hp <= 0; }) ?? [];
		const escortsLost = state.escortLosses - (state.convoy?.departure?.escortLosses ?? state.escortLosses);
		losses.hidden = state.status !== 'running' || !(disabled.length || escortsLost);
		if (!losses.hidden) label(losses, [
			disabled.length ? disabled.map(function (ship) { return 'P' + (ship.id + 1); }).join(', ') + ' disabled' : '',
			escortsLost ? escortsLost + (escortsLost === 1 ? ' escort lost' : ' escorts lost') : '',
		].filter(Boolean).join(' · '));
		label(ui.waveInfo, state.status === 'fitting' ? `Scout: ${passagesFor(state)[state.wave]?.name ?? 'Arrival'}` : travelStatus);
		for (const [i, control] of mountButtons.entries()) {
			const m = state.mounts[i]; if (!m) continue;
			const name = m.weapon ? WEAPONS[m.weapon].name : 'Empty';
			const status = m.integrity <= 0 ? 'OFF' : m.integrity < 50 ? 'DMG' : m.level > 1 ? '+'.repeat(m.level - 1) : '';
			label(control, `${i + 1} ${status}\n${name}`);
			control.classList.toggle('selected', selected === i); control.classList.toggle('fitted', !!m.weapon); control.setAttribute('aria-pressed', String(selected === i)); control.disabled = !active;
			control.setAttribute('aria-label', `Mount ${i + 1}, ${m.weapon ? `${WEAPONS[m.weapon].name} level ${m.level}, integrity ${Math.ceil(m.integrity)} percent, ${m.integrity <= 0 ? 'offline' : m.integrity < 50 ? 'impaired' : 'functional'}` : 'empty'}`);
		}
		const position = ['AFT', 'MID AFT', 'MID BOW', 'BOW'][selected % 4] ?? '';
		const coverage = element('mount-coverage');
		const scout = state.status === 'fitting' && passagesFor(state)[state.wave];
		coverage.hidden = !scout || !mount.weapon;
		if (scout && mount.weapon) label(coverage, `${state.coverageDegrees}° arc · ${openingCoverage(state, scout, [mount])}`);
		label(ui.mountTitle, mount.platform === undefined ? `ARK MOUNT ${selected + 1} / ${selected < 4 ? 'PORT' : 'STARBOARD'} ${position}` : `PLATFORM ${mount.platform + 1} / MOUNT ${selected + 1}`);
		label(ui.mountInfo, mount.weapon ? `${WEAPONS[mount.weapon].name} · Level ${mount.level} / 3 · ${Math.round(WEAPONS[mount.weapon].range * (1 + (mount.level - 1) * 0.12))}m range · ${Math.round(WEAPONS[mount.weapon].rotationSpeed * 180 / Math.PI)}°/s turn` : 'Empty hardpoint');
		label(ui.mountInfo, `${ui.mountInfo.textContent} · ${Math.ceil(mount.integrity)}% ${mount.integrity <= 0 ? 'OFFLINE' : mount.integrity < 50 ? 'IMPAIRED' : 'FUNCTIONAL'} · ${conditionMultiplier(mount.integrity) * 100}% condition cadence${mount.weapon ? ` · ${(effectiveOutputs(systems).weaponRate * conditionMultiplier(mount.integrity) * voyageFireRate(state, mount) * (1 + (mount.level - 1) * 0.12) / WEAPONS[mount.weapon].reload).toFixed(2)} shots/s` : ''}`);
		label(ui.mountInfo, ui.mountInfo.textContent + (state.coverageDegrees < 360 ? ` · ${state.coverageDegrees}° outward coverage` : ' · full firing arc'));
		label(element('mount-specs'), `${ui.mountInfo.textContent} ${priorityCoverage(state, selected)}`.trim());
		label(ui.mountInfo, mount.weapon ? `${WEAPONS[mount.weapon].name} · Level ${mount.level} · ${Math.round(WEAPONS[mount.weapon].range * (1 + (mount.level - 1) * 0.12))}m range${mount.integrity < 100 ? ` · ${Math.ceil(mount.integrity)}% integrity` : ''}` : state.status === 'fitting' ? 'Empty hardpoint · Choose a weapon below' : 'Empty hardpoint · Refit between passages');
		ui.build.hidden = !!mount.weapon; ui.upgradeOptions.hidden = !mount.weapon;
		label(ui.upgrade, mount.level >= 3 ? 'FULLY UPGRADED' : `UPGRADE TO LV ${mount.level + 1} · ${upgradeCost(mount)}`);
		ui.upgrade.disabled = !active || state.status !== 'fitting' || mount.level >= 3 || state.salvage < upgradeCost(mount);
		ui.upgrade.title = '+55% base damage, +12% range and firing speed per level';
		label(ui.sell, `Salvage weapon · +${invested(mount)}`); ui.sell.disabled = !active || state.status !== 'fitting';
		for (const control of buildButtons) { const kind = control.dataset['build']; if (kind === 'flak' || kind === 'rail' || kind === 'missile' || kind === 'beam') { control.disabled = !active || state.status !== 'fitting' || state.salvage < WEAPONS[kind].cost; control.title = WEAPONS[kind].description; const detail = control.querySelector('small'); if (detail) label(detail, !active ? 'Commands held' : state.salvage < WEAPONS[kind].cost ? `Needs ${WEAPONS[kind].cost} salvage` : WEAPONS[kind].description); } }
		if (showMountActions) {
			showMountActions = false;
			const actions = mount.weapon ? ui.upgradeOptions : ui.build;
			const first = actions.querySelector<HTMLButtonElement>('button:enabled');
			const navigating = container.dataset['input'] === 'pad' || container.dataset['input'] === 'keyboard';
			if (navigating && (!first || first === ui.sell)) mountButtons[selected]?.focus();
			else {
				if (navigating) first?.focus({ preventScroll: true });
				actions.scrollIntoView({ block: 'nearest' });
			}
		}
		for (const control of deployButtons) {
			const kind = control.dataset['deploy']; if (kind !== 'interceptor' && kind !== 'guardian') continue;
			const reason = !active ? 'Commands held' : craftCount(state) + ESCORTS[kind].count > 9 ? `Needs ${ESCORTS[kind].count} free ${ESCORTS[kind].count === 1 ? 'slot' : 'slots'}` : escortFundsReason(state, ESCORTS[kind].cost);
			control.disabled = !!reason;
			const detail = control.querySelector('small'); if (detail) label(detail, reason || (kind === 'interceptor' ? '3 fighters · start docked' : '1 gunship · draws enemy fire'));
		}
		label(ui.escorts, `${craftCount(state)} / 9 CRAFT`);
		const canvasHelp = `Tactical view. Click a friendly hull for orders or use Fleet to follow any ship. Click a numbered mount for fitting actions. Click an enemy for turret priority. Use tactical radar to allocate escort coverage. Left-drag, right-drag or touch-drag to orbit; wheel or pinch to zoom. Use the command panel for keyboard-accessible orders.`;
		if (canvas.getAttribute('aria-label') !== canvasHelp) canvas.setAttribute('aria-label', canvasHelp);
		const armed = state.mounts.some(function (m) { return m.weapon; });
		label(ui.depart, armed ? 'Launch passage →' : 'Fit a gun to launch');
		ui.depart.setAttribute('aria-label', armed ? 'Launch scouted passage' : 'Fit a gun to launch');
		label(button('restart-pause'), voyage ? 'Restart voyage' : 'Restart operation');
		label(button('return-menu'), voyage && saveStatus === 'saved' ? 'Save & exit' : 'Main menu');
		label(button('restart'), voyage ? 'Retry this chart →' : 'Build another convoy →');
		label(button('choose-operation'), 'Main menu');
		ui.depart.hidden = state.status !== 'fitting'; ui.depart.disabled = !active || !armed;
		ui.depart.title = ui.depart.disabled ? 'Fit a turret before launch.' : 'Launch this scouted passage';
		ui.pulse.classList.toggle('engaged', state.aegisRemaining > 0);
		ui.pulse.disabled = !active || state.status !== 'running' || state.pulseCooldown > 0;
		label(ui.pulseState, state.aegisRemaining > 0 ? 'Active · ' + Math.ceil(state.aegisRemaining) + 's' : state.status === 'fitting' ? 'Depart first' : state.pulseCooldown > 0 ? `${Math.ceil(state.pulseCooldown)}s` : 'Ready');
		label(ui.pulseInfo, !active ? 'Commands held' : state.status !== 'running' ? 'Depart first' : state.aegisRemaining > 0 ? `Aegis · ${Math.ceil(state.aegisRemaining)}s hull protection` : state.pulseCooldown > 0 ? `Cooldown · ${Math.ceil(state.pulseCooldown)}s` : 'Clear rounds · 5s hull protection');
		const hullCrews = state.repairs['hull'] ?? 0;
		const plating = state.blockade?.hullPlating;
		ui.repair.disabled = !active || plating === 0 || (hullCrews === 0 && (state.hull >= MAX_HULL || usedCrews >= REPAIR_CREWS));
		label(ui.repairInfo, !active ? 'Commands held' : plating === 0 ? 'No hull plating left until refit' : hullCrews > 0 ? `${hullCrews} hull crews · E releases crews` : state.hull >= MAX_HULL ? 'Hull at full integrity' : 'Assign one free crew · split crews in Reactor');
		label(element('repair-state'), plating === 0 ? 'No plating' : hullCrews > 0 && plating !== undefined ? `${hullCrews} · ${Math.ceil(plating)} plate` : hullCrews > 0 ? `${hullCrews} ${hullCrews === 1 ? 'crew' : 'crews'}` : `${REPAIR_CREWS - usedCrews} crews free`);
		ui.pulse.title = `Aegis (Q): ${ui.pulseInfo.textContent}`; ui.repair.title = `Repair (E): ${ui.repairInfo.textContent}`;
		ui.coverage.disabled = !active; label(element('escort-help'), 'Fighters start docked. Scramble all to launch using radar coverage; Recall all to return and hold aboard. Replace losses while docked or rearming.');
		ui.clear.hidden = state.priority === undefined; ui.clear.disabled = !active;
		label(element('coverage-setting'), 'Convoy passage · 120° outward coverage');
		label(ui.hint, state.status === 'fitting' ? 'BUILD · Click a ring to build · Click a mount to fit · Select a ship to move / swap' : placement ? 'FIELD PREVIEW · Tap/click to aim · Enter / Place field to confirm · Esc cancels' : state.priority !== undefined ? 'PRIORITY LOCK · Eligible weapons focus the marked hostile within range and coverage' : '');
		label(ui.message, state.messageTime > 0 ? state.message : ''); label(ui.speed, `${speed}×`); ui.speed.disabled = briefing || !contextAvailable || !state.focused || state.status === 'won' || state.status === 'lost';
		label(ui.pause, paused ? 'Resume' : 'Menu'); ui.pause.disabled = briefing || state.status === 'won' || state.status === 'lost';
	};
	const showResult = function () {
		const outcome = operationOutcome(state);
		if (!outcome) return;
		contextActions.close(); setRadar(false);
		ui.result.hidden = false; ui.result.inert = false; placement = undefined; pointers.clear(); multiTouch = false; presentation.cancelInteraction();
		ui.result.dataset['outcome'] = outcome;
		label(element('result-title'), outcome === 'intact' ? 'ARRIVAL INTACT' : outcome === 'arrivalWithLosses' ? 'ARRIVAL WITH LOSSES' : 'ARK DESTROYED');
		renderPassageReports(element('convoy-results'), state.convoy?.reports ?? []);
		const recorded = state.voyage ? archiveVoyage(state) : recordOperation(selectedOperation, outcome, state.hull);
		const retained = state.voyage && (saveStatus !== 'saved' || !slot.clear());
		const warning = element('record-warning');
		warning.hidden = !!recorded && !retained;
		label(warning, [recorded ? '' : 'Result could not be saved.', retained ? 'An earlier checkpoint may still be on this device.' : ''].filter(Boolean).join(' '));
		renderLogbook(state);
		button('new-chart').hidden = !state.voyage;
		const history = element('report-history');
		if (history instanceof HTMLDetailsElement) history.open = false;
		const summary = systemsSummary(state);
		label(element('result-copy'), `${operationFor(state).name} · ${systemsResultMessage(state)}`);
		label(element('result-stats'), [
			`${summary.elapsed.toFixed(1)}s elapsed · ${Math.round(summary.distance)} / ${summary.routeLength}m · travel ETA ${summary.eta === null ? 'stalled' : clockTime(Math.ceil(summary.eta))}`,
			`Hull ${Math.ceil(summary.hull)} / ${MAX_HULL} · shield ${Math.ceil(summary.shield)} / ${state.systems.shield.capacity}`,
			`${Math.round(summary.shieldAbsorbed)} shield damage absorbed · ${summary.powerChanges} power changes`,
			`${summary.contacts} / ${summary.totalContacts} defensive lines encountered · ${summary.kills} hostiles destroyed`,
			`Sensors: ${summary.sensorImpairments} impairments · ${summary.sensorRepairs} repairs`,
			`Fields: ${summary.fieldPlacements} placed · ${summary.redirected} approaches redirected`,
			`${summary.escortLosses} escorts lost · ${Math.floor(summary.salvage)} salvage remaining`,
		].join('\n'));
		ui.result.scrollTop = 0;
		button('restart').focus({ preventScroll: true });
	};
	const focusInspector = function () {
		const controls = container.querySelectorAll<HTMLElement>('#quick-yard [aria-pressed=true], .inspector-content button:enabled, .inspector-content select:enabled');
		const first = [...controls].find(function (node) { return node.getClientRects().length > 0; });
		(first ?? button('close-inspector')).focus();
	};
	const controller = createControllerUI(container, {
		battleOrder: function (command) {
			if (!available()) return;
			if (command === 'aegis' && state.status === 'fitting' && !radarOpen && !contextActions.isOpen()) { ui.depart.click(); return; }
			if (state.status !== 'running') return;
			if (command === 'aegis') ui.pulse.click();
			else if (command === 'lock' && nextLock()) button('focus-lock').click();
			else if (command === 'overdrive' && state.voyage) button('overdrive').click();
		},
		toggleDrawer: function () { if (!available() || radarOpen) return; if (inspector) closeInspector(); else { openInspector(lastInspector); focusInspector(); } },
		back: function () {
			if (collapseDetail() || cancelNewVoyage() || (available() && shipyard.cancelMove())) return;
			if (paused) setPause(false);
			else if (chartOpen) leaveChart();
			else if (radarOpen) setRadar(false);
			else if (placement) cancelPlacement();
			else if (contextActions.isOpen()) { contextActions.close(); focusCanvas(); }
			else if (inspector) closeInspector();
			else stopCruise();
		},
		nextTab: function (direction) {
			if (paused) return;
			if (briefing) {
				setMode(!voyageMode);
				button(voyageMode && resumeState ? 'continue-voyage' : 'prepare').focus();
				return;
			}
			if (!available() || radarOpen) return;
			if (canDispatch() && !inspector) { dispatch(direction < 0 ? 0 : 1); return; }
			const tabs = [...container.querySelectorAll<HTMLButtonElement>('.edge-tabs button:not([hidden])')];
			const fitting = [...container.querySelectorAll<HTMLButtonElement>('.fit-tabs button:not([hidden])')];
			const sections = state.status === 'fitting' ? [...fitting, ...tabs.filter(function (tab) { return tab.dataset['inspector'] !== 'mounts'; })] : tabs;
			const index = sections.findIndex(function (node) {
				return node.getAttribute('aria-pressed') === 'true' && (node.dataset['inspector'] !== undefined || inspector === 'mounts');
			});
			const start = index < 0 && direction < 0 ? 0 : index;
			const target = sections[(start + direction + sections.length) % sections.length];
			if (!target) return;
			const view = inspectorName(target.dataset['inspector']);
			openInspector(view ?? 'mounts');
			if (!view) { target.click(); target.focus(); return; }
			focusInspector();
		},
		pause: function () { setPause(!paused); },
		disconnected: function () { if (!paused && state.status === 'running') setPause(true); },
		cameraEnabled: function () { return available() && !radarOpen && !inspector && !contextActions.isOpen(); },
		camera: function (horizontal, vertical, zoom, delta) { presentation.orbitCamera(horizontal, vertical, zoom, delta); },
	}, abort.signal);
	const passageEnded = function () {
		if (state.status === 'won' || state.status === 'lost') { showResult(); return; }
		if (state.status !== 'fitting') return;
		if (state.voyage) { openChart(); return; }
		setRadar(false); cancelPlacement(); inspectedContact = undefined;
		openInspector('mounts'); desk.show('Supplies');
	};
	// Keep the voyage as one ordered simulation. ECSpresso owns fixed ticks
	// and runs input, passage transitions and presentation once per frame.
	const world = ECSpresso.create()
		.withFixedTimestep(STEP_SECONDS)
		.withResource('passage', { active: false, ended: false })
		.build();
	world.addSystem('bridge input').inPhase('preUpdate').withResources(['passage']).setProcess(function ({ resources: { passage } }) {
		controller.poll();
		if (!cruiseAvailable()) stopCruise();
		passage.active = available() && state.status === 'running' && !document.hidden;
	});
	world.addSystem('convoy').inPhase('fixedUpdate').withResources(['passage']).setProcess(function ({ dt, resources: { passage } }) {
		if (!passage.active || cruising) return;
		for (let i = 0; i < speed && state.status === 'running'; i++) {
			step(state, dt);
			syncAudio();
		}
	});
	world.addSystem('passage end').withResources(['passage']).setProcess(function ({ dt, resources: { passage } }) {
		// Cruise has its own bounded frame budget and only runs in clear space.
		if (passage.active && cruising) {
			cruiseRemainder = advanceCruise(state, cruiseRemainder + dt * CRUISE_SPEED);
			if (!canCruise(state)) stopCruise();
		}
		passage.ended = passage.active && state.status !== 'running';
		if (passage.ended) passageEnded();
	});
	world.addSystem('bridge display').inPhase('render').withResources(['passage']).setProcess(function ({ resources: { passage } }) {
		if (contextAvailable) {
			const stacked = canvas.clientWidth <= 500 || (canvas.clientWidth <= 700 && canvas.clientHeight > 500);
			let offsetX = inspector && !stacked ? (canvas.clientWidth >= 650 ? 180 : 130) : 0;
			let offsetY = inspector && stacked ? canvas.clientHeight * 0.18 : 0;
			let scoutHeight: number | undefined;
			if (state.status === 'fitting' && !briefing && !chartOpen && !paused && !radarOpen) {
				const rect = canvas.getBoundingClientRect();
				const drawer = element('inspector').getBoundingClientRect();
				if (inspector && !stacked) offsetX = (rect.right - drawer.left) / 2;
				const top = sector.getBoundingClientRect().bottom;
				const bottom = inspector && stacked ? drawer.top : cluster.getBoundingClientRect().top;
				scoutHeight = bottom - top;
				offsetY = rect.top + rect.height * 0.52 - (top + bottom) / 2;
			} else if (state.status === 'running' && !inspector && stacked && state.blockade) {
				const top = sector.getBoundingClientRect().bottom;
				const bottom = cluster.getBoundingClientRect().top;
				scoutHeight = bottom - top;
				offsetY = canvas.clientHeight * 0.52 - (top + bottom) / 2;
			} else if (state.status === 'running' && !inspector && stacked && canvas.clientHeight <= 690) {
				offsetY = canvas.clientHeight * 0.1;
			} else if (state.status === 'running' && !inspector && canvas.clientHeight <= 500 && !stacked) {
				// Short landscape screens put timed orders along the left edge.
				const right = ui.pause.getBoundingClientRect().left;
				offsetX = (canvas.clientWidth - cluster.getBoundingClientRect().right - right) / 2;
				offsetY = -canvas.clientHeight * 0.09;
			}
			presentation.render(state, selected, reducedMotion.matches || preferences.reducedMotion, !radarOpen && !briefing && !paused && !chartOpen && (state.status === 'fitting' || state.status === 'running'), placement, offsetY, offsetX, shipyard.selected(), briefing, {
				height: scoutHeight,
				left: state.blockade && !stacked && canvas.clientHeight <= 500 ? cluster.getBoundingClientRect().right : 0,
				right: state.blockade && !stacked && inspector ? canvas.clientWidth - element('inspector').getBoundingClientRect().left : 0,
				formation: inspector === 'mounts' && desk.inFormation() ? shipyard.previewMounts() : undefined,
			});
		}
		syncAudio(); hud(); radar.update();
		if (restoreFocus) {
			if (restoreFocus.getClientRects().length) restoreFocus.focus({ preventScroll: true });
			restoreFocus = undefined;
		}
		if (passage.ended && !chartOpen && state.status === 'fitting') {
			container.querySelector<HTMLButtonElement>('.fit-tabs [aria-pressed=true]')?.focus();
		}
	});
	await world.initialize();
	const tick = function (now: number) {
		const elapsed = previous ? Math.min(0.1, (now - previous) / 1000) : 0;
		previous = now;
		world.update(elapsed);
		frame = requestAnimationFrame(tick);
	};
	frame = requestAnimationFrame(tick);
	return async function () {
		cancelAnimationFrame(frame);
		abort.abort();
		detachFullscreen();
		pointers.clear();
		presentation.dispose();
		await Promise.all([world.dispose(), audio.dispose()]);
	};
});
if (import.meta.hot) import.meta.hot.dispose(shutdown);
