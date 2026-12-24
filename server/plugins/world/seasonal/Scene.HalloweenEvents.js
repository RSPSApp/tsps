"use strict";

// Installs the 2025 Halloween scene for the event window and restores the world
// exactly on close: the archived NPC/item definitions, the event map's seasonal
// scenery at Fred's and Groats' farms (with the current scenery it displaced) and
// the wandering spooky chairs. Mirrors Scene.ChristmasDinner's ownership checks.
const source = require("./data/halloween-2025-archive.json");
const scene = require("./data/halloween-2025-scene.json");
const { BUNDLE } = require("./Progress.HalloweenEvents");
const Change = require("./Change.SeasonalEvents");
let state = null;

function globalObject(object) { return !object.getPrivateArea() && !object.getOwner(); }
function install(api, bundles) {
  const request = { bundles };
  api.emitCustomEvent("definition-archives:install", request);
  if (!request.handled) throw new Error(request.error || "Halloween definition archive installation was refused");
}
function bundleFor(core) {
  const counts = core.CacheDefinitions.getCounts(), next = { npc: counts.npcs, loc: counts.objects, obj: counts.items };
  const bundle = JSON.parse(JSON.stringify(source.bundle));
  // Other activities may already occupy appended ids; the registry remaps the graph.
  for (const row of bundle.definitions) if (row.expectedCurrentCrc === undefined) row.id = next[row.kind]++;
  return bundle;
}
function bounds(object) {
  const p = object.getLocation(), definition = object.getDefinition();
  let width = definition?.getSizeX() ?? 1, height = definition?.getSizeY() ?? 1;
  if ((object.getFace() & 1) !== 0) [width, height] = [height, width];
  if (object.getType() <= 3) return { x: p.getX() - 1, y: p.getY() - 1, maxX: p.getX() + 1, maxY: p.getY() + 1, z: p.getZ() };
  return { x: p.getX(), y: p.getY(), maxX: p.getX() + width - 1, maxY: p.getY() + height - 1, z: p.getZ() };
}
function repairClipping(core, rows) {
  if (!rows.length) return;
  const affected = rows.flatMap(row => [row.object, ...row.normal]).filter(Boolean).map(bounds);
  // Clip masks are shared OR bits: reapply standing geometry over changed footprints.
  // Only what can reach the changed footprints: the cache's largest object is 33 tiles wide.
  const near = new Set(affected.flatMap(r => core.MapObjects.mapObjects.inArea(r.x - 33, r.y - 33, r.maxX + 1, r.maxY + 1, r.z)));
  for (const object of near) {
    if (!globalObject(object)) continue;
    const box = bounds(object);
    if (affected.some(r => box.z === r.z && box.x <= r.maxX && box.maxX >= r.x && box.y <= r.maxY && box.maxY >= r.y)) {
      core.RegionManager.addObjectClipping(object);
    }
  }
}
function locId(core, row) {
  return row.archived ? core.CacheDefinitions.getArchivedId(BUNDLE, "loc", row.symbol) : row.sourceId;
}
function spawnChairs(api) {
  const c = api.core, npcs = [];
  const event = c.CacheDefinitions.getArchivedId(BUNDLE, "npc", "hw25_chair_npc_event");
  const seth = c.CacheDefinitions.getArchivedId(BUNDLE, "npc", "hw25_chair_seth");
  if (event === null || seth === null) throw new Error("Missing archived spooky chair actors");
  const rows = [
    ...scene.eventChairs.map(([x, y]) => ({ id: event, x, y, z: 0, wanderRadius: scene.eventChairWander })),
    { id: seth, x: scene.sethChair.x, y: scene.sethChair.y, z: scene.sethChair.z, wanderRadius: scene.sethChair.wander },
  ];
  for (const [index, row] of rows.entries()) {
    const npc = api.spawnNpc({ ...row, unique: "halloween-2025:chair-" + index });
    if (!npc) throw new Error("Could not create a spooky chair");
    npc.__skipDefaultRespawn = true;
    npcs.push(npc);
    if (!npc.isRegistered()) throw new Error("No world capacity for the spooky chairs");
  }
  return npcs;
}

