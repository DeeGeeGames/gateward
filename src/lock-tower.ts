import {
	AdditiveBlending, BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide,
	Float32BufferAttribute, Group, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial,
	PlaneGeometry, ShaderMaterial, SphereGeometry, TorusGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FLIGHT_HEIGHT } from './ship-config';
import type { Enemy, State } from './simulation';

// Bake both pole pieces into two pickable draws. All geometry and materials
// belong to the model so the ordinary actor disposal path can release them.
const buildPoles = function (model: Group) {
	const metal: BufferGeometry[] = [];
	const hot: BufferGeometry[] = [];
	const add = function (batch: BufferGeometry[], geometry: BufferGeometry, tint: string) {
		const color = new Color(tint);
		const count = geometry.getAttribute('position').count;
		const rgb = new Float32BufferAttribute(new Float32Array(count * 3), 3);
		for (let i = 0; i < count; i++) rgb.setXYZ(i, color.r, color.g, color.b);
		geometry.setAttribute('color', rgb);
		batch.push(geometry);
	};

	const iron = '#39434e', recess = '#1b232c', nickel = '#a6a9a8', oxide = '#994837';
	const ember = '#ff3812', gold = '#ffaf48';
	add(hot, new SphereGeometry(26, 32, 20).scale(1, 1.24, 1), '#fff2b1');
	for (const side of [-1, 1]) {
		const drum = function (y: number, inner: number, outer: number, height: number, tint: string) {
			const part = new CylinderGeometry(outer, inner, height, 12);
			if (side < 0) part.rotateX(Math.PI);
			add(metal, part.translate(0, side * y, 0), tint);
		};
		// Flared magnetic jaws, a recessed service deck and a stepped end cap.
		drum(36, 39, 55, 14, oxide);
		drum(49, 58, 64, 12, iron);
		drum(63, 52, 52, 16, recess);
		drum(76, 62, 55, 10, '#717b83');
		drum(89, 47, 30, 16, iron);
		drum(100, 30, 30, 6, nickel);
		drum(107, 23, 18, 8, recess);
		for (const [y, radius, tube, tint] of [
			[10, 27, 1.6, gold], [25, 34, 3.5, ember], [38, 52, 2, gold],
			[63, 53, 3, ember], [105, 24, 1.8, ember],
		] as const) {
			add(hot, new TorusGeometry(radius, tube, 6, 48).rotateX(Math.PI / 2).translate(0, side * y, 0), tint);
		}
		for (let i = 0; i < 12; i++) {
			const angle = (i + 0.5) * Math.PI / 6;
			const plate = function (radius: number, y: number, width: number, height: number, depth: number, tint: string, tilt = 0) {
				const part = new BoxGeometry(width, height, depth).rotateX(tilt * side);
				part.translate(0, y * side, radius).rotateY(angle);
				add(tint === ember || tint === gold ? hot : metal, part, tint);
			};
			plate(46, 88, 20, 7, 27, i % 3 ? '#827074' : oxide, 0.48);
			plate(39, 96, 12, 3, 6, nickel, 0.48);
			plate(45, 37, 17, 15, 12, iron, 0.45);
			plate(43, 29, 11, 3, 9, ember, 0.45);
			if (i % 2) {
				plate(60, 49, 26, 10, 8, nickel);
				for (const y of [57, 62, 67]) plate(58, y, 21, 2, 6, iron);
				continue;
			}
			// Six armored spines stand proud of the segmented cooling fins.
			plate(66, 64, 20, 58, 17, iron);
			plate(75, 58, 16, 40, 10, oxide);
			plate(81, 59, 8, 31, 3, recess);
			plate(83, 59, 4, 23, 2, ember);
			plate(68, 90, 17, 21, 11, nickel, -0.42);
			plate(63, 105, 6, 18, 6, iron);
			plate(63, 115, 5, 3, 5, gold);
		}
	}
	const lamps = new MeshBasicMaterial({ vertexColors: true, toneMapped: false });
	model.add(
		new Mesh(mergeGeometries(metal), new MeshStandardMaterial({ vertexColors: true, metalness: 0.42, roughness: 0.65 })),
		new Mesh(mergeGeometries(hot), lamps),
	);
	return lamps;
};

