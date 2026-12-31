export interface ControllerCommands {
	readonly toggleDrawer: () => void;
	readonly back: () => void;
	readonly battleOrder?: (command: 'aegis' | 'lock' | 'overdrive') => void;
	readonly nextTab: (direction: -1 | 1) => void;
	readonly pause: () => void;
	readonly disconnected?: () => void;
	readonly camera?: (horizontal: number, vertical: number, zoom: number, deltaSeconds: number) => void;
	readonly cameraEnabled?: () => boolean;
}

const finiteAxis = function (value: number | undefined): number { return value !== undefined && Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0; };

/** Analog controls must return to neutral after every connection or UI boundary. */
export const createCameraInput = function () {
	let armed = false;
	return {
		read: function (axes: readonly number[], leftTrigger: number, rightTrigger: number, enabled: boolean) {
			const x = finiteAxis(axes[2]); const y = finiteAxis(axes[3]);
			const left = Math.max(0, finiteAxis(leftTrigger)); const right = Math.max(0, finiteAxis(rightTrigger));
			const magnitude = Math.hypot(x, y);
			const neutral = magnitude <= 0.18 && left <= 0.12 && right <= 0.12;
			if (!enabled) armed = false;
			else if (neutral) armed = true;
			if (!enabled || !armed) return { horizontal: 0, vertical: 0, zoom: 0 };
			const strength = Math.max(0, Math.min(1, (magnitude - 0.18) / 0.82));
			const trigger = function (value: number) { return Math.max(0, (value - 0.12) / 0.88); };
			return { horizontal: strength > 0 ? x / magnitude * strength : 0, vertical: strength > 0 ? y / magnitude * strength : 0, zoom: trigger(right) - trigger(left) };
		},
	};
};

/** A newly connected/focused pad must release a held button before issuing it. */
export const createButtonEdges = function () {
	let previous: readonly boolean[] | undefined;
	return {
		reset: function () { previous = undefined; },
		read: function (pressed: readonly boolean[]): readonly number[] {
			const old = previous;
			previous = [...pressed];
			return old ? pressed.flatMap(function (down, index) { return down && !old[index] ? [index] : []; }) : [];
		},
	};
};

type Direction = 'up' | 'down' | 'left' | 'right';
type Bounds = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

/** Prefer the next control in the same row or column, even across gutters. */
export const neighborIndex = function (origin: Bounds, candidates: readonly Bounds[], direction: Direction) {
	const vertical = direction === 'up' || direction === 'down';
	const forward = direction === 'right' || direction === 'down';
	const start = vertical ? 'top' : 'left';
	const end = vertical ? 'bottom' : 'right';
	const near = vertical ? 'left' : 'top';
	const far = vertical ? 'right' : 'bottom';
	let best = Infinity;
	let index = -1;
	candidates.forEach(function (rect, i) {
		const gap = forward ? rect[start] - origin[end] : origin[start] - rect[end];
		// Adjacent buttons sometimes share a border.
		if (gap < -2) return;
		const offset = Math.max(0, rect[near] - origin[far], origin[near] - rect[far]);
		// At a row end, do not jump diagonally into a different set of choices.
		if (!vertical && offset > 0) return;
		const drift = Math.abs(rect[near] + rect[far] - origin[near] - origin[far]) / 2;
		const score = gap + offset * 3 + drift * 0.25;
		if (score < best) { best = score; index = i; }
	});
	return index;
};

const readDirection = function (buttons: readonly GamepadButton[], axes: readonly number[], threshold: number): Direction | undefined {
	if (buttons[12]?.pressed) return 'up';
	if (buttons[13]?.pressed) return 'down';
	if (buttons[14]?.pressed) return 'left';
	if (buttons[15]?.pressed) return 'right';
	const x = finiteAxis(axes[0]); const y = finiteAxis(axes[1]);
	if (Math.max(Math.abs(x), Math.abs(y)) < threshold) return;
	if (Math.abs(x) > Math.abs(y)) return x > 0 ? 'right' : 'left';
	return y > 0 ? 'down' : 'up';
};

/** Held directions repeat, while actions always require a new press. */
export const createNavigationInput = function () {
	let armed = false;
	let held: Direction | undefined;
	let repeatAt = 0;
	return function (buttons: readonly GamepadButton[], axes: readonly number[], now: number) {
		const direction = readDirection(buttons, axes, held ? 0.38 : 0.58);
		if (!direction) { armed = true; held = undefined; return; }
		if (!armed || (direction === held && now < repeatAt)) return;
		repeatAt = now + (direction === held ? 115 : 380);
		held = direction;
		return direction;
	};
};

export const visibleControl = function (node: HTMLElement) {
	// Chromium can report a layout box for a nested summary in a collapsed report.
	if (node.closest('[hidden], [inert], details:not([open]) > :not(summary)')) return false;
	return node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden';
};

const reveal = function (node: HTMLElement) {
	node.focus({ preventScroll: true });
	node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
};

