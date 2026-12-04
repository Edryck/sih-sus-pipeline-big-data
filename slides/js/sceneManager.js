import * as THREE from "three";
import gsap from "gsap";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { BokehPass } from "three/examples/jsm/postprocessing/BokehPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { CameraController } from "./cameraController.js";
import { LabelLayer } from "./ui.js";
import { tickMaterials } from "./materials.js";
import { transitionOut, transitionIn } from "./transitions.js";

export class SceneManager {
  constructor({ container, labelContainer, ui, stages }) {
    this.container = container;
    this.ui = ui;
    this.stages = stages;
    this.index = -1;
    this.current = null;
    this.busy = false;
    this.pending = null;
    this.paused = false;
    this.auto = false;
    this.autoCall = null;
    this.enterTimeline = null;
    this.elapsed = 0;
    this.maxPixelRatio = Math.min(window.devicePixelRatio || 1, 1.75);
    this.pixelRatio = this.maxPixelRatio;
    this.frameSamples = [];

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x080c12);
    this.scene.fog = new THREE.FogExp2(0x080c12, 0.018);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.35;

    this.camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 1500);
    this.cameraController = new CameraController(this.camera, this.renderer.domElement);
    this.labels = new LabelLayer(labelContainer, this.camera);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bokeh = new BokehPass(this.scene, this.camera, { focus: 20, aperture: 0.0004, maxblur: 0.006 });
    this.bokeh.enabled = false;
    this.composer.addPass(this.bokeh);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth / 2, window.innerHeight / 2), 0.85, 0.55, 0.12);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.ctx = {
      renderer: this.renderer,
      scene: this.scene,
      camera: this.camera,
      cam: this.cameraController,
      labels: this.labels,
      ui: this.ui,
      manager: this,
    };

    this.lastTime = performance.now();
    window.addEventListener("resize", () => this.resize());
    document.addEventListener("fullscreenchange", () => setTimeout(() => this.resize(), 60));
    this.loop = this.loop.bind(this);
  }

  resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height);
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(width, height);
    this.bloom.resolution.set(width / 2, height / 2);
  }

  start(index = 0) {
    this.goTo(index, true);
    requestAnimationFrame(this.loop);
  }

  applyEnvironment(stage) {
    const env = stage.environment;
    this.scene.background = new THREE.Color(env.background);
    this.scene.fog = env.fog ? new THREE.FogExp2(env.fog.color, env.fog.density) : null;
    this.bloom.strength = env.bloom.strength;
    this.bloom.radius = env.bloom.radius;
    this.bloom.threshold = env.bloom.threshold;
    this.renderer.toneMappingExposure = env.exposure;
    this.bokeh.enabled = Boolean(env.dof);
    if (env.dof) {
      this.bokeh.uniforms.focus.value = env.dof.focus;
      this.bokeh.uniforms.aperture.value = env.dof.aperture;
      this.bokeh.uniforms.maxblur.value = env.dof.maxblur;
    }
  }

  goTo(index, immediate = false) {
    if (index < 0 || index >= this.stages.length) return;
    if (this.busy) {
      this.pending = index;
      return;
    }
    if (index === this.index && this.current) return;
    this.busy = true;
    if (this.paused) this.togglePause(false);
    this.cancelAuto();
    const swap = () => this.swap(index);
    if (immediate || !this.current) {
      swap();
      return;
    }
    if (this.enterTimeline) this.enterTimeline.pause();
    transitionOut(this.ui).call(swap);
  }

  swap(index) {
    if (this.current) {
      if (this.enterTimeline) this.enterTimeline.kill();
      this.current.exit();
      this.scene.remove(this.current.group);
      this.current.dispose();
      this.labels.clear();
      this.ui.clearInteractive();
    }
    gsap.killTweensOf([this.cameraController.base, this.cameraController.target, this.camera]);
    this.cameraController.enableUserControl(false);
    this.cameraController.stopOrbit();
    this.cameraController.drift = 0.12;
    const StageClass = this.stages[index];
    const stage = new StageClass(this.ctx);
    stage.build();
    this.scene.add(stage.group);
    this.applyEnvironment(stage);
    this.index = index;
    this.current = stage;
    this.ui.setScene(index);
    this.ui.renderCopy(stage.copy(), stage.layout);
    const timeline = gsap.timeline({
      onComplete: () => {
        if (stage !== this.current) return;
        if (stage.interactive) stage.afterEnter();
        this.scheduleAuto();
      },
    });
    stage.enter(timeline);
    this.ui.revealCopy(timeline, stage.copyAt);
    transitionIn(timeline, { duration: 1.6, at: 0.1 });
    this.enterTimeline = timeline;
    this.renderer.compile(this.scene, this.camera);
    this.busy = false;
    if (this.pending !== null) {
      const next = this.pending;
      this.pending = null;
      if (next !== index) setTimeout(() => this.goTo(next), 400);
    }
  }

  next() {
    if (this.index < this.stages.length - 1) this.goTo(this.index + 1);
    else if (this.auto) this.toggleAuto(false);
  }

  prev() {
    if (this.index > 0) this.goTo(this.index - 1);
  }

  togglePause(force) {
    this.paused = force ?? !this.paused;
    if (this.paused) gsap.globalTimeline.pause();
    else gsap.globalTimeline.resume();
    this.ui.setPaused(this.paused);
  }

  toggleAuto(force) {
    this.auto = force ?? !this.auto;
    this.ui.setAuto(this.auto);
    if (this.auto) {
      if (this.paused) this.togglePause(false);
      if (this.enterTimeline && !this.enterTimeline.isActive()) this.scheduleAuto();
    } else {
      this.cancelAuto();
    }
  }

  scheduleAuto() {
    this.cancelAuto();
    if (!this.auto || !this.current) return;
    this.autoCall = gsap.delayedCall(this.current.hold, () => this.next());
  }

  cancelAuto() {
    if (this.autoCall) this.autoCall.kill();
    this.autoCall = null;
  }

  adaptQuality(dt) {
    this.frameSamples.push(dt);
    if (this.frameSamples.length < 90) return;
    const average = this.frameSamples.reduce((a, b) => a + b, 0) / this.frameSamples.length;
    this.frameSamples.length = 0;
    if (average > 0.03 && this.pixelRatio > 1) {
      this.pixelRatio = Math.max(1, this.pixelRatio - 0.25);
      this.resize();
    } else if (average < 0.014 && this.pixelRatio < this.maxPixelRatio) {
      this.pixelRatio = Math.min(this.maxPixelRatio, this.pixelRatio + 0.25);
      this.resize();
    }
  }

  loop() {
    requestAnimationFrame(this.loop);
    const now = performance.now();
    const raw = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;
    const dt = this.paused ? 0 : raw;
    this.elapsed += dt;
    if (this.current) this.current.tick(dt, this.elapsed);
    tickMaterials(this.elapsed, this.renderer.getPixelRatio());
    this.cameraController.update(dt, this.elapsed);
    this.composer.render();
    this.labels.update(window.innerWidth, window.innerHeight);
    if (!document.hidden) this.adaptQuality(raw);
  }
}