// The curtain and two transverse strips share a draw. The strips give the
// rails a luminous cross section even when the curtain projects to a line.
const curtainGeometry = function () {
	const positions: number[] = [];
	const coords: number[] = [];
	const indices: number[] = [];
	for (const rail of [0, -1, 1]) {
		for (let i = 0; i <= 24; i++) {
			const u = i / 24;
			const spread = MathUtils.smoothstep(u, 0, 0.36);
			const lower = -21 - spread * 157;
			const upper = 21 + spread * 29;
			const start = positions.length / 3;
			for (const side of [-1, 1]) {
				positions.push(rail * side * 21, (rail || side) < 0 ? lower : upper, u);
				coords.push(u, rail ? side + 3 : side);
			}
			if (i > 0) indices.push(start - 2, start - 1, start, start, start - 1, start + 1);
		}
	}
	const geometry = new BufferGeometry();
	geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
	geometry.setAttribute('uv', new Float32BufferAttribute(coords, 2));
	geometry.setIndex(indices);
	return geometry;
};

const updates = new WeakMap<Group, (span: number, distance: number, time: number) => void>();

export const createLockTower = function (): Group {
	const model = new Group();
	const lamps = buildPoles(model);
	const uniforms = { phase: { value: 0 }, charge: { value: 1 } };
	const glow = {
		uniforms, transparent: true, depthWrite: false, blending: AdditiveBlending,
	};
	const corona = new Mesh(new PlaneGeometry(206, 206), new ShaderMaterial({
		...glow,
		vertexShader: `varying vec2 p;
		void main() {
			p = uv * 2.0 - 1.0;
			vec4 center = modelViewMatrix * vec4(0., 0., 0., 1.);
			gl_Position = projectionMatrix * (center + vec4(position.xy, 0., 0.));
		}`,
		fragmentShader: `varying vec2 p;
		uniform float charge, phase;
		void main() {
			float r = length(p);
			float flare = exp(-abs(p.y)*46.0 - abs(p.x)*3.5);
			float halo = exp(-max(0., r-.23)*6.) * (.9 + .1*sin(phase*3.));
			gl_FragColor = vec4(1., .19, .025, (halo+flare)*charge*(1.-smoothstep(.8,1.,r)));
		}`,
	}));
	const field = new Mesh(curtainGeometry(), new ShaderMaterial({
		...glow, side: DoubleSide, forceSinglePass: true,
		vertexShader: `varying vec2 p;
		void main() {
			p = uv;
			gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
		}`,
		fragmentShader: `varying vec2 p;
		uniform float charge, phase;
		void main() {
			bool rail = p.y > 1.5;
			float y = rail ? p.y - 3. : p.y;
			float edge = rail ? abs(y) : 1. - abs(y);
			float pulse = fract(4.*p.x - phase*.65);
			float front = 1. - smoothstep(.0, .085, abs(pulse-.5));
			float band = exp(-edge*(rail ? 2.8 : 11.));
			float filament = 1. - smoothstep(0., max(fwidth(edge), rail ? .38 : .075), edge);
			float fill = rail ? 0. : .085 + .14*front + .035*sin(y*44. - phase*3.);
			float intensity = fill + band*(.5+.48*front) + .55*filament;
			vec3 color = mix(vec3(1.,.105,.015), vec3(1.,.59,.15), filament*(.5+.5*front));
			gl_FragColor = vec4(color, intensity*charge*(1.-smoothstep(.94,1.,p.x)));
		}`,
	}));
	field.raycast = corona.raycast = function () {};
	model.add(corona, field);
	updates.set(model, function (span, distance, time) {
		const armed = distance > 0;
		field.visible = armed;
		field.scale.z = span;
		uniforms.phase.value = time;
		uniforms.charge.value = armed ? 1 - 0.48 * MathUtils.smoothstep(distance, 0, 1800) : 0;
		lamps.color.setScalar(armed ? 1 : 0.095);
	});
	return model;
};

export const updateLockTower = function (model: Group, enemy: Enemy, state: State, reducedMotion: boolean): void {
	model.position.set(enemy.x, FLIGHT_HEIGHT, enemy.y);
	const span = state.ark.y - enemy.y;
	updates.get(model)?.(span + Math.sign(span) * 120, enemy.x - state.ark.x, reducedMotion ? 0 : state.time);
};
