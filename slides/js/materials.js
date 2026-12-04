import * as THREE from "three";

export const PALETTE = {
  black: 0x080c12,
  navy: 0x101d2d,
  blue: 0x42a5d8,
  cyan: 0x53d9e8,
  green: 0x5ad6a0,
  ice: 0xf1f5f9,
  gray: 0x8795a5,
  red: 0xe76f76,
  purple: 0x9279dc,
  bronze: 0xc4834f,
  silver: 0xc0c8d2,
  gold: 0xe0b85a,
};

const sharedUniforms = {
  uTime: { value: 0 },
  uPixelRatio: { value: 1 },
};

export function tickMaterials(elapsed, pixelRatio) {
  sharedUniforms.uTime.value = elapsed;
  sharedUniforms.uPixelRatio.value = pixelRatio;
}

export function createGlowPointsMaterial({ color = PALETTE.cyan, size = 6, opacity = 1, twinkle = 0.35, vertexColors = false } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: sharedUniforms.uTime,
      uPixelRatio: sharedUniforms.uPixelRatio,
      uSize: { value: size },
      uOpacity: { value: opacity },
      uColor: { value: new THREE.Color(color) },
      uTwinkle: { value: twinkle },
    },
    vertexShader: `
      attribute float aScale;
      attribute float aSeed;
      attribute vec3 aColor;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uSize;
      uniform float uTwinkle;
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float tw = 1.0 - uTwinkle + uTwinkle * (0.5 + 0.5 * sin(uTime * (1.2 + aSeed * 2.4) + aSeed * 40.0));
        gl_PointSize = uSize * aScale * uPixelRatio * (90.0 / -mv.z);
        gl_Position = projectionMatrix * mv;
        vAlpha = tw;
        vColor = ${vertexColors ? "aColor" : "vec3(1.0)"};
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        if (d > 0.5) discard;
        float core = smoothstep(0.5, 0.0, d);
        float glow = pow(core, 2.2);
        gl_FragColor = vec4(uColor * vColor * (0.4 + glow * 0.6), glow * uOpacity * vAlpha * 0.85);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

export function createPointsGeometry(positions, { scales, seeds, colors } = {}) {
  const count = positions.length / 3;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const scaleArray = scales || new Float32Array(count).fill(1);
  const seedArray = seeds || Float32Array.from({ length: count }, () => Math.random());
  geometry.setAttribute("aScale", new THREE.BufferAttribute(scaleArray, 1));
  geometry.setAttribute("aSeed", new THREE.BufferAttribute(seedArray, 1));
  geometry.setAttribute("aColor", new THREE.BufferAttribute(colors || new Float32Array(count * 3).fill(1), 3));
  return geometry;
}

export function createAtmosphereMaterial(color = PALETTE.blue, intensity = 1.0) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uIntensity: { value: intensity } },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        float f = pow(1.0 - abs(dot(vNormal, vView)), 3.0);
        gl_FragColor = vec4(uColor * uIntensity, f * uIntensity);
      }
    `,
    transparent: true,
    side: THREE.BackSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

export function createHologramMaterial({ color = PALETTE.cyan, opacity = 0.35, scan = 1.0 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: sharedUniforms.uTime,
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
      uScan: { value: scan },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vView;
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vec4 mv = viewMatrix * world;
        vWorld = world.xyz;
        vNormal = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uScan;
      varying vec3 vNormal;
      varying vec3 vView;
      varying vec3 vWorld;
      void main() {
        float fres = pow(1.0 - abs(dot(vNormal, vView)), 2.0);
        float lines = smoothstep(0.92, 1.0, sin(vWorld.y * 14.0 - uTime * 2.0) * 0.5 + 0.5) * 0.35 * uScan;
        float a = (0.18 + fres * 0.9 + lines) * uOpacity;
        gl_FragColor = vec4(uColor * (0.6 + fres), a);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

export function createFlowTubeMaterial({ color = PALETTE.cyan, opacity = 0.9, speed = 0.6, density = 6 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: sharedUniforms.uTime,
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
      uSpeed: { value: speed },
      uDensity: { value: density },
      uReveal: { value: 1 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uSpeed;
      uniform float uDensity;
      uniform float uReveal;
      varying vec2 vUv;
      void main() {
        if (vUv.x > uReveal) discard;
        float pulse = fract(vUv.x * uDensity - uTime * uSpeed);
        float head = smoothstep(0.75, 1.0, pulse);
        float base = 0.22;
        float edge = 1.0 - abs(vUv.y - 0.5) * 2.0;
        float a = (base + head * 0.9) * uOpacity * (0.4 + edge * 0.6);
        gl_FragColor = vec4(uColor * (0.8 + head * 1.4), a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

export function createGridFloorMaterial({ color = PALETTE.blue, opacity = 0.5, cell = 2.0, fade = 60 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
      uCell: { value: cell },
      uFade: { value: fade },
      uTime: sharedUniforms.uTime,
    },
    vertexShader: `
      varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uCell;
      uniform float uFade;
      varying vec3 vWorld;
      float gridLine(vec2 p, float cell, float width) {
        vec2 g = abs(fract(p / cell - 0.5) - 0.5) / fwidth(p / cell);
        return 1.0 - min(min(g.x, g.y) / width, 1.0);
      }
      void main() {
        float minor = gridLine(vWorld.xz, uCell, 1.0) * 0.35;
        float major = gridLine(vWorld.xz, uCell * 5.0, 1.2) * 0.8;
        float d = length(vWorld.xz);
        float fade = 1.0 - smoothstep(uFade * 0.25, uFade, d);
        float a = max(minor, major) * fade * uOpacity;
        gl_FragColor = vec4(uColor, a);
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}

export function createGridFloor(options = {}) {
  const size = options.size || 200;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), createGridFloorMaterial(options));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = options.y ?? 0;
  mesh.renderOrder = -1;
  return mesh;
}

export function standard(color, { roughness = 0.55, metalness = 0.2, emissive = 0x000000, emissiveIntensity = 1, opacity = 1 } = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive,
    emissiveIntensity,
    transparent: opacity < 1,
    opacity,
  });
}

export function emissiveBasic(color, opacity = 1) {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    blending: opacity < 1 ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: opacity >= 1,
  });
}

export function lineMaterial(color, opacity = 0.6) {
  return new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending });
}
