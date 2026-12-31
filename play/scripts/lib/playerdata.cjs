"use strict";
// Carries what belongs to the player across a change of version. Files git ignores stay where they are;
// this is for the rest: saves git tracks or has never heard of, and game data changed from inside the game.
const fs = require("node:fs");
const path = require("node:path");
const { copySafely, layout, readJson, writeJson } = require("./layout.cjs");

const SAVES = "server/data/saves";
const GAME_DATA = ["server/data/definitions/npc-spawns.json", "server/data/definitions/custom-definitions.json"];

const carryFolder = root => path.join(layout(root).data, "carry");

function takeOut(root, { git, target }) {
  const folder = carryFolder(root);
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
  const from = git.text("rev-parse", "HEAD");
  const changed = new Set(git.names("diff", "--name-only", "-z", "HEAD", "--", SAVES, ...GAME_DATA));
  // Not the shipped save files the player never changed: the new version's are right. Not the ones git
  // ignores, characters included: a checkout leaves them, so there is nothing to put back. Unless the new
  // version ships a file of that name: then the checkout does replace it.
  const unknown = git.names("ls-files", "--others", "--exclude-standard", "-z", "--", SAVES);
  const shipped = new Set(git.names("ls-tree", "-r", "-z", "--name-only", "HEAD", "--", SAVES));
  const arriving = git.names("ls-tree", "-r", "-z", "--name-only", target, "--", SAVES).filter(file => !shipped.has(file));
  const files = [...new Set([...changed, ...unknown, ...arriving])].filter(file => fs.existsSync(path.join(root, file)));
  for (const file of files) copySafely(path.join(root, file), path.join(folder, "files", file));
  const carried = { from, target, files };
  writeJson(path.join(folder, "carried.json"), carried);
  return carried;
}

/** What takeOut recorded, for finishing an update that was cut off. Null when it hadn't got that far. */
const readCarried = root => readJson(path.join(carryFolder(root), "carried.json"));
const dropCarried = root => fs.rmSync(carryFolder(root), { recursive: true, force: true });

const text = data => String(data).replaceAll("\r\n", "\n");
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

/** Keeps a copy of a file that is about to be replaced, where the player can find it. */
function setAside(root, file, now = new Date()) {
  const savedAs = path.join(layout(root).backups, `changed-${now.toISOString().replace(/[:.]/g, "-")}`, path.basename(file));
  copySafely(file, savedAs);
  return savedAs;
}

function putBack(root, carried, { git, now = new Date() }) {
  const folder = path.join(carryFolder(root), "files");
  const head = git.text("rev-parse", "HEAD");
  const tracked = new Set(git.names("ls-tree", "-r", "-z", "--name-only", "HEAD", "--", SAVES, ...GAME_DATA));
  const merged = [];
  const replaced = [];
  for (const file of carried.files) {
    const saved = path.join(folder, file);
    const place = path.join(root, file);
    if (!GAME_DATA.includes(file) || head === carried.from) {
      // Only over what the checkout wrote. After a cut-off update the player may have used the file since.
      const current = fs.existsSync(place) ? text(fs.readFileSync(place)) : null;
      const shipped = () => text(git.show(carried.target, file) ?? "");
      const fromCheckout = current === null || (tracked.has(file) && !git.names("diff", "--name-only", "-z", "HEAD", "--", file).length) || current === shipped();
      if (fromCheckout) copySafely(saved, place);
      else if (current !== text(fs.readFileSync(saved))) replaced.push({ file, savedAs: setAside(root, saved, now) });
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
      replaced.push({ file, savedAs: setAside(root, saved, now) });
    }
  }
  return { merged, replaced };
}

module.exports = { GAME_DATA, SAVES, takeOut, putBack, readCarried, dropCarried };
