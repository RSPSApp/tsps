"use strict";

// Map codec adapted from JP-oss23's Summoning plugin.
/*
BSD 2-Clause License

Copyright (c) 2022-2026, dennisdev, xrsps
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notice, this
  list of conditions and the following disclaimer.

* Redistributions in binary form must reproduce the above copyright notice,
  this list of conditions and the following disclaimer in the documentation
  and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
*/

const SIDE = 64, PLANES = 4, BLOCKED = 1, GROUND = 48 + 1;
/** Old School writes the numbers of a floor in two bytes since this revision. */
const WIDE_FROM = 209;

const tileOf = (x, y, plane) => plane << 12 | (x & 63) << 6 | y & 63;

function readFloor(bytes) {
  let at = 0;
  const wide = () => { at += 2; return bytes[at - 2] << 8 | bytes[at - 1]; };
  return Array.from({ length: PLANES * SIDE * SIDE }, () => {
    const tile = { height: null, overlay: 0, shape: 0, turn: 0, flags: 0, underlay: 0 };
    for (;;) {
      const code = wide();
      if (code === 0) return tile;
      if (code === 1) {
        tile.height = bytes[at++];
        return tile;
      }
      if (code <= GROUND) Object.assign(tile, { overlay: wide(), shape: code - 2 >> 2, turn: code - 2 & 3 });
      else if (code <= 81) tile.flags = code - GROUND;
      else tile.underlay = code - 81;
    }
  });
}

function writeFloor(tiles) {
  const bytes = [], wide = (value) => bytes.push(value >> 8, value & 255);
  for (const { height, overlay, shape, turn, flags, underlay } of tiles) {
    if (overlay) {
      wide(2 + shape * 4 + turn);
      wide(overlay);
    }
    if (flags) wide(GROUND + flags);
    if (underlay) wide(81 + underlay);
    if (height === null) wide(0);
    else {
      wide(1);
      bytes.push(height);
    }
  }
  return Uint8Array.from(bytes);
}

/** Every object of a square as [object, tile, shape and turn]. */
function readObjects(bytes) {
  const rows = [];
  let at = 0;
  const smart = () => bytes[at] < 128 ? bytes[at++] : (at += 2, (bytes[at - 2] << 8 | bytes[at - 1]) - 32768);
  const long = () => {
    let sum = 0, part;
    while ((part = smart()) === 32767) sum += part;
    return sum + part;
  };
  for (let object = -1, step; (step = long());) {
    object += step;
    for (let tile = 0, next; (next = smart());) {
      tile += next - 1;
      rows.push([object, tile, bytes[at++]]);
    }
  }
  return rows;
}

function writeObjects(rows) {
  const bytes = [];
  const smart = (value) => value < 128 ? bytes.push(value) : bytes.push(value + 32768 >> 8, value & 255);
  const long = (value) => {
    for (; value >= 32767; value -= 32767) smart(32767);
    smart(value);
  };
  let object = -1, tile = 0;
  for (const [id, place, kind] of [...rows].sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    if (id !== object) {
      if (object >= 0) smart(0);
      long(id - object);
      object = id;
      tile = 0;
    }
    smart(place - tile + 1);
    tile = place;
    bytes.push(kind);
  }
  if (rows.length) smart(0);
  smart(0);
  return Uint8Array.from(bytes);
}

/** The floor and objects of a square with the changes in it. `missing` counts objects to remove that weren't there. */
function change({ floor = [], remove = [], add = [], new: isNew }, square, id, region) {
  const tiles = isNew ? Array.from({ length: PLANES * SIDE * SIDE }, () => ({ height: 0, overlay: 0, shape: 0, turn: 0, flags: BLOCKED, underlay: 0 })) : readFloor(square.terrainData);
  for (const [x, y, plane, ...values] of floor) {
    checkTile(region, x, y, plane);
    if (values.length !== 6 || values.some((v, i) => v !== null && !valid(v, [255, 65535, 11, 3, 32, 65454][i]))) throw new Error("Invalid map floor");
    const tile = tiles[tileOf(x, y, plane)];
    ["height", "overlay", "shape", "turn", "flags", "underlay"].forEach((field, index) => { if (values[index] !== null) tile[field] = values[index]; });
  }
  const row = ([object, x, y, plane, shape, turn]) => {
    checkTile(region, x, y, plane);
    if (!valid(shape, 22) || !valid(turn, 3)) throw new Error("Invalid object shape or rotation");
    return [id(object), tileOf(x, y, plane), shape << 2 | turn];
  };
  const gone = new Set(remove.map((one) => row(one).join()));
  const objects = (isNew ? [] : readObjects(square.objectData)).filter((one) => !gone.delete(one.join()));
  return { terrain: writeFloor(tiles), objects: writeObjects([...objects, ...add.map(row)]), missing: gone.size };
}

function valid(value, max) { return Number.isInteger(value) && value >= 0 && value <= max; }

function checkTile(region, x, y, plane) {
  if (!valid(x, 16383) || !valid(y, 16383) || !valid(plane, 3) || ((x >> 6) * 256 + (y >> 6)) !== region)
    throw new Error(`Invalid map tile in region ${region}`);
}

function applyMapPatch(api, { regions = {}, objects = [], npcs = [] }) {
  const { CacheMaps, CachePipeline, Item, MapRegionReplacementManager: maps } = api.core;
  const resolve = (kind, value) => {
    const id = typeof value === "string" ? Item.pluginAliases.resolve(kind, value) : value;
    if (!valid(id, 65534)) throw new Error(`Invalid ${kind} id: ${value}`);
    return id;
  };
  const placed = (kind, rows) => rows.map(row => {
    const { x, y, z = row.level } = kind === "npc" ? row : row.position;
    if (!valid(x, 16383) || !valid(y, 16383) || !valid(z, 3) ||
        (kind === "loc" && (!valid(row.type ?? 10, 22) || !valid(row.face ?? 0, 3))))
      throw new Error(`Invalid ${kind} placement for ${row.id}`);
    return { ...row, id: resolve(kind, row.id) };
  });
  const spawns = { objects: placed("loc", objects), npcs: placed("npc", npcs) };
  const replacements = Object.entries(regions).map(([key, patch]) => {
    if (!(CachePipeline.getActive().revision >= WIDE_FROM)) throw new Error("Map patches require revision 209 or later");
    const region = Number(key);
    if (!valid(region, 65535) || String(region) !== key) throw new Error(`Invalid region: ${key}`);
    const owner = maps.getSource(region);
    if (owner) throw new Error(`Map region ${region} already belongs to ${owner}`);
    const square = CacheMaps.getRegion(region);
    if (patch.new ? square?.terrainData : !square?.terrainData || !square.objectData)
      throw new Error(`Unexpected map base for region ${key}`);
    return { region, ...change(patch, square, value => resolve("loc", value), region) };
  });
  for (const { region, terrain, objects, missing } of replacements) {
    if (missing) console.warn(`[map] Region ${region}: ${missing} removals did not match`);
    if (!api.replaceMapRegionData(region, terrain, objects)) throw new Error(`Could not replace region ${region}`);
  }
  // Sparse additions keep the existing spawn semantics without streaming whole squares.
  if (objects.length) api.registerDefinitionSource("object_spawns", { name: "map", load: () => spawns.objects });
  if (npcs.length) api.registerDefinitionSource("npc_spawns", { name: "map", load: () => spawns.npcs });
  api.onCustomEvent("editor:map", snapshot => {
    snapshot.regions.push(...replacements.map(row => row.region));
  });
  return spawns;
}

module.exports = { applyMapPatch };
