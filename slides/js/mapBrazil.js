import * as THREE from "three";
import geoData from "./data/geoData.json";
import { PALETTE, createGlowPointsMaterial, createPointsGeometry, createAtmosphereMaterial, lineMaterial, standard } from "./materials.js";
import { REGIONS, REGION_COLORS } from "./data/projectData.js";

const DEG = Math.PI / 180;
const LON0 = -53;
const LAT0 = -15;
const COS0 = Math.cos(LAT0 * DEG);

export const UF_REGION = Object.fromEntries(Object.entries(REGIONS).flatMap(([region, ufs]) => ufs.map((uf) => [uf, region])));

export function projectFlat(lon, lat, scale = 0.5) {
  return { x: (lon - LON0) * COS0 * scale, y: (lat - LAT0) * scale };
}

export function latLonToVector3(lat, lon, radius, target = new THREE.Vector3()) {
  const phi = (90 - lat) * DEG;
  const theta = (lon + 180) * DEG;
  return target.set(-radius * Math.sin(phi) * Math.cos(theta), radius * Math.cos(phi), radius * Math.sin(phi) * Math.sin(theta));
}

function ringBounds(ring) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function ringArea(ring) {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return area / 2;
}

function ringCentroid(ring) {
  let cx = 0, cy = 0, area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    cx += (ring[j][0] + ring[i][0]) * f;
    cy += (ring[j][1] + ring[i][1]) * f;
    area += f;
  }
  area /= 2;
  return [cx / (6 * area), cy / (6 * area)];
}

let indexedCache = null;

function indexedGeo() {
  if (indexedCache) return indexedCache;
  const land = geoData.land.map((ring) => ({ ring, box: ringBounds(ring) }));
  const states = geoData.states.map((state) => {
    const rings = state.polys.map((ring) => ({ ring, box: ringBounds(ring), area: Math.abs(ringArea(ring)) }));
    const main = rings.reduce((a, b) => (b.area > a.area ? b : a));
    return { uf: state.uf, rings, centroid: ringCentroid(main.ring) };
  });
  indexedCache = { land, states };
  return indexedCache;
}

export function stateCentroids() {
  return Object.fromEntries(indexedGeo().states.map((s) => [s.uf, s.centroid]));
}

function hitRings(lon, lat, rings) {
  for (const { ring, box } of rings) {
    if (lon < box.minX || lon > box.maxX || lat < box.minY || lat > box.maxY) continue;
    if (pointInRing(lon, lat, ring)) return true;
  }
  return false;
}

let globeDotsCache = null;

function globeDots(count = 32000) {
  if (globeDotsCache) return globeDotsCache;
  const { land, states } = indexedGeo();
  const world = [];
  const brazil = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count;
    const r = Math.sqrt(1 - y * y);
    const a = i * golden;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const lat = 90 - Math.acos(y) / DEG;
    let lon = Math.atan2(z, -x) / DEG - 180;
    if (lon < -180) lon += 360;
    let uf = null;
    if (lon > -75 && lon < -33 && lat > -35 && lat < 6) {
      for (const state of states) {
        if (hitRings(lon, lat, state.rings)) {
          uf = state.uf;
          break;
        }
      }
    }
    if (uf) brazil.push([lat, lon, uf]);
    else if (hitRings(lon, lat, land)) world.push([lat, lon]);
  }
  globeDotsCache = { world, brazil };
  return globeDotsCache;
}

export function buildGlobe({ radius = 5 } = {}) {
  const group = new THREE.Group();
  const ocean = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 0.995, 96, 96),
    new THREE.MeshStandardMaterial({ color: 0x07101b, roughness: 0.75, metalness: 0.15, emissive: 0x0a1a2c, emissiveIntensity: 0.6 }),
  );
  group.add(ocean);

  const { world, brazil } = globeDots();
  const v = new THREE.Vector3();
  const worldPositions = new Float32Array(world.length * 3);
  world.forEach(([lat, lon], i) => {
    latLonToVector3(lat, lon, radius * 1.002, v);
    worldPositions.set([v.x, v.y, v.z], i * 3);
  });
  const worldDots = new THREE.Points(
    createPointsGeometry(worldPositions, { scales: new Float32Array(world.length).fill(0.9) }),
    createGlowPointsMaterial({ color: 0x5f7a96, size: 0.9, opacity: 0.85, twinkle: 0.1 }),
  );

  const brazilPositions = new Float32Array(brazil.length * 3);
  const brazilColors = new Float32Array(brazil.length * 3);
  const color = new THREE.Color();
  brazil.forEach(([lat, lon, uf], i) => {
    latLonToVector3(lat, lon, radius * 1.004, v);
    brazilPositions.set([v.x, v.y, v.z], i * 3);
    color.set(REGION_COLORS[UF_REGION[uf]] || PALETTE.cyan).lerp(new THREE.Color(PALETTE.blue), 0.45);
    brazilColors.set([color.r, color.g, color.b], i * 3);
  });
  const brazilDots = new THREE.Points(
    createPointsGeometry(brazilPositions, { scales: new Float32Array(brazil.length).fill(1.1), colors: brazilColors }),
    createGlowPointsMaterial({ color: 0xffffff, size: 1.05, opacity: 0, twinkle: 0.15, vertexColors: true }),
  );

  const muni = geoData.muni;
  const muniPositions = new Float32Array(muni.length * 3);
  const muniScales = new Float32Array(muni.length);
  muni.forEach(([lon, lat], i) => {
    latLonToVector3(lat, lon, radius * 1.012, v);
    muniPositions.set([v.x, v.y, v.z], i * 3);
    muniScales[i] = 0.5 + Math.random() * 0.8;
  });
  const muniDots = new THREE.Points(
    createPointsGeometry(muniPositions, { scales: muniScales }),
    createGlowPointsMaterial({ color: PALETTE.cyan, size: 0.55, opacity: 0, twinkle: 0.6 }),
  );

  const outlineGroup = new THREE.Group();
  const outlineMaterial = lineMaterial(PALETTE.cyan, 0);
  for (const state of geoData.states) {
    for (const ring of state.polys) {
      const points = ring.map(([lon, lat]) => latLonToVector3(lat, lon, radius * 1.006));
      outlineGroup.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), outlineMaterial));
    }
  }

  const atmosphere = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.16, 64, 64), createAtmosphereMaterial(PALETTE.blue, 0.42));
  group.add(worldDots, brazilDots, muniDots, outlineGroup, atmosphere);
  const brazilDirection = latLonToVector3(-14, -52, 1).normalize();
  return { group, ocean, worldDots, brazilDots, muniDots, outlineMaterial, atmosphere, brazilDirection, radius };
}

