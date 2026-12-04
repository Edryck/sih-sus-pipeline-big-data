import * as THREE from "three";
import { Stage } from "./stage.js";
import { createServerRack, flickerLeds, createFrameGate, createFileCard } from "../models.js";
import { createGridFloor, PALETTE } from "../materials.js";
import { FlowStream, InstancedTravelers, createConveyor } from "../dataPipeline.js";
import { canvasTexture, fileTexture, notebookTexture } from "../textures.js";
import { fadeLabels, popIn } from "../transitions.js";
import { PART1 } from "../data/projectData.js";

const PROBLEMS = [
  ["VALOR AUSENTE", "nulos / sem informação"],
  ["CÓDIGO INVÁLIDO", "idade, município, CID"],
  ["TIPO INCORRETO", "tudo chega como texto"],
  ["INCONSISTÊNCIA", "permanência ≠ datas"],
];

function parquetTexture() {
  return canvasTexture(256, 256, (ctx, w, h) => {
    const colors = ["#5ad6a0", "#53d9e8", "#42a5d8", "#5ad6a0", "#53d9e8", "#9279dc"];
    const columnWidth = w / colors.length;
    colors.forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(i * columnWidth + 4, 6, columnWidth - 8, h - 12);
      ctx.globalAlpha = 1;
      ctx.fillStyle = "rgba(8,12,18,0.35)";
      for (let y = 20; y < h; y += 26) ctx.fillRect(i * columnWidth + 4, y, columnWidth - 8, 3);
    });
  }, { cacheKey: "parquet-columns" });
}

export class ScenePreparation extends Stage {
  static meta = { name: "Preparação e exploração", layout: "right" };

  constructor(ctx) {
    super(ctx);
    this.environment.fog = { color: 0x080c12, density: 0.028 };
    this.copyAt = 2.4;
  }

