import * as THREE from "three";
import { PALETTE, standard, emissiveBasic, createHologramMaterial, lineMaterial } from "./materials.js";
import { documentTexture, fileTexture, tableTexture, jsonTexture, windowsTexture, screenTexture, FONTS } from "./textures.js";

export function edges(mesh, color = PALETTE.cyan, opacity = 0.7) {
  const line = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 25), lineMaterial(color, opacity));
  line.position.copy(mesh.position);
  line.rotation.copy(mesh.rotation);
  line.scale.copy(mesh.scale);
  return line;
}

export function createDocumentMesh(count) {
  const geometry = new THREE.BoxGeometry(0.7, 0.96, 0.02);
  const front = new THREE.MeshStandardMaterial({ map: documentTexture(), emissive: 0x4fb7e8, emissiveMap: documentTexture(), emissiveIntensity: 0.55, roughness: 0.6, metalness: 0.1 });
  const side = standard(PALETTE.navy, { emissive: PALETTE.blue, emissiveIntensity: 0.3 });
  const mesh = new THREE.InstancedMesh(geometry, [side, side, side, side, front, front], count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return mesh;
}

export function createFileCard(label, color = "#42a5d8", size = 1) {
  const texture = fileTexture(label, color);
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide, depthWrite: false });
  return new THREE.Mesh(new THREE.PlaneGeometry(0.8 * size, 1.0 * size), material);
}

export function createHospital({ scale = 1, accent = PALETTE.green } = {}) {
  const group = new THREE.Group();
  const windows = windowsTexture();
  const wallMaterial = new THREE.MeshStandardMaterial({ color: 0x14263a, emissive: 0xffffff, emissiveMap: windows, emissiveIntensity: 0.9, roughness: 0.7, map: windows });
  const capMaterial = standard(0x1b2e44, { roughness: 0.5, metalness: 0.4 });
  const main = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.6, 1.4), [capMaterial, capMaterial, capMaterial, capMaterial, wallMaterial, wallMaterial]);
  main.position.y = 0.8;
  const tower = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.8, 1.0), [wallMaterial, wallMaterial, capMaterial, capMaterial, wallMaterial, wallMaterial]);
  tower.position.set(0.5, 1.4, 0);
  const crossMaterial = emissiveBasic(accent);
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.56, 0.06), crossMaterial);
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.16, 0.06), crossMaterial);
  const cross = new THREE.Group();
  cross.add(crossV, crossH);
  cross.position.set(0.5, 2.4, 0.53);
  const heliPad = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.04, 28), emissiveBasic(PALETTE.cyan, 0.5));
  heliPad.position.set(0.5, 2.83, 0);
  group.add(main, tower, cross, heliPad, edges(main, PALETTE.blue, 0.5), edges(tower, PALETTE.blue, 0.5));
  group.scale.setScalar(scale);
  return group;
}

export function createBed() {
  const group = new THREE.Group();
  const frameMaterial = standard(0x5d6b7a, { metalness: 0.7, roughness: 0.35 });
  const mattressMaterial = standard(0x7d8c9c, { roughness: 0.9, metalness: 0 });
  const sheetMaterial = standard(PALETTE.blue, { roughness: 0.8, emissive: PALETTE.blue, emissiveIntensity: 0.15 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.08, 2.1), frameMaterial);
  base.position.y = 0.55;
  const mattress = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.16, 1.96), mattressMaterial);
  mattress.position.y = 0.67;
  const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.06, 1.2), sheetMaterial);
  sheet.position.set(0, 0.76, 0.36);
  const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.1, 0.32), mattressMaterial);
  pillow.position.set(0, 0.8, -0.74);
  const head = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.7, 0.06), frameMaterial);
  head.position.set(0, 0.9, -1.04);
  const foot = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.4, 0.06), frameMaterial);
  foot.position.set(0, 0.75, 1.04);
  group.add(base, mattress, sheet, pillow, head, foot);
  const legGeometry = new THREE.CylinderGeometry(0.03, 0.03, 0.55, 8);
  for (const [x, z] of [[-0.44, -0.98], [0.44, -0.98], [-0.44, 0.98], [0.44, 0.98]]) {
    const leg = new THREE.Mesh(legGeometry, frameMaterial);
    leg.position.set(x, 0.27, z);
    group.add(leg);
  }
  const monitorPole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.5, 8), frameMaterial);
  monitorPole.position.set(0.62, 0.75, -0.9);
  const monitor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.04), standard(0x0c1520, { emissive: PALETTE.green, emissiveIntensity: 0.25 }));
  monitor.position.set(0.62, 1.5, -0.9);
  const pulse = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.16), emissiveBasic(PALETTE.green, 0.9));
  pulse.position.set(0.62, 1.5, -0.877);
  group.add(monitorPole, monitor, pulse);
  group.userData.pulse = pulse;
  return group;
}

