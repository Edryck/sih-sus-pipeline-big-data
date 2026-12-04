import * as THREE from "three";
import gsap from "gsap";
import { Stage } from "./stage.js";
import { createFrameGate } from "../models.js";
import { createGridFloor, PALETTE, standard } from "../materials.js";
import { createFlowTube } from "../dataPipeline.js";
import { fadeLabels, popIn } from "../transitions.js";
import { CLEANING_RULES_PART1, PART1 } from "../data/projectData.js";

const GATES = [
  { x: -7.5, title: "Validação de códigos", detail: "CID, município, idade", color: PALETTE.cyan },
  { x: -2.5, title: "Valores ausentes", detail: "categoria ignorado ou nulo", color: PALETTE.blue },
  { x: 2.5, title: "Correção de tipos", detail: "texto → data, inteiro, decimal", color: PALETTE.purple },
  { x: 7.5, title: "Padronização", detail: "snake_case · IPCA · flags", color: PALETTE.green },
];
const COUNT = 300;
const START = -15;
const END = 15;
const LANE = 1.2;

export class SceneQuality extends Stage {
  static meta = { name: "Qualidade e limpeza", layout: "bottom-left" };

  constructor(ctx) {
    super(ctx);
    this.environment.fog = { color: 0x080c12, density: 0.026 };
    this.copyAt = 2;
    this.hold = 9;
  }

