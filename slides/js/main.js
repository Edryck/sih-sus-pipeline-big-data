import { UI } from "./ui.js";
import { SceneManager } from "./sceneManager.js";
import { SceneOpening } from "./scenes/scene01Opening.js";
import { SceneScale } from "./scenes/scene02Scale.js";
import { SceneSources } from "./scenes/scene03Sources.js";
import { ScenePreparation } from "./scenes/scene04Preparation.js";
import { SceneQuality } from "./scenes/scene05Quality.js";
import { SceneMedallion } from "./scenes/scene06Medallion.js";
import { SceneStarSchema } from "./scenes/scene07StarSchema.js";
import { SceneDistributed } from "./scenes/scene08Distributed.js";
import { SceneDatabases } from "./scenes/scene09Databases.js";
import { SceneBenchmarks } from "./scenes/scene10Benchmarks.js";
import { SceneDashboard } from "./scenes/scene11Dashboard.js";
import { SceneAnalysis } from "./scenes/scene12Analysis.js";
import { SceneConclusion } from "./scenes/scene13Conclusion.js";

const STAGES = [
  SceneOpening,
  SceneScale,
  SceneSources,
  ScenePreparation,
  SceneQuality,
  SceneMedallion,
  SceneStarSchema,
  SceneDistributed,
  SceneDatabases,
  SceneBenchmarks,
  SceneDashboard,
  SceneAnalysis,
  SceneConclusion,
];

function hasWebGL() {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(window.WebGL2RenderingContext && canvas.getContext("webgl2"));
  } catch {
    return false;
  }
}

function initialIndex() {
  const match = window.location.hash.match(/^#(\d{1,2})$/);
  if (!match) return 0;
  return Math.min(STAGES.length - 1, Math.max(0, Number(match[1]) - 1));
}

async function boot() {
  if (!hasWebGL()) {
    document.getElementById("loader").remove();
    document.getElementById("fallback").hidden = false;
    return;
  }
  const ui = new UI(STAGES.map((Stage) => Stage.meta));
  ui.loader(0.2, "carregando tipografia");
  try {
    await Promise.race([
      Promise.all([
        document.fonts.load("600 32px 'Space Grotesk'"),
        document.fonts.load("400 16px 'Inter'"),
        document.fonts.load("500 16px 'JetBrains Mono'"),
      ]),
      new Promise((resolve) => setTimeout(resolve, 2500)),
    ]);
  } catch {
    ui.loader(0.3, "tipografia do sistema");
  }
  ui.loader(0.55, "compilando ambiente WebGL");
  await new Promise((resolve) => requestAnimationFrame(resolve));
  const manager = new SceneManager({
    container: document.getElementById("stage"),
    labelContainer: document.getElementById("labels"),
    ui,
    stages: STAGES,
  });
  ui.on("next", () => manager.next());
  ui.on("prev", () => manager.prev());
  ui.on("goto", (index) => manager.goTo(index));
  ui.on("pause", () => manager.togglePause());
  ui.on("auto", () => manager.toggleAuto());
  ui.loader(0.85, "montando cena inicial");
  await new Promise((resolve) => requestAnimationFrame(resolve));
  manager.start(initialIndex());
  ui.loader(1, "pronto");
  setTimeout(() => ui.hideLoader(), 350);
  window.addEventListener("hashchange", () => manager.goTo(initialIndex()));
}

boot();
