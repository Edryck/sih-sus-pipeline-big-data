import * as THREE from "three";
import { Stage } from "./stage.js";
import { buildBrazilMap, rampColor } from "../mapBrazil.js";
import { edges } from "../models.js";
import { PALETTE, createGridFloor, standard, createHologramMaterial } from "../materials.js";
import { createBars3D, growBars, createTextPanel, fadePanel } from "../dataVisualization.js";
import { fadeLabels, popIn } from "../transitions.js";
import { MONTHLY_AVERAGE, MONTH_NAMES, STATE_RATE_2024, PANDEMIC_SHIFT, AGE_SEX, ELECTIVE_SHARE } from "../data/projectData.js";

const RING = 12;

export class SceneAnalysis extends Stage {
  static meta = { name: "Análise e resultados", layout: "bottom-left" };

  constructor(ctx) {
    super(ctx);
    this.environment.fog = { color: 0x080c12, density: 0.014 };
    this.copyAt = 1.4;
    this.environment.bloom = { strength: 0.4, radius: 0.4, threshold: 0.4 };
    this.hold = 8;
    this.interactive = true;
  }

  build() {
    this.addLights({ key: 1.5, rim: 1.4, ambient: 0.5 });
    this.group.add(createGridFloor({ color: PALETTE.blue, opacity: 0.22, cell: 2, fade: 60 }));
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 6, 0.6, 64), standard(0x0f1d2e, { metalness: 0.7, roughness: 0.3 }));
    pedestal.position.y = 0.3;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(6.2, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), createHologramMaterial({ color: PALETTE.blue, opacity: 0.035, scan: 0.3 }));
    dome.position.y = 0.6;
    this.group.add(pedestal, dome, edges(pedestal, PALETTE.cyan, 0.4));
    this.map = buildBrazilMap({ scale: 0.26, depth: 0.12 });
    const values = this.map.setValues(STATE_RATE_2024);
    for (const [uf, state] of Object.entries(this.map.states)) {
      state.material.emissive.copy(rampColor(values[uf]));
      state.material.emissiveIntensity = 0.3;
      state.holder.scale.y = 1 + values[uf] * 6;
    }
    this.mapHolder = new THREE.Group();
    this.mapHolder.add(this.map.group);
    this.mapHolder.position.y = 0.62;
    this.group.add(this.mapHolder);

    const rates = Object.entries(STATE_RATE_2024).sort((a, b) => b[1] - a[1]);
    const ageRates = AGE_SEX.map((row) => (row[3] + row[4]) / 2);
    this.axes = [
      {
        key: "temporal",
        title: "1 · Dimensão temporal",
        bars: createBars3D(MONTHLY_AVERAGE.map((v) => ({ value: v - 900000, color: PALETTE.cyan })), { width: 6, maxHeight: 3.2 }),
        panel: createTextPanel({ title: "Sazonalidade e tendência", lines: [
          ["2022 → 2024 (Parte 1)", "12,4 → 14,0 mi"],
          ["média mensal 2021 → 2025", "957 mil → 1,21 mi", "#53d9e8"],
          ["mês mais baixo (média 2021–25)", "fev · 1,01 mi"],
          ["mês mais alto (média 2021–25)", "ago · 1,14 mi"],
          ["eletivas 2021 → 2025", `${ELECTIVE_SHARE[0].elective.toLocaleString("pt-BR")}% → ${ELECTIVE_SHARE[4].elective.toLocaleString("pt-BR")}%`, "#5ad6a0"],
        ] }),
        note: "barras: média de AIHs por mês (jan–dez), eixo a partir de 900 mil",
      },
      {
        key: "territorial",
        title: "2 · Dimensão territorial",
        bars: createBars3D(rates.map(([, v], i) => ({ value: v - 4500, color: rampColor(1 - i / rates.length).getHex() })), { width: 7, maxHeight: 3.2, gap: 0.05 }),
        panel: createTextPanel({ title: "Taxa bruta por 100 mil hab. · 2024", lines: [
          ["maior · PR", "8.609,8", "#f1f5f9"],
          ["menor · SE", "5.150,9", "#53d9e8"],
          ["Brasil · 2024", "6.603,4"],
          ["método", "AIHs ÷ população × 100 mil"],
          ["recorte", "UF de residência · IBGE"],
        ] }),
        note: "barras: 27 UFs em ordem decrescente, eixo a partir de 4.500",
      },
      {
        key: "epidemiological",
        title: "3 · Dimensão epidemiológica",
        bars: createBars3D([
          { value: PANDEMIC_SHIFT[0].y2021, color: PALETTE.purple },
          { value: PANDEMIC_SHIFT[0].y2025, color: PALETTE.purple },
          { value: PANDEMIC_SHIFT[1].y2021, color: PALETTE.cyan },
          { value: PANDEMIC_SHIFT[1].y2025, color: PALETTE.cyan },
        ], { width: 4.6, maxHeight: 3.2, gap: 0.35 }),
        panel: createTextPanel({ title: "Capítulos I e X · 2021 × 2025", lines: [
          ["cap. I · infecciosas", "1,78 mi → 842 mil"],
          ["variação cap. I", "−52,8%", "#9279dc"],
          ["cap. X · respiratório", "774 mil → 1,42 mi"],
          ["variação cap. X", "+84,1%", "#53d9e8"],
          ["cap. XV lidera (Parte 1)", "16,6% das AIHs"],
        ] }),
        note: "coincide com o fim da fase aguda da COVID-19; causa não testada",
      },
      {
        key: "demographic",
        title: "4 · Dimensão demográfica",
        bars: createBars3D(ageRates.map((v) => ({ value: v, color: PALETTE.green })), { width: 6, maxHeight: 3.2 }),
        panel: createTextPanel({ title: "Letalidade hospitalar por faixa", lines: [
          ["20–29 anos (F / M)", "0,30% / 1,71%"],
          ["60–69 anos (F / M)", "7,46% / 8,49%"],
          ["80+ anos (F / M)", "18,90% / 18,97%", "#5ad6a0"],
          ["Brasil 2021–set/2026", "4,79%"],
          ["definição", "óbitos ÷ AIHs, não pessoas"],
        ] }),
        note: "barras: taxa de óbito média F/M por faixa (0–4 → 80+)",
      },
      {
        key: "technological",
        title: "5 · Dimensão tecnológica",
        bars: createBars3D([
          { value: 4.08, color: PALETTE.green },
          { value: 6.96, color: PALETTE.blue },
          { value: 22.25, color: PALETTE.gray },
          { value: 1.37, color: PALETTE.cyan },
        ], { width: 4.6, maxHeight: 3.2, gap: 0.35 }),
        panel: createTextPanel({ title: "Desempenho das ferramentas", lines: [
          ["Spark local × YARN (100%)", "4,08 s × 6,96 s"],
          ["CSV × Parquet (filtro SP)", "22,25 s × 1,37 s", "#53d9e8"],
          ["speedup com 4 executores", "2,04×"],
          ["Gold × Silver (q03)", "4,4× mais rápida", "#e0b85a"],
          ["Supabase × MongoDB (espaço)", "141,8 × 327,4 MB"],
        ] }),
        note: "barras: Spark local, YARN, CSV e Parquet (segundos, mediana)",
      },
    ];

    this.axes.forEach((axis, i) => {
      const angle = (i / this.axes.length) * Math.PI * 2 + Math.PI / 2;
      const holder = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(8, 0.2, 2.4), standard(0x0f1d2e, { metalness: 0.6, roughness: 0.35 }));
      base.position.y = 0.1;
      holder.add(base, edges(base, PALETTE.blue, 0.45));
      axis.bars.position.y = 0.2;
      holder.add(axis.bars);
      holder.position.set(Math.cos(angle) * RING, 0, Math.sin(angle) * RING);
      holder.lookAt(0, 0, 0);
      holder.rotateY(Math.PI);
      this.group.add(holder);
      const tangent = new THREE.Vector3(-Math.sin(angle), 0, Math.cos(angle));
      axis.panel.position.copy(holder.position).addScaledVector(tangent, 6.8).setY(3.4);
      this.group.add(axis.panel);
      axis.holder = holder;
      axis.angle = angle;
      axis.label = this.label(holder, `${axis.title}<small>${axis.note}</small>`, "", new THREE.Vector3(0, -0.7, 0));
    });
  }

  copy() {
    return `
      <p class="kicker">Análise e resultados</p>
      <h2 class="title">Padrões em <em>cinco</em> escalas</h2>
      <div class="chips">
        <span class="chip cyan">contagem = nº de AIHs</span>
        <span class="chip red">AIH ≠ pessoa</span>
        <span class="chip green">taxa = AIHs ÷ população × 100 mil</span>
        <span class="chip purple">taxas brutas, sem ajuste por idade</span>
      </div>
      <p class="note">Associações descritivas, sem inferência causal. Fontes: warehouse/resultados (q01, q02, q05, q07, q08) e benchmarks/resultados.csv. Arraste para explorar.</p>
    `;
  }

  shotFor(axis) {
    const out = new THREE.Vector3(Math.cos(axis.angle), 0, Math.sin(axis.angle));
    const tangent = new THREE.Vector3(-Math.sin(axis.angle), 0, Math.cos(axis.angle));
    const position = out.clone().multiplyScalar(RING + 15).addScaledVector(tangent, 1.5).setY(8);
    const target = out.clone().multiplyScalar(RING).addScaledVector(tangent, 1.5).setY(2.6);
    return { position, target };
  }

  enter(tl) {
    const cam = this.ctx.cam;
    cam.place(new THREE.Vector3(0, 42, 30), new THREE.Vector3(0, 0, 0), 42);
    popIn(tl, this.mapHolder, { at: 0.3, duration: 1.6, ease: "expo.out" });
    cam.move(tl, { position: new THREE.Vector3(0, 24, 34), target: new THREE.Vector3(0, 2, 0), duration: 2.6, at: 0.2 });
    this.axes.forEach((axis, i) => {
      growBars(tl, axis.bars, { at: 1.2 + i * 0.3, duration: 1.4 });
      fadePanel(tl, axis.panel, { at: 1.6 + i * 0.3 });
    });
    fadeLabels(tl, this.axes.map((a) => a.label), { at: 1.6, stagger: 0.3 });
    let at = 3.2;
    for (const axis of this.axes) {
      const shot = this.shotFor(axis);
      cam.move(tl, { position: shot.position, target: shot.target, duration: 2.2, at, ease: "power2.inOut" });
      at += 3.2;
    }
    cam.move(tl, { position: new THREE.Vector3(0, 26, 36), target: new THREE.Vector3(0, 2, 0), duration: 2.6, at });
    tl.call(() => cam.startOrbit({ center: new THREE.Vector3(0, 0, 0), radius: 36, height: 26, speed: 0.05 }), null, at + 2.6);
  }

  afterEnter() {
    this.ctx.cam.enableUserControl(true, { minDistance: 14, maxDistance: 70 });
  }

  update(dt) {
    this.mapHolder.rotation.y += dt * 0.08;
    const cameraPosition = this.ctx.camera.position;
    for (const axis of this.axes) axis.panel.lookAt(cameraPosition.x, axis.panel.position.y, cameraPosition.z);
  }
}
