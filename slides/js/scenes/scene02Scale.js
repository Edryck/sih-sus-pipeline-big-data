import * as THREE from "three";
import { Stage } from "./stage.js";
import { createDocumentMesh, createBed } from "../models.js";
import { createGridFloor, createGlowPointsMaterial, createPointsGeometry, PALETTE } from "../materials.js";
import { countUp } from "../ui.js";
import { PART2 } from "../data/projectData.js";

const COUNT = 4200;
const COLS = 10;
const ROWS = 7;

export class SceneScale extends Stage {
  static meta = { name: "A dimensão do problema", layout: "left" };

  constructor(ctx) {
    super(ctx);
    this.environment.fog = { color: 0x080c12, density: 0.03 };
    this.environment.dof = { focus: 24, aperture: 0.00012, maxblur: 0.004 };
    this.copyAt = 1.4;
    this.hold = 8;
  }

  build() {
    this.addLights({ key: 1.4, rim: 1.4 });
    this.group.add(createGridFloor({ color: PALETTE.blue, opacity: 0.35, cell: 1.5, fade: 50 }));

    this.beds = [];
    for (let i = 0; i < 6; i++) {
      const bed = createBed();
      bed.position.set(2 + i * 2.1, 0, 7);
      bed.rotation.y = Math.PI;
      this.group.add(bed);
      this.beds.push(bed);
    }

    this.docs = createDocumentMesh(COUNT);
    this.group.add(this.docs);
    this.spawn = [];
    this.scatter = [];
    this.structure = [];
    this.rotScatter = [];
    const center = new THREE.Vector3(8.5, 0, -4);
    const layers = Math.ceil(COUNT / (COLS * ROWS));
    for (let i = 0; i < COUNT; i++) {
      const bed = this.beds[i % this.beds.length];
      this.spawn.push(new THREE.Vector3(bed.position.x + (Math.random() - 0.5) * 0.6, 1.2, bed.position.z + (Math.random() - 0.5)));
      this.scatter.push(new THREE.Vector3(center.x + (Math.random() - 0.5) * 18, 1.5 + Math.random() * 10, center.z + (Math.random() - 0.5) * 14 + 2));
      this.rotScatter.push(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
      const layer = Math.floor(i / (COLS * ROWS));
      const cell = i % (COLS * ROWS);
      const col = cell % COLS;
      const row = Math.floor(cell / COLS);
      this.structure.push(new THREE.Vector3(center.x + (col - (COLS - 1) / 2) * 0.8, 0.1 + layer * (8.4 / layers), center.z + (row - (ROWS - 1) / 2) * 1.04));
    }
    this.state = { spawned: 0, form: 0 };
    this.dummy = new THREE.Object3D();
    this.flat = new THREE.Euler(-Math.PI / 2, 0, 0);
    this.qa = new THREE.Quaternion();
    this.qb = new THREE.Quaternion();

    const dustCount = 900;
    const dust = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) dust.set([(Math.random() - 0.3) * 40, Math.random() * 16, (Math.random() - 0.5) * 30], i * 3);
    this.dust = new THREE.Points(createPointsGeometry(dust), createGlowPointsMaterial({ color: PALETTE.cyan, size: 1.4, opacity: 0.5 }));
    this.group.add(this.dust);
  }

  copy() {
    return `
      <p class="kicker">A dimensão do problema</p>
      <div class="mega">
        <span class="mega-value" data-count="${PART2.rows}">0</span>
        <span class="mega-label">registros de internação</span>
      </div>
      <div class="mega-row">
        <div class="mega"><span class="mega-value" data-count="27">0</span><span class="mega-label">estados (UFs)</span></div>
        <div class="mega"><span class="mega-value">${PART2.period}</span><span class="mega-label">69 meses (2026 parcial)</span></div>
      </div>
      <p class="body">O SUS produz uma quantidade expressiva de informações sobre internações hospitalares. Transformar esses registros em conhecimento exige processos robustos de coleta, integração, qualidade e análise de dados.</p>
      <p class="note"><b>Registro ≠ pessoa.</b> Cada linha é uma AIH (Autorização de Internação Hospitalar). A mesma pessoa pode gerar várias AIHs. Na tela, cada documento representa um bloco agregado de registros, não uma internação individual.</p>
    `;
  }

  enter(tl) {
    const cam = this.ctx.cam;
    cam.place(new THREE.Vector3(6, 2.2, 15), new THREE.Vector3(6, 1.2, 6), 40);
    tl.to(this.state, { spawned: 1, duration: 5.5, ease: "power1.in" }, 0.4);
    cam.move(tl, { position: new THREE.Vector3(2, 6, 22), target: new THREE.Vector3(7.5, 4, -2), duration: 5, at: 0.8 });
    tl.to(this.state, { form: 1, duration: 4.5, ease: "power3.inOut" }, 5.6);
    cam.move(tl, { position: new THREE.Vector3(-1, 7.5, 21), target: new THREE.Vector3(6.5, 4, -3), duration: 4.5, at: 5.6 });
    tl.to(this.ctx.manager.bokeh.uniforms.focus, { value: 21, duration: 4 }, 5.6);
    const values = this.ctx.ui.copy.querySelectorAll("[data-count]");
    values.forEach((el, i) => countUp(el, Number(el.dataset.count), { duration: i === 0 ? 3.4 : 1.6, delay: 1.6 + i * 0.3, timeline: tl }));
  }

  update(dt, elapsed) {
    const visible = this.state.spawned * COUNT;
    const form = this.state.form;
    const flatQuat = this.qb.setFromEuler(this.flat);
    for (let i = 0; i < COUNT; i++) {
      const appear = THREE.MathUtils.clamp((visible - i) / 220, 0, 1);
      const delay = (i / COUNT) * 0.45;
      const f = THREE.MathUtils.smoothstep(form, delay, delay + 0.55);
      const e = 1 - Math.pow(1 - appear, 3);
      const p = this.dummy.position.copy(this.spawn[i]).lerp(this.scatter[i], e);
      p.y += Math.sin(elapsed * 0.8 + i) * 0.15 * (1 - f);
      p.lerp(this.structure[i], f);
      const r = this.rotScatter[i];
      this.dummy.rotation.set(r.x + elapsed * 0.2 * (1 - f), r.y + elapsed * 0.15, r.z);
      this.qa.setFromEuler(this.dummy.rotation);
      this.dummy.quaternion.copy(this.qa).slerp(flatQuat, f);
      const s = appear < 0.001 ? 0.0001 : 0.35 + 0.65 * e;
      this.dummy.scale.setScalar(s);
      this.dummy.updateMatrix();
      this.docs.setMatrixAt(i, this.dummy.matrix);
    }
    this.docs.instanceMatrix.needsUpdate = true;
    for (const bed of this.beds) bed.userData.pulse.material.opacity = 0.5 + 0.5 * Math.abs(Math.sin(elapsed * 3 + bed.position.x));
  }
}
