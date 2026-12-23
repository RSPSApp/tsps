"use strict";

// Installs the 2026 Christmas archive for the event window, lays the event's snowy Varrock over the five squares live
// changed, and places the decoration boxes and the box of presents. Closing puts the native squares and types back.
const zlib = require("node:zlib");
const source = require("./data/christmas-2026-archive.json");
const { BUNDLE } = require("./Progress.ChangeOfClaus");
const PLACE_RETRY_TICKS = 10;
let scene = null;

function globalObject(object) { return !object.getPrivateArea() && !object.getOwner(); }
function install(api, bundles) {
  const request = { bundles };
  api.emitCustomEvent("definition-archives:install", request);
  if (!request.handled) throw new Error(request.error || "Christmas 2026 definition archive installation was refused");
}
function bundleFor(core) {
  const counts = core.CacheDefinitions.getCounts(), next = { npc: counts.npcs, loc: counts.objects, obj: counts.items, seq: counts.seqs };
  const bundle = JSON.parse(JSON.stringify(source.bundle));
  // Other activities may already hold appended ids; the registry rebinds the closed graph.
  for (const row of bundle.definitions) row.id = next[row.kind]++;
  return bundle;
}
function inflate(text) { return Uint8Array.from(zlib.gunzipSync(Buffer.from(text, "base64"))); }
/** Snow is scenery: a square another owner has replaced (a saved map edit) keeps theirs and the event still runs. */
function coverInSnow(api) {
  const covered = [];
  for (const square of source.squares) {
    if (api.replaceMapRegionData(square.region, inflate(square.terrainGzipBase64), inflate(square.locsGzipBase64))) covered.push(square.region);
    else api.log("Christmas 2026 scene: square " + square.region + " keeps its own map and stays without snow");
  }
  return covered;
}
/** Places one box; false while something else (a player's fire, another event's scenery) stands on its tile. */
function place(core, row) {
  const id = core.CacheDefinitions.getArchivedId(BUNDLE, "loc", row.symbol);
  if (id === null) throw new Error("Missing Christmas 2026 scene loc " + row.symbol);
  const location = new core.Location(row.x, row.y, row.z);
  core.RegionManager.loadMapFiles(row.x, row.y, false);
  if (core.ObjectManager.objectsAt(location).some(object => globalObject(object) && object.getType() === row.shape)) return false;
  const object = new core.GameObject(id, location, row.shape, row.rotation, null);
  core.ObjectManager.register(object, true);
  scene.objects.push({ symbol: row.symbol, object });
  return true;
}
/** Places the boxes, and keeps trying for any whose tile is taken. */
function placeAll(api) {
  const { Task, TaskManager } = api.core, opened = scene;
  let waiting = source.objects.filter(row => !place(api.core, row));
  if (!waiting.length) return;
  api.log("Christmas 2026 scene: waiting for a clear tile at " + waiting.map(row => row.x + "," + row.y).join(" "));
  TaskManager.submit(new (class PlaceChristmasBoxes extends Task {
    constructor() { super(PLACE_RETRY_TICKS, scene, false); }
    execute() {
      if (scene === opened) waiting = waiting.filter(row => !place(api.core, row));
      if (scene !== opened || !waiting.length) this.stop();
    }
  })());
}

function open(api) {
  const c = api.core;
  if (scene) return scene.ready ? { handled: true } : { handled: false, error: "The previous Christmas 2026 scene needs cleanup" };
  try {
    const existing = [...c.CacheDefinitions.getDefinitionArchiveBundles()];
    if (existing.some(bundle => bundle.id === BUNDLE)) throw new Error("Another owner has installed the Christmas 2026 archive");
    const bundle = bundleFor(c);
    c.CacheDefinitions.getDefinitionArchiveChanges([...existing, bundle]);
    install(api, [...existing, bundle]);
    scene = { bundle, squares: [], objects: [], ready: false };
    scene.squares = coverInSnow(api);
    placeAll(api);
    scene.ready = true;
    return { handled: true };
  } catch (error) {
    if (scene) {
      const cleanup = close(api);
      if (!cleanup.handled) return { handled: false, error: error.message + "; cleanup: " + cleanup.error };
    }
    return { handled: false, error: error.message };
  }
}
function close(api) {
  if (!scene) return { handled: true };
  const c = api.core;
  try {
    const installed = c.CacheDefinitions.getDefinitionArchiveBundles().find(bundle => bundle.id === BUNDLE);
    if (installed && JSON.stringify(installed) !== JSON.stringify(scene.bundle)) throw new Error("Christmas 2026 archive has changed ownership");
    scene.ready = false;
    c.TaskManager.cancelTasks(scene);
    // Deregister while the archived types still exist: collision removal reads their footprints.
    for (const { object } of scene.objects.splice(0)) if (c.World.getObjects().includes(object)) c.ObjectManager.deregister(object, true);
    for (const region of scene.squares.splice(0)) if (!api.restoreMapRegion(region)) {
      api.log("Christmas 2026 scene: square " + region + " was not handed back to the native map");
    }
    if (installed) install(api, c.CacheDefinitions.getDefinitionArchiveBundles().filter(bundle => bundle.id !== BUNDLE));
    scene = null;
    return { handled: true };
  } catch (error) {
    return { handled: false, error: error.message };
  }
}
function active() { return scene?.ready === true; }
function archivedId(api, kind, symbol) { return active() ? api.core.CacheDefinitions.getArchivedId(BUNDLE, kind, symbol) : null; }
/** The event symbol of a placed object, or null for any other. */
function symbolOf(object) { return active() ? scene.objects.find(row => row.object === object)?.symbol ?? null : null; }

module.exports = { open, close, active, archivedId, symbolOf };
