import * as THREE from "three";
import Chart from "chart.js/auto";
import { PALETTE, standard, lineMaterial } from "./materials.js";
import { FONTS, roundRect } from "./textures.js";

Chart.defaults.font.family = "Inter, system-ui, sans-serif";
Chart.defaults.color = "#8795a5";

export const formatInt = (value) => Math.round(value).toLocaleString("pt-BR");
export const formatDecimal = (value, digits = 1) => value.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export function createBars3D(items, { width = 8, maxHeight = 4, depth = 0.4, gap = 0.18, baseY = 0 } = {}) {
  const group = new THREE.Group();
  const max = Math.max(...items.map((item) => item.value));
  const barWidth = (width - gap * (items.length - 1)) / items.length;
  const bars = items.map((item, i) => {
    const height = Math.max(0.02, (item.value / max) * maxHeight);
    const color = new THREE.Color(item.color ?? PALETTE.cyan);
    const geometry = new THREE.BoxGeometry(barWidth, 1, depth);
    geometry.translate(0, 0.5, 0);
    const mesh = new THREE.Mesh(geometry, standard(color, { emissive: color, emissiveIntensity: 0.18, roughness: 0.4, metalness: 0.3 }));
    mesh.position.set(-width / 2 + barWidth / 2 + i * (barWidth + gap), baseY, 0);
    mesh.scale.y = 0.0001;
    mesh.userData.targetHeight = height;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(barWidth, 0.02, depth), new THREE.MeshBasicMaterial({ color: PALETTE.cyan, transparent: true, opacity: 0.7 }));
    cap.position.y = 1;
    mesh.add(cap);
    group.add(mesh);
    return mesh;
  });
  const axis = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-width / 2 - 0.2, baseY, 0), new THREE.Vector3(width / 2 + 0.2, baseY, 0)]), lineMaterial(PALETTE.gray, 0.6));
  group.add(axis);
  group.userData.bars = bars;
  return group;
}

export function growBars(timeline, group, { duration = 1.2, stagger = 0.05, at = 0 } = {}) {
  group.userData.bars.forEach((bar, i) => {
    timeline.to(bar.scale, { y: bar.userData.targetHeight, duration, ease: "power3.out" }, at + i * stagger);
  });
  return timeline;
}

function drawPanelFrame(ctx, w, h, title, subtitle, accent) {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "rgba(8,14,22,0.86)";
  roundRect(ctx, 3, 3, w - 6, h - 6, 14);
  ctx.fill();
  ctx.strokeStyle = "rgba(135,149,165,0.35)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.fillRect(22, 24, 34, 3);
  ctx.fillStyle = "#f1f5f9";
  ctx.font = `600 26px ${FONTS.title}`;
  ctx.fillText(title, 22, 62);
  ctx.fillStyle = "#8795a5";
  ctx.font = `400 17px ${FONTS.mono}`;
  ctx.fillText(subtitle, 22, 90);
}

