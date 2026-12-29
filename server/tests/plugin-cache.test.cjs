"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
const { encodeContentData } = require("../dist/net/protocol/ClientProtocol");
const { CacheIndexDat2 } = require("../dist/game/cache/codec/rs/cache/CacheIndex");
const PluginCache = require("../plugins/world/plugin-cache/PluginCache.plugin");
const Animations = require("../plugins/world/CustomAnimations.plugin");
const Sprites = require("../plugins/world/CustomSprites.plugin");
const Catalog = require("../plugins/tools/cache-editor/Catalog.CacheEditor.plugin");

function temporary(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "plugin-cache-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function write(directory, file, value) {
  const target = path.join(directory, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, Buffer.isBuffer(value) ? value : JSON.stringify(value));
}

function checkDeclarations(root) {
  const owners = new Map();
  for (const file of fs.readdirSync(root, { recursive: true })) {
    const base = path.basename(file);
    const rowKind = { "items.json": "item", "npcs.json": "npc", "objects.json": "loc" }[base];
    const manifest = base === "plugin.json";
    if (!manifest && !(rowKind && path.basename(path.dirname(file)) === "cache")) continue;
    const data = JSON.parse(fs.readFileSync(path.join(root, file)));
    const declarations = manifest ? Object.entries(data.cacheIds ?? {}).map(([name, id]) =>
      [name.split("/")[0].slice(0, -1), id, name]) : data.map(row => [rowKind, row.id, row.add]);
    for (const [kind, id, name] of declarations) {
      const key = `${kind}:${id}`, owner = `${file} (${name})`;
      assert.ok(Number.isInteger(id), `Missing ID in ${owner}`);
      assert.ok(!owners.has(key), `${key}: ${owners.get(key)} and ${owner}`);
      owners.set(key, owner);
    }
  }
}

test("repository plugins have unique IDs per kind, including disabled bundles", t => {
  checkDeclarations(path.resolve(__dirname, "../plugins"));
  const root = temporary(t);
  write(root, "a/cache/items.json", [{ id: 55000, add: "a:key" }]);
  write(root, "b/cache/npcs.json", [{ id: 55000, add: "b:npc" }]);
  checkDeclarations(root);
  write(root, "b/cache/items.json", [{ id: 55000, add: "b:key" }]);
  assert.throws(() => checkDeclarations(root), /item:55000.*a:key.*b:key/);
  fs.rmSync(path.join(root, "b/cache/items.json"));
  for (const name of ["a", "b"]) write(root, name + "/plugin.json", { cacheIds: { "models/key": 5000000 } });
  assert.throws(() => checkDeclarations(root), /model:5000000.*plugin.json.*plugin.json/);
});

test("IDs are required, in range and unique within a bundle", t => {
  const directory = temporary(t);
  const read = () => PluginCache._test.readBundle({ namespace: "one", directory });
  for (const id of [undefined, "55000", 54999, 65023, 55000.5]) {
    write(directory, "cache/items.json", [{ id, add: "one:key" }]);
    assert.throws(read, /items.json.*explicit item ID/);
  }
  write(directory, "cache/items.json", [{ id: 55000, add: "one:key" }, { id: 55000, add: "one:copy" }]);
  assert.throws(read, /item 55000.*one:key.*one:copy/);
  write(directory, "cache/items.json", []);
  write(directory, "cache/models/ice.dat", Buffer.alloc(1));
  assert.throws(read, /models\/ice.dat.*explicit model ID/);
  write(directory, "plugin.json", { cacheIds: { "models/ice": 6000000 } });
  assert.throws(read, /5000000..5999999/);
});

