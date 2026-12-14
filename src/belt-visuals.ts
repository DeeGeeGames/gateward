import {
	AdditiveBlending, BoxGeometry, Color, DoubleSide, Group, InstancedMesh, Mesh,
	MeshBasicMaterial, Object3D, PlaneGeometry, ShaderMaterial, type Scene,
} from 'three';
import { DECK_HEIGHT } from './ship-config';
import type { State } from './simulation';

// Layered filaments fade into the void at both ends. Keep the bright crest
// close to the crossing plane so pilots can read the remaining distance.
const fragmentShader = `
	varying vec2 vUv;
	uniform vec3 tint;
	uniform float clockTime;
	uniform float salvage;
	void main() {
		float x = vUv.x * 2.0 - 1.0;
		float y = vUv.y * 38.0;
		float t = clockTime;
		float wave = sin(y + t) * .042 + sin(y * 3.7 - t) * .018;
		float core = exp(-abs(x - wave) * 65.0);
		float glow = exp(-abs(x) * 4.2);
		float lace = 0.0;
		for (int i = 1; i <= 4; i++) {
			float k = float(i);
			float arc = sin(y * .35 + k * 7.0 + t * .6) * .12 * k;
			float eddy = sin(y * 1.9 + k + t) * .04;
			lace += exp(-abs(x - arc - eddy - wave) * 45.0);
		}
		float fade = smoothstep(0.0, .095, min(vUv.y, 1.0 - vUv.y));
		float shimmer = .8 + .2 * sin(y * 1.3 - t * 2.0);
		float light = glow * .26 + core * .76 + lace * .34 * (1.0 - salvage);
		gl_FragColor = vec4(mix(tint, vec3(1.0), core * .47), fade * shimmer * light);
		#include <colorspace_fragment>
	}
`;

export const createBeltVisuals = function (scene: Scene) {
	const root = new Group();
	root.visible = false;
	scene.add(root);
	const tint = new Color();
	const clockTime = { value: 0 };
	const salvage = { value: 0 };
	const veil = new Mesh(new PlaneGeometry(280, 1, 8, 90), new ShaderMaterial({
		uniforms: { tint: { value: tint }, clockTime, salvage },
		vertexShader: `
			uniform float clockTime;
			uniform float salvage;
			varying vec2 vUv;
			void main() {
				vUv = uv;
				vec3 crest = position;
				crest.z += (1.0 - salvage) * (18.0 * sin(uv.y * 19.0 + clockTime)
					+ 10.0 * cos(uv.y * 43.0 - uv.x * 7.0 - clockTime));
				gl_Position = projectionMatrix * modelViewMatrix * vec4(crest, 1.0);
			}
		`,
		fragmentShader, side: DoubleSide, transparent: true, depthWrite: false, blending: AdditiveBlending,
	}));
	veil.rotation.x = -Math.PI / 2;
	root.add(veil);

	const fragments = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial({ color: '#ffd47b' }), 65);
	const pose = new Object3D();
	for (let i = 0; i < fragments.count; i++) {
		const size = i % 5 === 0 ? 13 : 3;
		pose.position.set(Math.sin(i * 71) * 48, Math.cos(i * 13) * 25, (i - 32) * 19);
		pose.rotation.set(i * 4, i * 7, i);
		pose.scale.set(size * 1.65, size * .65, size);
		pose.updateMatrix();
		fragments.setMatrixAt(i, pose.matrix);
	}
	root.add(fragments);
	const update = function (state: State, reducedMotion: boolean) {
		const belt = state.voyage?.belt;
		root.visible = !!belt && !belt.resolved && (state.status === 'running' || state.status === 'fitting');
		if (!belt || !root.visible) return;
		root.position.set(belt.x, DECK_HEIGHT - 14, (belt.minY + belt.maxY) / 2);
		veil.scale.y = belt.maxY - belt.minY;
		tint.set(belt.salvage ? '#ffb342' : belt.kind === 'surge' ? '#b581ff' : '#ff5147');
		clockTime.value = reducedMotion ? 0 : state.time;
		salvage.value = belt.salvage ? 1 : 0;
		fragments.visible = belt.salvage;
		fragments.position.y = Math.sin(clockTime.value) * 6;
	};
	const dispose = function () {
		root.removeFromParent();
		veil.geometry.dispose();
		veil.material.dispose();
		fragments.dispose();
		fragments.geometry.dispose();
		fragments.material.dispose();
	};
	return { update, dispose };
};
