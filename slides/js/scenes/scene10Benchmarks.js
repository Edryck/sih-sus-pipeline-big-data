import * as THREE from "three";
import { Stage } from "./stage.js";
import { edges } from "../models.js";
import { PALETTE, createGridFloor, standard, emissiveBasic, createHologramMaterial } from "../materials.js";
import { fadeLabels, popIn } from "../transitions.js";
import { BenchmarkPanel } from "../benchmarks.js";
import { EXPERIMENTS } from "../data/benchmarkData.js";

const CENTER = new THREE.Vector3(-5, 0, 0);
const RADIUS = 9;

function glyph(type) {
  const group = new THREE.Group();
  const mat = (color, intensity = 0.3) => standard(color, { emissive: color, emissiveIntensity: intensity, metalness: 0.4, roughness: 0.3 });
  const box = (w, h, d, color, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  switch (type) {
    case "scale":
      [0.4, 0.8, 1.3].forEach((h, i) => box(0.28, h, 0.28, [PALETTE.red, PALETTE.green, PALETTE.blue][i], (i - 1) * 0.38, h / 2));
      break;
    case "nodes":
      for (let i = 0; i < 4; i++) box(0.3, 0.3, 0.3, PALETTE.cyan, Math.cos(i * 1.57) * 0.5, 0.6, Math.sin(i * 1.57) * 0.5);
      box(0.36, 0.36, 0.36, PALETTE.ice, 0, 0.6, 0);
      break;
    case "schema":
      for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) box(0.3, 0.08, 0.04, r === 0 ? PALETTE.cyan : PALETTE.gray, (c - 1) * 0.34, 0.3 + r * 0.24, 0);
      break;
    case "format":
      box(0.9, 0.9, 0.2, PALETTE.gray, 0, 0.5, -0.3);
      for (let i = 0; i < 5; i++) box(0.12, 0.6, 0.12, PALETTE.green, (i - 2) * 0.16, 0.35, 0.3);
      break;
    case "layers": {
      const silver = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.18, 32), standard(PALETTE.silver, { metalness: 0.9, roughness: 0.2 }));
      silver.position.y = 0.3;
      const gold = new THREE.Mesh(new THREE.OctahedronGeometry(0.4), standard(PALETTE.gold, { metalness: 1, roughness: 0.15, emissive: PALETTE.gold, emissiveIntensity: 0.3 }));
      gold.position.y = 0.95;
      group.add(silver, gold);
      break;
    }
    case "join": {
      const a = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.06, 12, 48), mat(PALETTE.purple));
      const b = a.clone();
      a.position.set(-0.2, 0.7, 0);
      b.position.set(0.2, 0.7, 0);
      b.rotation.y = Math.PI / 2;
      group.add(a, b);
      break;
    }
    case "cache": {
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 24), mat(PALETTE.red, 0.8));
      core.position.y = 0.7;
      const cage = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 0), new THREE.MeshBasicMaterial({ color: PALETTE.gray, wireframe: true }));
      cage.position.y = 0.7;
      group.add(core, cage);
      break;
    }
    case "shuffle":
      for (let i = 0; i < 14; i++) box(0.14, 0.14, 0.14, i % 2 ? PALETTE.cyan : PALETTE.purple, Math.sin(i * 2.3) * 0.5, 0.3 + (i % 5) * 0.2, Math.cos(i * 1.7) * 0.5);
      break;
    case "engines":
      [PALETTE.blue, PALETTE.green, PALETTE.purple].forEach((color, i) => {
        const c = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.5 + i * 0.25, 24), mat(color));
        c.position.set((i - 1) * 0.45, 0.25 + i * 0.12, 0);
        group.add(c);
      });
      break;
    case "network": {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.03, 8, 64), emissiveBasic(PALETTE.green));
      ring.position.y = 0.7;
      ring.rotation.x = Math.PI / 2;
      const earth = new THREE.Mesh(new THREE.SphereGeometry(0.32, 24, 24), mat(PALETTE.blue, 0.3));
      earth.position.y = 0.7;
      group.add(ring, earth);
      break;
    }
    case "load": {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.45, 24), mat(PALETTE.cyan));
      cone.rotation.x = Math.PI;
      cone.position.y = 1.15;
      const db = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.5, 32), mat(PALETTE.blue, 0.3));
      db.position.y = 0.35;
      group.add(cone, db);
      break;
    }
    case "index":
      for (let i = 0; i < 4; i++) box(0.7, 0.12, 0.5, i === 2 ? PALETTE.green : PALETTE.gray, 0, 0.2 + i * 0.16, 0);
      box(0.08, 0.2, 0.1, PALETTE.green, 0.36, 0.56, 0.2);
      break;
    default:
      box(0.5, 0.5, 0.5, PALETTE.cyan, 0, 0.5);
  }
  return group;
}

export class SceneBenchmarks extends Stage {
  static meta = { name: "Benchmarks: 12 experimentos", layout: "top-left" };

  constructor(ctx) {
    super(ctx);
    this.environment.fog = { color: 0x080c12, density: 0.02 };
    this.copyAt = 2;
    this.hold = 14;
    this.interactive = true;
  }

