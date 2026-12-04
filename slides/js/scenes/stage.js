import * as THREE from "three";

export class Stage {
  static meta = { name: "", layout: "left" };

  constructor(ctx) {
    this.ctx = ctx;
    this.group = new THREE.Group();
    this.labels = [];
    this.updaters = [];
    this.environment = {
      background: 0x080c12,
      fog: { color: 0x080c12, density: 0.018 },
      bloom: { strength: 0.55, radius: 0.45, threshold: 0.28 },
      dof: null,
      exposure: 1.0,
    };
    this.copyAt = 1.2;
    this.hold = 8;
    this.interactive = false;
  }

  get layout() {
    return this.constructor.meta.layout;
  }

  build() {}

  copy() {
    return "";
  }

  enter() {}

  update() {}

  exit() {}

  afterEnter() {}

  label(target, html, className = "", offset) {
    if (target && target.isVector3) {
      const anchor = new THREE.Object3D();
      anchor.position.copy(target);
      this.group.add(anchor);
      target = anchor;
    }
    const item = this.ctx.labels.add(target, html, className, offset || new THREE.Vector3());
    this.labels.push(item);
    return item;
  }

  addLights({ ambient = 0.35, key = 1.6, keyColor = 0xdbeeff, rim = 1.2, rimColor = 0x53d9e8, keyPosition = [8, 14, 10], rimPosition = [-10, 6, -12] } = {}) {
    const hemi = new THREE.HemisphereLight(0x9fc6ea, 0x080c12, ambient);
    const keyLight = new THREE.DirectionalLight(keyColor, key);
    keyLight.position.set(...keyPosition);
    const rimLight = new THREE.DirectionalLight(rimColor, rim);
    rimLight.position.set(...rimPosition);
    this.group.add(hemi, keyLight, rimLight);
    return { hemi, keyLight, rimLight };
  }

  onUpdate(fn) {
    this.updaters.push(fn);
  }

  tick(dt, elapsed) {
    for (const fn of this.updaters) fn(dt, elapsed);
    this.update(dt, elapsed);
  }

  dispose() {
    this.group.traverse((object) => {
      if (object.geometry) object.geometry.dispose();
      if (object.material) {
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) {
          for (const value of Object.values(material)) if (value && value.isTexture && !value.userData.shared) value.dispose();
          material.dispose();
        }
      }
    });
  }
}
