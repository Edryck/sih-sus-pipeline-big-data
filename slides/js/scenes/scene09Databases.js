import * as THREE from "three";
import { Stage } from "./stage.js";
import { createDatabaseStack, createJsonDocument, edges } from "../models.js";
import { PALETTE, createGridFloor, standard, lineMaterial } from "../materials.js";
import { FlowStream, arcCurve, createFlowTube } from "../dataPipeline.js";
import { screenTexture, FONTS } from "../textures.js";
import { fadeLabels, popIn } from "../transitions.js";
import { PART2 } from "../data/projectData.js";

const JSON_LINES = [
  "{",
  '  "tempo": { ano, mes, id_tempo }',
  '  "residencia": { municipio, uf, regiao }',
  '  "hospital": { municipio, uf }',
  '  "cid": { capitulo, descricao }',
  '  "paciente": { faixa, sexo }',
  '  "carater": "eletivo | urgência"',
  '  "medidas": { val_tot_real, dias_perm, obito }',
  "}",
];

function relationalGrid(rows, cols, color) {
  const group = new THREE.Group();
  const cell = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.18, 0.06), standard(0x112538, { emissive: color, emissiveIntensity: 0.22, metalness: 0.3 }), rows * cols);
  const header = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.22, 0.08), standard(color, { emissive: color, emissiveIntensity: 0.9 }), cols);
  const dummy = new THREE.Object3D();
  let k = 0;
  for (let c = 0; c < cols; c++) {
    dummy.position.set(c * 0.46, rows * 0.22 + 0.06, 0);
    dummy.updateMatrix();
    header.setMatrixAt(c, dummy.matrix);
    for (let r = 0; r < rows; r++) {
      dummy.position.set(c * 0.46, r * 0.22, 0);
      dummy.updateMatrix();
      cell.setMatrixAt(k++, dummy.matrix);
    }
  }
  group.add(cell, header);
  group.userData.width = cols * 0.46;
  group.userData.height = rows * 0.22;
  return group;
}

function streamlitTexture() {
  return screenTexture((ctx, w, h) => {
    ctx.fillStyle = "#0e1a28";
    ctx.fillRect(0, 0, 150, h);
    ctx.fillStyle = "#8795a5";
    ctx.font = `500 15px ${FONTS.mono}`;
    ["Fonte", "Supabase", "MongoDB", "Período", "UF / região", "Capítulo CID"].forEach((t, i) => ctx.fillText(t, 16, 40 + i * 34));
    ctx.fillStyle = "#f1f5f9";
    ctx.font = `600 24px ${FONTS.title}`;
    ctx.fillText("Painel Streamlit · visão geral", 172, 44);
    const metrics = [
      ["internações", "76.685.601"],
      ["óbitos", "3.676.756"],
      ["taxa de óbito", "4,79%"],
      ["valor médio real", "R$ 1.958,39"],
    ];
    metrics.forEach(([label, value], i) => {
      const x = 172 + (i % 2) * 226;
      const y = 72 + Math.floor(i / 2) * 92;
      ctx.strokeStyle = "rgba(83,217,232,0.35)";
      ctx.strokeRect(x, y, 210, 78);
      ctx.fillStyle = "#8795a5";
      ctx.font = `400 15px ${FONTS.body}`;
      ctx.fillText(label, x + 14, y + 26);
      ctx.fillStyle = "#53d9e8";
      ctx.font = `500 25px ${FONTS.mono}`;
      ctx.fillText(value, x + 14, y + 60);
    });
    ctx.fillStyle = "#8795a5";
    ctx.font = `400 14px ${FONTS.mono}`;
    ctx.fillText("período inteiro · iguais nas duas fontes", 172, h - 22);
  }, "streamlit-panel", 640, 300);
}

export class SceneDatabases extends Stage {
  static meta = { name: "Bancos de dados e publicação", layout: "bottom-left" };

  constructor(ctx) {
    super(ctx);
    this.environment.fog = { color: 0x080c12, density: 0.02 };
    this.copyAt = 3;
    this.hold = 9;
  }