const scrollPanels = '.overlay, #radar, #context-actions, .inspector-content';
const offscreen = function (node: HTMLElement) {
	const bounds = node.getBoundingClientRect();
	const panel = node.closest(scrollPanels + ', .edge-tabs')?.getBoundingClientRect();
	return panel && (bounds.bottom <= panel.top || bounds.top >= panel.bottom || bounds.right <= panel.left || bounds.left >= panel.right);
};

const createNavigation = function (root: HTMLElement, signal: AbortSignal) {
	const controls = function () {
		const panel = [...root.querySelectorAll<HTMLElement>('.overlay, #radar, #context-actions')].find(visibleControl) ?? root;
		return [...panel.querySelectorAll<HTMLElement>('button:enabled, select:enabled, input[type="range"]:enabled, summary, a[href]')].filter(visibleControl);
	};
	const initial = function (items: HTMLElement[]) {
		for (const selector of ['#continue-voyage', '#prepare', '.branch.plotted', '.branch', '.fit-tabs [aria-pressed=true]', '#mounts [aria-pressed=true]', '.inspector-content button', '#close-inspector', '[data-strike]', '#cruise', '#cycle-target', '#open-radar']) {
			const item = items.find(function (node) { return node.matches(selector); });
			if (item) return item;
		}
		return items[0];
	};
	// The HUD can replace or disable a focused purchase as soon as it completes.
	// Recover onto the selected mount instead of another spending action.
	let hadFocus = false;
	root.addEventListener('focusin', function () { hadFocus = true; }, { signal });
	const recover = function () {
		const mode = root.dataset['input'];
		if (mode !== 'pad' && mode !== 'keyboard') return;
		const active = document.activeElement;
		const enteringInspector = mode === 'pad' && active instanceof HTMLCanvasElement && root.dataset['inspectorOpen'] === 'true' && !active.classList.contains('placing-field');
		if (!enteringInspector && (active !== document.body || !hadFocus)) return;
		const items = controls();
		const mount = items.find(function (node) { return node.matches('#mounts [aria-pressed=true]'); });
		const target = enteringInspector ? initial(items) : mount ?? initial(items);
		hadFocus = false;
		if (target) reveal(target);
	};
	const step = function () {
		const items = controls();
		const index = items.findIndex(function (node) { return node === document.activeElement; });
		const next = items[(index + 1) % items.length];
		if (next) reveal(next);
	};
	const adjust = function (node: HTMLInputElement | HTMLSelectElement, direction: -1 | 1) {
		if (node instanceof HTMLInputElement) {
			const previous = node.value;
			if (node.step === 'any') {
				const min = node.min === '' ? 0 : Number(node.min); const max = node.max === '' ? 100 : Number(node.max);
				node.valueAsNumber += direction * (max - min) / 100;
			} else if (direction > 0) node.stepUp(); else node.stepDown();
			if (node.value !== previous) { node.dispatchEvent(new Event('input', { bubbles: true })); node.dispatchEvent(new Event('change', { bubbles: true })); }
			return;
		}
		const choices = [...node.options].filter(function (option) {
			return !option.disabled && !(option.parentElement instanceof HTMLOptGroupElement && option.parentElement.disabled);
		});
		const index = choices.findIndex(function (option) { return option.selected; });
		const next = choices[index + direction];
		if (!next) return;
		node.value = next.value;
		node.dispatchEvent(new Event('change', { bubbles: true }));
	};
	const move = function (direction: Direction) {
		const items = controls();
		const node = document.activeElement;
		if (!(node instanceof HTMLElement) || !items.includes(node)) {
			const first = initial(items);
			if (first) reveal(first);
			return;
		}
		if ((direction === 'left' || direction === 'right') && (node instanceof HTMLInputElement || node instanceof HTMLSelectElement)) {
			adjust(node, direction === 'left' ? -1 : 1);
			return;
		}
		// Scrolled-out rows can overlap the fixed toolbar in screen space.
		// Exhaust rows in the current list before leaving it vertically.
		const origin = node.getBoundingClientRect();
		const neighbor = function (list: HTMLElement[]) {
			return list[neighborIndex(origin, list.map(function (item) { return item.getBoundingClientRect(); }), direction)];
		};
		const list = node.closest('.inspector-content, .edge-tabs');
		const local = list && (direction === 'up' || direction === 'down') ? neighbor(items.filter(function (item) { return list.contains(item); })) : undefined;
		const panel = list ?? node.closest(scrollPanels);
		const target = local ?? neighbor(items.filter(function (item) { return panel?.contains(item) || !offscreen(item); }));
		if (target) reveal(target);
	};
	const activate = function () {
		const node = document.activeElement;
		const items = controls();
		if (!(node instanceof HTMLElement) || !items.includes(node)) {
			const first = initial(items);
			if (first) reveal(first);
		} else if (offscreen(node)) reveal(node);
		else if (node instanceof HTMLSelectElement) adjust(node, 1);
		else node.click();
	};
	const scroll = function (amount: number) {
		const panels = [...root.querySelectorAll<HTMLElement>(scrollPanels)];
		const panel = panels.find(visibleControl);
		if (panel) panel.scrollTop += amount * Math.max(500, panel.clientHeight);
	};
	const input = function (mode: 'keyboard' | 'mouse' | 'pad' | 'touch') {
		if (root.dataset['input'] !== mode) root.dataset['input'] = mode;
	};
	// Switching device prompts moves the console. Let a tap reach its
	// original button before collapsing the keyboard footer.
	root.addEventListener('click', function (event) {
		if (event instanceof PointerEvent && event.pointerType) input(event.pointerType === 'touch' ? 'touch' : 'mouse');
	}, { signal, capture: true });
	root.addEventListener('pointermove', function (event) {
		if (event.pointerType === 'mouse' && event.buttons === 0) input('mouse');
	}, { signal });
	window.addEventListener('keydown', function (event) {
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		input('keyboard');
		if (event.defaultPrevented || event.target instanceof HTMLSelectElement) return;
		if (event.target instanceof HTMLInputElement && event.target.type !== 'range') return;
		if (event.target instanceof HTMLCanvasElement && event.target.classList.contains('placing-field')) return;
		const direction = event.key === 'ArrowDown' ? 'down' : event.key === 'ArrowUp' ? 'up'
			: event.key === 'ArrowRight' ? 'right' : event.key === 'ArrowLeft' ? 'left' : undefined;
		if (direction) { event.preventDefault(); move(direction); }
	}, { signal });
	return { move, activate, step, scroll, input, recover };
};