export function createChartPanel({ title, subtitle = "", config, width = 760, height = 470, worldWidth = 6.6, accent = "#53d9e8", footer = "" }) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  drawPanelFrame(ctx, width, height, title, subtitle, accent);
  const chartCanvas = document.createElement("canvas");
  const chartWidth = width - 44;
  const chartHeight = height - 140 - (footer ? 24 : 0);
  chartCanvas.width = chartWidth;
  chartCanvas.height = chartHeight;
  chartCanvas.style.width = `${chartWidth}px`;
  chartCanvas.style.height = `${chartHeight}px`;
  const chart = new Chart(chartCanvas.getContext("2d"), {
    ...config,
    options: {
      responsive: false,
      animation: false,
      devicePixelRatio: 1,
      plugins: { legend: { display: Boolean(config.legend), labels: { color: "#c9d3de", boxWidth: 12, font: { size: 15 } } }, tooltip: { enabled: false } },
      scales: {
        x: { grid: { color: "rgba(135,149,165,0.1)" }, ticks: { color: "#8795a5", font: { size: 15 } } },
        y: { grid: { color: "rgba(135,149,165,0.1)" }, ticks: { color: "#8795a5", font: { size: 14 } }, beginAtZero: true },
      },
      ...(config.options || {}),
    },
  });
  ctx.drawImage(chartCanvas, 22, 112);
  if (footer) {
    ctx.fillStyle = "#8795a5";
    ctx.font = `400 15px ${FONTS.mono}`;
    ctx.fillText(footer, 22, height - 22);
  }
  chart.destroy();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide, depthWrite: false, opacity: 0 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(worldWidth, (worldWidth * height) / width), material);
  const frameGeometry = new THREE.EdgesGeometry(mesh.geometry);
  const frame = new THREE.LineSegments(frameGeometry, lineMaterial(accent, 0));
  frame.scale.setScalar(1.002);
  mesh.add(frame);
  mesh.userData.frame = frame;
  return mesh;
}

export function fadePanel(timeline, panel, { to = 1, duration = 0.9, at = 0 } = {}) {
  timeline.to(panel.material, { opacity: to, duration, ease: "power2.out" }, at);
  timeline.to(panel.userData.frame.material, { opacity: to * 0.7, duration, ease: "power2.out" }, at);
  return timeline;
}

export function createTextPanel({ title, lines, width = 620, worldWidth = 5.2, accent = "#53d9e8" }) {
  const lineHeight = 36;
  const height = 120 + lines.length * lineHeight;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  drawPanelFrame(ctx, width, height, title, "", accent);
  lines.forEach(([label, value, color], i) => {
    const y = 100 + i * lineHeight + 20;
    ctx.fillStyle = "#c9d3de";
    ctx.font = `400 20px ${FONTS.body}`;
    ctx.fillText(label, 22, y);
    ctx.fillStyle = color || "#f1f5f9";
    ctx.font = `500 21px ${FONTS.mono}`;
    ctx.textAlign = "right";
    ctx.fillText(value, width - 22, y);
    ctx.textAlign = "left";
    ctx.fillStyle = "rgba(135,149,165,0.14)";
    ctx.fillRect(22, y + 12, width - 44, 1);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide, depthWrite: false, opacity: 0 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(worldWidth, (worldWidth * height) / width), material);
  const frame = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), lineMaterial(accent, 0));
  mesh.add(frame);
  mesh.userData.frame = frame;
  return mesh;
}

export function barConfig(labels, series, { horizontal = false, legend = false, stacked = false } = {}) {
  return {
    type: "bar",
    legend,
    data: {
      labels,
      datasets: series.map((s) => ({ label: s.name, data: s.values, backgroundColor: s.color, borderRadius: 3, barPercentage: 0.78, categoryPercentage: 0.82 })),
    },
    options: horizontal ? { indexAxis: "y", scales: { x: { beginAtZero: true, stacked, grid: { color: "rgba(135,149,165,0.1)" }, ticks: { color: "#8795a5", font: { size: 13 } } }, y: { stacked, grid: { display: false }, ticks: { color: "#c9d3de", font: { size: 14 } } } } } : undefined,
  };
}

export function lineConfig(labels, series, { legend = false } = {}) {
  return {
    type: "line",
    legend,
    data: {
      labels,
      datasets: series.map((s) => ({ label: s.name, data: s.values, borderColor: s.color, backgroundColor: s.color, borderWidth: 3, pointRadius: 4, tension: 0.3, spanGaps: false })),
    },
    options: { scales: { x: { grid: { color: "rgba(135,149,165,0.1)" }, ticks: { color: "#8795a5", font: { size: 15 } } }, y: { beginAtZero: false, grid: { color: "rgba(135,149,165,0.1)" }, ticks: { color: "#8795a5", font: { size: 14 } } } } },
  };
}
