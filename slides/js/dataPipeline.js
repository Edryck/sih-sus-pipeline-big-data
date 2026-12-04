import * as THREE from "three";
import { PALETTE, createGlowPointsMaterial, createPointsGeometry, createFlowTubeMaterial } from "./materials.js";

export function arcCurve(from, to, lift = 2, sag = 0) {
  const mid = from.clone().lerp(to, 0.5);
  mid.y += lift;
  const a = from.clone().lerp(mid, 0.5);
  a.y += sag;
  const b = mid.clone().lerp(to, 0.5);
  b.y += sag;
  return new THREE.CatmullRomCurve3([from.clone(), a, mid, b, to.clone()]);
}

export function createFlowTube(curve, { color = PALETTE.cyan, radius = 0.03, opacity = 0.9, speed = 0.6, density = 6, segments = 120 } = {}) {
  const material = createFlowTubeMaterial({ color, opacity, speed, density });
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, segments, radius, 8, false), material);
  mesh.userData.reveal = material.uniforms.uReveal;
  return mesh;
}

export class FlowStream {
  constructor(curves, { count = 400, size = 7, color = PALETTE.cyan, speed = 0.12, jitter = 0.08, colors = null, opacity = 1 } = {}) {
    this.curves = Array.isArray(curves) ? curves : [curves];
    this.count = count;
    this.speed = speed;
    this.jitter = jitter;
    this.progress = new Float32Array(count);
    this.curveIndex = new Uint16Array(count);
    this.speeds = new Float32Array(count);
    this.offsets = new Float32Array(count * 3);
    const positions = new Float32Array(count * 3);
    const scales = new Float32Array(count);
    const colorArray = new Float32Array(count * 3);
    const tmp = new THREE.Color();
    for (let i = 0; i < count; i++) {
      this.progress[i] = Math.random();
      this.curveIndex[i] = i % this.curves.length;
      this.speeds[i] = speed * (0.7 + Math.random() * 0.6);
      this.offsets[i * 3] = (Math.random() - 0.5) * jitter;
      this.offsets[i * 3 + 1] = (Math.random() - 0.5) * jitter;
      this.offsets[i * 3 + 2] = (Math.random() - 0.5) * jitter;
      scales[i] = 0.5 + Math.random() * 0.9;
      tmp.set(colors ? colors[this.curveIndex[i] % colors.length] : 0xffffff);
      colorArray[i * 3] = tmp.r;
      colorArray[i * 3 + 1] = tmp.g;
      colorArray[i * 3 + 2] = tmp.b;
    }
    this.geometry = createPointsGeometry(positions, { scales, colors: colorArray });
    this.material = createGlowPointsMaterial({ color: colors ? 0xffffff : color, size, opacity, vertexColors: true, twinkle: 0.2 });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.flowRate = 1;
    this.point = new THREE.Vector3();
    this.update(0);
  }

  update(dt) {
    const positions = this.geometry.attributes.position.array;
    for (let i = 0; i < this.count; i++) {
      this.progress[i] = (this.progress[i] + dt * this.speeds[i] * this.flowRate) % 1;
      this.curves[this.curveIndex[i]].getPointAt(this.progress[i], this.point);
      positions[i * 3] = this.point.x + this.offsets[i * 3];
      positions[i * 3 + 1] = this.point.y + this.offsets[i * 3 + 1];
      positions[i * 3 + 2] = this.point.z + this.offsets[i * 3 + 2];
    }
    this.geometry.attributes.position.needsUpdate = true;
  }

  set opacity(value) {
    this.material.uniforms.uOpacity.value = value;
  }

  get opacity() {
    return this.material.uniforms.uOpacity.value;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}

export class InstancedTravelers {
  constructor(geometry, material, curves, { count = 60, speed = 0.08, scale = 1, spin = 1, onProgress = null } = {}) {
    this.curves = Array.isArray(curves) ? curves : [curves];
    this.mesh = new THREE.InstancedMesh(geometry, material, count);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.count = count;
    this.speed = speed;
    this.scale = scale;
    this.spin = spin;
    this.onProgress = onProgress;
    this.progress = Float32Array.from({ length: count }, (_, i) => i / count + Math.random() * 0.02);
    this.seeds = Float32Array.from({ length: count }, () => Math.random());
    this.dummy = new THREE.Object3D();
    this.flowRate = 1;
    this.update(0, 0);
  }

  update(dt, elapsed) {
    for (let i = 0; i < this.count; i++) {
      this.progress[i] = (this.progress[i] + dt * this.speed * this.flowRate) % 1;
      const curve = this.curves[i % this.curves.length];
      const p = this.progress[i];
      curve.getPointAt(p, this.dummy.position);
      const fade = Math.min(1, p * 10, (1 - p) * 10);
      const s = this.scale * fade;
      this.dummy.scale.set(s, s, s);
      this.dummy.rotation.set(Math.sin(elapsed + this.seeds[i] * 6) * 0.3 * this.spin, elapsed * this.spin * (0.5 + this.seeds[i]), 0);
      if (this.onProgress) this.onProgress(this.dummy, p, i, this.seeds[i]);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export function createConveyor({ length = 22, width = 1.6, rollers = 44 } = {}) {
  const group = new THREE.Group();
  const frameMaterial = new THREE.MeshStandardMaterial({ color: 0x15263a, metalness: 0.7, roughness: 0.35 });
  const beltMaterial = new THREE.MeshStandardMaterial({ color: 0x0b1420, metalness: 0.2, roughness: 0.8, emissive: PALETTE.blue, emissiveIntensity: 0.05 });
  const belt = new THREE.Mesh(new THREE.BoxGeometry(length, 0.06, width), beltMaterial);
  belt.position.y = 1.0;
  group.add(belt);
  for (const z of [-width / 2 - 0.08, width / 2 + 0.08]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(length, 0.22, 0.08), frameMaterial);
    rail.position.set(0, 1.02, z);
    group.add(rail);
    const glow = new THREE.Mesh(new THREE.BoxGeometry(length, 0.015, 0.015), new THREE.MeshBasicMaterial({ color: PALETTE.cyan }));
    glow.position.set(0, 1.14, z);
    group.add(glow);
  }
  const roller = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.08, width, 12), frameMaterial, rollers);
  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Matrix4().makeRotationX(Math.PI / 2);
  for (let i = 0; i < rollers; i++) {
    matrix.makeTranslation(-length / 2 + (i + 0.5) * (length / rollers), 0.9, 0).multiply(rotation);
    roller.setMatrixAt(i, matrix);
  }
  group.add(roller);
  const legGeometry = new THREE.BoxGeometry(0.1, 0.9, 0.1);
  for (let x = -length / 2 + 1; x <= length / 2 - 1; x += 3.5) {
    for (const z of [-width / 2, width / 2]) {
      const leg = new THREE.Mesh(legGeometry, frameMaterial);
      leg.position.set(x, 0.45, z);
      group.add(leg);
    }
  }
  group.userData.surfaceY = 1.04;
  return group;
}
