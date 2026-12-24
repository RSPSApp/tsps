"use strict";

// Numbers for addin names. A name such as "summoning:wolf_pouch" gets a number once, in addins/installed/ids.json, and keeps it:
// saves contain those numbers, so the file must be backed up with the saves. A name keeps its number after its addin is removed.

const fs = require("./disk.cjs");
const path = require("node:path");

/** Per kind: the first and last number. They start above what main and its editors give out themselves. */
const KINDS = {
  item: [55000, 65022],
  npc: [55000, 65534],
  loc: [64400, 65534],
  model: [5000000, 5999999],
  animation: [60000, 65534],
  graphic: [60000, 65534],
  sprite: [2500000, 2599999],
  interface: [31000, 32499],
  skill: [24, 63],
  row: [70000, 999999],
};
const NAME = /^([a-z0-9][a-z0-9-]*):([a-z0-9][a-z0-9_/-]*)$/;

function read(file) {
  if (!fs.existsSync(file)) return {};
  const ids = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!ids || typeof ids !== "object" || Array.isArray(ids)) throw new Error(`${file} must be an object of names`);
  return ids;
}

/** A write that is never half done. */
function writeFile(file, text) {
  if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === text) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, text);
  fs.renameSync(temporary, file);
}

/** Gives every `[name, kind]` its number; only new names change the file. Returns Map name -> number, removed addins' names too. */
function assign(file, names) {
  const ids = read(file);
  const used = new Map(Object.keys(KINDS).map((kind) => [kind, new Set()]));
  for (const { kind, id } of Object.values(ids)) used.get(kind)?.add(id);
  let changed = false;
  for (const [name, kind] of names) {
    if (ids[name]) {
      if (ids[name].kind !== kind) throw new Error(`"${name}" was a ${ids[name].kind} and is a ${kind} now; use another name`);
      continue;
    }
    const [first, last] = KINDS[kind];
    let id = first;
    while (used.get(kind).has(id)) id += 1;
    if (id > last) throw new Error(`no ${kind} numbers are left for "${name}" (${first} to ${last})`);
    used.get(kind).add(id);
    ids[name] = { kind, id };
    changed = true;
  }
  if (changed) writeFile(file, `${JSON.stringify(ids, null, 2)}\n`);
  return new Map(Object.entries(ids).map(([name, { id }]) => [name, id]));
}

module.exports = { KINDS, NAME, assign, writeFile };