function open(api) {
  const c = api.core;
  if (state) return state.ready ? { handled: true } : { handled: false, error: "The previous Halloween scene needs cleanup" };
  try {
    const existing = [...c.CacheDefinitions.getDefinitionArchiveBundles()];
    if (existing.some(bundle => bundle.id === BUNDLE)) throw new Error("Another owner has installed the Halloween archive");
    const displaced = source.displaced.map(row => ({ ...row, removeOnly: true }));
    const plan = [...source.placements, ...displaced].map(row => {
      c.RegionManager.loadMapFiles(row.x, row.y, false);
      const region = c.RegionManager.getRegionid(c.RegionManager.regionIdForTile(row.x, row.y));
      if (!region?.isLoaded()) throw new Error("A Halloween scene region is not loaded");
      const covers = object => !row.removeOnly || (object.getId() === row.id && object.getFace() === row.rotation);
      const planned = { ...row, covers };
      if (row.removeOnly && !Change.taken(api, planned) && Change.covered(c, planned).length !== 1) {
        throw new Error("Native scenery differs at a displaced Halloween tile");
      }
      return planned;
    });
    const bundle = bundleFor(c);
    c.CacheDefinitions.getDefinitionArchiveChanges([...existing, bundle]);
    install(api, [...existing, bundle]);
    state = { bundle, rows: [], chairs: [], ready: false };
    for (const row of plan) {
      const id = row.removeOnly ? null : locId(c, row);
      if (!row.removeOnly && id === null) throw new Error("Missing Halloween scene loc " + row.symbol);
      const object = row.removeOnly ? null : new c.GameObject(id, new c.Location(row.x, row.y, row.z), row.shape, row.rotation, null);
      state.rows.push({ ...row, object });
    }
    Change.layOut(api, BUNDLE, "Halloween scene", state.rows, rows => repairClipping(c, rows));
    state.chairs = spawnChairs(api);
    state.ready = true;
    return { handled: true };
  } catch (error) {
    if (state) {
      const cleanup = close(api);
      if (!cleanup.handled) return { handled: false, error: error.message + "; cleanup: " + cleanup.error };
    }
    return { handled: false, error: error.message };
  }
}

function close(api) {
  if (!state) return { handled: true };
  const c = api.core;
  try {
    const installed = c.CacheDefinitions.getDefinitionArchiveBundles().find(bundle => bundle.id === BUNDLE);
    if (installed && JSON.stringify(installed) !== JSON.stringify(state.bundle)) throw new Error("Halloween archive has changed ownership");
    state.ready = false;
    for (const npc of state.chairs) if (npc.isRegistered()) api.removeNpc(npc);
    state.chairs = [];
    // Deregister while the archived types still exist, then restore the originals.
    Change.takeAway(api, BUNDLE, state.rows, rows => repairClipping(c, rows));
    if (installed) install(api, c.CacheDefinitions.getDefinitionArchiveBundles().filter(bundle => bundle.id !== BUNDLE));
    state = null;
    return { handled: true };
  } catch (error) {
    return { handled: false, error: error.message };
  }
}

/** The region loader recreates native objects; take ours back over in that region. */
function replay(api, { regionId }) {
  if (!state?.ready) return { handled: true };
  Change.replay(api, state.rows, regionId, rows => repairClipping(api.core, rows));
  return { handled: true };
}

function active() { return state?.ready === true; }
function isEventChair(api, npc) {
  return active() && npc?.getId() === api.core.CacheDefinitions.getArchivedId(BUNDLE, "npc", "hw25_chair_npc_event");
}

module.exports = { open, close, replay, active, isEventChair };
