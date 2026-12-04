import * as THREE from "three";
import gsap from "gsap";

const $ = (selector) => document.querySelector(selector);

export class LabelLayer {
  constructor(container, camera) {
    this.container = container;
    this.camera = camera;
    this.items = [];
    this.vector = new THREE.Vector3();
  }

  add(target, html, className = "", offset = new THREE.Vector3()) {
    const el = document.createElement("div");
    el.className = `label3d ${className}`;
    el.innerHTML = html;
    el.style.opacity = "0";
    this.container.appendChild(el);
    const item = { el, target, offset, visible: true, owner: null };
    this.items.push(item);
    return item;
  }

  update(width, height) {
    for (const item of this.items) {
      if (item.target.isObject3D) item.target.getWorldPosition(this.vector);
      else this.vector.copy(item.target);
      this.vector.add(item.offset);
      this.vector.project(this.camera);
      const behind = this.vector.z > 1;
      const x = (this.vector.x * 0.5 + 0.5) * width;
      const y = (-this.vector.y * 0.5 + 0.5) * height;
      item.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      if (item.el.classList.contains("left")) item.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(0, -50%)`;
      item.el.style.visibility = behind ? "hidden" : "visible";
    }
  }

  remove(item) {
    item.el.remove();
    this.items = this.items.filter((i) => i !== item);
  }

  clear() {
    for (const item of this.items) item.el.remove();
    this.items = [];
  }
}

export function countUp(el, to, { duration = 2.4, decimals = 0, prefix = "", suffix = "", delay = 0, timeline } = {}) {
  const state = { value: 0 };
  const render = () => {
    el.textContent = `${prefix}${state.value.toLocaleString("pt-BR", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${suffix}`;
  };
  render();
  const tween = gsap.to(state, { value: to, duration, delay, ease: "power3.out", onUpdate: render, paused: Boolean(timeline) });
  if (timeline) timeline.add(tween.play(), delay);
  return tween;
}

export class UI {
  constructor(sceneDefinitions) {
    this.definitions = sceneDefinitions;
    this.copy = $("#copy");
    this.interactive = $("#interactive");
    this.handlers = {};
    this.buildMenu();
    this.buildProgress();
    this.bindControls();
  }

  on(event, handler) {
    this.handlers[event] = handler;
  }

  emit(event, ...args) {
    if (this.handlers[event]) this.handlers[event](...args);
  }

  buildMenu() {
    const list = $("#menuList");
    list.innerHTML = this.definitions
      .map((def, i) => `<li><button data-index="${i}"><span class="num">${String(i + 1).padStart(2, "0")}</span><span class="ttl">${def.name}</span></button></li>`)
      .join("");
    list.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-index]");
      if (!button) return;
      this.toggleMenu(false);
      this.emit("goto", Number(button.dataset.index));
    });
  }

  buildProgress() {
    const ticks = $("#progressTicks");
    ticks.innerHTML = this.definitions.map((def, i) => `<button data-index="${i}" title="${String(i + 1).padStart(2, "0")} · ${def.name}" aria-label="Ir para cena ${i + 1}"></button>`).join("");
    ticks.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-index]");
      if (button) this.emit("goto", Number(button.dataset.index));
    });
  }

  bindControls() {
    $("#btnPrev").addEventListener("click", () => this.emit("prev"));
    $("#btnNext").addEventListener("click", () => this.emit("next"));
    $("#btnPause").addEventListener("click", () => this.emit("pause"));
    $("#btnAuto").addEventListener("click", () => this.emit("auto"));
    $("#btnMenu").addEventListener("click", () => this.toggleMenu());
    $("#btnMenuClose").addEventListener("click", () => this.toggleMenu(false));
    $("#btnFull").addEventListener("click", () => this.toggleFullscreen());
    window.addEventListener("keydown", (event) => {
      if (event.target.closest && event.target.closest("input, textarea")) return;
      const key = event.key;
      if (key === "ArrowRight" || key === "PageDown") { event.preventDefault(); this.emit("next"); }
      else if (key === "ArrowLeft" || key === "PageUp") { event.preventDefault(); this.emit("prev"); }
      else if (key === " ") { event.preventDefault(); this.emit("pause"); }
      else if (key === "f" || key === "F") this.toggleFullscreen();
      else if (key === "a" || key === "A") this.emit("auto");
      else if (key === "m" || key === "M") this.toggleMenu();
      else if (key === "Escape" && $("#menu").classList.contains("open")) this.toggleMenu(false);
      else if (key === "Home") this.emit("goto", 0);
      else if (key === "End") this.emit("goto", this.definitions.length - 1);
      else if (/^[1-9]$/.test(key)) this.emit("goto", Number(key) - 1);
      else if (key === "0") this.emit("goto", 9);
    });
  }

  toggleMenu(force) {
    const menu = $("#menu");
    const open = force ?? !menu.classList.contains("open");
    menu.classList.toggle("open", open);
    menu.setAttribute("aria-hidden", String(!open));
  }

  toggleFullscreen() {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.();
  }

  setScene(index) {
    const def = this.definitions[index];
    $("#sceneNumber").textContent = String(index + 1).padStart(2, "0");
    $("#sceneName").textContent = def.name;
    $("#progressFill").style.width = `${(index / (this.definitions.length - 1)) * 100}%`;
    document.querySelectorAll("#progressTicks button").forEach((button, i) => {
      button.classList.toggle("active", i === index);
      button.classList.toggle("done", i < index);
    });
    document.querySelectorAll("#menuList button").forEach((button, i) => button.classList.toggle("active", i === index));
  }

  setPaused(paused) {
    document.body.classList.toggle("is-paused", paused);
    $("#btnPause").setAttribute("aria-label", paused ? "Retomar animações" : "Pausar animações");
  }

  setAuto(auto) {
    $("#btnAuto").setAttribute("aria-pressed", String(auto));
  }

  renderCopy(html, layout = "left") {
    this.copy.className = `layout-${layout}`;
    this.copy.innerHTML = html ? `<div class="copy-block">${html}</div>` : "";
    const items = this.copy.querySelectorAll(".copy-block > *");
    gsap.set(items, { opacity: 0, y: 16 });
    return items;
  }

  revealCopy(timeline, at = 0, stagger = 0.12) {
    const items = this.copy.querySelectorAll(".copy-block > *");
    if (items.length) timeline.to(items, { opacity: 1, y: 0, duration: 0.9, ease: "power3.out", stagger }, at);
    return timeline;
  }

  hideCopy(duration = 0.45) {
    const items = this.copy.querySelectorAll(".copy-block > *");
    return gsap.to(items, { opacity: 0, y: -8, duration, ease: "power2.in", stagger: 0.03 });
  }

  clearInteractive() {
    this.interactive.innerHTML = "";
  }

  loader(progress, text) {
    $("#loaderFill").style.width = `${Math.round(progress * 100)}%`;
    if (text) $("#loaderText").textContent = text;
  }

  hideLoader() {
    $("#loader").classList.add("hidden");
  }
}
