import * as THREE from "three";
import { Stage } from "./stage.js";
import { createTableBlock, createDatabaseStack, createCoreReactor, spinCore } from "../models.js";
import { PALETTE, createGridFloor } from "../materials.js";
import { createFlowTube, FlowStream, arcCurve } from "../dataPipeline.js";
import { fadeLabels, popIn } from "../transitions.js";
import { STAR_SCHEMA } from "../data/projectData.js";

const DIM_COLORS = {
  tempo: ["#53d9e8", PALETTE.cyan],
  municipio: ["#5ad6a0", PALETTE.green],
  doenca: ["#9279dc", PALETTE.purple],
  faixa: ["#42a5d8", PALETTE.blue],
  sexo: ["#8795a5", PALETTE.gray],
};

export class SceneStarSchema extends Stage {
  static meta = { name: "Modelo estrela", layout: "left" };

  constructor(ctx) {
    super(ctx);
    this.environment.fog = { color: 0x080c12, density: 0.02 };
    this.copyAt = 1.8;
    this.hold = 10;
    this.interactive = true;
  }

  build() {
    this.addLights({ key: 1.2, rim: 1.2 });
    const floor = createGridFloor({ color: PALETTE.blue, opacity: 0.22, cell: 2, fade: 40, y: -6.5 });
    this.group.add(floor);
    this.center = new THREE.Vector3(7, 1.5, 0);
    this.environment.bloom = { strength: 0.4, radius: 0.4, threshold: 0.45 };
    const fact = STAR_SCHEMA.fact;
    this.fact = createTableBlock({ title: fact.name, subtitle: "tabela de fatos · medidas e chaves", columns: fact.columns, color: "#e0b85a", width: 3.4, depth: 0.5, emissive: PALETTE.gold });
    this.fact.position.copy(this.center);
    this.group.add(this.fact);
    this.factGlow = createCoreReactor({ color: PALETTE.gold, radius: 0.5 });
    this.factGlow.position.copy(this.center).add(new THREE.Vector3(0, -3.6, 0));
    this.group.add(this.factGlow);

    const dims = STAR_SCHEMA.dimensions;
    this.dims = dims.map((dim, i) => {
      const angle = (i / dims.length) * Math.PI * 2 + Math.PI / 2;
      const [hex, color] = DIM_COLORS[dim.key];
      const block = createTableBlock({ title: dim.table, subtitle: dim.rows, columns: dim.columns, color: hex, width: 2.5, depth: 0.25, emissive: color });
      block.position.set(this.center.x + Math.cos(angle) * 7.2, this.center.y + Math.sin(angle) * 4.6, this.center.z + Math.cos(angle * 2) * 2.4 - 1);
      this.group.add(block);
      const curve = new THREE.CatmullRomCurve3([this.center.clone(), this.center.clone().lerp(block.position, 0.5).add(new THREE.Vector3(0, 0.8, 0)), block.position.clone()]);
      const tube = createFlowTube(curve, { color, radius: dim.key === "sexo" ? 0.025 : 0.045, speed: -0.5, density: 4, opacity: dim.key === "sexo" ? 0.45 : 0.9 });
      tube.userData.reveal.value = 0;
      this.group.add(tube);
      const label = this.label(block, `${dim.label}<small>${dim.key === "sexo" ? "dimensão degenerada" : "dimensão"}</small>`, "", new THREE.Vector3(0, block.userData.size.height / 2 + 0.6, 0));
      return { block, tube, label, color };
    });

    this.extra = createTableBlock({ title: STAR_SCHEMA.extra.table, subtitle: STAR_SCHEMA.extra.rows, columns: ["id_carater", "carater"], color: "#8795a5", width: 1.8, depth: 0.2, emissive: PALETTE.gray });
    this.extra.position.set(this.center.x + 4.6, this.center.y + 4.6, this.center.z - 4.2);
    this.group.add(this.extra);
    const extraCurve = new THREE.CatmullRomCurve3([this.center.clone(), this.extra.position.clone()]);
    this.extraTube = createFlowTube(extraCurve, { color: PALETTE.gray, radius: 0.02, opacity: 0.5 });
    this.group.add(this.extraTube);
    this.extraLabel = this.label(this.extra, `+ ${STAR_SCHEMA.extra.table}<small>${STAR_SCHEMA.extra.note}</small>`, "", new THREE.Vector3(0, 1.3, 0));

    this.postgres = createDatabaseStack({ color: PALETTE.blue, radius: 1.7, layers: 3, layerHeight: 0.55 });
    this.postgres.position.set(this.center.x, -6.5, this.center.z);
    this.group.add(this.postgres);
    const load = [0, 1, 2].map((k) => arcCurve(this.center.clone().add(new THREE.Vector3((k - 1) * 0.6, -2, 0)), this.postgres.position.clone().add(new THREE.Vector3((k - 1) * 0.5, 2.2, 0)), 0, 0));
    this.loadStream = new FlowStream(load, { count: 120, size: 5, color: PALETTE.blue, speed: 0.3, jitter: 0.2, opacity: 0 });
    this.group.add(this.loadStream.points);
    this.pgLabel = this.label(this.postgres, "PostgreSQL · schema dw<small>PK, FK e índices · destino da estrutura analítica</small>", "", new THREE.Vector3(0, -0.6, 0));
    this.factLabel = this.label(this.fact, "Fato · internações<small>uma linha por AIH · medidas aditivas</small>", "big gold", new THREE.Vector3(0, this.fact.userData.size.height / 2 + 0.8, 0));
    this.billboards = [this.fact, this.extra, ...this.dims.map((d) => d.block)];
  }

