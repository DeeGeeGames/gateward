import { describe, expect, test } from 'bun:test';
import { createButtonEdges, createCameraInput, createNavigationInput, neighborIndex } from '../src/controller-ui';

describe('controller command edges', function () {
	test('connecting with a held action does not issue it until released and pressed', function () {
		const edges = createButtonEdges();
		expect(edges.read([true, false])).toEqual([]);
		expect(edges.read([true, false])).toEqual([]);
		expect(edges.read([false, false])).toEqual([]);
		expect(edges.read([true, false])).toEqual([0]);
		expect(edges.read([true, false])).toEqual([]);
	});
	test('focus reset suppresses actions held while outside the game', function () {
		const edges = createButtonEdges();
		edges.read([false, false]);
		expect(edges.read([false, true])).toEqual([1]);
		edges.reset();
		expect(edges.read([true, true])).toEqual([]);
		edges.read([false, false]);
		expect(edges.read([true, true])).toEqual([0, 1]);
	});
});

describe('controller camera safety', function () {
	test('held sticks and triggers require neutral on connection and after every modal', function () {
		const input = createCameraInput();
		expect(input.read([0, 0, 1, 0], 0, 1, true)).toEqual({ horizontal: 0, vertical: 0, zoom: 0 });
		input.read([0, 0, 0, 0], 0, 0, true);
		expect(input.read([0, 0, 1, 0], 0, 1, true)).toEqual({ horizontal: 1, vertical: 0, zoom: 1 });
		input.read([0, 0, 1, 0], 0, 1, false);
		expect(input.read([0, 0, 1, 0], 0, 1, true)).toEqual({ horizontal: 0, vertical: 0, zoom: 0 });
		// Opposing held triggers are not a neutral re-arm, even if they cancel.
		input.read([0, 0, 0, 0], 1, 1, true);
		expect(input.read([0, 0, 0, 0], 0, 1, true).zoom).toBe(0);
		input.read([0, 0, 0.04, -0.03], 0.02, 0.01, true);
		expect(input.read([0, 0, 0, 0], 1, 0, true).zoom).toBe(-1);
	});
	test('stick drift and malformed input cannot move the camera or exceed full deflection', function () {
		const input = createCameraInput(); input.read([], 0, 0, true);
		expect(input.read([0, 0, 0.1, -0.1], 0.1, 0.1, true)).toEqual({ horizontal: 0, vertical: 0, zoom: 0 });
		expect(input.read([0, 0, NaN, Infinity], NaN, Infinity, true)).toEqual({ horizontal: 0, vertical: 0, zoom: 0 });
		const diagonal = input.read([0, 0, 5, -5], 0, 5, true);
		expect(Math.hypot(diagonal.horizontal, diagonal.vertical)).toBeCloseTo(1, 8);
		expect(diagonal.zoom).toBe(1);
	});
});

describe('directional menu navigation', function () {
	test('chooses a neighboring grid cell by position even when DOM order differs', function () {
		const origin = { left: 60, top: 50, right: 110, bottom: 90 };
		const neighbors = [
			{ left: 120, top: 95, right: 170, bottom: 135 },
			{ left: 60, top: 100, right: 110, bottom: 140 },
			{ left: 120, top: 50, right: 170, bottom: 90 },
			{ left: 0, top: 0, right: 170, bottom: 45 },
		];
		expect(neighborIndex(origin, neighbors, 'right')).toBe(2);
		expect(neighborIndex(origin, neighbors, 'down')).toBe(1);
		expect(neighborIndex(origin, neighbors, 'up')).toBe(3);
		expect(neighborIndex(origin, neighbors, 'left')).toBe(-1);
		expect(neighborIndex(origin, neighbors.slice(0, 2), 'right')).toBe(-1);
	});
	test('left stick requires neutral, ignores drift and repeats without frame-rate dependence', function () {
		const move = createNavigationInput();
		expect(move([], [1, 0], 0)).toBeUndefined();
		expect(move([], [1, 0], 800)).toBeUndefined();
		expect(move([], [0.1, 0.1], 810)).toBeUndefined();
		expect(move([], [0.8, 0.4], 820)).toBe('right');
		expect(move([], [0.5, 0.1], 1100)).toBeUndefined();
		expect(move([], [0.8, 0], 1200)).toBe('right');
		expect(move([], [0.8, 0], 1315)).toBe('right');
		expect(move([], [0.1, -0.9], 1320)).toBe('up');
		expect(move([], [Infinity, NaN], 1330)).toBeUndefined();
	});
	test('D-pad takes priority over the stick and responds immediately to a fresh press', function () {
		const move = createNavigationInput();
		const down = Array.from({ length: 16 }, function (_, index) {
			return { pressed: index === 13, touched: index === 13, value: index === 13 ? 1 : 0 };
		});
		move([], [], 0);
		expect(move(down, [-1, 0], 10)).toBe('down');
		expect(move(down, [-1, 0], 100)).toBeUndefined();
		expect(move(down, [-1, 0], 400)).toBe('down');
		move([], [], 420);
		expect(move(down, [], 430)).toBe('down');
	});
});
