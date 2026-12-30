"use strict";
// Carries what belongs to the player across a change of version. Files git ignores stay where they are;
// this is for the rest: saves git tracks or has never heard of, and game data changed from inside the game.
const fs = require("node:fs");
const path = require("node:path");
const { layout, readJson, writeJson } = require("./layout.cjs");

const SAVES = "server/data/saves";
const GAME_DATA = ["server/data/definitions/npc-spawns.json", "server/data/definitions/custom-definitions.json"];

const carryFolder = root => path.join(layout(root).data, "carry");

function filesIn(folder, base = folder) {
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(folder, entry.name);
    return entry.isDirectory() ? filesIn(full, base) : [path.relative(base, full).replaceAll("\\", "/")];
  });
}

function takeOut(root, { git, target }) {
  const folder = carryFolder(root);
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
  const from = git.text("rev-parse", "HEAD");
  const changed = new Set(git.names("diff", "--name-only", "-z", "HEAD", "--", SAVES, ...GAME_DATA));
  const shipped = new Set(git.names("ls-tree", "-r", "-z", "--name-only", "HEAD", "--", SAVES));
  // A shipped save file the player never changed isn't theirs: the new version's is right.
  const saves = filesIn(path.join(root, SAVES)).filter(file => !shipped.has(`${SAVES}/${file}`) || changed.has(`${SAVES}/${file}`));
  const files = [...saves.map(file => `${SAVES}/${file}`), ...GAME_DATA.filter(file => changed.has(file) && fs.existsSync(path.join(root, file)))];
  for (const file of files) fs.cpSync(path.join(root, file), path.join(folder, "files", file));
  const carried = { from, target, files };
  writeJson(path.join(folder, "carried.json"), carried);
  return carried;
}

/** What takeOut recorded, for finishing an update that was cut off. Null when it hadn't got that far. */
const readCarried = root => readJson(path.join(carryFolder(root), "carried.json"));
const dropCarried = root => fs.rmSync(carryFolder(root), { recursive: true, force: true });

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** `next` with the player's added and removed rows. Null when they changed a row that `next` changed too. */
function mergeRows(base, mine, next) {
  const left = new Map();
  for (const row of base) left.set(JSON.stringify(row), (left.get(JSON.stringify(row)) ?? 0) + 1);
  const added = [];
  for (const row of mine) {
    const key = JSON.stringify(row);
    if (left.get(key)) left.set(key, left.get(key) - 1); else added.push(row);
  }
  const merged = [...next];
  for (const [key, count] of left) for (let i = 0; i < count; i++) {
    const at = merged.findIndex(row => JSON.stringify(row) === key);
    if (at < 0) return null;
    merged.splice(at, 1);
  }
  const has = new Set(merged.map(row => JSON.stringify(row)));
  return [...merged, ...added.filter(row => !has.has(JSON.stringify(row)))];
}

function merge(base, mine, next) {
  if (Array.isArray(base) && Array.isArray(mine) && Array.isArray(next)) return mergeRows(base, mine, next);
  if ([base, mine, next].some(value => !value || typeof value !== "object" || Array.isArray(value))) return null;
  const out = {};
  for (const key of new Set([...Object.keys(next), ...Object.keys(mine)])) {
    if (same(mine[key], base[key])) { if (key in next) out[key] = next[key]; continue; }
    if (same(next[key], base[key])) { if (key in mine) out[key] = mine[key]; continue; }
    if (![base, mine, next].every(value => Array.isArray(value[key] ?? []))) return null;
    const rows = mergeRows(base[key] ?? [], mine[key] ?? [], next[key] ?? []);
    if (!rows) return null;
    out[key] = rows;
  }
  return out;
}

function putBack(root, carried, { git, now = new Date() }) {
  const folder = path.join(carryFolder(root), "files");
  const head = git.text("rev-parse", "HEAD");
  const merged = [];
  const replaced = [];
  for (const file of carried.files) {
    const saved = path.join(folder, file);
    const place = path.join(root, file);
    if (!GAME_DATA.includes(file) || head === carried.from) {
      fs.mkdirSync(path.dirname(place), { recursive: true });
      fs.cpSync(saved, place);
      continue;
    }
    let result = null;
    try {
      const [base, next] = [carried.from, head].map(commit => JSON.parse(git.show(commit, file)));
      result = merge(base, JSON.parse(fs.readFileSync(saved, "utf8")), next);
    } catch {} // Not JSON any more: the player's copy is saved below.
    if (result) {
      fs.writeFileSync(place, `${JSON.stringify(result, null, 2)}\n`);
      merged.push(file);
    } else {
      const savedAs = path.join(layout(root).backups, `changed-${now.toISOString().replace(/[:.]/g, "-")}`, path.basename(file));
      fs.cpSync(saved, savedAs);
      replaced.push({ file, savedAs });
    }
  }
  return { merged, replaced };
}

module.exports = { GAME_DATA, SAVES, takeOut, putBack, readCarried, dropCarried };