export function createServerRack({ units = 10, color = PALETTE.blue, ledColor = PALETTE.green, label } = {}) {
  const group = new THREE.Group();
  const height = units * 0.26 + 0.3;
  const shellMaterial = standard(0x0d1724, { metalness: 0.6, roughness: 0.35 });
  const shell = new THREE.Mesh(new THREE.BoxGeometry(1.2, height, 1.1), shellMaterial);
  shell.position.y = height / 2;
  group.add(shell, edges(shell, color, 0.55));
  const bladeMaterial = standard(0x132235, { metalness: 0.5, roughness: 0.4, emissive: color, emissiveIntensity: 0.06 });
  const blades = new THREE.InstancedMesh(new THREE.BoxGeometry(1.04, 0.2, 0.04), bladeMaterial, units);
  const leds = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.05, 0.02), new THREE.MeshBasicMaterial({ color: 0xffffff }), units * 3);
  const matrix = new THREE.Matrix4();
  const ledColorObject = new THREE.Color(ledColor);
  for (let i = 0; i < units; i++) {
    const y = 0.25 + i * 0.26;
    matrix.makeTranslation(0, y, 0.56);
    blades.setMatrixAt(i, matrix);
    for (let k = 0; k < 3; k++) {
      matrix.makeTranslation(0.3 + k * 0.08, y, 0.585);
      leds.setMatrixAt(i * 3 + k, matrix);
      leds.setColorAt(i * 3 + k, ledColorObject);
    }
  }
  group.add(blades, leds);
  group.userData.leds = leds;
  group.userData.ledColor = ledColorObject;
  group.userData.height = height;
  if (label) group.userData.label = label;
  return group;
}

export function flickerLeds(rack, rate = 0.15) {
  const leds = rack.userData.leds;
  if (!leds) return;
  const off = new THREE.Color(0x0c1a26);
  for (let i = 0; i < leds.count; i++) {
    if (Math.random() < rate) leds.setColorAt(i, Math.random() > 0.35 ? rack.userData.ledColor : off);
  }
  leds.instanceColor.needsUpdate = true;
}

export function createWorkstation() {
  const group = new THREE.Group();
  const deskMaterial = standard(0x1a2b3f, { metalness: 0.3, roughness: 0.5 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.08, 1.4), deskMaterial);
  top.position.y = 1.0;
  group.add(top, edges(top, PALETTE.blue, 0.4));
  for (const x of [-1.5, 1.5]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.0, 1.2), deskMaterial);
    leg.position.set(x, 0.5, 0);
    group.add(leg);
  }
  const screen = screenTexture((ctx, w, h) => {
    ctx.fillStyle = "#5ad6a0";
    ctx.font = `500 26px ${FONTS.mono}`;
    ctx.fillText("$ spark-submit --master local[*]", 26, 60);
    ctx.fillStyle = "#c9d3de";
    ctx.font = `400 22px ${FONTS.mono}`;
    const lines = ["SparkSession: local[*] · 8 cores", "read parquet  silver/sih_rd", "groupBy(uf_residencia, cid_capitulo)", "count()", "stage 2/2  ██████████  100%"];
    lines.forEach((line, i) => ctx.fillText(line, 26, 120 + i * 46));
    ctx.fillStyle = "#53d9e8";
    ctx.fillRect(26, h - 50, 14, 26);
  }, "workstation-screen");
  const monitor = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.15, 0.06), standard(0x0a121c, { metalness: 0.5 }));
  monitor.position.set(-0.2, 1.75, -0.3);
  const display = new THREE.Mesh(new THREE.PlaneGeometry(1.78, 1.04), new THREE.MeshBasicMaterial({ map: screen }));
  display.position.set(-0.2, 1.75, -0.266);
  const stand = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.1), deskMaterial);
  stand.position.set(-0.2, 1.25, -0.3);
  const tower = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.1, 1.1), standard(0x0d1724, { metalness: 0.6, roughness: 0.3 }));
  tower.position.set(1.15, 1.6, -0.1);
  const towerGlow = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.9, 0.04), emissiveBasic(PALETTE.cyan));
  towerGlow.position.set(0.89, 1.6, 0.46);
  const cpuGroup = new THREE.Group();
  const coreMaterial = emissiveBasic(PALETTE.green, 0.85);
  for (let i = 0; i < 8; i++) {
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), coreMaterial);
    core.position.set(0.89 - 0.02, 1.3 + Math.floor(i / 2) * 0.14, 0.18 + (i % 2) * 0.16);
    cpuGroup.add(core);
  }
  group.add(monitor, display, stand, tower, towerGlow, edges(tower, PALETTE.blue, 0.5), cpuGroup);
  group.userData.cores = cpuGroup.children;
  return group;
}

