import * as THREE from "three";
import { Stage } from "./stage.js";
import { edges } from "../models.js";
import { PALETTE, standard, createHologramMaterial } from "../materials.js";
import { FlowStream, arcCurve, createFlowTube } from "../dataPipeline.js";
import { fadeLabels, popIn } from "../transitions.js";
import { PART1 } from "../data/projectData.js";

function platform(color, radius = 3.2) {
  const group = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 1.08, 0.5, 6), standard(new THREE.Color(color).multiplyScalar(0.55), { metalness: 0.8, roughness: 0.42, emissive: color, emissiveIntensity: 0.04 }));
  const glow = new THREE.Mesh(new THREE.TorusGeometry(radius * 1.04, 0.03, 6, 6), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 }));
  glow.rotation.x = Math.PI / 2;
  glow.rotation.z = Math.PI / 6;
  glow.position.y = 0.26;
  const halo = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.3, radius * 1.3, 6, 6, 1, true), createHologramMaterial({ color, opacity: 0.04, scan: 0.6 }));
  halo.position.y = 3;
  group.add(base, glow, halo, edges(base, color, 0.6));
  return group;
}

function bronzeShards(color) {
  const count = 80;
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), standard(color, { metalness: 0.9, roughness: 0.45, emissive: color, emissiveIntensity: 0.12 }), count);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const r = Math.sqrt(Math.random()) * 2.4;
    const a = Math.random() * Math.PI * 2;
    dummy.position.set(Math.cos(a) * r, 0.4 + Math.random() * 1.6 * (1 - r / 3), Math.sin(a) * r);
    dummy.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    dummy.scale.set(0.2 + Math.random() * 0.6, 0.06 + Math.random() * 0.5, 0.2 + Math.random() * 0.7);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  return mesh;
}

function silverGrid(color) {
  const side = 6;
  const mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.22, 1, 20).translate(0, 0.5, 0), standard(color, { metalness: 0.95, roughness: 0.18, emissive: 0x9fb2c6, emissiveIntensity: 0.08 }), side * side);
  const dummy = new THREE.Object3D();
  let i = 0;
  for (let x = 0; x < side; x++) {
    for (let z = 0; z < side; z++) {
      dummy.position.set((x - (side - 1) / 2) * 0.72, 0.25, (z - (side - 1) / 2) * 0.72);
      dummy.scale.set(1, 1.4 + ((x + z) % 3) * 0.1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i++, dummy.matrix);
    }
  }
  return mesh;
}

function goldCrystal(color) {
  const group = new THREE.Group();
  const material = standard(color, { metalness: 1, roughness: 0.15, emissive: color, emissiveIntensity: 0.25 });
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(1.3, 0), material);
  crystal.scale.set(1, 1.7, 1);
  crystal.position.y = 2.6;
  group.add(crystal, edges(crystal, 0xfff1c2, 0.6));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const cube = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.55), material);
    cube.position.set(Math.cos(a) * 2.1, 1.1, Math.sin(a) * 2.1);
    const link = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.1, 6), new THREE.MeshBasicMaterial({ color }));
    link.position.set(Math.cos(a) * 1.05, 1.8, Math.sin(a) * 1.05);
    link.lookAt(cube.position.x, 2.6, cube.position.z);
    link.rotateX(Math.PI / 2);
    group.add(cube, link);
  }
  group.userData.crystal = crystal;
  return group;
}

export class SceneMedallion extends Stage {
  static meta = { name: "Arquitetura Medallion", layout: "top-left" };

  constructor(ctx) {
    super(ctx);
    this.environment.fog = { color: 0x080c12, density: 0.016 };
    this.environment.bloom = { strength: 0.4, radius: 0.4, threshold: 0.4 };
    this.environment.exposure = 0.85;
    this.copyAt = 2.2;
    this.hold = 9;
  }

