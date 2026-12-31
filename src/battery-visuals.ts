import {
	AdditiveBlending, BoxGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide,
	Float32BufferAttribute, Group, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial,
	PlaneGeometry, ShaderMaterial, TorusGeometry, type BufferGeometry, type Scene,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { batteryTarget, sortiePose, strikeMount, type Battery } from './blockade';
import { DECK_HEIGHT, FLIGHT_HEIGHT, toScreen, type View } from './projection';
import { worldPoint } from './space';
import type { Point, State } from './simulation';

// Batch the armored magazine, tracking head and live coils separately. The
// fixed base stays planted while the barrels track a target on the flight deck.
const batch = function () {
	const parts: BufferGeometry[] = [];
	const add = function (geometry: BufferGeometry, paint: string) {
		const color = new Color(paint);
		const count = geometry.getAttribute('position').count;
		const colors = new Float32BufferAttribute(new Float32Array(count * 3), 3);
		for (let i = 0; i < count; i++) colors.setXYZ(i, color.r, color.g, color.b);
		geometry.setAttribute('color', colors);
		parts.push(geometry);
	};
	const finish = function () {
		const geometry = mergeGeometries(parts);
		for (const part of parts) part.dispose();
		return geometry;
	};
	return { add, finish };
};

const buildGun = function (kind: Battery['kind']) {
	const base = batch(), head = batch(), coils = batch(), vents = batch();
	const charcoal = '#212631', nickel = '#b3afa4', steel = '#525b68', oxide = '#bb4937';
	for (const [y, top, bottom, height, color] of [
		[-119, 42, 19, 47, steel], [-85, 52, 46, 24, oxide],
		[-61, 84, 54, 26, charcoal], [-42, 83, 84, 15, nickel],
		[-29, 71, 72, 13, charcoal], [-17, 43, 64, 12, steel],
	] as const) base.add(new CylinderGeometry(top, bottom, height, 12).translate(0, y, 0), color);
	for (const y of [-108, -73, -32]) {
		vents.add(new TorusGeometry(y === -32 ? 72 : y === -73 ? 50 : 38, 4, 6, 36).rotateX(Math.PI / 2).translate(0, y, 0), '#ff6b2d');
	}
	for (let i = 0; i < 6; i++) {
		const angle = i * Math.PI / 3;
		const plate = function (y: number, radius: number, width: number, height: number, depth: number) {
			return new BoxGeometry(width, height, depth).translate(0, y, radius).rotateY(angle);
		};
		base.add(plate(-64, 68, 28, 92, 32), charcoal);
		base.add(plate(-54, 87, 22, 70, 12), oxide);
		base.add(plate(-18, 78, 32, 16, 33), nickel);
		vents.add(plate(-8, 80, 19, 5, 20), '#ff9e4b');
	}
	const length = kind === 'lance' ? 144 : 98;
	head.add(new BoxGeometry(94, 46, 76).translate(0, 0, -11), charcoal);
	head.add(new BoxGeometry(74, 16, 60).translate(0, 22, -6), nickel);
	for (const side of [-1, 1]) {
		const x = side * 30;
		head.add(new BoxGeometry(31, 47, 85).translate(x, 5, 10), oxide);
		head.add(new BoxGeometry(26, 8, 69).translate(x, 30, 8), steel);
		for (const y of kind === 'lance' ? [0] : [-13, 13]) {
			head.add(new BoxGeometry(18, 17, length).translate(x, y, length / 2), steel);
			head.add(new BoxGeometry(24, 21, 17).translate(x, y, length - 10), nickel);
			coils.add(new BoxGeometry(6, 9, length - 31).translate(x - side * 10, y + 5, (length + 31) / 2), '#ff6729');
			coils.add(new BoxGeometry(14, 14, 4).translate(x, y, length), '#fff3b4');
		}
	}
	const body = new Group();
	const armor = new MeshStandardMaterial({ vertexColors: true, roughness: 0.66, metalness: 0.35 });
	const lamps = new MeshBasicMaterial({ vertexColors: true, toneMapped: false });
	const gun = new Mesh(head.finish(), armor);
	gun.add(new Mesh(coils.finish(), lamps));
	body.add(new Mesh(base.finish(), armor), new Mesh(vents.finish(), lamps), gun);
	return { body, gun, armor, lamps, length };
};

// A camera-facing cross section keeps the thin sight line visible even when
// the player orbits along the gun's axis. A discharge expands the same beam.
const createBeam = function () {
	const uniforms = { heat: { value: 0 }, flash: { value: 0 } };
	const beam = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
		uniforms, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
		vertexShader: `
			varying float radius;
			void main() {
				vec4 center = modelViewMatrix * vec4(0., 0., uv.y, 1.);
				vec2 axis = modelViewMatrix[2].xy;
				center.xy += normalize(vec2(-axis.y,axis.x)+.0001) * position.x * 100.;
				radius = position.x;
				gl_Position = projectionMatrix * center;
			}`,
		fragmentShader: `
			varying float radius;
			uniform float heat, flash;
			void main() {
				float core = exp(-abs(radius) * mix(53., 4., smoothstep(0., .35, flash)));
				float halo = exp(-abs(radius) * 7.);
				vec3 tint = mix(vec3(1.,.22,.12), vec3(1.,.87,.51), core);
				float intensity = (.55 + .45 * heat + flash * 1.5) * core + halo * (.13 + flash * .5);
				gl_FragColor = vec4(tint, intensity);
			}`,
	}));
	beam.frustumCulled = false;
	return { beam, uniforms };
};

