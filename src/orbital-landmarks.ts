import { BoxGeometry, BufferAttribute, Color, Group, Mesh, MeshBasicMaterial, OctahedronGeometry, type Quaternion, type Scene } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Fragments of industry, ice and the outer Crown. Bake facet lighting once
// per region; all three depth layers share one draw call in the active sky.
const buildLandmark = function (region: number) {
	const parts: (BoxGeometry | OctahedronGeometry)[] = [];
	const piece = function (x: number, y: number, z: number, w: number, h: number, d: number, roll: number, tint: string) {
		const geometry = region === 1 ? new OctahedronGeometry() : new BoxGeometry();
		geometry.scale(w, h, d).rotateY(region === 1 ? z * 0.72 : 0.53).rotateZ(roll).translate(x, y, z);
		const normals = geometry.getAttribute('normal');
		const colors = new BufferAttribute(new Float32Array(normals.count * 3), 3);
		const base = new Color(tint);
		for (let i = 0; i < normals.count; i++) {
			const light = 0.22 + Math.max(0, normals.getX(i)*0.64 + normals.getY(i)*0.7 + normals.getZ(i)*0.24);
			colors.setXYZ(i, base.r*light, base.g*light, base.b*light);
		}
		geometry.setAttribute('color', colors);
		parts.push(geometry);
	};
	for (let layer = 0; layer < 3; layer++) {
		const depth = 110 + layer*65;
		const x = (region === 0 ? -1 : 1) * (0.44 + 0.095*layer) * depth;
		const y = (0.29 - layer*0.22) * depth;
		if (region === 0) {
			piece(x, y, -depth, 1.1, 20, 1.6, 0, '#967652');
			piece(x, y, 2-depth, 2.3, 4.2, 2.6, 0, '#839296');
			piece(x, y, 3.5-depth, 1.7, 0.4, 0.4, 0, '#ffe299');
			for (const side of [-1, 1]) {
				for (let rib = 0; rib < 5; rib++) piece(x+side*(1.7+rib*2.6), y, 0.3-depth, 0.11, 15, 0.25, 0, '#a67b55');
				piece(x+side*12.8, y, 0.2-depth, 0.53, 15, 0.5, 0, '#d09150');
			}
			for (let i = -2; i <= 2; i++) {
				piece(x, y+i*3, -depth, 30, 0.36, 0.4, 0, '#bc8c57');
				for (const side of [-1, 1]) piece(x+side*7, y+i*3, -depth, 12, 2.7, 0.2, 0, i % 2 ? '#444357' : '#403b4a');
			}
		} else if (region === 1) {
			for (let i = 0; i < 36; i++) {
				const scale = 0.22 + 2.4 * Math.pow(Math.cos(i*19), 8);
				piece(x+Math.sin(i*13)*19, y+Math.cos(i*17)*14, -depth-i, scale, scale*3.5, scale, 0.7+Math.sin(i)*0.46, '#6595af');
			}
		} else {
			for (let i = -12; i <= 12; i++) {
				if (i === 4 || i === 5) continue;
				const angle = i*0.11 + layer*0.73;
				piece(x+19*Math.cos(angle), y+19*Math.sin(angle), -depth, i % 4 ? 1.3 : 6, 2, 3, angle, i % 4 ? '#618192' : '#bd9554');
				if (i % 4 === 0) piece(x+20*Math.cos(angle), y+20*Math.sin(angle), 2-depth, 3.5, 0.4, 1, angle, '#ffe097');
				piece(x+16*Math.cos(angle), y+16*Math.sin(angle), -depth, 0.4, 1.85, 1, angle, '#65d3c4');
			}
		}
	}
	const geometry = mergeGeometries(parts);
	for (const part of parts) part.dispose();
	if (!geometry) throw new Error('Unable to assemble orbital scenery');
	const mesh = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
	mesh.rotation.z = region === 0 ? -0.33 : 0.26;
	return mesh;
};

export const createOrbitalLandmarks = function (scene: Scene, bearing: Quaternion) {
	const root = new Group();
	root.quaternion.copy(bearing);
	const layers = [0, 1, 2].map(buildLandmark);
	root.add(...layers);
	scene.add(root);
	return function (region: number, travel: number) {
		for (const [index, layer] of layers.entries()) {
			layer.visible = index === region;
			if (layer.visible) layer.position.set(0, -travel*64, travel*24);
		}
	};
};