test("enabled plugins contribute validated cache data to the normal login and sprite handlers", async t => {
  const root = temporary(t);
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const hooks = new Map(), endpoints = new Map(), logins = [];
  const api = {
    root, core: { CacheDefinitions, CachePipeline, CacheIndexDat2, ItemDefinition, encodeContentData, WorldDefinition: {} },
    onCustomEvent(name, fn) { hooks.set(name, [...hooks.get(name) ?? [], fn]); },
    emitCustomEvent(name, event) { for (const fn of hooks.get(name) ?? []) fn(event); },
    registerContentEndpoint(name, fn) { endpoints.set(name, fn); },
    onPlayerLogin(fn) { logins.push(fn); }, onServerStartup() {}, log() {},
  };
  for (const plugin of [Animations, Sprites, Catalog, PluginCache]) plugin.register(api);
  const start = () => api.emitCustomEvent("plugins:loaded", {});
  start();
  const directory = path.join(root, "one");
  const add = (file, data) => write(directory, "cache/" + file, data);
  let id;
  const bundles = [{ namespace: "one", directory }];
  api.onCustomEvent("cache:collect", event => event.bundles.push(...bundles));
  api.onCustomEvent("cache:ready", ({ idOf }) => { id = idOf; });
  const errors = t.mock.method(console, "error", () => {});
  const rejected = pattern => {
    start();
    assert.match(errors.mock.calls.at(-1).arguments[0], pattern);
    assert.equal(id, undefined);
  };
  add("items.json", [{ replace: 4151 }]);
  rejected(/expected id, add/);
  add("items.json", [{ id: 4151, add: "one:whip" }]);
  rejected(/item 4151.*base cache.*one:whip/);
  const customItems = t.mock.method(CacheDefinitions, "getCustomItems", () => [{ id: 55000 }]);
  add("items.json", [{ id: 55000, add: "one:key" }]);
  rejected(/item 55000.*custom-items.json.*one:key/);
  customItems.mock.restore();
  write(root, "data/definitions/custom-definitions.json", { rows: [{ kind: "item", id: 55000 }] });
  rejected(/item 55000.*cache editor.*one:key/);
  write(root, "data/definitions/custom-definitions.json", { rows: [] });
  add("items.json", [{ id: 55000, add: "one:door", fields: { model: "one:models/missing" } }]);
  rejected(/Unknown plugin cache name/);
  assert.equal(CacheDefinitions.hasCustomDefinition("item", 55000), false);
  write(directory, "plugin.json", { cacheIds: {
    "models/ice": 5000000, "sprites/icon": 2500000, "animations/walk": 60000, "graphics/trail": 60000,
  } });
  const graphic = path.resolve(__dirname, "../data/models/zamorak-godsword-special/graphic");
  const { PNG } = require("pngjs");
  const png = PNG.sync.write(new PNG({ width: 2, height: 2 }));
  add("items.json", [{ id: 55000, add: "one:key", copyFrom: 4151, fields: { name: "Ice key", model: "one:models/ice" } }]);
  add("npcs.json", [{ id: 55000, add: "one:npc", copyFrom: 1265, fields: { walkSeqId: "one:animations/walk" } }]);
  add("objects.json", [{ id: 64400, add: "one:door", fields: { name: "Ice door" } }]);
  add("models/ice.dat", fs.readFileSync(path.join(graphic, "model.dat")));
  add("sprites/icon.png", png);
  add("graphics/trail/spotanim.dat", fs.readFileSync(path.join(graphic, "spotanim.dat")));
  fs.cpSync(path.join(graphic, "anim"), path.join(directory, "cache/animations/walk"), { recursive: true });
  const beforeModels = CacheDefinitions.getCustomModels();
  const beforeSprites = endpoints.get("sprites")(null, []);
  const beforeRows = CacheDefinitions.getCustomDefinitions();
  const beforeAnimations = endpoints.get("custom-animations")();
  const register = t.mock.method(CacheDefinitions, "registerCustomDefinitions");
  write(root, "data/definitions/custom-definitions.json", { rows: [], assets: [{ kind: "model", id: 5000000 }] });
  rejected(/model 5000000.*cache editor.*one:models\/ice/);
  write(root, "data/definitions/custom-definitions.json", { rows: [] });
  add("graphics/trail/graphic.json", { model: 5000001 });
  rejected(/not a model asset/);
  assert.equal(register.mock.callCount(), 0, "even the last asset is checked before registration");
  register.mock.restore();
  add("graphics/trail/graphic.json", { model: "one:models/ice", animation: "one:animations/walk" });
  assert.deepEqual(CacheDefinitions.getCustomDefinitions(), beforeRows);
  assert.deepEqual(CacheDefinitions.getCustomModels(), beforeModels);
  assert.deepEqual(endpoints.get("sprites")(null, []), beforeSprites);
  assert.deepEqual(endpoints.get("custom-animations")(), beforeAnimations);
  assert.equal(ItemDefinition.definitions.has(55000), false);
  // Reverse collection order so that a first-come winner would be wrong.
  for (const [namespace, item] of [["two", 55001], ["zulu", 55000]]) {
    const dir = path.join(root, namespace);
    write(dir, "cache/items.json", [{ id: item, add: namespace + ":key", fields: { name: "Second key" } }]);
    bundles.unshift({ namespace, directory: dir });
  }
  const late = path.join(root, "yankee");
  write(late, "cache/items.json", [{ id: 55002, add: "yankee:unused" }]);
  write(late, "plugin.json", { cacheIds: { "sprites/picture": 2500000 } });
  write(late, "cache/sprites/picture.png", png);
  bundles.unshift({ namespace: "yankee", directory: late });
  const bad = path.join(root, "bad");
  write(bad, "cache/items.json", [{ id: 55001, add: "bad:key", fields: { model: "bad:key" } }]);
  bundles.push({ namespace: "bad", directory: bad });
  start();
  assert.match(errors.mock.calls.at(-3).arguments[0], /bad:key is not a model/);
  assert.match(errors.mock.calls.at(-2).arguments[0], /sprite 2500000.*one:sprites\/icon.*yankee:sprites\/picture/);
  assert.equal(CacheDefinitions.hasCustomDefinition("item", 55002), false);
  assert.match(errors.mock.calls.at(-1).arguments[0], /item 55000.*one:key.*zulu:key/);
  assert.throws(() => id("bad:key"), /Unknown plugin cache name/);
  assert.throws(() => id("zulu:key"), /Unknown plugin cache name/);
  assert.equal(id("one:key"), 55000);
  assert.equal(id("two:key"), 55001);
  assert.equal(id("one:door"), 64400);
  assert.equal(id("one:sprites/icon"), 2500000);
  assert.equal(id("one:models/ice"), 5000000);
  assert.equal(id("one:animations/walk"), 60000);
  assert.equal(id("one:graphics/trail"), 60000);
  assert.equal(ItemDefinition.forId(id("two:key")).getName(), "Second key");
  assert.equal(ItemDefinition.forId(id("one:key")).getName(), "Ice key");
  assert.equal(CacheDefinitions.getNpc(id("one:npc")).walkSeqId, id("one:animations/walk"));
  assert.equal(CacheDefinitions.getObject(id("one:door")).name, "Ice door");
  assert.equal(CacheDefinitions.getSpotanim(id("one:graphics/trail")).modelId, id("one:models/ice"));
  assert.ok(CacheDefinitions.getCustomModels().some(model => model.id === id("one:models/ice")));
  const sent = [];
  for (const login of logins) login({ player: { getSession: () => true, getPacketSender: () => ({
    sendContentData(source, datasets) { encodeContentData(source, datasets); sent.push(...datasets); },
  }) } });
  assert.ok(sent.some(set => set.key === "customDefinitionsAppend" && set.rows.some(row => row.fields.model === id("one:models/ice"))));
  assert.ok(sent.some(set => set.rows.some(row => row.kind === "seq" && row.id === id("one:animations/walk"))));
  assert.equal(endpoints.get("sprites")(null, [String(id("one:sprites/icon"))]).png, png.toString("base64"));
});
