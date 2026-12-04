import Chart from "chart.js/auto";
import gsap from "gsap";
import { EXPERIMENTS, BENCHMARK_PROTOCOL } from "./data/benchmarkData.js";

export class BenchmarkPanel {
  constructor(container, onSelect) {
    this.container = container;
    this.onSelect = onSelect;
    this.chart = null;
    this.current = null;
    container.innerHTML = `
      <div class="bench-panel" id="benchPanel">
        <div class="bench-tabs">${EXPERIMENTS.map((e) => `<button data-id="${e.id}">${e.id}</button>`).join("")}</div>
        <div class="bench-body" id="benchBody"></div>
        <div class="bench-protocol">${BENCHMARK_PROTOCOL} Fonte: benchmarks/resultados.csv (605 linhas).</div>
      </div>`;
    this.panel = container.querySelector("#benchPanel");
    this.body = container.querySelector("#benchBody");
    this.panel.querySelector(".bench-tabs").addEventListener("click", (event) => {
      const button = event.target.closest("button[data-id]");
      if (button) this.select(button.dataset.id, true);
    });
    this.keyHandler = (event) => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      const index = EXPERIMENTS.findIndex((e) => e.id === this.current);
      const next = (index + (event.key === "ArrowDown" ? 1 : -1) + EXPERIMENTS.length) % EXPERIMENTS.length;
      this.select(EXPERIMENTS[next].id, true);
    };
    window.addEventListener("keydown", this.keyHandler);
    gsap.set(this.panel, { opacity: 0, x: 40 });
  }

  show(timeline, at) {
    timeline.to(this.panel, { opacity: 1, x: 0, duration: 1, ease: "power3.out" }, at);
  }

  select(id, fromUser = false) {
    const experiment = EXPERIMENTS.find((e) => e.id === id);
    if (!experiment) return;
    this.current = id;
    this.panel.querySelectorAll(".bench-tabs button").forEach((b) => b.classList.toggle("active", b.dataset.id === id));
    this.body.innerHTML = `
      <span class="bench-id">EXPERIMENTO ${experiment.id}</span>
      <h3 class="bench-title">${experiment.title}</h3>
      <div class="bench-field"><span>Ferramenta</span><span>${experiment.tools}</span></div>
      <div class="bench-field"><span>Tarefa</span><span>${experiment.task}</span></div>
      <div class="bench-field"><span>Hipótese</span><span>${experiment.hypothesis}</span></div>
      <div class="bench-field result"><span>Resultado</span><span>${experiment.result}</span></div>
      <div class="bench-chart"><canvas id="benchCanvas"></canvas></div>
      ${experiment.chart.note ? `<p class="bench-note">${experiment.chart.note}</p>` : ""}`;
    gsap.from(this.body.children, { opacity: 0, y: 8, duration: 0.45, stagger: 0.04, ease: "power2.out" });
    this.renderChart(experiment.chart);
    if (this.onSelect) this.onSelect(id, fromUser);
  }

  renderChart(spec) {
    if (this.chart) this.chart.destroy();
    const canvas = this.body.querySelector("#benchCanvas");
    const isLine = spec.type === "line";
    this.chart = new Chart(canvas, {
      type: spec.type,
      data: {
        labels: spec.labels,
        datasets: spec.series.map((s) => ({
          label: s.name,
          data: s.values,
          backgroundColor: s.color,
          borderColor: s.color,
          borderWidth: isLine ? 2.5 : 0,
          borderRadius: 3,
          pointRadius: isLine ? 4 : 0,
          tension: 0.25,
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 700, easing: "easeOutQuart" },
        plugins: {
          legend: { display: spec.series.length > 1, labels: { color: "#c9d3de", boxWidth: 10, font: { family: "Inter", size: 11 } } },
          tooltip: { callbacks: { label: (item) => `${item.dataset.label}: ${item.raw == null ? "falha" : item.raw.toLocaleString("pt-BR")} s` } },
        },
        scales: {
          x: { grid: { color: "rgba(135,149,165,0.08)" }, ticks: { color: "#8795a5", font: { family: "JetBrains Mono", size: 10 } } },
          y: { beginAtZero: true, grid: { color: "rgba(135,149,165,0.08)" }, ticks: { color: "#8795a5", font: { family: "JetBrains Mono", size: 10 } }, title: { display: true, text: spec.series[0].name.includes("carga") ? "segundos" : "segundos (mediana)", color: "#8795a5", font: { size: 10 } } },
        },
      },
    });
  }

  destroy() {
    window.removeEventListener("keydown", this.keyHandler);
    if (this.chart) this.chart.destroy();
    this.chart = null;
  }
}