  build() {
    this.addLights({ key: 1.5, rim: 1.3 });
    this.group.position.x = -4;
    this.group.add(createGridFloor({ color: PALETTE.blue, opacity: 0.35, cell: 1, fade: 45 }));
    this.conveyor = createConveyor({ length: 24 });
    this.group.add(this.conveyor);
    const y = this.conveyor.userData.surfaceY + 0.55;

    this.rack = createServerRack({ units: 14, color: PALETTE.blue });
    this.rack.position.set(-13.6, 0, 0);
    this.group.add(this.rack);
    const sky = [0, 1, 2].map((i) => new THREE.CatmullRomCurve3([new THREE.Vector3(-13.6 + (i - 1) * 0.3, 14, -2), new THREE.Vector3(-13.4, 8, -1), new THREE.Vector3(-13.6, 4.2, 0)]));
    this.download = new FlowStream(sky, { count: 160, size: 5, color: PALETTE.blue, speed: 0.35, jitter: 0.25 });
    this.group.add(this.download.points);

    this.gate = createFrameGate({ width: 2.6, height: 3.4, color: PALETTE.green });
    this.gate.rotation.y = Math.PI / 2;
    this.gate.position.set(1.5, 0.95, 0);
    this.group.add(this.gate);
    this.scanner = createFrameGate({ width: 2.4, height: 2.8, color: PALETTE.purple, thickness: 0.06 });
    this.scanner.rotation.y = Math.PI / 2;
    this.scanner.position.set(-4.5, 0.95, 0);
    this.group.add(this.scanner);

    const inCurve = new THREE.LineCurve3(new THREE.Vector3(-12, y, 0), new THREE.Vector3(1.5, y, 0));
    const outCurve = new THREE.LineCurve3(new THREE.Vector3(1.5, y - 0.15, 0), new THREE.Vector3(12, y - 0.15, 0));
    const cardGeometry = new THREE.PlaneGeometry(0.62, 0.78);
    const dbcMaterial = new THREE.MeshBasicMaterial({ map: fileTexture("DBC", "#42a5d8"), transparent: true, side: THREE.DoubleSide, depthWrite: false });
    this.files = new InstancedTravelers(cardGeometry, dbcMaterial, inCurve, { count: 14, speed: 0.06, spin: 0 });
    const blockMaterial = new THREE.MeshStandardMaterial({ map: parquetTexture(), emissive: 0xffffff, emissiveMap: parquetTexture(), emissiveIntensity: 0.45, roughness: 0.4, metalness: 0.2 });
    this.blocks = new InstancedTravelers(new THREE.BoxGeometry(0.7, 0.5, 0.7), blockMaterial, outCurve, { count: 11, speed: 0.065, spin: 0 });
    this.group.add(this.files.mesh, this.blocks.mesh);

    this.problemCards = PROBLEMS.map(([title, detail], i) => {
      const card = createFileCard("?!", "#e76f76", 0.85);
      card.userData.offset = 0.12 + i * 0.22;
      this.group.add(card);
      const tag = this.label(card, `${title}<small>${detail}</small>`, "tag red", new THREE.Vector3(0, 0.95, 0));
      return { card, tag };
    });
    this.inCurve = inCurve;

    this.notebook = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 3.25), new THREE.MeshBasicMaterial({ map: notebookTexture(), transparent: true, opacity: 0.95, side: THREE.DoubleSide }));
    this.notebook.position.set(-4.5, 5.6, -3.2);
    this.notebook.rotation.x = -0.08;
    this.group.add(this.notebook);
    const beamGeometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-4.5, 4, -3.1), new THREE.Vector3(-4.5, 2.6, 0)]);
    this.group.add(new THREE.Line(beamGeometry, new THREE.LineBasicMaterial({ color: PALETTE.purple, transparent: true, opacity: 0.6 })));

    this.stepLabels = [
      this.label(this.rack, "Coleta automatizada<small>FTP DATASUS · 5 tentativas · .part</small>", "", new THREE.Vector3(0, 4.6, 0)),
      this.label(this.notebook, "Análise exploratória<small>notebook · diagnóstico de qualidade</small>", "", new THREE.Vector3(0, 2.1, 0)),
      this.label(this.gate, "Conversão para Parquet<small>colunar · particionado por ano/UF</small>", "", new THREE.Vector3(0, 4.1, 0)),
      this.label(new THREE.Vector3(10, 2.6, 0), "Base bronze<small>2,1 GB em Parquet</small>", "", new THREE.Vector3()),
    ];
  }

  copy() {
    return `
      <p class="kicker">Preparação e exploração</p>
      <h2 class="title">Conhecer os dados <em>antes</em> de analisá-los</h2>
      <p class="body">Antes da análise, é necessário compreender a qualidade e a estrutura dos dados. O script de coleta baixa os ${PART1.files} arquivos .dbc, converte tudo para Parquet e o notebook investiga dimensões, tipos e problemas.</p>
      <div class="stats">
        <div class="stat"><span class="stat-value">${PART1.dbcGb.toLocaleString("pt-BR", { minimumFractionDigits: 1 })} → ${PART1.bronzeParquetGb.toLocaleString("pt-BR")} GB</span><span class="stat-label">DBC original → Parquet bronze</span></div>
        <div class="stat"><span class="stat-value accent">${PART1.spMonthCsvReadS.toLocaleString("pt-BR")} s → ${PART1.spMonthParquetReadS.toLocaleString("pt-BR")} s</span><span class="stat-label">ler 4 colunas de um mês de SP: CSV × Parquet</span></div>
      </div>
      <p class="note">Num mês de SP, o CSV ocupa ${PART1.spMonthCsvMb.toLocaleString("pt-BR")} MB e o Parquet ${PART1.spMonthParquetMb} MB. Problemas da EDA em vermelho: são tratados na próxima etapa.</p>
    `;
  }

  enter(tl) {
    const cam = this.ctx.cam;
    cam.place(new THREE.Vector3(-16, 4, 12), new THREE.Vector3(-10, 2, 0), 42);
    this.files.flowRate = 0;
    this.blocks.flowRate = 0;
    popIn(tl, this.rack, { at: 0.2, ease: "expo.out" });
    popIn(tl, this.scanner, { at: 0.6, ease: "expo.out" });
    popIn(tl, this.gate, { at: 0.9, ease: "expo.out" });
    tl.from(this.notebook.position, { y: 12, duration: 2, ease: "expo.out" }, 1.2);
    tl.to([this.files, this.blocks], { flowRate: 1, duration: 1.4 }, 0.8);
    fadeLabels(tl, this.stepLabels, { at: 1.4, stagger: 0.5 });
    fadeLabels(tl, this.problemCards.map((p) => p.tag), { at: 3.4, stagger: 0.3 });
    cam.move(tl, { position: new THREE.Vector3(-6, 9, 19), target: new THREE.Vector3(-3, 2, -1), duration: 6, at: 0.3 });
  }

  update(dt, elapsed) {
    this.download.update(dt);
    this.files.update(dt, elapsed);
    this.blocks.update(dt, elapsed);
    for (const { card, tag } of this.problemCards) {
      const p = (card.userData.offset + elapsed * 0.05) % 1;
      this.inCurve.getPointAt(p, card.position);
      card.position.y += 0.05 + Math.sin(elapsed * 3 + card.userData.offset * 20) * 0.04;
      card.position.z = 0.15;
      const nearGate = p > 0.93;
      card.scale.setScalar(nearGate ? Math.max(0.001, (1 - p) * 14) : 1);
      tag.el.style.display = nearGate || p < 0.04 ? "none" : "";
    }
    this.gate.userData.beam.position.y = 1.7 + Math.sin(elapsed * 2.2) * 1.4;
    this.scanner.userData.beam.position.y = 1.4 + Math.sin(elapsed * 3) * 1.2;
    if (Math.floor(elapsed * 6) !== this.lastFlicker) {
      this.lastFlicker = Math.floor(elapsed * 6);
      flickerLeds(this.rack, 0.15);
    }
  }
}