const RAMP = [new THREE.Color(0x12324d), new THREE.Color(PALETTE.blue), new THREE.Color(PALETTE.cyan), new THREE.Color(PALETTE.ice)];

export function rampColor(t, target = new THREE.Color()) {
  const x = Math.min(0.999, Math.max(0, t)) * (RAMP.length - 1);
  const i = Math.floor(x);
  return target.copy(RAMP[i]).lerp(RAMP[i + 1], x - i);
}

export function buildBrazilMap({ scale = 0.5, depth = 0.18, baseColor = 0x0f2236, edgeColor = PALETTE.cyan, edgeOpacity = 0.75 } = {}) {
  const group = new THREE.Group();
  const { states: indexed } = indexedGeo();
  const states = {};
  for (const state of geoData.states) {
    const holder = new THREE.Group();
    const shapes = state.polys.map((ring) => {
      const shape = new THREE.Shape();
      ring.forEach(([lon, lat], i) => {
        const p = projectFlat(lon, lat, scale);
        if (i === 0) shape.moveTo(p.x, p.y);
        else shape.lineTo(p.x, p.y);
      });
      return shape;
    });
    const geometry = new THREE.ExtrudeGeometry(shapes, { depth, bevelEnabled: false, curveSegments: 1 });
    const region = UF_REGION[state.uf];
    const material = standard(baseColor, { roughness: 0.45, metalness: 0.35, emissive: REGION_COLORS[region], emissiveIntensity: 0.05 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = -Math.PI / 2;
    holder.add(mesh);
    const outline = new THREE.Group();
    const outlineMat = lineMaterial(edgeColor, edgeOpacity);
    for (const ring of state.polys) {
      const points = ring.map(([lon, lat]) => {
        const p = projectFlat(lon, lat, scale);
        return new THREE.Vector3(p.x, depth + 0.004, -p.y);
      });
      outline.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), outlineMat));
    }
    holder.add(outline);
    const centroid = indexed.find((s) => s.uf === state.uf).centroid;
    const c = projectFlat(centroid[0], centroid[1], scale);
    const anchor = new THREE.Object3D();
    anchor.position.set(c.x, depth, -c.y);
    holder.add(anchor);
    group.add(holder);
    states[state.uf] = { holder, mesh, material, outlineMaterial: outlineMat, anchor, region, centroid: new THREE.Vector3(c.x, 0, -c.y) };
  }

  function setValues(values, { min, max, color = true } = {}) {
    const entries = Object.values(values);
    const lo = min ?? Math.min(...entries);
    const hi = max ?? Math.max(...entries);
    const result = {};
    for (const [uf, state] of Object.entries(states)) {
      const value = values[uf];
      const t = value == null ? 0 : (value - lo) / (hi - lo || 1);
      result[uf] = t;
      if (color) {
        const c = rampColor(t);
        state.targetColor = c;
      }
    }
    return result;
  }

  return { group, states, setValues, scale, depth };
}

export function buildMuniPoints({ scale = 0.5, y = 0.25, size = 0.55, color = PALETTE.cyan, opacity = 1 } = {}) {
  const muni = geoData.muni;
  const positions = new Float32Array(muni.length * 3);
  const scales = new Float32Array(muni.length);
  muni.forEach(([lon, lat], i) => {
    const p = projectFlat(lon, lat, scale);
    positions.set([p.x, y, -p.y], i * 3);
    scales[i] = 0.45 + Math.random() * 0.9;
  });
  const points = new THREE.Points(createPointsGeometry(positions, { scales }), createGlowPointsMaterial({ color, size, opacity, twinkle: 0.5 }));
  points.userData.ufs = muni.map((m) => m[2]);
  return points;
}

export function muniPositionsFlat(scale = 0.5, y = 0.25) {
  return geoData.muni.map(([lon, lat, uf]) => {
    const p = projectFlat(lon, lat, scale);
    return { position: new THREE.Vector3(p.x, y, -p.y), uf };
  });
}