  build() {
    this.addLights({ key: 1.4, rim: 1.4 });
    this.group.add(createGridFloor({ color: PALETTE.blue, opacity: 0.3, cell: 1, fade: 45 }));
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.6, 0.3, 64), standard(0x0f1d2e, { metalness: 0.7, roughness: 0.3, emissive: PALETTE.cyan, emissiveIntensity: 0.06 }));
    hub.position.copy(CENTER).setY(0.15);
    const hubHolo = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 4, 48, 1, true), createHologramMaterial({ color: PALETTE.cyan, opacity: 0.15 }));
    hubHolo.position.copy(CENTER).setY(2.3);
    this.group.add(hub, hubHolo, edges(hub, PALETTE.cyan, 0.5));

    this.stations = EXPERIMENTS.map((experiment, i) => {
      const angle = (i / EXPERIMENTS.length) * Math.PI * 2 + Math.PI / 2;
      const group = new THREE.Group();
      const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1, 1, 6), standard(0x122338, { metalness: 0.7, roughness: 0.3, emissive: PALETTE.blue, emissiveIntensity: 0.08 }));
      pedestal.position.y = 0.5;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.025, 6, 6), new THREE.MeshBasicMaterial({ color: PALETTE.cyan, transparent: true, opacity: 0.35 }));
      ring.rotation.x = Math.PI / 2;
      ring.rotation.z = Math.PI / 6;
      ring.position.y = 1.02;
      const icon = glyph(experiment.glyph);
      icon.position.y = 1.05;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 4, 6, 1, true), createHologramMaterial({ color: PALETTE.cyan, opacity: 0 }));
      beam.position.y = 3;
      group.add(pedestal, ring, icon, beam, edges(pedestal, PALETTE.blue, 0.45));
      group.position.set(CENTER.x + Math.cos(angle) * RADIUS, 0, CENTER.z + Math.sin(angle) * RADIUS);
      group.userData = { id: experiment.id, icon, ring, beam, angle };
      pedestal.userData.stationId = experiment.id;
      this.group.add(group);
      const label = this.label(group, `${experiment.id}<small>${experiment.title}</small>`, "", new THREE.Vector3(0, 2.9, 0));
      return { group, pedestal, label, experiment };
    });

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.onClick = (event) => {
      if (event.target.closest("#interactive, #controls, #menu, #copy .copy-block")) return;
      this.pointer.set((event.clientX / window.innerWidth) * 2 - 1, -(event.clientY / window.innerHeight) * 2 + 1);
      this.raycaster.setFromCamera(this.pointer, this.ctx.camera);
      const hits = this.raycaster.intersectObjects(this.stations.map((s) => s.pedestal), false);
      if (hits.length) this.panel.select(hits[0].object.userData.stationId, true);
    };
    this.onMove = (event) => {
      this.pointer.set((event.clientX / window.innerWidth) * 2 - 1, -(event.clientY / window.innerHeight) * 2 + 1);
      this.raycaster.setFromCamera(this.pointer, this.ctx.camera);
      const hit = this.raycaster.intersectObjects(this.stations.map((s) => s.pedestal), false).length > 0;
      document.body.style.cursor = hit ? "pointer" : "";
    };
    window.addEventListener("click", this.onClick);
    window.addEventListener("pointermove", this.onMove);
  }

  copy() {
    return `
      <p class="kicker">Benchmarks · laboratório experimental</p>
      <h2 class="title">12 experimentos, <em>medidos</em></h2>
      <p class="body">Clique numa estação ou numa aba (↑ ↓ trocam o experimento). Cada um traz a hipótese, a ferramenta, a tarefa e o resultado medido.</p>
    `;
  }

  highlight(id, moveCamera) {
    for (const station of this.stations) {
      const active = station.experiment.id === id;
      station.group.userData.beam.material.uniforms.uOpacity.value = active ? 0.18 : 0;
      station.group.userData.ring.material.opacity = active ? 1 : 0.35;
      station.label.el.style.color = active ? "#53d9e8" : "";
    }
    if (!moveCamera) return;
    const station = this.stations.find((s) => s.experiment.id === id);
    const out = new THREE.Vector3(Math.cos(station.group.userData.angle), 0, Math.sin(station.group.userData.angle));
    const position = station.group.position.clone().add(out.multiplyScalar(6.5)).add(new THREE.Vector3(2.5, 4.2, 0));
    this.ctx.cam.focus(position, station.group.position.clone().add(new THREE.Vector3(0, 1.2, 0)), 1.4);
  }

  enter(tl) {
    const cam = this.ctx.cam;
    cam.place(new THREE.Vector3(-5, 26, 6), CENTER.clone(), 44);
    this.panel = new BenchmarkPanel(this.ctx.ui.interactive, (id, fromUser) => this.highlight(id, fromUser));
    this.stations.forEach((station, i) => popIn(tl, station.group, { at: 0.3 + i * 0.09, duration: 0.9, ease: "back.out(1.5)" }));
    fadeLabels(tl, this.stations.map((s) => s.label), { at: 1, stagger: 0.06 });
    cam.move(tl, { position: new THREE.Vector3(-6, 17, 25), target: new THREE.Vector3(-4, 0, 0.5), duration: 4.5, at: 0.3 });
    this.panel.show(tl, 2.2);
    tl.call(() => this.panel.select("E1"), null, 2.4);
  }

  afterEnter() {
    this.ctx.cam.enableUserControl(true, { minDistance: 8, maxDistance: 40 });
  }

  update(dt, elapsed) {
    this.stations.forEach((station, i) => {
      station.group.userData.icon.rotation.y += dt * 0.5;
      station.group.userData.icon.position.y = 1.05 + Math.sin(elapsed * 1.4 + i) * 0.06;
    });
  }

  exit() {
    window.removeEventListener("click", this.onClick);
    window.removeEventListener("pointermove", this.onMove);
    document.body.style.cursor = "";
    if (this.panel) this.panel.destroy();
  }
}
