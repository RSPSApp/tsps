// Packs a SmartMouseV2 recording (https://github.com/Bandit-HaxUnit/SmartMouseV2: the
// mousedata.json its parser.py writes) into the paths the client's server pointer replays.
//
//   node tools/pointer/pack-mouse-paths.mjs <mousedata.json>
//
// The recording is { "<distance>": { "<N|NE|...>": [ [dx[], dy[], dtMs[]], ... ] } }. Packed, the
// time deltas are whole milliseconds and each path is one flat array (dx, dy, dt per sample),
// which takes the example set from 564 KB to about 50 KB.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DIRECTIONS = ["E", "NE", "N", "NW", "W", "SW", "S", "SE"];

export function pack(recording) {
  const distances = Object.keys(recording).map(Number).sort((a, b) => a - b);
  const paths = distances.map((distance) => DIRECTIONS.map((direction) => {
    const recorded = recording[String(distance)]?.[direction] ?? [];
    return recorded.filter((path) => path.length >= 3 && path[0].length > 0).map(([dx, dy, dt]) => {
      const flat = [];
      for (let i = 0; i < dx.length; i++) flat.push(Math.round(dx[i]), Math.round(dy[i] ?? 0), Math.max(1, Math.round(dt[i] ?? 8)));
      return flat;
    });
  }));
  return { distances, directions: DIRECTIONS, paths };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const source = process.argv[2];
  if (!source) {
    console.error("usage: node tools/pointer/pack-mouse-paths.mjs <mousedata.json>");
    process.exit(1);
  }
  const packed = pack(JSON.parse(readFileSync(source, "utf8")));
  const target = resolve(dirname(fileURLToPath(import.meta.url)), "../../client/ui/pointer/mousePaths.json");
  writeFileSync(target, `${JSON.stringify(packed)}\n`);
  console.log(`${packed.paths.flat(2).length} paths, ${packed.distances.length} distances -> ${target}`);
}
