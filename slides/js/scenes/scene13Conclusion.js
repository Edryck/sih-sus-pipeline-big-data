import * as THREE from "three";
import gsap from "gsap";
import { Stage } from "./stage.js";
import { buildBrazilMap, buildMuniPoints, muniPositionsFlat, projectFlat, stateCentroids } from "../mapBrazil.js";
import { createStarfield } from "../models.js";
import { PALETTE, createGlowPointsMaterial, createPointsGeometry } from "../materials.js";
import { FlowStream, arcCurve, createFlowTube } from "../dataPipeline.js";
import { fadeMaterial } from "../transitions.js";
import { TOP_FLOWS, PART1 } from "../data/projectData.js";

const SCALE = 0.5;

export class SceneConclusion extends Stage {
  static meta = { name: "Conclusão", layout: "left" };

  constructor(ctx) {
    super(ctx);
    this.environment.fog = { color: 0x080c12, density: 0.01 };
    this.environment.bloom = { strength: 0.55, radius: 0.5, threshold: 0.3 };
    this.copyAt = 2.4;
    this.hold = 30;
  }

  build() {
    this.addLights({ key: 1.2, rim: 1.2 });
    const { positions, scales } = createStarfield(1800, 300, 80);
    this.stars = new THREE.Points(createPointsGeometry(positions, { scales }), createGlowPointsMaterial({ color: 0xbfd8ef, size: 2, opacity: 0.7 }));
    this.group.add(this.stars);

    this.map = buildBrazilMap({ scale: SCALE, depth: 0.12, edgeOpacity: 0.5 });
    for (const state of Object.values(this.map.states)) {
      state.material.emissive.set(PALETTE.blue);
      state.material.emissiveIntensity = 0.08;
    }
    this.mapGroup = new THREE.Group();
    this.mapGroup.add(this.map.group);
    this.group.add(this.mapGroup);
    this.muni = buildMuniPoints({ scale: SCALE, y: 0.16, size: 0.55, opacity: 0 });
    this.mapGroup.add(this.muni);

    const all = muniPositionsFlat(SCALE, 0.16);
    const sample = all.filter((_, i) => i % 3 === 0);
    const segments = [];
    for (let i = 0; i < sample.length; i++) {
      let best = [Infinity, -1];
      let second = [Infinity, -1];
      const a = sample[i].position;
      for (let j = 0; j < sample.length; j++) {
        if (i === j) continue;
        const d = a.distanceToSquared(sample[j].position);
        if (d < best[0]) {
          second = best;
          best = [d, j];
        } else if (d < second[0]) second = [d, j];
      }
      for (const [, j] of [best, second]) {
        if (j < 0) continue;
        const b = sample[j].position;
        segments.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
    }
    const meshGeometry = new THREE.BufferGeometry();
    meshGeometry.setAttribute("position", new THREE.Float32BufferAttribute(segments, 3));
    meshGeometry.setDrawRange(0, 0);
    this.network = new THREE.LineSegments(meshGeometry, new THREE.LineBasicMaterial({ color: PALETTE.cyan, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.networkCount = segments.length / 3;
    this.networkReveal = { value: 0 };
    this.mapGroup.add(this.network);

    const centroids = stateCentroids();
    const max = TOP_FLOWS[0][2];
    this.flowCurves = TOP_FLOWS.map(([from, to, value]) => {
      const a = projectFlat(...centroids[from], SCALE);
      const b = projectFlat(...centroids[to], SCALE);
      const start = new THREE.Vector3(a.x, 0.2, -a.y);
      const end = new THREE.Vector3(b.x, 0.2, -b.y);
      const curve = arcCurve(start, end, 0.8 + start.distanceTo(end) * 0.35, 0);
      const tube = createFlowTube(curve, { color: from === "GO" && to === "DF" ? PALETTE.green : PALETTE.cyan, radius: 0.02 + (value / max) * 0.08, speed: 0.7, density: 3 });
      tube.userData.reveal.value = 0;
      this.mapGroup.add(tube);
      return { curve, tube };
    });
    this.flowStream = new FlowStream(this.flowCurves.map((f) => f.curve), { count: 420, size: 5, color: PALETTE.ice, speed: 0.22, jitter: 0.05, opacity: 0 });
    this.mapGroup.add(this.flowStream.points);
    this.mapGroup.position.x = 6;
  }

  copy() {
    return `
      <p class="kicker">Conclusão · dos registros à inteligência em saúde</p>
      <h2 class="title" style="font-size:clamp(26px,3vw,44px)">${(PART1.records / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} milhões de registros.<br>27 estados.<br><em>Uma infraestrutura de dados</em> para compreender a saúde pública.</h2>
      <ul class="list">
        <li><span>A preparação dos dados é fundamental para análises confiáveis.</span></li>
        <li><span>A arquitetura Bronze, Silver e Gold organiza o ciclo de vida dos dados.</span></li>
        <li><span>O modelo estrela facilita consultas analíticas.</span></li>
        <li><span>O processamento distribuído permite avaliar estratégias de escalabilidade; nesta escala, o Spark local foi mais rápido.</span></li>
        <li><span>A comparação entre PostgreSQL e MongoDB amplia a compreensão das alternativas de armazenamento.</span></li>
        <li><span>O painel geográfico facilita a exploração dos dados de internação.</span></li>
      </ul>
      <p class="note">Linhas no mapa: os 15 maiores fluxos residência → hospital entre UFs, 2021–2025 (q09). O maior é GO → DF, com 232.368 internações.</p>
    `;
  }

  finale() {
    return `
      <div class="finale">
        <span class="line">DOS DADOS À INFORMAÇÃO.</span>
        <span class="line" style="color:#53d9e8">DA INFORMAÇÃO AO CONHECIMENTO.</span>
        <span class="thanks">OBRIGADO!</span>
        <span class="meta">PROJETO ACADÊMICO — BIG DATA · INTERNAÇÕES HOSPITALARES DO SUS (SIH/RD) · DATASUS · IBGE · IPCA</span>
      </div>
    `;
  }

  enter(tl) {
    const cam = this.ctx.cam;
    cam.place(new THREE.Vector3(6, 40, 6), new THREE.Vector3(6, 0, 0), 42);
    cam.move(tl, { position: new THREE.Vector3(10, 17, 19), target: new THREE.Vector3(4, 0, -1), duration: 5, at: 0.2 });
    fadeMaterial(tl, this.muni.material, { to: 0.55, duration: 2, at: 0.8 });
    Object.values(this.map.states).forEach((state) => tl.to(state.material, { emissiveIntensity: 0.14, duration: 2 }, 1));
    tl.to(this.networkReveal, { value: 1, duration: 5, ease: "power2.inOut" }, 1.6);
    this.flowCurves.forEach((flow, i) => tl.to(flow.tube.userData.reveal, { value: 1, duration: 1.6, ease: "power2.inOut" }, 2.6 + i * 0.15));
    tl.to(this.flowStream, { opacity: 1, duration: 1.4 }, 3.6);
    tl.call(() => this.ctx.cam.startOrbit({ center: new THREE.Vector3(6, 0, 0), radius: 18, height: 17, speed: 0.04 }), null, 5.2);
    tl.call(() => this.showFinale(), null, 15);
  }

  showFinale() {
    const ui = this.ctx.ui;
    gsap.to(ui.copy.querySelectorAll(".copy-block > *"), {
      opacity: 0,
      y: -10,
      duration: 0.6,
      stagger: 0.03,
      onComplete: () => {
        ui.renderCopy(this.finale(), "center");
        const line = ui.copy.querySelectorAll(".finale > *");
        gsap.set(ui.copy.querySelectorAll(".copy-block > *"), { opacity: 1, y: 0 });
        gsap.from(line, { opacity: 0, y: 18, duration: 1.2, stagger: 0.5, ease: "power3.out" });
      },
    });
    gsap.to(this.mapGroup.position, { x: 0, duration: 3, ease: "power2.inOut" });
    gsap.to(this.network.material, { opacity: 0.18, duration: 3 });
    this.ctx.cam.stopOrbit();
    this.finaleTimeline = gsap.timeline();
    this.ctx.cam.move(this.finaleTimeline, { position: new THREE.Vector3(0, 30, 16), target: new THREE.Vector3(0, -4, -2), duration: 4 });
  }

  exit() {
    if (this.finaleTimeline) this.finaleTimeline.kill();
    gsap.killTweensOf([this.mapGroup.position, this.network.material]);
  }

  update(dt) {
    this.flowStream.update(dt);
    const count = Math.floor(this.networkCount * this.networkReveal.value);
    this.network.geometry.setDrawRange(0, count - (count % 2));
    this.stars.rotation.y += dt * 0.003;
  }
}
