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

test("repository plugins have unique qualified aliases within each kind", () => {
  const root = path.resolve(__dirname, "../plugins");
  const owners = new Map();
  for (const file of fs.readdirSync(root, { recursive: true })) {
    if (path.basename(file) !== "plugin.json") continue;
    const manifest = JSON.parse(fs.readFileSync(path.join(root, file)));
    for (const [kind, entries] of Object.entries(manifest.cache ?? {})) {
      for (const alias of Object.keys(entries)) {
        const key = `${kind}:${manifest.id}:${alias}`;
        assert.ok(!owners.has(key), `${key}: ${owners.get(key)} and ${file}`);
        owners.set(key, file);
      }
    }
  }
});

test("plugin visuals use Hub ranges while definitions and aliases remain server-owned", async t => {
  const root = temporary(t);
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const hooks = new Map(), endpoints = new Map(), logins = [];
  const api = {
    root, core: { Item: require("../dist/game/model/Item").Item, CacheDefinitions, CachePipeline, CacheIndexDat2, ItemDefinition, encodeContentData, WorldDefinition: { getWorldClientProfile() {} } },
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
  const manifest = cache => write(directory, "plugin.json", { id: "one", cache });
  manifest({ items: { door: "items/door.json" } });
  add("items/door.json", { id: 55000 });
  rejected(/expected copyFrom/);
  add("items/door.json", { fields: { model: "models:missing" } });
  rejected(/Unknown plugin cache name/);
  assert.equal(CacheDefinitions.hasCustomDefinition("item", 55000), false);
  fs.rmSync(path.join(directory, "cache/items/door.json"));
  manifest({
    items: { key: "items/key.json" }, npcs: { npc: "npcs/crab.json" }, objects: { door: "objects/door.json" },
  });
  rejected(/Missing cache\/items\/key.json/);
  const graphic = path.resolve(__dirname, "../data/models/zamorak-godsword-special/graphic");
  const { PNG } = require("pngjs");
  const png = PNG.sync.write(new PNG({ width: 2, height: 2 }));
  add("items/key.json", { copyFrom: 4151, fields: { name: "Ice key", model: "models:key" } });
  add("npcs/crab.json", { copyFrom: 1265, fields: { walkSeqId: "one:walk" } });
  add("objects/door.json", { fields: { name: "Ice door" } });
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
  const { buildPack } = require("../scripts/build-plugin-pack.cjs");
  const source = path.join(directory, "cache");
  const { metadata, bytes: pack } = buildPack(source, {
    models: { key: "models/ice.dat" }, sprites: { icon: "sprites/icon.png" },
    animations: { walk: "animations/walk" }, graphics: { trail: "graphics/trail" },
  }, CacheDefinitions);
  for (const folder of ["models", "sprites", "animations", "graphics"]) fs.rmSync(path.join(source, folder), { recursive: true });
  const installed = JSON.parse(fs.readFileSync(path.join(directory, "plugin.json")));
  const install = () => write(directory, "plugin.json", { ...installed, assetPack: metadata });
  const original = metadata.assets.models.key;
  metadata.assets.models.key = [metadata.size, 1];
  install();
  rejected(/Invalid asset range/);
  metadata.assets.models.key = original;
  metadata.assets.graphics.trail.model = 5000002;
  install();
  rejected(/not a model asset/);
  assert.equal(register.mock.callCount(), 0, "even the last asset is checked before registration");
  register.mock.restore();
  Object.assign(metadata.assets.graphics.trail, { model: "one:key", animation: "one:walk" });
  install();
  assert.deepEqual(CacheDefinitions.getCustomDefinitions(), beforeRows);
  assert.deepEqual(CacheDefinitions.getCustomModels(), beforeModels);
  assert.deepEqual(endpoints.get("sprites")(null, []), beforeSprites);
  assert.deepEqual(endpoints.get("custom-animations")(), beforeAnimations);
  assert.equal(ItemDefinition.definitions.has(55000), false);
  for (const namespace of ["two", "bad"]) {
    const dir = path.join(root, namespace);
    write(dir, "plugin.json", { id: namespace, cache: { items: { key: "key.json" } } });
    write(dir, "cache/key.json", { fields: { name: "Second key" } });
    if (namespace === "bad") write(dir, "cache/extra.dat", {});
    bundles.unshift({ namespace, directory: dir });
  }
  start();
  assert.match(errors.mock.calls.at(-1).arguments[0], /Undeclared cache\/extra.dat/);
  assert.throws(() => id("bad:key"), /Unknown plugin cache name/);
  assert.throws(() => id("one:key"), /Specify a cache kind/);
  assert.equal(id("one:key", "item"), 55000);
  assert.equal(id("two:key"), 55001);
  assert.equal(id("one:door"), 64400);
  assert.equal(id("one:icon"), 2500000);
  assert.equal(id("one:key", "model"), 5000001);
  assert.equal(id("one:walk"), 60000);
  assert.equal(id("one:trail"), 60000);
  assert.equal(ItemDefinition.forId(id("two:key")).getName(), "Second key");
  assert.equal(ItemDefinition.forId(id("one:key", "item")).getName(), "Ice key");
  assert.equal(CacheDefinitions.getNpc(id("one:npc")).walkSeqId, id("one:walk"));
  assert.equal(CacheDefinitions.getObject(id("one:door")).name, "Ice door");
  assert.equal(CacheDefinitions.getSpotanim(id("one:trail")).modelId, id("one:key", "model"));
  assert.deepEqual(CacheDefinitions.getCustomModels(), beforeModels);
  const sent = [];
  for (const login of logins) login({ player: { getSession: () => true, getPacketSender: () => ({
    sendContentData(source, datasets) { encodeContentData(source, datasets); sent.push(...datasets); },
  }) } });
  assert.ok(sent.some(set => set.key === "customDefinitionsAppend" && set.rows.some(row => row.fields.model === id("one:key", "model"))));
  assert.ok(sent.some(set => set.rows.some(row => row.kind === "seq" && row.id === id("one:walk"))));
  assert.equal(endpoints.get("sprites")(null, [String(id("one:icon"))]), undefined);
  const [hash] = endpoints.get("login-screen")(null, []).assetPacks;
  const refs = sent.find(set => set.key === "pluginAssets").rows[0];
  assert.equal(refs.hash, hash);
  assert.equal(require("node:crypto").createHash("sha256").update(pack).digest("hex"), hash);
  const [offset, length] = refs.assets.find(a => a.kind === "sprite").range;
  assert.deepEqual(pack.subarray(offset, offset + length), png);
  const seq = sent.flatMap(set => set.rows).find(row => row.kind === "seq");
  assert.equal(seq.pack, hash);
  assert.equal(seq.frames[0].length, 2);
  assert.ok(!JSON.stringify(sent).includes(png.toString("base64")));
});

test("item records are restored by kind and unavailable items wait for space", () => {
  const codec = require("../plugins/persistence/PluginItems");
  const alias = "frost-king:key";
  const original = { id: 55000, amount: 3 };
  const save = {
    inventory: [{ id: alias, amount: 1 }], equipment: [], banks: new Map(),
    attributes: codec.savedAttributes({
      "pvp:custom-presets": [{ inventory: [original] }],
      "grand-exchange-offers": { 0: { itemId: 55000, quantity: 10 } },
      "grand-exchange-limits": { 55000: { amount: 5 } },
      "gravestones:grave": { items: [original], layout: { inventory: [55000] } },
      "loot-chest-contents": [original],
      "nex:reclaim": [[55000, 1]],
      "example:quest": { id: 55000, amount: 1 },
    }, { savedItem: id => id === 55000 ? alias : id }),
  };
  const attrs = save.attributes;
  assert.equal(attrs["example:quest"].id, 55000);
  assert.equal(attrs["pvp:custom-presets"][0].inventory[0].id, alias);
  assert.equal(attrs["grand-exchange-offers"][0].itemId, alias);
  assert.equal(attrs["gravestones:grave"].layout.inventory[0], alias);
  codec.restore(save, { itemId: () => undefined });
  assert.deepEqual(attrs["grand-exchange-offers"], {});
  assert.deepEqual(attrs["loot-chest-contents"], []);
  save.inventory[0] = { id: 995, amount: 1 };
  const active = { itemId: name => name === alias ? 55001 : undefined };
  codec.restore(save, active);
  assert.equal(attrs["grand-exchange-limits"][55001].amount, 5);
  assert.equal(attrs["grand-exchange-offers"][0].itemId, 55001);
  assert.equal(attrs["pvp:custom-presets"][0].inventory[0].id, 55001);
  assert.equal(attrs["gravestones:office"][0].id, 55001);
  assert.equal(attrs["loot-chest-contents"][0].id, 55001);
  assert.deepEqual(attrs["nex:reclaim"], [[55001, 1]]);
  assert.equal(save.inventory[0].id, 995);
  assert.equal(attrs["plugin-cache:unavailable"].length, 1);
  save.inventory[0] = { id: -1, amount: 0 };
  codec.restore(save, active);
  assert.deepEqual(save.inventory, [{ id: 55001, amount: 1 }]);
  assert.ok(!attrs["plugin-cache:unavailable"]);
});

test("a full Death's Office keeps the returning item pending until a slot opens", () => {
  const { restore } = require("../plugins/persistence/PluginItems");
  const { OFFICE_SLOTS } = require("../plugins/world/gravestones/Common.Gravestones");
  const office = Array.from({ length: OFFICE_SLOTS }, () => ({ id: 995, amount: 1 }));
  const held = { container: "gravestones:office", slot: "9", record: { id: "demo:key", amount: 2 } };
  const attributes = { "gravestones:office": office, "plugin-cache:unavailable": [held] };
  const aliases = { itemId: name => name === "demo:key" ? 55000 : undefined };
  restore({ attributes }, aliases);
  assert.deepEqual(attributes["plugin-cache:unavailable"], [held]);
  assert.equal(office.length, OFFICE_SLOTS);
  office[2] = null;
  restore({ attributes }, aliases);
  assert.deepEqual(office[2], { id: 55000, amount: 2 });
  assert.equal(office[9].id, 995);
  assert.equal(attributes["plugin-cache:unavailable"], undefined);
});

test("resource aliases are deterministic, skip occupied IDs and need no cache folder", t => {
  const root = temporary(t);
  const resources = { points: "skill", guide: "interface", store: "shop", story: "quest" };
  const bundles = ["zulu", "bad", "alpha"].map(namespace => {
    const directory = path.join(root, namespace);
    write(directory, "plugin.json", { id: namespace, name: namespace.toUpperCase(), resources: namespace === "bad" ? { aaa: "skill", broken: "unknown" } : resources });
    return { namespace, directory };
  });
  let collect, resolve;
  const core = {
    CacheDefinitions: { getCustomItems: () => [], getCustomModels: () => [] },
    Skill: { values: () => [{ getClientId: () => 24 }] },
    CustomInterfaceRegistry: { get: id => id === 31000 }, ShopManager: { hasShop: id => id === 70000 },
    ShopDefinition: { forId: () => undefined }, Item: require("../dist/game/model/Item").Item,
  };
  PluginCache.register({
    root, core, onPlayerLogin() {}, onCustomEvent: (name, hook) => { if (name === "plugins:loaded") collect = hook; },
    emitCustomEvent(name, event) {
      if (name === "cache:collect") event.bundles.push(...bundles);
      if (name === "cache:ready") resolve = event.idOf;
    },
  });
  const errors = t.mock.method(console, "error", () => {});
  for (let i = 0; i < 2; i++) {
    bundles.reverse();
    collect();
    assert.equal(resolve("alpha:points", "skill"), 25);
    assert.equal(resolve("zulu:points"), 26);
    assert.equal(resolve("alpha:guide", "interface"), 31001);
    assert.equal(resolve("alpha:store", "shop"), 70001);
    assert.equal(core.Item.pluginAliases.owner("shop", 70001), "ALPHA");
    assert.throws(() => require("../dist/game/model/container/shop/ShopManager").ShopManager.registerShop({ getId: () => 70001 }), /70001.*ALPHA/);
    assert.equal(resolve("zulu:story", "quest"), 70001);
    assert.throws(() => resolve("bad:aaa"), /Unknown/);
  }
  assert.match(errors.mock.calls[0].arguments[0], /bad: Invalid resource/);
});

test("ZIP import rejects legacy visuals before installation and preserves definition-only packages", () => {
  const AdmZip = require("adm-zip");
  const { readPluginZip } = require("../plugins/tools/worldadmin/PluginZip.WorldAdmin");
  const zip = new AdmZip();
  const cache = { items: { key: "key.json" } };
  const manifest = { format: 1, id: "demo", name: "Demo", version: "1.0.0", description: "Demo", cache };
  zip.addFile("Demo.plugin.js", Buffer.from("module.exports = {};"));
  zip.addFile("cache/key.json", Buffer.from("{}"));
  zip.addFile("plugin.json", Buffer.from(JSON.stringify(manifest)));
  assert.equal(readPluginZip(zip.toBuffer()).assets.size, 1);
  cache.sprites = { icon: "icon.png" };
  zip.addFile("cache/icon.png", Buffer.from("png"));
  zip.updateFile("plugin.json", Buffer.from(JSON.stringify(manifest)));
  assert.throws(() => readPluginZip(zip.toBuffer()), /Rebuild from source/);
});