  copy() {
    return `
      <p class="kicker">Modelo estrela</p>
      <h2 class="title">Organizando a <em>informação</em></h2>
      <p class="body">O modelo dimensional facilita consultas analíticas, cruzamentos e agregações. No centro, a <strong>tabela de fatos</strong> guarda os eventos e as medidas (contagem, óbitos, valor, permanência). Ao redor, as <strong>dimensões</strong> descrevem o contexto: quando, onde, qual doença e quem.</p>
      <div class="stats">
        <div class="stat"><span class="stat-value" style="color:#e0b85a">fato</span><span class="stat-label">muitas linhas, chaves estrangeiras e medidas numéricas</span></div>
        <div class="stat"><span class="stat-value accent">dimensão</span><span class="stat-label">poucas linhas, atributos descritivos usados em filtros</span></div>
      </div>
      <p class="note">Sexo não virou tabela: é um atributo guardado na própria fato (dimensão degenerada). Parte 1: <b>fato_internacao_mensal</b> no PostgreSQL. Parte 2: <b>fato_internacao</b> com grão de uma AIH. Arraste para girar o modelo.</p>
    `;
  }

  enter(tl) {
    const cam = this.ctx.cam;
    cam.place(new THREE.Vector3(4, 22, 26), this.center.clone(), 42);
    popIn(tl, this.fact, { at: 0.3, duration: 1.4, ease: "expo.out" });
    fadeLabels(tl, [this.factLabel], { at: 0.9 });
    this.dims.forEach((dim, i) => {
      popIn(tl, dim.block, { at: 1.2 + i * 0.35, duration: 1.1, ease: "back.out(1.4)" });
      tl.to(dim.tube.userData.reveal, { value: 1, duration: 1, ease: "power2.out" }, 1.4 + i * 0.35);
    });
    fadeLabels(tl, this.dims.map((d) => d.label), { at: 1.6, stagger: 0.35 });
    popIn(tl, this.extra, { at: 3.4, duration: 1 });
    fadeLabels(tl, [this.extraLabel], { at: 3.8 });
    popIn(tl, this.postgres, { at: 3.6, duration: 1.4, ease: "expo.out" });
    tl.to(this.loadStream, { opacity: 1, duration: 1.2 }, 4.2);
    fadeLabels(tl, [this.pgLabel], { at: 4.4 });
    cam.move(tl, { position: new THREE.Vector3(2, 4, 24), target: new THREE.Vector3(5, 0, 0), duration: 5.5, at: 0.2 });
    this.dims.forEach((dim, i) => {
      tl.to(dim.block.scale, { x: 1.15, y: 1.15, z: 1.15, duration: 0.4, yoyo: true, repeat: 1, ease: "power2.inOut" }, 5.8 + i * 0.5);
    });
    tl.call(() => cam.startOrbit({ center: new THREE.Vector3(5, 0, 0), speed: 0.04 }), null, 5.8);
  }

  afterEnter() {
    this.ctx.cam.enableUserControl(true, { minDistance: 10, maxDistance: 45 });
  }

  update(dt) {
    this.loadStream.update(dt);
    spinCore(this.factGlow, dt);
    const q = this.ctx.camera.quaternion;
    for (const object of this.billboards) object.quaternion.slerp(q, Math.min(1, dt * 4));
  }
}
