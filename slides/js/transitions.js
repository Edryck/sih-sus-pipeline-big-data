import gsap from "gsap";

const veil = () => document.getElementById("veil");
const labels = () => document.getElementById("labels");

export function transitionOut(ui, { duration = 0.8 } = {}) {
  const tl = gsap.timeline();
  document.body.classList.add("is-transitioning");
  tl.add(ui.hideCopy(duration * 0.55), 0);
  tl.to(labels(), { opacity: 0, duration: duration * 0.5, ease: "power2.in" }, 0);
  tl.to(veil(), { opacity: 1, duration, ease: "power2.inOut" }, 0.05);
  return tl;
}

export function transitionIn(timeline, { duration = 1.4, at = 0 } = {}) {
  timeline.to(veil(), { opacity: 0, duration, ease: "power2.out" }, at);
  timeline.to(labels(), { opacity: 1, duration: duration * 0.8, ease: "power2.out" }, at + 0.2);
  timeline.call(() => document.body.classList.remove("is-transitioning"), null, at + duration * 0.5);
  return timeline;
}

export function fadeLabels(timeline, items, { at = 0, duration = 0.7, stagger = 0.06, to = 1 } = {}) {
  const elements = items.map((item) => item.el);
  if (elements.length) timeline.to(elements, { opacity: to, duration, stagger, ease: "power2.out" }, at);
  return timeline;
}

export function fadeMaterial(timeline, material, { to = 1, duration = 1, at = 0, key = "opacity", ease = "power2.out" } = {}) {
  if (material.uniforms && material.uniforms.uOpacity && key === "opacity") {
    timeline.to(material.uniforms.uOpacity, { value: to, duration, ease }, at);
  } else {
    material.transparent = true;
    timeline.to(material, { [key]: to, duration, ease }, at);
  }
  return timeline;
}

export function popIn(timeline, object, { at = 0, duration = 1, from = 0.001, to = 1, ease = "back.out(1.6)" } = {}) {
  object.scale.setScalar(from);
  timeline.to(object.scale, { x: to, y: to, z: to, duration, ease }, at);
  return timeline;
}
