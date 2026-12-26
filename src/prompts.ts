type Surface = 'home' | 'chart' | 'plotted' | 'context' | 'paused' | 'radar' | 'result' | 'fit' | 'battle';

export const createPrompts = function (host: HTMLElement) {
	let previous = '';
	return function (surface: Surface, pad: boolean, panel: boolean, voyage: boolean, lock: boolean, cruise: boolean, canTarget: boolean) {
		const key = [surface, pad, panel, voyage, lock, cruise, canTarget].join('/');
		if (previous === key) return;
		previous = key;
		const prompts: HTMLElement[] = [];
		const add = function (button: string, keyboard: string, label: string) {
			const value = pad ? button : keyboard;
			if (!value) return;
			const hint = document.createElement('span');
			const cap = document.createElement('kbd');
			cap.textContent = value;
			hint.append(cap, label);
			prompts.push(hint);
		};
		add('D-pad', '↑ ↓ ← →', 'Navigate');
		add('A', 'Enter', 'Select');
		switch (surface) {
			case 'home':
				add('LB / RB', '', 'Mode');
				add('RS', '', 'Scroll');
				break;
			case 'chart':
				add('Start', 'Esc', 'Menu');
				break;
			case 'fit':
			case 'battle':
				add('LB / RB', '', 'Sections');
				if (surface === 'fit') {
					add('X', 'L', 'Launch');
					if (voyage) add('', 'M', 'Chart');
				} else if (cruise) {
					add('', 'V', 'Cruise');
				} else {
					add('X', 'Q', 'Aegis');
					if (lock) add('L3', 'P', 'Lock');
					if (voyage) add('R3', 'X', 'Overdrive');
					if (canTarget) add('', 'N', 'Next target');
				}
				add('', 'T', 'Radar');
				if (panel) add('B', 'Esc', 'Close');
				else add('Y', 'F', pad ? 'Systems' : 'Fit');
				add('RS', '', panel ? 'Scroll' : 'Orbit');
				break;
			case 'context':
			case 'plotted':
			case 'paused':
			case 'radar':
			case 'result':
				if (surface !== 'result') add('B', 'Esc', 'Back');
				add('RS', '', 'Scroll');
		}
		host.replaceChildren(...prompts);
	};
};