  build() {
    this.addLights({ key: 1.0, rim: 0.9, rimColor: 0xffe2a8, ambient: 0.25 });
    this.group.position.x = 5;
    const spot = new THREE.PointLight(PALETTE.gold, 6, 20, 1.6);
    spot.position.set(9, 10, -2);
    this.group.add(spot);

    this.bronze = platform(PALETTE.bronze);
    this.bronze.add(bronzeShards(PALETTE.bronze));
    this.bronze.position.set(-10, -1, 2);
    this.silver = platform(PALETTE.silver);
    this.silver.add(silverGrid(PALETTE.silver));
    this.silver.position.set(0, 1, -2);
    this.gold = platform(PALETTE.gold);
    this.goldCore = goldCrystal(PALETTE.gold);
    this.gold.add(this.goldCore);
    this.gold.position.set(10, 3, -6);
    this.group.add(this.bronze, this.silver, this.gold);

    const intake = [0, 1, 2].map((i) => new THREE.CatmullRomCurve3([new THREE.Vector3(-22, 6 + i, 8 - i * 2), new THREE.Vector3(-15, 4, 5), new THREE.Vector3(-10, 1.5, 2)]));
    const bs = arcCurve(new THREE.Vector3(-10, 1.2, 2), new THREE.Vector3(0, 3.2, -2), 3.2, 0.6);
    const sg = arcCurve(new THREE.Vector3(0, 3.2, -2), new THREE.Vector3(10, 6.6, -6), 3.2, 0.6);
    this.tubes = [createFlowTube(bs, { color: PALETTE.silver, radius: 0.04 }), createFlowTube(sg, { color: PALETTE.gold, radius: 0.04 })];
    this.tubes.forEach((tube) => {
      tube.userData.reveal.value = 0;
      this.group.add(tube);
    });
    this.streams = [
      new FlowStream(intake, { count: 160, size: 6, color: PALETTE.bronze, speed: 0.22, jitter: 0.6, opacity: 0 }),
      new FlowStream(bs, { count: 170, size: 6, color: PALETTE.silver, speed: 0.16, jitter: 0.4, opacity: 0 }),
      new FlowStream(sg, { count: 170, size: 7, color: PALETTE.gold, speed: 0.16, jitter: 0.3, opacity: 0 }),
    ];
    this.streams.forEach((stream) => this.group.add(stream.points));

    this.layerLabels = [
      this.label(this.bronze, `Bronze — dados brutos<small>arquivos originais · tudo como texto · ${PART1.bronzeParquetGb.toLocaleString("pt-BR")} GB</small>`, "big bronze", new THREE.Vector3(0, 4.2, 0)),
      this.label(this.silver, `Silver — dados limpos<small>tipados · validados · ${PART1.silverColumns} colunas · ${PART1.silverGb.toLocaleString("pt-BR")} GB</small>`, "big silver", new THREE.Vector3(0, 4.2, 0)),
      this.label(this.gold, `Gold — dados analíticos<small>modelo estrela · fato com ${(PART1.goldFactRows / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi linhas</small>`, "big gold", new THREE.Vector3(0, 5.6, 0)),
    ];
  }

  copy() {
    return `
      <p class="kicker">Arquitetura Medallion</p>
      <h2 class="title"><span style="color:#c4834f">Bronze</span> → <span style="color:#c0c8d2">Silver</span> → <span style="color:#e0b85a">Gold</span></h2>
      <ul class="list">
        <li><span><strong>Bronze</strong> preserva o dado como chegou: DBC convertido para Parquet, sem tratamento, com origem do arquivo.</span></li>
        <li><span><strong>Silver</strong> guarda os registros validados, com tipos corrigidos e padronização das regras de limpeza.</span></li>
        <li><span><strong>Gold</strong> consolida o modelo pronto para consulta: esquema estrela e agregados.</span></li>
      </ul>
      <p class="note">Parte 1 em disco local; na Parte 2 as mesmas camadas foram para o HDFS (Bronze 3,65 GB, fato Gold 2,43 GB).</p>
    `;
  }

  enter(tl) {
    const cam = this.ctx.cam;
    cam.place(new THREE.Vector3(-20, 3, 14), new THREE.Vector3(-10, 0.5, 2), 40);
    popIn(tl, this.bronze, { at: 0.2, ease: "expo.out", duration: 1.6 });
    popIn(tl, this.silver, { at: 1.6, ease: "expo.out", duration: 1.6 });
    popIn(tl, this.gold, { at: 3.0, ease: "expo.out", duration: 1.6 });
    tl.to(this.streams[0], { opacity: 1, duration: 1.2 }, 0.6);
    tl.to(this.tubes[0].userData.reveal, { value: 1, duration: 1.6, ease: "power2.inOut" }, 1.2);
    tl.to(this.streams[1], { opacity: 1, duration: 1.2 }, 1.8);
    tl.to(this.tubes[1].userData.reveal, { value: 1, duration: 1.6, ease: "power2.inOut" }, 2.6);
    tl.to(this.streams[2], { opacity: 1, duration: 1.2 }, 3.2);
    fadeLabels(tl, this.layerLabels, { at: 1.2, stagger: 1.4 });
    cam.move(tl, { position: new THREE.Vector3(-6, 9, 22), target: new THREE.Vector3(0, 2, -2), duration: 3, at: 0.3 });
    cam.move(tl, { position: new THREE.Vector3(2, 11, 24), target: new THREE.Vector3(1, 2.4, -2.5), duration: 5, at: 3.2 });
  }

  update(dt, elapsed) {
    this.streams.forEach((stream) => stream.update(dt));
    this.goldCore.userData.crystal.rotation.y += dt * 0.5;
    this.goldCore.rotation.y -= dt * 0.12;
    this.bronze.position.y = -1 + Math.sin(elapsed * 0.7) * 0.15;
    this.silver.position.y = 1 + Math.sin(elapsed * 0.7 + 1) * 0.15;
    this.gold.position.y = 3 + Math.sin(elapsed * 0.7 + 2) * 0.15;
  }
}
