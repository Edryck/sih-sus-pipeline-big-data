import * as THREE from "three";
import { Stage } from "./stage.js";
import { buildBrazilMap, buildMuniPoints, rampColor } from "../mapBrazil.js";
import { createHospital } from "../models.js";
import { PALETTE, createGridFloor } from "../materials.js";
import { createChartPanel, fadePanel, createTextPanel, barConfig, lineConfig } from "../dataVisualization.js";
import { fadeLabels, fadeMaterial } from "../transitions.js";
import { STATE_RATE_2024, STATE_ADMISSIONS_2024, ANNUAL_TOTALS, TOP_CHAPTERS_BY_REGION, AGE_SEX } from "../data/projectData.js";

export class SceneDashboard extends Stage {
  static meta = { name: "Painel interativo e mapa", layout: "bottom-left" };

  constructor(ctx) {
    super(ctx);
    this.environment.fog = { color: 0x080c12, density: 0.012 };
    this.environment.bloom = { strength: 0.4, radius: 0.4, threshold: 0.4 };
    this.copyAt = 1.5;
    this.hold = 12;
  }

  build() {
    this.addLights({ key: 1.6, rim: 1.2, ambient: 0.5 });
    this.group.add(createGridFloor({ color: PALETTE.blue, opacity: 0.18, cell: 1, fade: 50, y: -0.02 }));
    this.map = buildBrazilMap({ scale: 0.42, depth: 0.15 });
    this.map.group.position.x = 3;
    this.group.add(this.map.group);
    const t = this.map.setValues(STATE_RATE_2024);
    this.heights = {};
    for (const [uf, state] of Object.entries(this.map.states)) {
      this.heights[uf] = 1 + t[uf] * 14;
      state.material.color.set(0x0c1a29);
      state.material.emissive.copy(rampColor(t[uf]));
      state.material.emissiveIntensity = 0;
      state.holder.scale.y = 0.01;
    }
    this.muni = buildMuniPoints({ scale: 0.42, y: 0, size: 0.5, opacity: 0 });
    this.muni.position.x = 3;
    const positions = this.muni.geometry.attributes.position.array;
    this.muni.userData.ufs.forEach((uf, i) => {
      positions[i * 3 + 1] = (this.heights[uf] ?? 1) * this.map.depth + 0.08;
    });
    this.muni.geometry.attributes.position.needsUpdate = true;
    this.muni.scale.y = 0.01;
    this.group.add(this.muni);

    this.hospitals = Object.entries(this.map.states).map(([uf, state]) => {
      const hospital = createHospital({ scale: 0.14 });
      hospital.position.copy(state.centroid).add(this.map.group.position);
      hospital.userData.uf = uf;
      hospital.visible = false;
      this.group.add(hospital);
      return hospital;
    });

    const ufLabels = Object.entries(this.map.states).map(([uf, state]) => this.label(state.anchor, uf, "uf", new THREE.Vector3(0, 0.6, 0)));
    this.ufLabels = ufLabels;

    const topStates = Object.entries(STATE_ADMISSIONS_2024).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const chapters = ["XV", "XIX", "XI", "X"];
    const regionOrder = ["Norte", "Nordeste", "Centro-Oeste", "Sudeste", "Sul"];
    const regionColors = ["#5ad6a0", "#53d9e8", "#9279dc", "#42a5d8", "#f1f5f9"];
    const female = AGE_SEX.reduce((sum, row) => sum + row[1], 0);
    const male = AGE_SEX.reduce((sum, row) => sum + row[2], 0);
    this.panels = [
      createChartPanel({
        title: "Internações por UF de residência",
        subtitle: "2024 · 10 maiores · milhões de AIHs (q01)",
        config: barConfig(topStates.map(([uf]) => uf), [{ name: "2024", values: topStates.map(([, v]) => +(v / 1e6).toFixed(2)), color: "#42a5d8" }], { horizontal: true }),
      }),
      createChartPanel({
        title: "Evolução temporal",
        subtitle: "internações por ano · milhões de AIHs (q01)",
        config: lineConfig(ANNUAL_TOTALS.map((r) => String(r.year)), [{ name: "internações", values: ANNUAL_TOTALS.map((r) => +(r.admissions / 1e6).toFixed(2)), color: "#53d9e8" }]),
        footer: "2022–2024: Parte 1 · 2021 e 2025: base ampliada da Parte 2",
      }),
      createChartPanel({
        title: "Distribuição por doença",
        subtitle: "capítulos CID-10 · milhões · 2021–set/2026 (q03)",
        config: barConfig(chapters, regionOrder.map((region, i) => ({ name: region, values: chapters.map((ch) => +(TOP_CHAPTERS_BY_REGION[region].find((r) => r[0] === ch)[2] / 1e6).toFixed(2)), color: regionColors[i] })), { legend: true, stacked: true }),
        footer: "XV gravidez/parto · XIX causas externas · XI digestivo · X respiratório",
        accent: "#9279dc",
      }),
      createChartPanel({
        title: "Distribuição por faixa etária",
        subtitle: "milhões de AIHs · F + M · 2021–set/2026 (q05)",
        config: barConfig(AGE_SEX.map((r) => r[0]), [
          { name: "F", values: AGE_SEX.map((r) => +(r[1] / 1e6).toFixed(2)), color: "#53d9e8" },
          { name: "M", values: AGE_SEX.map((r) => +(r[2] / 1e6).toFixed(2)), color: "#9279dc" },
        ], { legend: true, stacked: true }),
        accent: "#5ad6a0",
      }),
      createChartPanel({
        title: "Distribuição por sexo",
        subtitle: "AIHs · 2021–set/2026 (q05) · sem ignorados",
        config: {
          type: "doughnut",
          legend: true,
          data: { labels: [`Feminino ${(female / (female + male) * 100).toFixed(1).replace(".", ",")}%`, `Masculino ${(male / (female + male) * 100).toFixed(1).replace(".", ",")}%`], datasets: [{ data: [female, male], backgroundColor: ["#53d9e8", "#9279dc"], borderWidth: 0 }] },
          options: { scales: { x: { display: false }, y: { display: false } }, cutout: "62%" },
        },
        footer: "inclui partos (cap. XV), que pesam no total feminino",
        accent: "#9279dc",
      }),
      createTextPanel({
        title: "Distribuição por município · 2025",
        lines: [
          ["mediana municipal (por 100 mil hab.)", "7.522"],
          ["mediana · Sul", "9.853", "#f1f5f9"],
          ["mediana · Nordeste", "6.179", "#53d9e8"],
          ["municípios no mapa (centróides)", "5.572", "#5ad6a0"],
        ],
      }),
    ];
    const layout = [
      [-9.8, 16.4], [0, 16.4], [9.8, 16.4],
      [-9.8, 10.2], [0, 10.2], [9.8, 10.2],
    ];
    const order = [1, 0, 2, 3, 4, 5];
    order.forEach((panelIndex, slot) => {
      const panel = this.panels[panelIndex];
      const [x, y] = layout[slot];
      panel.scale.setScalar(1.4);
      panel.position.set(x + 2, y, -13);
      panel.rotation.x = -0.1;
      panel.rotation.y = -x * 0.025;
      this.group.add(panel);
    });
  }

