import * as THREE from "three";
import { Stage } from "./stage.js";
import { createServerRack, flickerLeds, createCoreReactor, spinCore, createFileCard, createDatabaseStack } from "../models.js";
import { createGridFloor, PALETTE, standard, emissiveBasic } from "../materials.js";
import { FlowStream, InstancedTravelers, arcCurve, createFlowTube } from "../dataPipeline.js";
import { fileTexture } from "../textures.js";
import { fadeLabels, popIn } from "../transitions.js";
import { SOURCES } from "../data/projectData.js";

const POPULATION_2024 = {
  SP: 45973194, MG: 21322691, RJ: 17219679, BA: 14850513, PR: 11824665, RS: 11229915, PE: 9539029, CE: 9233656, PA: 8664306,
  SC: 8058441, GO: 7350483, MA: 7010960, AM: 4281209, PB: 4145040, ES: 4102129, MT: 3836399, RN: 3446071, PI: 3375646,
  AL: 3220104, DF: 2982818, MS: 2901895, SE: 2291077, RO: 1746227, TO: 1577342, AC: 880631, AP: 802837, RR: 716793,
};

export class SceneSources extends Stage {
  static meta = { name: "A origem dos dados", layout: "bottom-left" };

  constructor(ctx) {
    super(ctx);
    this.environment.fog = { color: 0x080c12, density: 0.022 };
    this.copyAt = 4.2;
    this.environment.bloom = { strength: 0.45, radius: 0.4, threshold: 0.32 };
  }

  build() {
    this.addLights({ key: 1.3, rim: 1.6 });
    this.group.position.x = 5;
    this.group.add(createGridFloor({ color: PALETTE.blue, opacity: 0.4, cell: 2, fade: 70 }));
    this.core = createCoreReactor({ color: PALETTE.cyan, radius: 1.3 });
    this.core.position.set(0, 3.4, 1);
    this.group.add(this.core);

    this.datasus = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const rack = createServerRack({ units: 12 + i * 2, color: PALETTE.blue });
      rack.position.set((i - 1) * 1.45, 0, 0);
      this.datasus.add(rack);
    }
    this.datasus.position.set(-11, 0, -4);
    this.datasus.rotation.y = 0.5;

