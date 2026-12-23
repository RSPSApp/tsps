"use strict";

// What a holiday event lays over the world for its window, shared by the events that bring their own archive: the
// archive's definitions, its map squares, and the objects players use. Closing puts the native squares and types back.
// The objects are placed rather than left on the map squares, because the RuneLite gateway sends no map square.
const zlib = require("node:zlib");
const PLACE_RETRY_TICKS = 10;

function globalObject(object) { return !object.getPrivateArea() && !object.getOwner(); }
function inflate(text) { return Uint8Array.from(zlib.gunzipSync(Buffer.from(text, "base64"))); }

/** `name` is for logs and errors; `source` is the event's `data/<bundle>-archive.json` ({ bundle, squares, objects }). */
function createEventScene(name, source) {
  const BUNDLE = source.bundle.id;
  let scene = null;

  function install(api, bundles) {
    const request = { bundles };
    api.emitCustomEvent("definition-archives:install", request);
    if (!request.handled) throw new Error(request.error || name + " definition archive installation was refused");
  }
  function bundleFor(core) {
    const counts = core.CacheDefinitions.getCounts(), next = { npc: counts.npcs, loc: counts.objects, obj: counts.items, seq: counts.seqs };
    const bundle = JSON.parse(JSON.stringify(source.bundle));
    // Other activities may already hold appended ids; the registry rebinds the closed graph. A restored item keeps its own.
    for (const row of bundle.definitions) if (row.expectedCurrentCrc === undefined) row.id = next[row.kind]++;
    return bundle;
  }
  /** The squares are scenery: one another owner has replaced (a saved map edit) keeps theirs and the event still runs. */
  function layMap(api) {
    const laid = [];
    for (const square of source.squares) {
      if (api.replaceMapRegionData(square.region, inflate(square.terrainGzipBase64), inflate(square.locsGzipBase64))) laid.push(square.region);
      else api.log(name + " scene: square " + square.region + " keeps its own map");
    }
    return laid;
  }
  /** Places one object; false while something else (a player's fire, another event's scenery) stands on its tile. */
  function place(core, row) {
    const id = core.CacheDefinitions.getArchivedId(BUNDLE, "loc", row.symbol) ?? core.CacheDefinitions.getLocId(row.symbol);
    if (id === null) throw new Error("Missing " + name + " scene loc " + row.symbol);
    const location = new core.Location(row.x, row.y, row.z);
    core.RegionManager.loadMapFiles(row.x, row.y, false);
    if (core.ObjectManager.objectsAt(location).some(object => globalObject(object) && object.getType() === row.shape)) return false;
    const object = new core.GameObject(id, location, row.shape, row.rotation, null);
    core.ObjectManager.register(object, true);
    scene.objects.push({ symbol: row.symbol, object });
    return true;
  }
  /** Places the objects, and keeps trying for any whose tile is taken. */
  function placeAll(api) {
    const { Task, TaskManager } = api.core, opened = scene;
    let waiting = source.objects.filter(row => !place(api.core, row));
    if (!waiting.length) return;
    api.log(name + " scene: waiting for a clear tile at " + waiting.map(row => row.x + "," + row.y).join(" "));
    TaskManager.submit(new (class PlaceEventObjects extends Task {
      constructor() { super(PLACE_RETRY_TICKS, scene, false); }
      execute() {
        if (scene === opened) waiting = waiting.filter(row => !place(api.core, row));
        if (scene !== opened || !waiting.length) this.stop();
      }
    })());
  }

  function open(api) {
    const c = api.core;
    if (scene) return scene.ready ? { handled: true } : { handled: false, error: "The previous " + name + " scene needs cleanup" };
    try {
      const existing = [...c.CacheDefinitions.getDefinitionArchiveBundles()];
      if (existing.some(bundle => bundle.id === BUNDLE)) throw new Error("Another owner has installed the " + name + " archive");
      const bundle = bundleFor(c);
      c.CacheDefinitions.getDefinitionArchiveChanges([...existing, bundle]);
      install(api, [...existing, bundle]);
      scene = { bundle, squares: [], objects: [], ready: false };
      scene.squares = layMap(api);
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
      if (installed && JSON.stringify(installed) !== JSON.stringify(scene.bundle)) throw new Error(name + " archive has changed ownership");
      scene.ready = false;
      c.TaskManager.cancelTasks(scene);
      // Deregister while the archived types still exist: collision removal reads their footprints.
      for (const { object } of scene.objects.splice(0)) if (c.World.getObjects().includes(object)) c.ObjectManager.deregister(object, true);
      for (const region of scene.squares.splice(0)) if (!api.restoreMapRegion(region)) {
        api.log(name + " scene: square " + region + " was not handed back to the native map");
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

  return { open, close, active, archivedId, symbolOf };
}

module.exports = { createEventScene };
