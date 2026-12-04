import * as THREE from "three";
import gsap from "gsap";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export class CameraController {
  constructor(camera, domElement) {
    this.camera = camera;
    this.base = new THREE.Vector3(0, 0, 30);
    this.target = new THREE.Vector3();
    this.drift = 0.12;
    this.driftSpeed = 0.18;
    this.orbit = { active: false, radius: 0, speed: 0, angle: 0, height: 0, center: new THREE.Vector3() };
    this.controls = new OrbitControls(camera, domElement);
    this.controls.enabled = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.rotateSpeed = 0.5;
    this.controls.zoomSpeed = 0.6;
    this.userControl = false;
  }

  place(position, target, fov) {
    this.stopOrbit();
    this.base.copy(position);
    this.target.copy(target);
    if (fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.apply(0);
  }

  move(timeline, { position, target, duration = 3, ease = "power2.inOut", at = 0, fov }) {
    if (position) timeline.to(this.base, { x: position.x, y: position.y, z: position.z, duration, ease }, at);
    if (target) timeline.to(this.target, { x: target.x, y: target.y, z: target.z, duration, ease }, at);
    if (fov) timeline.to(this.camera, { fov, duration, ease, onUpdate: () => this.camera.updateProjectionMatrix() }, at);
    return timeline;
  }

  startOrbit({ center = new THREE.Vector3(), radius, height, speed = 0.05, angle }) {
    this.orbit.active = true;
    this.orbit.center.copy(center);
    this.orbit.radius = radius ?? Math.hypot(this.base.x - center.x, this.base.z - center.z);
    this.orbit.height = height ?? this.base.y;
    this.orbit.speed = speed;
    this.orbit.angle = angle ?? Math.atan2(this.base.z - center.z, this.base.x - center.x);
  }

  stopOrbit() {
    this.orbit.active = false;
  }

  enableUserControl(enabled, { minDistance = 4, maxDistance = 60 } = {}) {
    this.userControl = enabled;
    this.controls.enabled = enabled;
    if (enabled) {
      this.stopOrbit();
      this.controls.minDistance = minDistance;
      this.controls.maxDistance = maxDistance;
      this.controls.target.copy(this.target);
      this.camera.position.copy(this.base);
      this.controls.update();
    }
  }

  focus(position, target, duration = 1.6) {
    const wasUser = this.userControl;
    if (wasUser) this.controls.enabled = false;
    this.userControl = false;
    const tl = gsap.timeline({
      onComplete: () => {
        if (wasUser) this.enableUserControl(true, { minDistance: this.controls.minDistance, maxDistance: this.controls.maxDistance });
      },
    });
    this.base.copy(this.camera.position);
    this.move(tl, { position, target, duration, ease: "power3.inOut" });
    return tl;
  }

  apply(elapsed) {
    if (this.userControl) {
      this.controls.update();
      this.base.copy(this.camera.position);
      this.target.copy(this.controls.target);
      return;
    }
    if (this.orbit.active) {
      this.base.x = this.orbit.center.x + Math.cos(this.orbit.angle) * this.orbit.radius;
      this.base.z = this.orbit.center.z + Math.sin(this.orbit.angle) * this.orbit.radius;
      this.base.y = this.orbit.height;
    }
    const d = this.drift;
    this.camera.position.set(
      this.base.x + Math.sin(elapsed * this.driftSpeed) * d,
      this.base.y + Math.sin(elapsed * this.driftSpeed * 1.3 + 1.1) * d * 0.6,
      this.base.z + Math.cos(elapsed * this.driftSpeed * 0.8) * d,
    );
    this.camera.lookAt(this.target);
  }

  update(dt, elapsed) {
    if (this.orbit.active) this.orbit.angle += dt * this.orbit.speed;
    this.apply(elapsed);
  }
}