export const createControllerUI = function (root: HTMLElement, commands: ControllerCommands, signal: AbortSignal) {
	const createPad = function () { return { edges: createButtonEdges(), camera: createCameraInput(), navigate: createNavigationInput(), scrolling: false }; };
	const pads = new Map<number, ReturnType<typeof createPad>>();
	let focused = document.hasFocus();
	let activePad: number | undefined;
	let lastPoll: number | undefined;
	const reset = function () { pads.clear(); activePad = undefined; lastPoll = undefined; };
	window.addEventListener('blur', function () { focused = false; reset(); }, { signal });
	window.addEventListener('focus', function () { focused = true; reset(); }, { signal });
	document.addEventListener('visibilitychange', reset, { signal });
	signal.addEventListener('abort', reset, { once: true });
	const navigation = createNavigation(root, signal);
	return {
		poll: function (deltaSeconds?: number) {
			const now = performance.now();
			const elapsed = deltaSeconds ?? (lastPoll === undefined ? 0 : (now - lastPoll) / 1000); lastPoll = now;
			const dt = Number.isFinite(elapsed) ? Math.max(0, Math.min(0.05, elapsed)) : 0;
			if (signal.aborted || !focused || document.hidden) return;
			navigation.recover();
			if (typeof navigator.getGamepads !== 'function') return;
			const connected = new Set<number>();
			let cameraMoved = false;
			for (const pad of navigator.getGamepads()) {
				if (!pad?.connected || pad.mapping !== 'standard') continue;
				connected.add(pad.index);
				let input = pads.get(pad.index);
				if (!input) { input = createPad(); pads.set(pad.index, input); }
				const pressed = input.edges.read(pad.buttons.map(function (button) { return button.pressed; }));
				const direction = input.navigate(pad.buttons, pad.axes, now);
				if (direction || pressed.length) { activePad = pad.index; navigation.input('pad'); }
				// One command per poll avoids a simultaneous close and activation leaking into battle.
				if (pressed.includes(9)) commands.pause();
				else if (pressed.includes(1)) commands.back();
				else if (pressed.includes(2)) commands.battleOrder?.('aegis');
				else if (pressed.includes(10)) commands.battleOrder?.('lock');
				else if (pressed.includes(11)) commands.battleOrder?.('overdrive');
				else if (pressed.includes(3)) commands.toggleDrawer();
				else if (pressed.includes(4)) commands.nextTab(-1);
				else if (pressed.includes(5)) commands.nextTab(1);
				else if (pressed.includes(8)) navigation.step();
				else if (pressed.includes(0)) navigation.activate();
				else if (direction) navigation.move(direction);
				// Re-evaluate after buttons: opening a modal must suppress analog
				// movement in the same frame, and closing it requires neutral again.
				const cameraEnabled = commands.cameraEnabled?.() ?? false;
				const camera = input.camera.read(pad.axes, pad.buttons[6]?.value ?? 0, pad.buttons[7]?.value ?? 0, cameraEnabled);
				const scroll = finiteAxis(pad.axes[3]);
				if (cameraEnabled) input.scrolling = false;
				else if (Math.abs(scroll) < 0.25) input.scrolling = true;
				else if (input.scrolling) { activePad = pad.index; navigation.input('pad'); navigation.scroll(scroll * dt); }
				if (!cameraMoved && (camera.horizontal !== 0 || camera.vertical !== 0 || camera.zoom !== 0)) {
					activePad = pad.index; navigation.input('pad');
					commands.camera?.(camera.horizontal, camera.vertical, camera.zoom, dt); cameraMoved = true;
				}
			}
			if (activePad !== undefined && !connected.has(activePad)) {
				activePad = undefined;
				if (root.dataset['input'] === 'pad') commands.disconnected?.();
			}
			for (const index of pads.keys()) if (!connected.has(index)) pads.delete(index);
		},
	};
};
