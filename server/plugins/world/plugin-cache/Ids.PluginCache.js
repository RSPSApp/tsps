"use strict";

// Adapted from JP-oss23's addins/engine/ids.cjs (#10236). Saves keep numbers, even while a plugin is removed.
const fs = require("node:fs");
const path = require("node:path");
const ranges = {
  item: [55000, 65022], npc: [55000, 65534], loc: [64400, 65534],
  model: [5000000, 5999999], sprite: [2500000, 2599999],
  animation: [60000, 65534], graphic: [60000, 65534],
};
const NAME = /^([a-z0-9][a-z0-9-]*):([a-z0-9][a-z0-9_/-]*)$/;

function stage(file, names, occupied) {
  const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) throw new Error(`Invalid ID registry: ${file}`);
  const used = new Set();
  for (const [name, row] of Object.entries(saved)) {
    const { kind, id } = row ?? {};
    const range = Object.hasOwn(ranges, kind) && ranges[kind];
    if (!NAME.test(name) || !range || !Number.isInteger(id) || id < range[0] || id > range[1] || used.has(`${kind}:${id}`)) {
      throw new Error(`Invalid or duplicate ID for ${name} in ${file}`);
    }
    used.add(`${kind}:${id}`);
  }

  const ids = new Map();
  const next = new Map();
  let changed = false;
  for (const [name, kind] of names) {
    if (saved[name]) {
      if (saved[name].kind !== kind) throw new Error(`${name} was a ${saved[name].kind}, cannot change to ${kind}`);
      if (occupied(kind, saved[name].id)) throw new Error(`${name}: saved ${kind} ID ${saved[name].id} already taken`);
    } else {
      const [first, last] = ranges[kind];
      let id = next.get(kind) ?? first;
      while (id <= last && (used.has(`${kind}:${id}`) || occupied(kind, id))) id++;
      if (id > last) throw new Error(`No ${kind} IDs left for ${name}`);
      next.set(kind, id + 1);
      saved[name] = { kind, id };
      changed = true;
    }
    ids.set(name, saved[name].id);
  }
  function commit() {
    if (!changed) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(temp, JSON.stringify(saved, null, 2) + "\n");
      fs.renameSync(temp, file);
    } finally {
      if (fs.existsSync(temp)) fs.unlinkSync(temp);
    }
  }
  return { ids, commit };
}

module.exports = { NAME, stage };
