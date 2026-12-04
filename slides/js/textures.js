import * as THREE from "three";

const FONT_TITLE = "'Space Grotesk', system-ui, sans-serif";
const FONT_BODY = "'Inter', system-ui, sans-serif";
const FONT_MONO = "'JetBrains Mono', ui-monospace, monospace";

export const FONTS = { title: FONT_TITLE, body: FONT_BODY, mono: FONT_MONO };

const textureCache = new Map();

export function canvasTexture(width, height, draw, { cacheKey, anisotropy = 4 } = {}) {
  if (cacheKey && textureCache.has(cacheKey)) return textureCache.get(cacheKey);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  draw(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  if (cacheKey) textureCache.set(cacheKey, texture);
  return texture;
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function documentTexture() {
  return canvasTexture(256, 352, (ctx, w, h) => {
    ctx.fillStyle = "#0f1c2b";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(83,217,232,0.75)";
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.fillStyle = "rgba(66,165,216,0.9)";
    ctx.fillRect(20, 22, w - 40, 34);
    ctx.fillStyle = "#5ad6a0";
    ctx.fillRect(w - 58, 70, 10, 30);
    ctx.fillRect(w - 68, 80, 30, 10);
    ctx.fillStyle = "rgba(241,245,249,0.85)";
    ctx.font = `600 18px ${FONT_MONO}`;
    ctx.fillText("AIH", 30, 46);
    for (let i = 0; i < 9; i++) {
      const y = 120 + i * 24;
      ctx.fillStyle = i % 3 === 0 ? "rgba(83,217,232,0.75)" : "rgba(135,149,165,0.6)";
      ctx.fillRect(22, y, (w - 44) * (0.45 + ((i * 37) % 50) / 100), 7);
    }
  }, { cacheKey: "document" });
}

export function fileTexture(label, color = "#42a5d8") {
  return canvasTexture(256, 320, (ctx, w, h) => {
    ctx.fillStyle = "#0e1a28";
    ctx.beginPath();
    ctx.moveTo(8, 8);
    ctx.lineTo(w - 70, 8);
    ctx.lineTo(w - 8, 70);
    ctx.lineTo(w - 8, h - 8);
    ctx.lineTo(8, h - 8);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.font = `700 52px ${FONT_MONO}`;
    ctx.textAlign = "center";
    ctx.fillText(label, w / 2, h / 2 + 18);
    ctx.fillStyle = "rgba(135,149,165,0.5)";
    for (let i = 0; i < 4; i++) ctx.fillRect(36, h / 2 + 58 + i * 20, w - 72 - i * 24, 6);
  }, { cacheKey: `file-${label}-${color}` });
}

export function tableTexture({ title, subtitle = "", columns = [], color = "#53d9e8", width = 512, rowHeight = 40 }) {
  const height = 120 + columns.length * rowHeight + 30;
  return {
    texture: canvasTexture(width, height, (ctx, w, h) => {
      ctx.fillStyle = "rgba(10,18,28,0.96)";
      roundRect(ctx, 4, 4, w - 8, h - 8, 18);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.18;
      ctx.fillRect(6, 6, w - 12, 96);
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#f1f5f9";
      ctx.font = `600 34px ${FONT_MONO}`;
      ctx.fillText(title, 28, 52);
      ctx.fillStyle = "#8795a5";
      ctx.font = `400 22px ${FONT_BODY}`;
      ctx.fillText(subtitle, 28, 86);
      columns.forEach((column, i) => {
        const y = 120 + i * rowHeight + 26;
        ctx.fillStyle = i === 0 ? color : "rgba(201,211,222,0.92)";
        ctx.font = `${i === 0 ? 600 : 400} 24px ${FONT_MONO}`;
        ctx.fillText(column, 28, y);
        ctx.fillStyle = "rgba(135,149,165,0.16)";
        ctx.fillRect(20, y + 12, w - 40, 2);
      });
    }, { cacheKey: `table-${title}-${columns.join("|")}-${color}` }),
    aspect: height / width,
  };
}

export function jsonTexture(lines, { accent = "#9279dc", width = 560 } = {}) {
  const lineHeight = 34;
  const height = 70 + lines.length * lineHeight;
  return {
    texture: canvasTexture(width, height, (ctx, w, h) => {
      ctx.fillStyle = "rgba(14,12,30,0.95)";
      roundRect(ctx, 4, 4, w - 8, h - 8, 16);
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.font = `400 23px ${FONT_MONO}`;
      lines.forEach((line, i) => {
        const y = 48 + i * lineHeight;
        const indent = (line.match(/^\s*/)[0].length) * 12;
        const text = line.trim();
        const match = text.match(/^("[^"]+")(\s*:\s*)(.*)$/);
        let x = 28 + indent;
        if (match) {
          ctx.fillStyle = "#53d9e8";
          ctx.fillText(match[1], x, y);
          x += ctx.measureText(match[1]).width;
          ctx.fillStyle = "#8795a5";
          ctx.fillText(match[2], x, y);
          x += ctx.measureText(match[2]).width;
          ctx.fillStyle = match[3].startsWith('"') ? "#5ad6a0" : "#f1f5f9";
          ctx.fillText(match[3], x, y);
        } else {
          ctx.fillStyle = accent;
          ctx.fillText(text, x, y);
        }
      });
    }, { cacheKey: `json-${lines.join("|")}` }),
    aspect: height / width,
  };
}

export function screenTexture(draw, key, width = 640, height = 400) {
  return canvasTexture(width, height, (ctx, w, h) => {
    ctx.fillStyle = "#07111c";
    ctx.fillRect(0, 0, w, h);
    draw(ctx, w, h);
    ctx.fillStyle = "rgba(83,217,232,0.04)";
    for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);
  }, { cacheKey: key });
}

export function notebookTexture() {
  return screenTexture((ctx, w) => {
    ctx.fillStyle = "#101d2d";
    ctx.fillRect(0, 0, w, 40);
    ctx.fillStyle = "#f1f5f9";
    ctx.font = `500 18px ${FONT_MONO}`;
    ctx.fillText("projeto_final.ipynb — EDA", 18, 27);
    const cells = [
      ["In [3]:", "df.isna().mean().sort_values()"],
      ["In [4]:", "df['IDADE'].describe()"],
      ["In [5]:", "df.groupby('RACA_COR').size()"],
      ["In [6]:", "df['VAL_TOT'].le(0).sum()"],
    ];
    cells.forEach(([prompt, code], i) => {
      const y = 70 + i * 82;
      ctx.fillStyle = "#42a5d8";
      ctx.font = `400 15px ${FONT_MONO}`;
      ctx.fillText(prompt, 16, y + 20);
      ctx.fillStyle = "rgba(16,29,45,0.9)";
      ctx.fillRect(92, y, w - 110, 34);
      ctx.fillStyle = "#c9d3de";
      ctx.fillText(code, 104, y + 22);
      ctx.fillStyle = "rgba(135,149,165,0.35)";
      for (let k = 0; k < 3; k++) ctx.fillRect(92 + k * 120, y + 46, 100 - k * 10, 18);
    });
  }, "notebook");
}

export function labelTexture(text, { color = "#f1f5f9", font = FONT_TITLE, weight = 600, size = 64, letterSpacing = 4, padding = 24 } = {}) {
  const probe = document.createElement("canvas").getContext("2d");
  probe.font = `${weight} ${size}px ${font}`;
  const textWidth = probe.measureText(text).width + letterSpacing * text.length;
  const width = Math.ceil(textWidth + padding * 2);
  const height = Math.ceil(size * 1.5);
  const texture = canvasTexture(width, height, (ctx, w, h) => {
    ctx.font = `${weight} ${size}px ${font}`;
    ctx.fillStyle = color;
    ctx.textBaseline = "middle";
    let x = padding;
    for (const ch of text) {
      ctx.fillText(ch, x, h / 2);
      x += ctx.measureText(ch).width + letterSpacing;
    }
  }, { cacheKey: `label-${text}-${color}-${size}-${weight}` });
  return { texture, aspect: height / width };
}

export function textPlane(text, worldHeight, options = {}) {
  const { texture, aspect } = labelTexture(text, options);
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, opacity: options.opacity ?? 1, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(worldHeight / aspect, worldHeight), material);
  return mesh;
}

export function windowsTexture() {
  return canvasTexture(128, 256, (ctx, w, h) => {
    ctx.fillStyle = "#0d1826";
    ctx.fillRect(0, 0, w, h);
    for (let y = 10; y < h - 10; y += 20) {
      for (let x = 10; x < w - 10; x += 22) {
        const lit = ((x * 7 + y * 13) % 11) > 3;
        ctx.fillStyle = lit ? "rgba(83,217,232,0.85)" : "rgba(66,165,216,0.18)";
        ctx.fillRect(x, y, 12, 10);
      }
    }
  }, { cacheKey: "windows" });
}
