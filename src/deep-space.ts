import { BackSide, BufferAttribute, BufferGeometry, Matrix3, Matrix4, Mesh, PerspectiveCamera, Points, Scene, ShaderMaterial, SphereGeometry, Vector3 } from 'three';
import { createOrbitalLandmarks } from './orbital-landmarks';
import { stackedTitle, viewFor, type View } from './projection';

// Celestial scenery has angular size, even though the tactical camera is
// orthographic. Only copy its orientation: travel, focus, zoom and UI offsets
// must not drag distant objects through space or rescale them with the fleet.
export const createDeepSpace = function () {
	const scene = new Scene();
	const camera = new PerspectiveCamera(50, 1, 1, 2000);
	const reference = viewFor(1440, 900).camera.quaternion;
	const scoutCamera = viewFor(1440, 900).camera;
	scoutCamera.position.set(-Math.SQRT2, 1, 0);
	scoutCamera.lookAt(0, 0, 0);
	const scout = scoutCamera.quaternion;
	const landmarks = createOrbitalLandmarks(scene, scout);
	const uniforms = {
		bearing: { value: new Matrix3() },
		planetDirection: { value: new Vector3() },
		planetRadius: { value: 0.27 },
		moon: { value: new Vector3() },
		region: { value: 0 },
		title: { value: false },
	};
	const rotation = new Matrix4();
	const material = new ShaderMaterial({
		side: BackSide, depthWrite: false, uniforms,
		vertexShader: `varying vec3 vDirection;
		void main() { vDirection = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
		fragmentShader: `varying vec3 vDirection;
		uniform vec3 planetDirection;
		uniform float planetRadius;
		uniform mat3 bearing;
		uniform vec3 moon;
		uniform int region;
		uniform bool title;
		float hash(vec3 p) {
			p = fract(p * vec3(0.1031,0.1030,0.0973));
			p += dot(p,p.yzx+33.33);
			return fract((p.x+p.y)*p.z);
		}
		float noise(vec3 p) {
			vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
			return mix(
				mix(mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
				mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0)), f.x), f.y), f.z);
		}
		float cloud(vec3 p) { return noise(p) * 0.53 + noise(p * 2.07) * 0.27 + noise(p * 4.13) * 0.13 + noise(p * 8.3) * 0.07; }
		void main() {
			vec3 direction = bearing * normalize(vDirection);
			bool amber = region == 0;
			bool violet = region == 1;
			vec3 haze = amber ? vec3(0.32,0.093,0.029) : violet ? vec3(0.136,0.075,0.31) : vec3(0.018,0.14,0.18);
			vec3 air = amber ? vec3(1.0,0.49,0.18) : violet ? vec3(0.46,0.70,1.0) : vec3(0.26,0.85,1.0);
			vec3 sun = normalize(vec3(0.84,0.47,0.15));
			float gas = cloud(direction * 3.2 + vec3(7.1,2.8,5.3+float(region)));
			float dust = cloud(direction * 10.0 + gas * 2.7);
			float lane = direction.y - direction.x * (violet ? -0.5 : 0.35) + gas*0.46 - 0.36;
			float band = exp(-lane*lane*16.0);
			vec3 color = vec3(0.002,0.005,0.012) + haze * (gas*0.10 + band*pow(dust,3.0)*(title ? 1.85 : 0.92));
			color += vec3(0.20,0.093,0.04)*pow(dust,5.0)*(1.0-band);
			float along = dot(direction, planetDirection);
			float discriminant = along * along - (1.0 - planetRadius * planetRadius);
			float edgeWidth = fwidth(discriminant);
			float limb = abs(length(direction - planetDirection*along) - planetRadius);
			vec3 rim = direction - planetDirection * along;
			float day = max(dot(rim,sun) / max(length(rim),0.00001),0.0);
			if (along > 0.0) color += air * (exp(-limb*170.0)*0.52 + exp(-limb*29.0)*0.068) * (0.14+day);
			float hit = 100.0;
			if (along > 0.0 && discriminant > 0.0) {
				hit = along - sqrt(discriminant);
				vec3 normal = normalize(direction * hit - planetDirection);
				float light = max(dot(normal, sun), 0.0);
				float terrain = cloud(normal * 5.5 + vec3(12.4,4.1,3.7));
				float swirls = cloud(normal * 14.0 + terrain * 3.0);
				float detail = noise(normal * 92.0 + swirls*6.0);
				float land = smoothstep(0.49,0.55,terrain + detail*0.045);
				vec3 surface = mix(vec3(0.014,0.073,0.13),vec3(0.12,0.25,0.23),land);
				if (amber) {
					float belts = dot(normal,normalize(vec3(-0.27,1.0,0.13))) + swirls*0.08;
					surface = mix(vec3(0.18,0.038,0.012),vec3(0.58,0.33,0.13),0.44+0.25*sin(belts*39.0)+0.16*sin(belts*116.0)+detail*0.11);
				}
				if (violet) surface = mix(vec3(0.083,0.044,0.15),vec3(0.33,0.48,0.62),smoothstep(0.42,0.60,terrain+swirls*0.1));
				surface += vec3(0.34,0.39,0.41) * smoothstep(0.55,0.79,swirls+detail*0.055);
				vec3 planet = surface * (0.032 + light * (title ? 1.15 : 0.66));
				planet += air * pow(1.0 - max(dot(normal,-direction),0.0),4.0) * (0.06+light);
				if (region == 2) planet += vec3(0.91,0.46,0.14)*smoothstep(0.8,0.96,detail)*land*(1.0-smoothstep(0.0,0.25,light));
				color = mix(color, planet, smoothstep(0.0,max(edgeWidth,0.00001),discriminant));
			}
			// Intersect the tilted ring plane and depth-test the far half against the globe.
			if (amber || region == 2) {
				vec3 axis = normalize(vec3(-0.31,1.0,0.64));
				float denom = dot(direction,axis);
				float t = dot(planetDirection,axis) / (abs(denom)<0.0001 ? 0.0001 : denom);
				if (t > 0.0 && t < hit) {
					float r = length(direction*t - planetDirection)/planetRadius;
					float threads = 0.52 + 0.13*sin(r*253.0) + 0.17*sin(r*57.0);
					float ring = smoothstep(1.18,1.22,r)*(1.0-smoothstep(1.79,1.83,r))*smoothstep(0.014,0.024,abs(r-1.59));
					color = mix(color, vec3(0.52,0.39,0.21), ring*threads*(title ? 0.73 : 0.46));
				}
			}
			float m = dot(direction,moon);
			float d = m*m - (1.0-0.0036);
			if (m > 0.0 && d > 0.0) {
				vec3 n = normalize(direction*(m-sqrt(d))-moon);
				color = vec3(0.006,0.012,0.022) + air*(0.11+cloud(n*5.0)*0.24)*max(dot(n,sun),0.0);
			}
			gl_FragColor = vec4(color * (title ? 1.0 : 0.64), 1.0);
			#include <colorspace_fragment>
		}`,
	});
	const vista = new Mesh(new SphereGeometry(1000, 32, 16), material);
	vista.name = 'Distant planetary horizon'; vista.frustumCulled = false; vista.renderOrder = -100; scene.add(vista);
	// Distribute fixed directions over the whole sky, with no wrapping at an
	// azimuth seam and no regeneration when the camera or convoy moves.
	for (let layer = 0; layer < 3; layer++) {
		const positions: number[] = [];
		const count = 1600;
		const direction = new Vector3();
		for (let index = 0; index < count; index++) {
			const y = 1 - 2 * (index + 0.5) / count;
			const radius = Math.sqrt(1 - y * y);
			const angle = index * Math.PI * (3 - Math.sqrt(5)) + layer * 2.1;
			direction.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
			positions.push(direction.x * 900, direction.y * 900, direction.z * 900);
		}
		const geometry = new BufferGeometry(); geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
		const stars = new Points(geometry, new ShaderMaterial({
			uniforms, depthWrite: false,
			vertexShader: `uniform mat3 bearing;
			uniform vec3 planetDirection, moon;
			uniform float planetRadius;
			void main() {
				vec3 ray = bearing * normalize(position);
				bool hidden = dot(ray,planetDirection) > sqrt(1.0-planetRadius*planetRadius) || dot(ray,moon) > sqrt(1.0-0.0036);
				gl_Position = hidden ? vec4(2.0,2.0,2.0,1.0) : projectionMatrix * modelViewMatrix * vec4(position,1.0);
				gl_PointSize = ${layer === 2 ? '1.6' : '1.0'};
			}`,
			fragmentShader: `void main() { gl_FragColor = vec4(${layer === 2 ? '0.72,0.80,0.82' : '0.31,0.40,0.46'},1.0); }`,
		}));
		stars.name = `Distant stars ${layer + 1}`; scene.add(stars);
	}
	return {
		scene, camera,
		update: function (view: View, passage = -1, cinematic = false, progress = 0, reducedMotion = false) {
			const aspect = view.width / Math.max(1, view.height);
			if (camera.aspect !== aspect) { camera.aspect = aspect; camera.updateProjectionMatrix(); }
			camera.quaternion.copy(view.camera.quaternion); camera.updateMatrixWorld(true);
			const region = cinematic || passage < 0 ? 2 : Math.min(2, Math.floor(passage / 4));
			uniforms.region.value = region;
			uniforms.title.value = cinematic;
			const orientation = cinematic ? camera.quaternion : passage >= 0 ? scout : reference;
			uniforms.bearing.value.setFromMatrix4(rotation.makeRotationFromQuaternion(orientation)).transpose();
			const mobile = stackedTitle(view);
			const direction = uniforms.planetDirection.value;
			if (cinematic) direction.set((mobile ? -0.32 : 0.014) * aspect, mobile ? 0.39 : 0.33, -1);
			else if (passage < 0) direction.set(0.61, 0.41, -1);
			else direction.set((region === 0 ? 0.39 : -0.42) * Math.min(1, aspect + 0.16), region === 1 ? -0.32 : 0.34, -1);
			direction.normalize();
			uniforms.planetRadius.value = cinematic ? (mobile ? 0.139 : 0.237) : region === 1 ? 0.34 : region === 0 ? 0.205 : 0.27;
			// The closer satellite crosses the distant sky over a passage group.
			const travel = passage < 0 || cinematic || reducedMotion ? 0 : progress * 3 - region;
			landmarks(passage < 0 || cinematic ? -1 : region, travel);
			uniforms.moon.value.set(cinematic ? (mobile ? -0.48 : 0.155)*aspect : (region === 0 ? -1 : 1)*(0.29+travel*0.16), cinematic ? (mobile ? 0.1 : 0.40) : 0.24-travel*0.34, -1).normalize();
		},
	};
};