  copy() {
    return `
      <p class="kicker">Painel interativo · Streamlit</p>
      <h2 class="title">Inteligência <em>geográfica</em></h2>
      <p class="body">Altura e cor de cada estado = taxa bruta de internações por 100 mil habitantes (UF de residência, 2024, população IBGE). Pontos = os 5.572 municípios com centróide (a dim_municipio tem 5.573). O painel em Streamlit consulta Supabase e MongoDB.</p>
      <div class="legend-rate"><span>5.151 (SE)</span><span class="bar"></span><span>8.610 (PR)</span></div>
      <p class="note">Ícones de hospital marcam o centro de cada UF de forma simbólica: não são a localização real dos hospitais.</p>
    `;
  }

  enter(tl) {
    const cam = this.ctx.cam;
    cam.place(new THREE.Vector3(0, 46, 22), new THREE.Vector3(0, 0, 0), 40);
    for (const [uf, state] of Object.entries(this.map.states)) {
      tl.to(state.material, { emissiveIntensity: 0.3, duration: 1.4 }, 0.6 + Math.random() * 0.6);
      tl.to(state.holder.scale, { y: this.heights[uf], duration: 2.2, ease: "power3.out" }, 1.4 + Math.random() * 0.8);
    }
    fadeMaterial(tl, this.muni.material, { to: 0.9, duration: 1.6, at: 1 });
    tl.to(this.muni.scale, { y: 1, duration: 2.6, ease: "power3.out" }, 1.5);
    tl.call(() => this.hospitals.forEach((h) => (h.visible = true)), null, 3.6);
    this.hospitals.forEach((hospital, i) => {
      const uf = hospital.userData.uf;
      tl.fromTo(hospital.position, { y: 8 }, { y: this.heights[uf] * this.map.depth + 0.02, duration: 1, ease: "bounce.out" }, 3.6 + i * 0.03);
    });
    fadeLabels(tl, this.ufLabels, { at: 3.4, stagger: 0.02 });
    cam.move(tl, { position: new THREE.Vector3(1, 10, 27), target: new THREE.Vector3(2, 8, -5), duration: 5, at: 0.4, fov: 50 });
    this.panels.forEach((panel, i) => {
      tl.from(panel.position, { z: -18, duration: 1.4, ease: "expo.out" }, 3.4 + i * 0.25);
      fadePanel(tl, panel, { at: 3.4 + i * 0.25 });
    });
    tl.call(() => cam.startOrbit({ center: new THREE.Vector3(1, 10, 26), radius: 1.2, height: 10, speed: 0.15 }), null, 6);
  }

  update(dt, elapsed) {
    for (const hospital of this.hospitals) hospital.rotation.y = Math.sin(elapsed * 0.3) * 0.3;
    this.panels.forEach((panel, i) => {
      panel.position.y += Math.sin(elapsed * 0.6 + i) * 0.002;
    });
  }
}
