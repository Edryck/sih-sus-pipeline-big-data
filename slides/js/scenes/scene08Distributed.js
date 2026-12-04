import * as THREE from "three";
import { Stage } from "./stage.js";
import { createServerRack, flickerLeds, createWorkstation, edges } from "../models.js";
import { PALETTE, createGridFloor, createHologramMaterial, standard, emissiveBasic } from "../materials.js";
import { FlowStream, arcCurve } from "../dataPipeline.js";
import { fadeLabels, popIn } from "../transitions.js";
import { CLUSTER_NODES } from "../data/projectData.js";

export class SceneDistributed extends Stage {
  static meta = { name: "Processamento distribuído", layout: "top-left" };

  constructor(ctx) {
    super(ctx);
    this.environment.fog = { color: 0x080c12, density: 0.024 };
    this.copyAt = 2.6;
    this.hold = 9;
  }

  build() {
    this.addLights({ key: 1.3, rim: 1.5 });
    this.group.add(createGridFloor({ color: PALETTE.blue, opacity: 0.32, cell: 1, fade: 50 }));

    this.envA = new THREE.Group();
    const padA = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.8, 0.2, 48), standard(0x0f1d2e, { metalness: 0.6, roughness: 0.35, emissive: PALETTE.green, emissiveIntensity: 0.05 }));
    padA.position.y = 0.1;
    this.workstation = createWorkstation();
    this.workstation.position.y = 0.2;
    this.envA.add(padA, edges(padA, PALETTE.green, 0.5), this.workstation);
    this.envA.position.set(-11, 0, 1);
    this.envA.rotation.y = 0.45;
    this.group.add(this.envA);

    const divider = new THREE.Mesh(new THREE.PlaneGeometry(0.04, 9), emissiveBasic(PALETTE.gray, 0.4));
    divider.position.set(-5.2, 4.5, -2);
    this.group.add(divider);

    this.envB = new THREE.Group();
    this.racks = CLUSTER_NODES.map((node, i) => {
      const rack = createServerRack({ units: node.name === "NodeManager" ? 16 : 11, color: node.name.startsWith("DataNode") ? PALETTE.cyan : node.name === "client" ? PALETTE.green : PALETTE.blue, ledColor: node.name === "NodeManager" ? PALETTE.cyan : PALETTE.green });
      const angle = -0.7 + (i / (CLUSTER_NODES.length - 1)) * 1.4;
      rack.position.set(Math.sin(angle) * 8, 0, -Math.cos(angle) * 8 + 6);
      rack.rotation.y = -angle;
      this.envB.add(rack);
      return { rack, node };
    });
    const shell = new THREE.Mesh(new THREE.BoxGeometry(14, 6.2, 7.5), createHologramMaterial({ color: PALETTE.blue, opacity: 0.1, scan: 0.5 }));
    shell.position.set(0, 3.1, 0.6);
    this.envB.add(shell, edges(shell, PALETTE.blue, 0.35));
    this.dockerShell = shell;
    this.envB.position.set(6, 0, -2);
    this.group.add(this.envB);

    const nodeManager = this.racks.find((r) => r.node.name === "NodeManager").rack;
    this.executors = [0, 1, 2, 3].map((k) => {
      const cube = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), standard(PALETTE.cyan, { emissive: PALETTE.cyan, emissiveIntensity: 1.1 }));
      nodeManager.add(cube);
      cube.position.set((k - 1.5) * 0.55, nodeManager.userData.height + 0.7, 0);
      return cube;
    });

    this.group.updateMatrixWorld(true);
    const world = (object, dy = 0) => object.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, dy, 0));
    this.source = new THREE.Vector3(6, 9.5, 7);
    const splitCurves = this.racks.filter((r) => r.node.name.startsWith("DataNode") || r.node.name === "NodeManager").flatMap(({ rack }) => [0, 1].map((k) => arcCurve(this.source.clone().add(new THREE.Vector3(k * 0.4, 0, 0)), world(rack, rack.userData.height + 0.2), 1.2, 0)));
    const client = this.racks.find((r) => r.node.name === "client").rack;
    const gatherCurves = this.racks.filter((r) => r.node.name.startsWith("DataNode") || r.node.name === "NodeManager").map(({ rack }) => arcCurve(world(rack, rack.userData.height * 0.6), world(client, client.userData.height * 0.7), 2.4, 0.4));
    this.split = new FlowStream(splitCurves, { count: 260, size: 4, color: PALETTE.cyan, speed: 0.22, jitter: 0.15, opacity: 0 });
    this.gather = new FlowStream(gatherCurves, { count: 200, size: 7, color: PALETTE.green, speed: 0.2, jitter: 0.1, opacity: 0 });
    const localCurves = [0, 1, 2].map((k) => arcCurve(new THREE.Vector3(-12 + k * 0.6, 9, 3), world(this.workstation, 1.7).add(new THREE.Vector3(0.6, 0, 0.2)), 0.6, 0));
    this.local = new FlowStream(localCurves, { count: 140, size: 6, color: PALETTE.green, speed: 0.25, jitter: 0.12, opacity: 0 });
    this.group.add(this.split.points, this.gather.points, this.local.points);

    this.dataBlock = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 1.4), standard(PALETTE.ice, { emissive: PALETTE.cyan, emissiveIntensity: 0.7, metalness: 0.4 }));
    this.dataBlock.position.copy(this.source).add(new THREE.Vector3(0.2, 0.9, 0));
    this.group.add(this.dataBlock, edges(this.dataBlock, PALETTE.cyan, 0.8));

    this.envLabels = [
      this.label(this.envA, "Ambiente A · processamento local<small>PySpark local[*] · 8 cores numa máquina</small>", "big", new THREE.Vector3(0, 4.6, 0)),
      this.label(new THREE.Vector3(6, 7.4, -2.4), "Ambiente B · cluster simulado em Docker<small>6 containers num único host · 8 cores · 17 GB</small>", "big"),
    ];
    this.nodeLabels = this.racks.map(({ rack, node }, i) => this.label(rack, `${node.name}<small>${node.role} · ${node.memory}</small>`, "", new THREE.Vector3(0, i % 2 ? -0.6 : -1.5, 1.2)));
    this.techLabels = [
      this.label(this.racks[1].rack, "Hadoop / HDFS", "tag cyan", new THREE.Vector3(0.7, this.racks[1].rack.userData.height + 0.9, 0)),
      this.label(nodeManager, "Apache Spark · YARN<small>4 executores · 896 MB + 384 MB · 1 core</small>", "tag cyan", new THREE.Vector3(0, nodeManager.userData.height + 1.6, 0)),
      this.label(new THREE.Vector3(-0.8, 0.5, 2.6), "Docker Compose", "tag purple"),
      this.label(this.dataBlock, "Silver · 162 partições (ano × UF)", "tag", new THREE.Vector3(0, 1.3, 0)),
    ];
  }

  copy() {
    return `
      <p class="kicker">Processamento distribuído · Parte 2</p>
      <h2 class="title">Hadoop, Spark e <em>Docker</em></h2>
      <p class="body">A Parte 2 amplia os experimentos com uma arquitetura distribuída simulada em Docker, permitindo avaliar o comportamento do processamento em cluster. Os dados são divididos em blocos no HDFS (replicação 2, blocos de 128 MB), processados em paralelo pelos executores e reunidos no driver.</p>
      <p class="note">Base da Parte 2: 77.486.517 linhas (jan/2021 – set/2026). Qual arquitetura foi mais rápida é medido nos benchmarks da cena 10.</p>
    `;
  }

  enter(tl) {
    const cam = this.ctx.cam;
    cam.place(new THREE.Vector3(-14, 5, 12), new THREE.Vector3(-11, 2, 1), 42);
    popIn(tl, this.envA, { at: 0.2, duration: 1.4, ease: "expo.out" });
    tl.to(this.local, { opacity: 1, duration: 1 }, 0.8);
    fadeLabels(tl, [this.envLabels[0]], { at: 0.8 });
    cam.move(tl, { position: new THREE.Vector3(-1, 12, 27), target: new THREE.Vector3(0, 4.2, -1), duration: 4.2, at: 1.6 });
    this.racks.forEach(({ rack }, i) => popIn(tl, rack, { at: 2.4 + i * 0.18, duration: 1, ease: "back.out(1.3)" }));
    popIn(tl, this.dataBlock, { at: 3.2, duration: 1 });
    fadeLabels(tl, [this.envLabels[1], ...this.nodeLabels], { at: 3.2, stagger: 0.12 });
    tl.to(this.split, { opacity: 1, duration: 1.2 }, 4.2);
    this.executors.forEach((cube, i) => popIn(tl, cube, { at: 4.8 + i * 0.15, duration: 0.6 }));
    tl.to(this.gather, { opacity: 1, duration: 1.2 }, 5.6);
    fadeLabels(tl, this.techLabels, { at: 5, stagger: 0.3 });
  }

  update(dt, elapsed) {
    this.split.update(dt);
    this.gather.update(dt);
    this.local.update(dt);
    this.dataBlock.rotation.y += dt * 0.5;
    this.dataBlock.rotation.x += dt * 0.2;
    this.executors.forEach((cube, i) => {
      cube.position.y = cube.parent.userData.height + 0.7 + Math.sin(elapsed * 2 + i) * 0.12;
      cube.rotation.y += dt * (1 + i * 0.2);
    });
    this.workstation.userData.cores.forEach((core, i) => core.material.opacity = 0.4 + 0.6 * Math.abs(Math.sin(elapsed * 4 + i)));
    if (Math.floor(elapsed * 8) !== this.lastFlicker) {
      this.lastFlicker = Math.floor(elapsed * 8);
      this.racks.forEach(({ rack }) => flickerLeds(rack, 0.15));
    }
  }
}