  build() {
    this.addLights({ key: 1.6, rim: 1.4, ambient: 0.6 });
    this.group.position.x = 2;
    this.group.add(createGridFloor({ color: PALETTE.blue, opacity: 0.3, cell: 1, fade: 40 }));
    const rail = new THREE.Mesh(new THREE.BoxGeometry(END - START + 2, 0.04, 0.9), standard(0x0f1d2e, { metalness: 0.6, roughness: 0.4, emissive: PALETTE.blue, emissiveIntensity: 0.1 }));
    rail.position.y = 0.5;
    this.group.add(rail);

    this.gates = GATES.map((gate) => {
      const frame = createFrameGate({ width: 2.2, height: 3.6, color: gate.color });
      frame.rotation.y = Math.PI / 2;
      frame.position.set(gate.x, 0, 0);
      this.group.add(frame);
      const lane = new THREE.CatmullRomCurve3([
        new THREE.Vector3(gate.x - LANE, 1.0, 0),
        new THREE.Vector3(gate.x - LANE * 0.5, 2.6, -1.1),
        new THREE.Vector3(gate.x, 3.2, -1.4),
        new THREE.Vector3(gate.x + LANE * 0.5, 2.6, -1.1),
        new THREE.Vector3(gate.x + LANE, 1.0, 0),
      ]);
      const tube = createFlowTube(lane, { color: PALETTE.gold, radius: 0.025, opacity: 0.55, speed: 0.8, density: 3 });
      this.group.add(tube);
      const label = this.label(frame, `${gate.title}<small>${gate.detail}</small>`, "", new THREE.Vector3(0, 4.4, 0));
      return { ...gate, frame, lane, label };
    });

    this.records = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 0.22, 0.22), new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.1 }), COUNT);
    this.records.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.records.frustumCulled = false;
    this.group.add(this.records);
    this.meta = Array.from({ length: COUNT }, (_, i) => ({
      offset: i / COUNT,
      gate: (i * 7919) % 5 === 0 ? (i * 31) % GATES.length : -1,
      z: ((i * 37) % 9 - 4) * 0.08,
      lift: ((i * 13) % 7) * 0.04,
    }));
    this.colors = {
      valid: new THREE.Color(PALETTE.cyan),
      done: new THREE.Color(PALETTE.green),
      issue: new THREE.Color(PALETTE.red),
      fixing: new THREE.Color(PALETTE.gold),
      flagged: new THREE.Color(PALETTE.purple),
    };
    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();
    this.flow = { rate: 0 };
    this.time = 0;

    this.inLabel = this.label(new THREE.Vector3(START + 1, 1.6, 0), "Bronze<small>texto bruto, 113 colunas</small>", "bronze", new THREE.Vector3());
    this.outLabel = this.label(new THREE.Vector3(END - 1, 1.6, 0), "Silver<small>35 colunas tipadas</small>", "silver", new THREE.Vector3());
  }

  copy() {
    return `
      <p class="kicker">Qualidade e limpeza dos dados</p>
      <h2 class="title">Cada transformação precisa ser <em>rastreável</em>.</h2>
      <p class="body">Registros com problemas não são apagados: passam pela faixa de correção, recebem categoria <strong>ignorado</strong>, valor nulo nas médias ou uma <strong>flag</strong>, e voltam ao fluxo. Cada regra entra no log com problema, decisão, justificativa e linhas afetadas.</p>
      <div class="chips">
        <span class="chip cyan">registro válido</span>
        <span class="chip red">problema detectado</span>
        <span class="chip" style="color:#e0b85a;border-color:rgba(224,184,90,.5)">em correção</span>
        <span class="chip purple">marcado com flag</span>
        <span class="chip green">pronto para a Silver</span>
      </div>
    `;
  }

  buildLog() {
    const rows = CLEANING_RULES_PART1.map((rule) => `
      <div class="log-row" data-row>
        <span class="p">${rule.problem}</span><span class="n">${rule.rows.toLocaleString("pt-BR")}</span>
        <span class="d">${rule.decision}</span>
      </div>`).join("");
    this.ctx.ui.interactive.innerHTML = `
      <div class="log-panel" id="cleanLog">
        <div class="log-head"><span><span class="live-dot"></span>reports/log_limpeza.csv</span><span>LINHAS AFETADAS</span></div>
        ${rows}
        <div class="log-foot">Parte 1 · ${PART1.records.toLocaleString("pt-BR")} AIHs · 16 regras no log completo (8 principais acima) · nenhuma linha apagada.</div>
      </div>`;
    const panel = this.ctx.ui.interactive.querySelector("#cleanLog");
    gsap.set(panel, { opacity: 0, x: 30 });
    gsap.set(panel.querySelectorAll("[data-row]"), { opacity: 0, x: 14 });
    return panel;
  }

  enter(tl) {
    const cam = this.ctx.cam;
    cam.place(new THREE.Vector3(-18, 3, 8), new THREE.Vector3(-8, 1.5, 0), 40);
    const panel = this.buildLog();
    this.gates.forEach((gate, i) => popIn(tl, gate.frame, { at: 0.3 + i * 0.25, ease: "expo.out", duration: 1.2 }));
    fadeLabels(tl, this.gates.map((g) => g.label).concat([this.inLabel, this.outLabel]), { at: 1, stagger: 0.2 });
    tl.to(this.flow, { rate: 1, duration: 2 }, 0.5);
    tl.to(panel, { opacity: 1, x: 0, duration: 1, ease: "power3.out" }, 2.4);
    tl.to(panel.querySelectorAll("[data-row]"), { opacity: 1, x: 0, duration: 0.6, stagger: 0.35, ease: "power2.out" }, 2.8);
    cam.move(tl, { position: new THREE.Vector3(-3, 12, 21), target: new THREE.Vector3(0, 1.2, 0), duration: 6, at: 0.3 });
  }

  update(dt) {
    this.time += dt * this.flow.rate;
    for (let i = 0; i < COUNT; i++) {
      const m = this.meta[i];
      const u = (m.offset + this.time * 0.035) % 1;
      const x = START + u * (END - START);
      const p = this.dummy.position.set(x, 0.66 + m.lift, m.z);
      let color = this.colors.valid;
      if (m.gate >= 0) {
        const gate = GATES[m.gate];
        if (x < gate.x - LANE) color = this.colors.issue;
        else if (x <= gate.x + LANE) {
          const t = (x - (gate.x - LANE)) / (LANE * 2);
          this.gates[m.gate].lane.getPointAt(t, p);
          p.z += m.z;
          color = this.color.copy(this.colors.issue).lerp(this.colors.fixing, Math.min(1, t * 2)).lerp(this.colors.flagged, Math.max(0, t * 2 - 1));
        } else color = this.colors.flagged;
      }
      if (x > GATES[3].x + LANE) color = m.gate >= 0 ? this.color.copy(this.colors.flagged).lerp(this.colors.done, 0.5) : this.colors.done;
      const edge = Math.min(1, u * 25, (1 - u) * 25);
      this.dummy.scale.setScalar(edge);
      this.dummy.rotation.set(x * 0.6, x * 0.4, 0);
      this.dummy.updateMatrix();
      this.records.setMatrixAt(i, this.dummy.matrix);
      this.records.setColorAt(i, color);
    }
    this.records.instanceMatrix.needsUpdate = true;
    this.records.instanceColor.needsUpdate = true;
    this.gates.forEach((gate, i) => {
      gate.frame.userData.beam.position.y = 1.8 + Math.sin(this.time * 4 + i) * 1.5;
    });
  }
}