export function createDatabaseStack({ color = PALETTE.blue, radius = 1.4, layers = 3, layerHeight = 0.62 } = {}) {
  const group = new THREE.Group();
  const bodyMaterial = standard(0x0f1d2e, { metalness: 0.55, roughness: 0.3, emissive: color, emissiveIntensity: 0.08 });
  const rimMaterial = emissiveBasic(color, 0.9);
  for (let i = 0; i < layers; i++) {
    const disk = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, layerHeight, 64), bodyMaterial);
    disk.position.y = i * (layerHeight + 0.12) + layerHeight / 2;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.025, 8, 96), rimMaterial);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = disk.position.y + layerHeight / 2;
    group.add(disk, rim);
  }
  group.userData.height = layers * (layerHeight + 0.12);
  return group;
}

export function createTableBlock({ title, subtitle, columns, color = "#53d9e8", width = 2.6, depth = 0.22, emissive = PALETTE.cyan }) {
  const { texture, aspect } = tableTexture({ title, subtitle, columns, color });
  const height = width * aspect;
  const face = new THREE.MeshBasicMaterial({ map: texture, transparent: true });
  const side = standard(0x0c1624, { emissive, emissiveIntensity: 0.18, metalness: 0.4, roughness: 0.4 });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), [side, side, side, side, face, side]);
  const group = new THREE.Group();
  group.add(mesh, edges(mesh, emissive, 0.6));
  group.userData.size = { width, height };
  return group;
}

export function createJsonDocument(lines, { width = 2.4, accent = "#9279dc" } = {}) {
  const { texture, aspect } = jsonTexture(lines, { accent });
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, width * aspect), material);
  mesh.userData.size = { width, height: width * aspect };
  return mesh;
}

export function createParquetBlock({ columns = 6, height = 1.2, colorA = PALETTE.green, colorB = PALETTE.cyan } = {}) {
  const group = new THREE.Group();
  const columnWidth = 0.16;
  for (let i = 0; i < columns; i++) {
    const color = new THREE.Color(colorA).lerp(new THREE.Color(colorB), i / (columns - 1));
    const bar = new THREE.Mesh(new THREE.BoxGeometry(columnWidth, height, 0.5), standard(color, { emissive: color, emissiveIntensity: 0.35, metalness: 0.2, roughness: 0.4 }));
    bar.position.x = (i - (columns - 1) / 2) * (columnWidth + 0.03);
    group.add(bar);
  }
  return group;
}

export function createFrameGate({ width = 3, height = 3, color = PALETTE.cyan, thickness = 0.1 } = {}) {
  const group = new THREE.Group();
  const material = standard(0x13243a, { metalness: 0.7, roughness: 0.3, emissive: color, emissiveIntensity: 0.25 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(width, thickness, thickness * 2), material);
  top.position.y = height;
  const left = new THREE.Mesh(new THREE.BoxGeometry(thickness, height, thickness * 2), material);
  left.position.set(-width / 2, height / 2, 0);
  const right = left.clone();
  right.position.x = width / 2;
  const scan = new THREE.Mesh(new THREE.PlaneGeometry(width - thickness, height - thickness), createHologramMaterial({ color, opacity: 0.28 }));
  scan.position.y = height / 2;
  const beam = new THREE.Mesh(new THREE.BoxGeometry(width - thickness, 0.03, 0.03), emissiveBasic(color));
  beam.position.y = height / 2;
  group.add(top, left, right, scan, beam);
  group.userData.beam = beam;
  group.userData.height = height;
  return group;
}

export function createStarfield(count = 2500, radius = 400, minRadius = 120) {
  const positions = new Float32Array(count * 3);
  const scales = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const r = minRadius + Math.random() * (radius - minRadius);
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi);
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    scales[i] = 0.4 + Math.random() * Math.random() * 2.2;
  }
  return { positions, scales };
}

export function createCoreReactor({ color = PALETTE.cyan, radius = 1.2 } = {}) {
  const group = new THREE.Group();
  const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(radius, 1), new THREE.MeshBasicMaterial({ color, wireframe: true, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
  const inner = new THREE.Mesh(new THREE.IcosahedronGeometry(radius * 0.55, 3), standard(0x0b1622, { emissive: color, emissiveIntensity: 0.8, roughness: 0.2 }));
  const ringA = new THREE.Mesh(new THREE.TorusGeometry(radius * 1.45, 0.02, 8, 128), emissiveBasic(color, 0.8));
  const ringB = ringA.clone();
  ringA.rotation.x = Math.PI / 2;
  ringB.rotation.set(Math.PI / 3, 0, Math.PI / 5);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.15, 32, 32), createHologramMaterial({ color, opacity: 0.25, scan: 0 }));
  group.add(shell, inner, ringA, ringB, halo);
  group.userData.spin = [shell, ringA, ringB];
  return group;
}

export function spinCore(core, dt) {
  const [shell, ringA, ringB] = core.userData.spin;
  shell.rotation.y += dt * 0.25;
  shell.rotation.x += dt * 0.1;
  ringA.rotation.z += dt * 0.6;
  ringB.rotation.y += dt * 0.4;
}