const createEmplacement = function (kind: Battery['kind']) {
	const { body, gun, armor, lamps, length } = buildGun(kind);
	const { beam, uniforms } = createBeam();
	gun.add(beam);
	const update = function (state: State, battery: Battery) {
		const { x, y, opens, fires, outcome, resolvedAt } = battery;
		body.visible = outcome !== 'broken';
		if (!body.visible) return;
		body.position.set(x, FLIGHT_HEIGHT, y);
		const target = batteryTarget(state, battery);
		const elevation = FLIGHT_HEIGHT + (target.z ?? 0);
		gun.position.set(0, 0, 0);
		gun.lookAt(target.x, elevation, target.y);
		const heat = MathUtils.clamp((state.time - opens) / (fires - opens), 0, 1);
		const flash = resolvedAt === undefined ? 0 : Math.max(0, 1 - (state.time - resolvedAt) / 0.48);
		lamps.color.setScalar(outcome ? flash * 2 : state.time < opens ? 0.08 : 0.65 + heat * 1.4);
		armor.color.setScalar(outcome ? 0.23 : state.time < opens ? 0.45 : 1);
		gun.translateZ(-flash * 18);
		beam.visible = outcome !== 'lost' && state.time >= opens && (!outcome || flash > 0);
		beam.position.z = length;
		beam.scale.z = Math.max(0, Math.hypot(x - target.x, y - target.y, FLIGHT_HEIGHT - elevation) - length + flash * 18);
		uniforms.heat.value = heat;
		uniforms.flash.value = flash;
	};
	return { body, update };
};

export const createBatteryVisuals = function (scene: Scene) {
	// Retain only the peak simultaneous set of each kind. Scene teardown
	// releases all their geometry and materials with the rest of the fleet.
	const pool: Record<Battery['kind'], ReturnType<typeof createEmplacement>[]> = { lance: [], flak: [] };
	return function (state: State) {
		for (const group of Object.values(pool)) for (const model of group) model.body.visible = false;
		if (state.status !== 'running' || !state.blockade) return;
		const used = { lance: 0, flak: 0 };
		for (const battery of state.blockade.batteries) {
			const group = pool[battery.kind];
			const index = used[battery.kind]++;
			let model = group[index];
			if (!model) {
				model = createEmplacement(battery.kind);
				group.push(model);
				scene.add(model.body);
			}
			model.update(state, battery);
		}
	};
};

export const createSortieBoost = function (scale: number, cruiser: boolean) {
	const boost = new Group();
	const jet = new ConeGeometry(10, 146, 10, 1, true).rotateZ(Math.PI / 2);
	const vertices = jet.getAttribute('position');
	const fade = new Float32BufferAttribute(new Float32Array(vertices.count * 4), 4);
	for (let i = 0; i < vertices.count; i++) fade.setXYZW(i, 1, 1, 1, 0.5 + vertices.getX(i) / 146);
	jet.setAttribute('color', fade);
	const core = new MeshBasicMaterial({ color: '#94fff0', vertexColors: true, blending: AdditiveBlending, transparent: true, opacity: 0.7, depthWrite: false });
	for (const side of [-1, 1]) {
		const plume = new Mesh(jet, core);
		plume.raycast = function () {};
		plume.position.set(-145, -1, side * (cruiser ? 33 : 29));
		boost.add(plume);
	}
	boost.scale.setScalar(scale);
	return boost;
};

const drawStrike = function (ctx: CanvasRenderingContext2D, state: State, view: View, battery: Battery, center: Point) {
	const run = battery.sortie;
	if (!run || state.time > run.hit + 0.3) return;
	const ship = state.convoy?.platforms.find(function (platform) { return platform.id === run.ship; });
	const pose = ship && ship.hp > 0 ? sortiePose(state, ship) : undefined;
	if (!pose) return;
	const firing = state.time > run.hit - 0.2;
	const weapon = state.mounts.find(function (mount) { return mount.platform === run.ship && mount.weapon && mount.integrity > 0; });
	const at = toScreen(worldPoint(state, weapon ? strikeMount(pose, weapon) : pose), view, DECK_HEIGHT + pose.lift);
	ctx.save();
	if (!firing) {
		ctx.setLineDash([6, 5]);
		ctx.lineDashOffset = -state.time * 25;
	} else {
		ctx.shadowBlur = 12;
		ctx.shadowColor = '#65ffcf';
	}
	ctx.lineWidth = firing ? 4 : 1.6;
	ctx.strokeStyle = firing ? '#eafff9' : '#9dffe3';
	ctx.beginPath(); ctx.moveTo(at.x, at.y); ctx.lineTo(center.x, center.y); ctx.stroke();
	ctx.restore();
};