  build() {
    this.addLights({ key: 1.4, rim: 1.4 });
    this.group.position.x = 5;
    this.group.add(createGridFloor({ color: PALETTE.blue, opacity: 0.28, cell: 2, fade: 55 }));

    this.gold = new THREE.Mesh(new THREE.OctahedronGeometry(1.1, 0), standard(PALETTE.gold, { metalness: 1, roughness: 0.15, emissive: PALETTE.gold, emissiveIntensity: 0.4 }));
    this.gold.scale.y = 1.5;
    this.gold.position.set(0, 7, -10);
    this.group.add(this.gold, edges(this.gold, 0xfff1c2, 0.5));

    this.pg = new THREE.Group();
    const stack = createDatabaseStack({ color: PALETTE.green, radius: 2.2, layers: 2, layerHeight: 0.5 });
    this.pg.add(stack);
    const tables = [
      { rows: 9, cols: 6, pos: [-1.6, 2.2, 0] },
      { rows: 5, cols: 3, pos: [-3.4, 4.6, -0.6] },
      { rows: 5, cols: 3, pos: [0.4, 4.9, -0.6] },
      { rows: 4, cols: 3, pos: [1.4, 2.6, -0.4] },
    ].map(({ rows, cols, pos }) => {
      const grid = relationalGrid(rows, cols, PALETTE.green);
      grid.position.set(...pos);
      this.pg.add(grid);
      return grid;
    });
    const anchors = tables.map((t) => t.position.clone().add(new THREE.Vector3(t.userData.width / 2, t.userData.height / 2, 0.05)));
    [[0, 1], [0, 2], [0, 3]].forEach(([a, b]) => {
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([anchors[a], anchors[b]]), lineMaterial(PALETTE.green, 0.8));
      this.pg.add(line);
    });
    this.pg.position.set(-8, 0, 0);
    this.pg.rotation.y = 0.35;

    this.mongo = new THREE.Group();
    const mongoStack = createDatabaseStack({ color: PALETTE.purple, radius: 2.2, layers: 2, layerHeight: 0.5 });
    this.mongo.add(mongoStack);
    this.docs = [];
    for (let i = 0; i < 7; i++) {
      const doc = createJsonDocument(JSON_LINES, { width: i === 0 ? 3.4 : 2.2, accent: "#9279dc" });
      const angle = (i / 7) * Math.PI * 2;
      if (i === 0) doc.position.set(0, 4.2, 1.2);
      else doc.position.set(Math.cos(angle) * 2.6, 2.6 + (i % 3) * 1.3, Math.sin(angle) * 1.8 - 1);
      doc.userData.base = doc.position.clone();
      doc.userData.seed = i;
      if (i !== 0) doc.material.opacity = 0.55;
      this.mongo.add(doc);
      this.docs.push(doc);
    }
    this.mongo.position.set(9, 0, 0);
    this.mongo.rotation.y = -0.35;
    this.group.add(this.pg, this.mongo);

