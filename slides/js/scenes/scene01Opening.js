import * as THREE from "three";
import { Stage } from "./stage.js";
import { buildGlobe, latLonToVector3 } from "../mapBrazil.js";
import { createStarfield } from "../models.js";
import { PALETTE, createGlowPointsMaterial, createPointsGeometry, emissiveBasic } from "../materials.js";
import { fadeMaterial } from "../transitions.js";
import geoData from "../data/geoData.json";

export class SceneOpening extends Stage {
  static meta = { name: "O Brasil e seus milhões de registros", layout: "hero" };

  constructor(ctx) {
    super(ctx);
    this.environment.fog = null;
    this.environment.bloom = { strength: 0.75, radius: 0.6, threshold: 0.14 };
    this.copyAt = 7.2;
    this.hold = 7;
  }

  build() {
    const { positions, scales } = createStarfield(3200, 420, 90);
    this.stars = new THREE.Points(createPointsGeometry(positions, { scales }), createGlowPointsMaterial({ color: 0xbfd8ef, size: 2.2, opacity: 0, twinkle: 0.55 }));
    this.group.add(this.stars);

    this.globe = buildGlobe({ radius: 5 });
    this.globe.group.rotation.y = -2.4;
    this.globe.group.scale.setScalar(0.001);
    this.group.add(this.globe.group);

    const sun = new THREE.DirectionalLight(0xcfe6ff, 2.2);
    sun.position.set(-20, 10, 30);
    this.group.add(new THREE.AmbientLight(0x2a4660, 0.6), sun);

    const picks = [];
    const step = Math.floor(geoData.muni.length / 140);
    for (let i = 0; i < geoData.muni.length; i += step) picks.push(geoData.muni[i]);
    this.beams = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.008, 0.008, 1, 6).translate(0, 0.5, 0), emissiveBasic(PALETTE.cyan, 0.75), picks.length);
    this.beamData = picks.map(([lon, lat]) => {
      const position = latLonToVector3(lat, lon, 5.01);
      const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), position.clone().normalize());
      return { position, quaternion, phase: Math.random() * Math.PI * 2, speed: 0.6 + Math.random() * 1.4 };
    });
    this.beamGrowth = { value: 0 };
    this.globe.group.add(this.beams);
    this.dummy = new THREE.Object3D();
  }

  copy() {
    return `
      <p class="kicker">Projeto Acadêmico — Big Data</p>
      <h1 class="title">Internações hospitalares do <em>SUS</em> no Brasil</h1>
      <p class="subtitle">Big Data, Engenharia de Dados e Analytics aplicados à saúde pública.</p>
      <p class="meta">Análise de dados de 2022 a 2024 · 27 UFs · DATASUS SIH/RD + IBGE + IPCA</p>
    `;
  }

  enter(tl) {
    const cam = this.ctx.cam;
    const dir = this.globe.brazilDirection.clone();
    const up = new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(dir.clone().negate(), up).normalize();
    const finalPos = dir.clone().multiplyScalar(17.5).add(new THREE.Vector3(0, -0.6, 0));
    const finalTarget = right.clone().multiplyScalar(-3.4).add(new THREE.Vector3(0, -1.2, 0));
    cam.place(new THREE.Vector3(0, 6, 70), new THREE.Vector3(0, 0, 0), 38);
    cam.drift = 0.05;

    fadeMaterial(tl, this.stars.material, { to: 1, duration: 3, at: 0.2 });
    tl.to(this.globe.group.scale, { x: 1, y: 1, z: 1, duration: 3.2, ease: "expo.out" }, 0.8);
    tl.to(this.globe.group.rotation, { y: 0, duration: 7.5, ease: "power3.inOut" }, 0.8);
    cam.move(tl, { position: new THREE.Vector3(0, 3, 26), target: new THREE.Vector3(0, 0, 0), duration: 3.4, ease: "power2.inOut", at: 0.6 });
    cam.move(tl, { position: finalPos, target: finalTarget, duration: 4.2, ease: "power3.inOut", at: 3.6, fov: 34 });
    fadeMaterial(tl, this.globe.brazilDots.material, { to: 0.8, duration: 1.8, at: 4.6 });
    tl.to(this.globe.outlineMaterial, { opacity: 0.55, duration: 1.8, ease: "power2.out" }, 5.2);
    fadeMaterial(tl, this.globe.muniDots.material, { to: 0.55, duration: 2.4, at: 6.0 });
    tl.to(this.beamGrowth, { value: 1, duration: 2.5, ease: "power2.out" }, 6.4);
    tl.to(this.globe.worldDots.material.uniforms.uOpacity, { value: 0.45, duration: 2, ease: "power2.out" }, 5);
  }

  update(dt, elapsed) {
    for (let i = 0; i < this.beamData.length; i++) {
      const beam = this.beamData[i];
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * beam.speed + beam.phase);
      this.dummy.position.copy(beam.position);
      this.dummy.quaternion.copy(beam.quaternion);
      this.dummy.scale.set(1, 0.001 + this.beamGrowth.value * (0.15 + pulse * 0.55), 1);
      this.dummy.updateMatrix();
      this.beams.setMatrixAt(i, this.dummy.matrix);
    }
    this.beams.instanceMatrix.needsUpdate = true;
    this.stars.rotation.y += dt * 0.004;
  }
}
