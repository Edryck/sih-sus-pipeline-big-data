import fs from "node:fs";
import { feature } from "topojson-client";

const codeToUf = {11:"RO",12:"AC",13:"AM",14:"RR",15:"PA",16:"AP",17:"TO",21:"MA",22:"PI",23:"CE",24:"RN",25:"PB",26:"PE",27:"AL",28:"SE",29:"BA",31:"MG",32:"ES",33:"RJ",35:"SP",41:"PR",42:"SC",43:"RS",50:"MS",51:"MT",52:"GO",53:"DF"};
const round = (v) => Math.round(v * 100) / 100;
const toRings = (geom) => {
  const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
  return polys.map((p) => p[0].map(([x, y]) => [round(x), round(y)]));
};

const states = JSON.parse(fs.readFileSync("assets/data/states_s.geojson", "utf8")).features.map((f) => ({
  uf: codeToUf[Number(f.properties.uf)],
  polys: toRings(f.geometry).filter((r) => r.length > 3),
}));

const muni = JSON.parse(fs.readFileSync("assets/data/muni_points_raw.geojson", "utf8")).features.map((f) => [
  round(f.geometry.coordinates[0]),
  round(f.geometry.coordinates[1]),
  codeToUf[Number(f.properties.uf)],
]);

const topo = JSON.parse(fs.readFileSync("node_modules/world-atlas/land-110m.json", "utf8"));
const land = feature(topo, topo.objects.land).features.flatMap((f) => toRings(f.geometry));

fs.writeFileSync("js/data/geoData.json", JSON.stringify({ states, muni, land }));
console.log(states.length, muni.length, land.length, fs.statSync("js/data/geoData.json").size);