    this.screen = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 2.16), new THREE.MeshBasicMaterial({ map: streamlitTexture(), side: THREE.DoubleSide }));
    this.screen.position.set(0, 3, 4);
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(4.8, 2.36, 0.1), standard(0x0b131e, { metalness: 0.6 }));
    bezel.position.set(0, 3, 3.94);
    this.group.add(bezel, this.screen, edges(bezel, PALETTE.cyan, 0.6));

    const goldBottom = this.gold.position.clone().add(new THREE.Vector3(0, -1.4, 0));
    const toPg = arcCurve(goldBottom, new THREE.Vector3(-8.6, 3.4, -0.5), 2.2, 0.3);
    const toMongo = arcCurve(goldBottom, new THREE.Vector3(8.6, 3.4, -0.5), 2.2, 0.3);
    const pgToScreen = arcCurve(new THREE.Vector3(-7.4, 3.2, 0.6), new THREE.Vector3(-2.3, 3, 4), 1.2, 0);
    const mongoToScreen = arcCurve(new THREE.Vector3(7.4, 3.2, 0.6), new THREE.Vector3(2.3, 3, 4), 1.2, 0);
    this.tubes = [
      createFlowTube(toPg, { color: PALETTE.gold, radius: 0.04 }),
      createFlowTube(toMongo, { color: PALETTE.gold, radius: 0.04 }),
      createFlowTube(pgToScreen, { color: PALETTE.green, radius: 0.03 }),
      createFlowTube(mongoToScreen, { color: PALETTE.purple, radius: 0.03 }),
    ];
    this.tubes.forEach((tube) => {
      tube.userData.reveal.value = 0;
      this.group.add(tube);
    });
    this.streams = [
      new FlowStream([toPg, toMongo], { count: 200, size: 4, color: PALETTE.gold, speed: 0.16, jitter: 0.2, opacity: 0 }),
      new FlowStream([pgToScreen, mongoToScreen], { count: 140, size: 5, colors: [PALETTE.green, PALETTE.purple], speed: 0.25, jitter: 0.12, opacity: 0 }),
    ];
    this.streams.forEach((s) => this.group.add(s.points));

    this.dbLabels = [
      this.label(this.gold, "Dados Gold<small>dimensões, agregados e recorte de 2025</small>", "gold", new THREE.Vector3(0, 2.2, 0)),
      this.label(this.pg, `PostgreSQL / Supabase<small>tabelas · PK/FK · SQL · ${PART2.supabaseMb.toLocaleString("pt-BR")} MB</small>`, "big", new THREE.Vector3(0, 7, 0)),
      this.label(this.mongo, `MongoDB Atlas<small>documentos JSON · coleções · ${PART2.mongoMb.toLocaleString("pt-BR")} MB</small>`, "big", new THREE.Vector3(0, 7.6, 0)),
      this.label(this.screen, "Painel Streamlit<small>seletor de fonte: Supabase ou MongoDB</small>", "", new THREE.Vector3(0, -1.7, 0)),
    ];
  }

  copy() {
    return `
      <p class="kicker">Bancos de dados e publicação</p>
      <h2 class="title">Relacional <em>×</em> documentos</h2>
      <p class="body">Duas tecnologias de armazenamento são avaliadas para compreender suas diferenças de desempenho e utilização em aplicações analíticas. Os dois bancos recebem o mesmo conjunto: dimensões, agregados e um recorte de ${PART2.cutRows.toLocaleString("pt-BR")} internações de 2025 (${PART2.cutPct.toLocaleString("pt-BR")}% do ano).</p>
      <div class="flow-line"><span>GOLD → <b>SUPABASE / POSTGRESQL</b> → STREAMLIT</span><span>GOLD → <b>MONGODB</b> → STREAMLIT</span></div>
      <div class="stats">
        <div class="stat"><span class="stat-value green">${PART2.supabaseLoadS.toLocaleString("pt-BR")} s</span><span class="stat-label">carga no Supabase (COPY)</span></div>
        <div class="stat"><span class="stat-value" style="color:#9279dc">${PART2.mongoLoadS.toLocaleString("pt-BR")} s</span><span class="stat-label">carga no MongoDB (insert_many)</span></div>
        <div class="stat"><span class="stat-value accent">${PART2.enginesMatch}</span><span class="stat-label">consultas com o mesmo resultado nos dois bancos e no Spark SQL</span></div>
      </div>
    `;
  }

  enter(tl) {
    const cam = this.ctx.cam;
    cam.place(new THREE.Vector3(0, 12, -2), new THREE.Vector3(0, 6, -10), 44);
    popIn(tl, this.gold, { at: 0.2, duration: 1.4, ease: "expo.out" });
    cam.move(tl, { position: new THREE.Vector3(2, 9, 25), target: new THREE.Vector3(3, 3.2, -1), duration: 4.5, at: 0.6 });
    popIn(tl, this.pg, { at: 1.4, duration: 1.4, ease: "expo.out" });
    popIn(tl, this.mongo, { at: 1.7, duration: 1.4, ease: "expo.out" });
    tl.to(this.tubes[0].userData.reveal, { value: 1, duration: 1.6 }, 2);
    tl.to(this.tubes[1].userData.reveal, { value: 1, duration: 1.6 }, 2);
    tl.to(this.streams[0], { opacity: 1, duration: 1 }, 2.6);
    fadeLabels(tl, this.dbLabels.slice(0, 3), { at: 1.6, stagger: 0.3 });
    popIn(tl, this.screen, { at: 3.4, duration: 1 });
    tl.to(this.tubes[2].userData.reveal, { value: 1, duration: 1.4 }, 3.8);
    tl.to(this.tubes[3].userData.reveal, { value: 1, duration: 1.4 }, 3.8);
    tl.to(this.streams[1], { opacity: 1, duration: 1 }, 4.4);
    fadeLabels(tl, [this.dbLabels[3]], { at: 4.2 });
  }

  update(dt, elapsed) {
    this.streams.forEach((s) => s.update(dt));
    this.gold.rotation.y += dt * 0.5;
    for (const doc of this.docs) {
      doc.position.y = doc.userData.base.y + Math.sin(elapsed * 0.8 + doc.userData.seed) * 0.15;
      doc.lookAt(this.ctx.camera.position.x, doc.getWorldPosition(new THREE.Vector3()).y, this.ctx.camera.position.z);
    }
  }
}