const drawImpact = function (ctx: CanvasRenderingContext2D, center: Point, radius: number, color: string, age: number) {
	const spread = radius * (0.7 + age);
	const glow = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y, spread);
	glow.addColorStop(0, '#ffffef');
	glow.addColorStop(0.22, color);
	glow.addColorStop(1, color + '00');
	ctx.save();
	ctx.globalCompositeOperation = 'lighter';
	ctx.globalAlpha = Math.max(0, 1 - age / 0.7);
	ctx.fillStyle = glow;
	ctx.fillRect(center.x - spread, center.y - spread, 2 * spread, 2 * spread);
	ctx.fillStyle = color;
	ctx.fillRect(center.x - spread * 1.45, center.y - 1, spread * 2.9, 2);
	ctx.restore();
};

export const drawBatteryCues = function (ctx: CanvasRenderingContext2D, state: State, view: View, occupied: Point[], clearHeight?: number, left = 0, right = 0) {
	if (state.status !== 'running' || !state.blockade) return;
	const compact = view.width < 750 || view.height < 500;
	ctx.save();
	ctx.font = 'bold ' + (compact ? 11 : 13) + 'px ui-monospace, monospace';
	ctx.textAlign = 'center';
	for (const battery of state.blockade.batteries) {
		const { opens, fires, outcome, resolvedAt } = battery;
		const age = resolvedAt === undefined ? 0 : state.time - resolvedAt;
		if (outcome === 'lost' || state.time < opens || age > 1.8) continue;
		const at = toScreen(battery, view, FLIGHT_HEIGHT);
		drawStrike(ctx, state, view, battery, at);
		if (outcome && age < 0.7) {
			const target = batteryTarget(state, battery);
			const impact = outcome === 'broken' ? at : toScreen(target, view, FLIGHT_HEIGHT + (target.z ?? 0));
			drawImpact(ctx, impact, Math.max(28, 195 * view.scale), outcome === 'shielded' ? '#7af5db' : '#ff8b52', age);
		}
		if (at.x < 0 || at.x > view.width || at.y < 0 || at.y > view.height) continue;
		const protectedShip = outcome === 'shielded' || outcome === 'broken';
		const color = protectedShip ? '#95ffe1' : fires - state.time < 3 ? '#ff8c70' : '#ffc489';
		const radius = Math.max(16, 145 * view.scale);
		const progress = MathUtils.clamp((state.time - opens) / (fires - opens), 0, 1);
		const ring = function (r: number, fill: number, tint: string, width: number) {
			ctx.strokeStyle = tint; ctx.lineWidth = width;
			ctx.beginPath(); ctx.arc(at.x, at.y, r, -Math.PI / 2, Math.PI * (2 * fill - 0.5)); ctx.stroke();
		};
		if (!outcome) {
			ring(radius, 1, '#101c29b8', 4);
			ring(radius, 1, '#ee99775c', 1);
			ring(radius, progress, color, 2.5);
		} else if (age < 0.7) {
			ctx.globalAlpha = 1 - age / 0.7;
			ring(radius * (0.4 + age * 2), 1, color, 3);
			ctx.globalAlpha = 1;
		}
		const name = battery.kind === 'lance' ? 'LANCE' : 'FLAK';
		const value = outcome === 'broken' ? name + ' DESTROYED'
			: outcome === 'shielded' ? 'AEGIS −80%' : outcome === 'hit' ? name + ' HIT'
				: name + '  ' + (Math.ceil((fires - state.time) * 10) / 10).toFixed(1) + 's';
		const half = ctx.measureText(value).width / 2 + 7;
		const margin = view.width > 700 || view.width > 500 && view.height <= 500 ? 86 : 4;
		const minX = left + half + 4, maxX = view.width - half - Math.max(margin, right);
		if (minX > maxX || at.x < left || at.x > view.width - right) continue;
		const x = MathUtils.clamp(at.x, minX, maxX);
		const middle = view.height / 2 - (view.camera.view?.offsetY ?? 0);
		const top = clearHeight ? middle - clearHeight / 2 + 13 : 65;
		const bottom = clearHeight ? middle + clearHeight / 2 - 13 : view.height - 52;
		const above = at.y - radius - 14, below = at.y + radius + 14;
		const sides = at.x < view.width / 2 ? [above, below] : [below, above];
		const y = sides.find(function (candidate) {
			return candidate >= top && candidate <= bottom && occupied.every(function (label) {
				return Math.abs(x - label.x) > half + 24 || candidate < label.y - 22 || candidate > label.y + 23 + 114 * view.scale;
			});
		});
		if (y === undefined) continue;
		ctx.fillStyle = '#09171eef'; ctx.fillRect(x - half, y - 11, half * 2, 21);
		ctx.fillStyle = color; ctx.fillText(value, x, y + 4);
		occupied.push({ x, y }, at);
	}
	ctx.restore();
};
