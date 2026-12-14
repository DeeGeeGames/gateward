import { AdditiveBlending, BoxGeometry, Color, DirectionalLight, DoubleSide, Group, HemisphereLight, InstancedMesh, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, Scene, ShaderMaterial, TorusGeometry, Vector3 } from 'three';
import { stackedTitle, type View } from './projection';
import type { State } from './simulation';

// The wheel is built in XY, with Z along the transit corridor. Batch the armor
// and running lights separately so a whole shipyard costs two box draws.
const buildWheel = function () {
	const wheel = new Group();
	const block = new BoxGeometry();
	const pose = new Object3D();
	const steel = new MeshStandardMaterial({ roughness: 0.56, metalness: 0.32 });
	const lamps = new MeshBasicMaterial({ toneMapped: false });
	const batches = [steel, lamps].map(function (material) {
		const parts: { pose: typeof pose.matrix; tint: Color }[] = [];
		const plate = function (angle: number, radius: number, z: number, length: number, width: number, depth: number, tint: string) {
			pose.rotation.z = angle;
			pose.position.set(radius * Math.cos(angle), radius * Math.sin(angle), z);
			pose.scale.set(length, width, depth);
			pose.updateMatrix();
			parts.push({ pose: pose.matrix.clone(), tint: new Color(tint) });
		};
		for (let i = 0; i < 96; i++) {
			const angle = i * Math.PI / 48;
			if (material === steel) {
				plate(angle, 310, 0, 34, 21, 52, '#203644');
				plate(angle, 351, -42, 12, 23, 15, '#688590');
				plate(angle, 286, 22, 9, 18, 30, '#328485');
				if (i % 2 === 0) {
					plate(angle, 322, 26, 28, 38, 13, i % 6 ? '#96a4a6' : '#bd904e');
					plate(angle, 336, -8, 24, 17, 69, '#354e60');
					plate(angle, 337, 32, 6, 15, 5, '#d4ae6c');
				}
				if (i % 12 === 0) {
					// Radial dry docks with split, stepped buttresses.
					plate(angle, 361, 4, 136, 46, 91, '#243d4b');
					plate(angle, 381, 49, 86, 36, 22, '#427981');
					plate(angle, 410, 64, 19, 36, 9, '#d7ac61');
					for (const side of [-1, 1]) {
						const edge = angle + side * 0.064;
						plate(edge, 364, 22, 107, 13, 86, '#a9b8b5');
						plate(edge, 324, 68, 36, 14, 14, '#d2a356');
						plate(edge, 427, 20, 64, 4, 6, '#a8bab9');
					}
				}
			} else {
				plate(angle, 278, 34, 5, 16, 7, '#98fff1');
				plate(angle, 353, -33, 3, 13, 3, i % 12 ? '#fbd596' : '#ffffff');
				if (i % 12 === 0) {
					plate(angle, 370, 62, 48, 6, 4, '#aafff7');
					for (const side of [-1, 1]) plate(angle + side * 0.064, 459, 20, 7, 6, 8, '#ffe4aa');
				}
			}
		}
		const batch = new InstancedMesh(block, material, parts.length);
		parts.forEach(function (part, i) { batch.setMatrixAt(i, part.pose); batch.setColorAt(i, part.tint); });
		return batch;
	});
	wheel.add(...batches);
	for (const [radius, z, color] of [[266, 16, '#9cfff6'], [290, -37, '#59b9c1'], [309, 38, '#ffcf87']] as const) {
		const rail = new Mesh(new TorusGeometry(radius, 2, 6, 128), new MeshBasicMaterial({ color, toneMapped: false }));
		rail.position.z = z;
		wheel.add(rail);
	}
	return wheel;
};

export const createDestinationGate = function () {
	// Clear depth after this pass so even the nearest gantry can't hide contacts.
	const scene = new Scene();
	const wheel = buildWheel();
	const key = new DirectionalLight('#fff0d2', 3.2);
	key.position.set(-4, 6, 2);
	scene.add(wheel, key, new HemisphereLight('#bdedff', '#4e768d', 1.55));
	const uniforms = { charge: { value: 0 }, phase: { value: 0 } };
	const aperture = new Mesh(new PlaneGeometry(1240, 1240), new ShaderMaterial({
		uniforms, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
		vertexShader: `varying vec2 coord;
		void main() {
			coord = (uv - 0.5) * 1240.0 / 266.0;
			gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
		}`,
		fragmentShader: `varying vec2 coord;
		uniform float phase, charge;
		void main() {
			float r = length(coord);
			float a = atan(coord.y, coord.x);
			float ripple = sin(24.0*r + phase + 2.5*sin(5.0*a - r*13.0 + phase*0.3));
			float corona = exp(-abs(1.0-r)*7.0) + exp(-abs(1.0-r)*44.0);
			float ray = exp(-abs(coord.y)*75.0 - abs(coord.x)*2.4);
			float heart = exp(-r*5.5) + ray;
			vec3 glow = vec3(0.23,0.94,0.87) * (corona*0.65 + exp(-r*r*1.9)*(0.43+0.08*ripple));
			glow += vec3(1.0,0.91,0.66)*heart;
			gl_FragColor = vec4(glow, charge);
			#include <colorspace_fragment>
		}`,
	}));
	aperture.position.z = 39;
	wheel.add(aperture);
	const offset = new Vector3();
	return {
		scene,
		update: function (view: View, state: State, remaining: number, cinematic: boolean, reducedMotion: boolean) {
			scene.visible = cinematic || remaining < 2600;
			if (!scene.visible) return;
			const arrival = 1 - MathUtils.smoothstep(remaining, 0, 1250);
			uniforms.charge.value = cinematic ? 0.84 : 0.18 + arrival * 0.68;
			uniforms.phase.value = reducedMotion ? 0 : cinematic ? performance.now() * 0.0008 : state.time;
			if (cinematic) {
				const mobile = stackedTitle(view);
				const unit = (view.camera.right - view.camera.left) / (view.width * view.camera.zoom);
				// Offset relative to the ark's optical center, independent of menu width.
				offset.set(view.width * (mobile ? 0.31 : 0.17), view.height * (mobile ? 0.135 : 0.372), -900 / unit);
				wheel.position.set(state.ark.x, 0, state.ark.y).add(offset.multiplyScalar(unit).applyQuaternion(view.camera.quaternion));
				wheel.scale.setScalar(Math.min(view.width * (mobile ? 0.315 : 0.24), view.height * (mobile ? 0.165 : 0.415)) * unit / 820);
				wheel.rotation.y = -1.31;
			} else {
				wheel.position.set(state.routeOrigin.x + state.systems.routeLength, 25, state.routeOrigin.y);
				wheel.rotation.y = -Math.PI / 2;
				wheel.scale.setScalar(MathUtils.smoothstep(2600 - remaining, 0, 850) * 1.55);
			}
		},
	};
};