    this.ibge = new THREE.Group();
    const values = Object.entries(POPULATION_2024);
    const max = Math.max(...values.map(([, v]) => v));
    values.forEach(([, value], i) => {
      const angle = (i / values.length) * Math.PI * 2;
      const height = 0.3 + (value / max) * 6;
      const color = new THREE.Color(PALETTE.green).lerp(new THREE.Color(PALETTE.cyan), i / values.length);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.32, height, 0.32), standard(color, { emissive: color, emissiveIntensity: 0.4, metalness: 0.3 }));
      bar.position.set(Math.cos(angle) * 2.2, height / 2, Math.sin(angle) * 2.2);
      bar.rotation.y = -angle;
      this.ibge.add(bar);
    });
    const ibgeBase = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 3, 0.2, 64), standard(0x112235, { metalness: 0.6, roughness: 0.3 }));
    this.ibge.add(ibgeBase);
    this.ibge.position.set(0, 0, -12);

    this.ipca = new THREE.Group();
    const discMaterial = standard(0x2a2346, { metalness: 0.8, roughness: 0.25, emissive: PALETTE.purple, emissiveIntensity: 0.25 });
    for (let i = 0; i < 9; i++) {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 0.18, 48), discMaterial);
      disc.position.y = 0.1 + i * 0.24;
      disc.rotation.z = Math.sin(i) * 0.03;
      this.ipca.add(disc);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.03, 8, 120), emissiveBasic(PALETTE.purple, 0.9));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 1.2;
    const percent = createDatabaseStack({ color: PALETTE.purple, radius: 0.5, layers: 2, layerHeight: 0.3 });
    percent.position.y = 2.3;
    this.ipca.add(ring, percent);
    this.ipcaRing = ring;
    this.ipca.position.set(11, 0, -4);
    this.group.add(this.datasus, this.ibge, this.ipca);

    const corePoint = this.core.position.clone();
    const ends = [new THREE.Vector3(-10.4, 3.6, -3.6), new THREE.Vector3(0, 6.6, -11), new THREE.Vector3(10.4, 2.6, -3.6)];
    this.curves = ends.map((start, i) => arcCurve(start, corePoint, i === 1 ? 1.5 : 3, 0.5));
    const colors = [PALETTE.blue, PALETTE.green, PALETTE.purple];
    this.tubes = this.curves.map((curve, i) => {
      const tube = createFlowTube(curve, { color: colors[i], radius: 0.035, speed: 0.5, density: 5 });
      tube.userData.reveal.value = 0;
      this.group.add(tube);
      return tube;
    });
    this.stream = new FlowStream(this.curves, { count: 520, size: 6, colors, speed: 0.14, jitter: 0.35, opacity: 0 });
    this.group.add(this.stream.points);

    const cardGeometry = new THREE.PlaneGeometry(0.55, 0.7);
    const travelers = [
      ["DBC", "#42a5d8", 0],
      ["API", "#5ad6a0", 1],
      ["IPCA", "#9279dc", 2],
    ];
    this.travelers = travelers.map(([label, color, index]) => {
      const material = new THREE.MeshBasicMaterial({ map: fileTexture(label, color), transparent: true, side: THREE.DoubleSide, depthWrite: false });
      const traveler = new InstancedTravelers(cardGeometry, material, this.curves[index], { count: 7, speed: 0.09, scale: 1, spin: 0.6 });
      traveler.flowRate = 0;
      this.group.add(traveler.mesh);
      return traveler;
    });

    this.parquet = [];
    for (let i = 0; i < 14; i++) {
      const block = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.34), standard(PALETTE.green, { emissive: PALETTE.green, emissiveIntensity: 0.6 }));
      block.userData.angle = (i / 14) * Math.PI * 2;
      block.userData.radius = 2.6 + (i % 3) * 0.25;
      block.scale.setScalar(0.001);
      this.group.add(block);
      this.parquet.push(block);
    }

    const sourceLabels = [
      [this.datasus, SOURCES[0], new THREE.Vector3(0, 5.4, 0)],
      [this.ibge, SOURCES[1], new THREE.Vector3(0, 7.4, 0)],
      [this.ipca, SOURCES[2], new THREE.Vector3(0, 3.6, 0)],
    ];
    this.sourceLabels = sourceLabels.map(([object, source, offset]) => this.label(object, `${source.title}<small>${source.detail}</small>`, "big", offset));
    this.coreLabel = this.label(this.core, "Núcleo de integração<small>Parquet · chaves padronizadas · joins</small>", "", new THREE.Vector3(0, -2.4, 0));
  }

  copy() {
    return `
      <p class="kicker">A origem dos dados</p>
      <h2 class="title">Três fontes públicas, <em>um</em> modelo integrado</h2>
      <p class="body">A análise combina dados hospitalares, demográficos e econômicos para ampliar a capacidade de interpretação dos registros: o SIH/RD do DATASUS traz as internações, o IBGE traz a população usada nas taxas e o IPCA corrige os valores monetários.</p>
      <p class="equation"><span>DADOS PÚBLICOS</span><span class="op">+</span><span>INTEGRAÇÃO</span><span class="op">+</span><span>PADRONIZAÇÃO</span></p>
    `;
  }

  enter(tl) {
    const cam = this.ctx.cam;
    cam.place(new THREE.Vector3(0, 14, 30), new THREE.Vector3(0, 2, -4), 44);
    popIn(tl, this.datasus, { at: 0.3, duration: 1.4 });
    popIn(tl, this.ibge, { at: 0.6, duration: 1.4 });
    popIn(tl, this.ipca, { at: 0.9, duration: 1.4 });
    popIn(tl, this.core, { at: 1.4, duration: 1.6, ease: "expo.out" });
    fadeLabels(tl, this.sourceLabels, { at: 1.6, stagger: 0.25 });
    this.tubes.forEach((tube, i) => tl.to(tube.userData.reveal, { value: 1, duration: 2.2, ease: "power2.inOut" }, 2 + i * 0.3));
    tl.to(this.stream, { opacity: 1, duration: 1.5 }, 2.6);
    this.travelers.forEach((traveler) => tl.to(traveler, { flowRate: 1, duration: 1.5 }, 2.8));
    fadeLabels(tl, [this.coreLabel], { at: 3.6 });
    this.parquet.forEach((block, i) => tl.to(block.scale, { x: 1, y: 1, z: 1, duration: 0.6, ease: "back.out(2)" }, 4 + i * 0.12));
    cam.move(tl, { position: new THREE.Vector3(4, 9, 21), target: new THREE.Vector3(0, 2.6, -3), duration: 7, at: 0.2, ease: "power2.inOut" });
  }

  update(dt, elapsed) {
    spinCore(this.core, dt);
    this.stream.update(dt);
    this.travelers.forEach((traveler) => traveler.update(dt, elapsed));
    this.ibge.rotation.y += dt * 0.08;
    this.ipcaRing.rotation.z += dt * 0.5;
    this.parquet.forEach((block, i) => {
      const a = block.userData.angle + elapsed * 0.35;
      block.position.set(this.core.position.x + Math.cos(a) * block.userData.radius, this.core.position.y + Math.sin(elapsed + i) * 0.4, this.core.position.z + Math.sin(a) * block.userData.radius);
      block.rotation.set(elapsed * 0.6 + i, elapsed * 0.4, 0);
    });
    if (Math.floor(elapsed * 8) !== this.lastFlicker) {
      this.lastFlicker = Math.floor(elapsed * 8);
      this.datasus.children.forEach((rack) => flickerLeds(rack, 0.12));
    }
  }
}
