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
const Ids = require("../plugins/world/plugin-cache/Ids.PluginCache");
const PluginCache = require("../plugins/world/plugin-cache/PluginCache.plugin");
const Animations = require("../plugins/world/CustomAnimations.plugin");
const Sprites = require("../plugins/world/CustomSprites.plugin");
const Catalog = require("../plugins/tools/cache-editor/Catalog.CacheEditor.plugin");

function temporary(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "plugin-cache-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test("IDs survive removal, reinstall and reordered plugins without reusing a saved number", t => {
  const file = path.join(temporary(t), "ids.json");
  const assign = names => {
    const { ids, commit } = Ids.stage(file, names, (_, id) => id === 55000);
    commit();
    return ids;
  };
  assert.equal(assign([["one:key", "item"]]).get("one:key"), 55001);
  assert.equal(assign([["two:key", "item"]]).get("two:key"), 55002);
  assert.equal(assign([["two:key", "item"], ["one:key", "item"]]).get("one:key"), 55001);
  assert.throws(() => assign([["one:key", "npc"]]), /cannot change/);
  assert.throws(() => Ids.stage(file, [["one:key", "item"]], () => true), /already taken/);
  fs.writeFileSync(file, '{"one:key":{"kind":"item","id":55001},"two:key":{"kind":"item","id":55001}}');
  assert.throws(() => assign([]), /duplicate ID/);
});

test("enabled plugins contribute validated cache data to the normal login and sprite handlers", async t => {
  const root = temporary(t);
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const hooks = new Map(), endpoints = new Map(), logins = [];
  const api = {
    root, core: { CacheDefinitions, ItemDefinition, encodeContentData, WorldDefinition: {} },
    onCustomEvent(name, fn) { hooks.set(name, [...hooks.get(name) ?? [], fn]); },
    emitCustomEvent(name, event) { for (const fn of hooks.get(name) ?? []) fn(event); },
    registerContentEndpoint(name, fn) { endpoints.set(name, fn); },
    onPlayerLogin(fn) { logins.push(fn); }, onServerStartup() {}, log() {},
  };
  for (const plugin of [Animations, Sprites, Catalog, PluginCache]) plugin.register(api);
  const start = () => api.emitCustomEvent("plugins:loaded", {});
  start();
  const registry = path.join(root, "data/saves/plugin-cache-ids.json");
  assert.equal(fs.existsSync(registry), false);
  const directory = path.join(root, "one");
  function write(file, value) {
    const target = path.join(directory, "cache", file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, Buffer.isBuffer(value) ? value : JSON.stringify(value));
  }
  let id;
  api.onCustomEvent("cache:collect", ({ bundles }) => bundles.push({ namespace: "one", directory }));
  api.onCustomEvent("cache:ready", ({ idOf }) => { id = idOf; });
  write("items.json", [{ replace: 4151 }]);
  const errors = t.mock.method(console, "error", () => {});
  start();
  assert.match(errors.mock.calls.at(-1).arguments[0], /expected add/);
  write("items.json", [{ add: "one:door", fields: { model: "one:models/missing" } }]);
  start();
  assert.match(errors.mock.calls.at(-1).arguments[0], /Unknown plugin cache name/);
  assert.equal(id, undefined);
  assert.equal(fs.existsSync(registry), false, "a rejected item must not reserve the future object name");
  const graphic = path.resolve(__dirname, "../data/models/zamorak-godsword-special/graphic");
  const { PNG } = require("pngjs");
  const png = PNG.sync.write(new PNG({ width: 2, height: 2 }));
  write("items.json", [{ add: "one:key", copyFrom: 4151, fields: { name: "Ice key", model: "one:models/ice" } }]);
  write("npcs.json", [{ add: "one:npc", copyFrom: 1265, fields: { walkSeqId: "one:animations/walk" } }]);
  write("objects.json", [{ add: "one:door", fields: { name: "Ice door" } }]);
  write("models/ice.dat", fs.readFileSync(path.join(graphic, "model.dat")));
  write("sprites/icon.png", png);
  write("graphics/trail/spotanim.dat", fs.readFileSync(path.join(graphic, "spotanim.dat")));
  write("graphics/trail/graphic.json", { model: "one:models/ice", animation: "one:animations/walk" });
  fs.cpSync(path.join(graphic, "anim"), path.join(directory, "cache/animations/walk"), { recursive: true });
  fs.mkdirSync(path.dirname(registry), { recursive: true });
  const prior = '{"retired:key":{"kind":"item","id":55001}}';
  fs.writeFileSync(registry, prior);
  const beforeModels = CacheDefinitions.getCustomModels();
  const beforeSprites = endpoints.get("sprites")(null, []);
  const beforeRows = CacheDefinitions.getCustomDefinitions();
  const beforeAnimations = endpoints.get("custom-animations")();
  const rename = t.mock.method(fs, "renameSync", () => { throw new Error("registry write failed"); });
  start();
  rename.mock.restore();
  assert.match(errors.mock.calls.at(-1).arguments[0], /registry write failed/);
  assert.equal(fs.readFileSync(registry, "utf8"), prior);
  assert.equal(id, undefined);
  assert.deepEqual(CacheDefinitions.getCustomDefinitions(), beforeRows);
  assert.deepEqual(CacheDefinitions.getCustomModels(), beforeModels);
  assert.deepEqual(endpoints.get("sprites")(null, []), beforeSprites);
  assert.deepEqual(endpoints.get("custom-animations")(), beforeAnimations);
  assert.equal(ItemDefinition.definitions.has(55000), false);
  const other = path.join(root, "two");
  fs.mkdirSync(path.join(other, "cache"), { recursive: true });
  fs.writeFileSync(path.join(other, "cache/items.json"), JSON.stringify([{ add: "two:key", fields: { name: "Second key" } }]));
  const bad = path.join(root, "bad");
  fs.mkdirSync(path.join(bad, "cache"), { recursive: true });
  fs.writeFileSync(path.join(bad, "cache/items.json"), JSON.stringify([{ add: "bad:key", fields: { model: "bad:key" } }]));
  api.onCustomEvent("cache:collect", ({ bundles }) => bundles.push({ namespace: "bad", directory: bad }, { namespace: "two", directory: other }));
  start();
  assert.equal(errors.mock.callCount(), 4);
  assert.match(errors.mock.calls.at(-1).arguments[0], /bad:key is not a model/);
  assert.throws(() => id("bad:key"), /Unknown plugin cache name/);
  assert.equal(JSON.parse(fs.readFileSync(registry))["bad:key"], undefined);
  assert.notEqual(id("one:key"), id("two:key"));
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
