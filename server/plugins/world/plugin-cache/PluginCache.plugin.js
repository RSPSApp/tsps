"use strict";

// Cache-only extraction of JP-oss23's #10236. Enabled plugins contribute data through hooks.
const { createHash } = require("node:crypto");
const path = require("node:path");
const fs = require("node:fs");
const Files = require("../CustomAnimationFiles.cjs");
const Assets = require("../../tools/cache-editor/Assets.CacheEditor.cjs");
const Fields = require("../../tools/cache-editor/Fields.CacheEditor");
const Document = require("../../tools/cache-editor/Document.CacheEditor.cjs");

const resourceRanges = { skill: [24, 63], quest: [70000, 99999], shop: [70000, 99999], interface: [31000, 32767] };
const ranges = {
  ...resourceRanges,
  item: [55000, 65022], npc: [55000, 65534], loc: [64400, 65534],
  model: [5000000, 5999999], sprite: [2500000, 2599999],
  animation: [60000, 65534], graphic: [60000, 65534],
};
const groups = { items: "item", npcs: "npc", objects: "loc", models: "model", sprites: "sprite", animations: "animation", graphics: "graphic" };
function cacheKind(kind) {
  if (kind === "animation") return "seq";
  if (kind === "graphic") return "spotanim";
  if (kind === "object") return "loc";
  return kind;
}
const isMap = value => value && typeof value === "object" && !Array.isArray(value);

function readBundle({ namespace, directory }, ownerOf, next) {
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, "plugin.json"), "utf8"));
  if (typeof namespace !== "string" || manifest.id !== namespace || !/^[a-z][a-z0-9-]*$/.test(namespace)) throw new Error("Expected the plugin.json id as namespace");
  if (manifest.cache === undefined && manifest.resources === undefined) throw new Error("Expected plugin.json cache or resources");
  for (const field of ["cache", "resources"]) {
    if (manifest[field] !== undefined && !isMap(manifest[field])) throw new Error(`Expected plugin.json ${field} map`);
  }
  const files = fs.existsSync(path.join(directory, "cache")) ? Files.readFolder(path.join(directory, "cache")) : new Map();
  // Same path order as the Hub packager. Offsets stay local to this exact set of bytes.
  const digest = createHash("sha256"), offsets = new Map();
  let size = 0;
  for (const file of [...files.keys()].sort()) {
    if (!/\.(dat|png)$/.test(file)) continue;
    const bytes = files.get(file);
    offsets.set(bytes, [size, bytes.length]);
    digest.update(bytes);
    size += bytes.length;
    if (size > 64 * 1024 * 1024) throw new Error("Client cache exceeds 64 MiB");
  }
  const pack = { hash: digest.digest("hex"), size, ranges: offsets };
  const rows = [], assets = [], ids = new Map();
  function allocate(kind, name) {
    const [first, last] = ranges[kind];
    let id = next[kind] ?? first;
    while (id <= last && ownerOf(kind, id)) id++;
    if (id > last) throw new Error(`No free ${kind} IDs for ${name}`);
    next[kind] = id + 1;
    ids.set(`${cacheKind(kind)}:${name}`, id);
    return id;
  }
  for (const alias of Object.keys(manifest.resources ?? {}).sort()) {
    const kind = manifest.resources[alias];
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(alias) || typeof kind !== "string" || !Object.hasOwn(resourceRanges, kind)) {
      throw new Error(`Invalid resource ${alias}: ${kind}`);
    }
    allocate(kind, `${namespace}:${alias}`);
  }
  for (const [group, declarations] of Object.entries(manifest.cache ?? {})) {
    if (!Object.hasOwn(groups, group) || !isMap(declarations)) throw new Error(`Invalid cache group: ${group}`);
    const kind = groups[group];
    for (const alias of Object.keys(declarations).sort()) {
      const file = declarations[alias];
      if (!/^[a-z0-9][a-z0-9_-]*$/.test(alias) || typeof file !== "string" || !file || file.split("/").some(part => !part || part.startsWith("."))) {
        throw new Error(`Invalid cache declaration: ${group}.${alias}`);
      }
      const name = `${namespace}:${alias}`;
      const id = allocate(kind, name);
      if (kind === "animation" || kind === "graphic") {
        const parts = new Map();
        for (const [key, bytes] of files) {
          if (!key.startsWith(file + "/")) continue;
          parts.set(key.slice(file.length + 1), bytes);
          files.delete(key);
        }
        if (!parts.size) throw new Error(`Missing cache/${file}`);
        let links;
        if (kind === "graphic" && parts.has("graphic.json")) {
          links = JSON.parse(parts.get("graphic.json"));
          if (!isMap(links) || Object.keys(links).some(key => !["model", "animation"].includes(key))) throw new Error(`${name}: expected model and animation`);
          parts.delete("graphic.json");
        }
        assets.push({ kind, name, id, files: parts, links });
        continue;
      }
      const bytes = files.get(file);
      if (!bytes) throw new Error(`Missing cache/${file}`);
      files.delete(file);
      if (kind === "sprite" || kind === "model") {
        if (!file.endsWith(kind === "sprite" ? ".png" : ".dat")) throw new Error(`Invalid ${kind} file: ${file}`);
        assets.push({ kind, name, id, files: new Map([["", bytes]]) });
      } else {
        const row = JSON.parse(bytes);
        const known = kind === "item" ? ["copyFrom", "fields", "stats"] : ["copyFrom", "fields"];
        if (!isMap(row) || Object.keys(row).some(key => !known.includes(key))) throw new Error(`cache/${file}: expected ${known.join(", ")} only`);
        if (row.stats !== undefined && !isMap(row.stats)) throw new Error(`cache/${file}: stats must be an object`);
        rows.push({ kind, name, id, baseId: row.copyFrom ?? null, fields: row.fields ?? {}, stats: row.stats });
      }
    }
  }
  for (const file of files.keys()) if (!file.split("/").some(part => part.startsWith("."))) throw new Error(`Undeclared cache/${file}`);
  return { namespace, owner: manifest.name, rows, assets, ids, pack };
}

function existingOwners(api, sprites) {
  const { CacheDefinitions: cache, CacheIndexDat2, CachePipeline } = api.core;
  const root = api.root ?? path.resolve(__dirname, "../../..");
  const editor = Document.read(root);
  const owners = new Map();
  for (const row of [...editor.rows, ...editor.assets]) owners.set(`${row.kind}:${row.id}`, "cache editor");
  for (const item of cache.getCustomItems()) owners.set(`item:${item.id}`, "custom-items.json");
  for (const model of cache.getCustomModels()) owners.set(`model:${model.id}`, "custom-items.json");
  const indexes = new Map();
  function ownerOf(kind, id) {
    if (kind === "interface") return api.core.CustomInterfaceRegistry.get(id);
    if (kind === "skill") return api.core.Skill.values().some(skill => skill.getClientId() === id);
    if (kind === "shop") return api.core.ShopManager.hasShop(id) || api.core.ShopDefinition.forId(id);
    if (kind === "quest") return require("../../quests/QuestList.QuestRuntime").listedQuests(cache).some(row => row.rowId === id);
    const owner = owners.get(`${kind}:${id}`) ?? cache.getCustomDefinitionOwner(kind, id);
    if (owner) return owner;
    if (kind === "sprite" && sprites.has(id)) return "world sprites";
    if (kind === "model" || kind === "sprite") {
      if (!indexes.has(kind)) indexes.set(kind, CacheIndexDat2.fromStore(Assets.ASSET_KINDS[kind].index, CachePipeline.getStore()));
      if (indexes.get(kind).archiveExists(id)) return "base cache";
    } else if (cache.hasDefinition(cacheKind(kind), id)) return "base cache";
  }
  return ownerOf;
}

function load(api, source, { prepareAnimations }, previous) {
  const { CacheDefinitions: cache, ItemDefinition, encodeContentData } = api.core;
  const { ids, pack } = source;
  function resolve(value, target) {
    if (Array.isArray(value)) return value.map(entry => resolve(entry, target));
    if (!target || typeof value !== "string") return value;
    const [prefix, local, extra] = value.split(":");
    const name = Object.hasOwn(groups, prefix) && cacheKind(groups[prefix]) === target
      ? `${source.namespace}:${local}` : value;
    const id = ids.get(`${target}:${name}`);
    if (id === undefined || extra !== undefined) throw new Error(`Unknown plugin cache name: ${value} (${target})`);
    return id;
  }

  const models = [], visuals = [], animated = [];
  const references = [...ids].map(([key, id]) => `${key.split(":")[0]}:${id}`);
  // What only the server knows of an item (ItemDefinition.registerCustom): its value, slot, bonuses, requirements.
  const stats = new Map(source.rows.filter(row => row.stats).map(row => [row.id, row.stats]));
  const rows = source.rows.map(({ kind, name, id, baseId, fields }) => {
    if (typeof fields !== "object" || Array.isArray(fields)) throw new Error(`${name}: fields must be an object`);
    for (const [key, value] of Object.entries(fields)) fields[key] = resolve(value, Fields.fieldOf(kind, key)?.ref);
    return { kind, id, baseId, fields };
  });
  const result = Document.check(api.core, { rows }, references);
  if (!result.ok) throw new Error(result.problems.join(", "));
  for (const { kind, name, id, files, links } of source.assets) {
    const bytes = files.get("");
    if (kind === "sprite") {
      Assets.decodeSprite(bytes);
      visuals.push({ kind, id, range: pack.ranges.get(bytes) });
    } else if (kind === "model") {
      if (bytes.length > Assets.ASSET_KINDS.model.maxBytes || !Assets.isCacheModel(bytes)) throw new Error(`${name}: invalid model`);
      models.push({ id, kind });
      visuals.push({ kind, id, range: pack.ranges.get(bytes) });
    } else {
      animated.push({ kind, id, pack, name: `plugin_${kind}_${id}`, files,
        model: resolve(links?.model, "model"), animation: resolve(links?.animation, "seq") });
    }
  }

  const owner = `plugin:${source.namespace}`;
  const oldRows = cache.getCustomDefinitions().filter(row => cache.getCustomDefinitionOwner(row.kind, row.id) === owner);
  const packets = [];
  for (let i = 0; i < visuals.length; i += 256) {
    const dataset = { key: "pluginAssets", rows: [{ hash: pack.hash, assets: visuals.slice(i, i + 256) }] };
    encodeContentData("server", [dataset]);
    packets.push(dataset);
  }
  const items = rows.filter(row => row.kind === "item");
  const oldItems = items.map(({ id }) => [id, ItemDefinition.definitions.get(id)]);
  const entries = animated.length ? [...animated, ...models] : [];
  const applyAnimations = entries.length ? prepareAnimations([...previous, ...entries]) : undefined;
  cache.registerCustomDefinitions(rows, owner);
  try {
    for (const row of items) ItemDefinition.registerCustom(row.id, row.baseId ?? -1, stats.get(row.id));
    applyAnimations?.();
  } catch (error) {
    cache.registerCustomDefinitions(oldRows, owner);
    for (const [id, item] of oldItems) {
      if (item) ItemDefinition.definitions.set(id, item);
      else ItemDefinition.definitions.delete(id);
    }
    throw error;
  }
  previous.push(...entries);
  return packets;
}

function collect(api, published) {
  published.clear();
  const bundles = [];
  api.emitCustomEvent("cache:collect", { bundles });
  const providers = {};
  api.emitCustomEvent("cache:providers", providers);
  if (!bundles.length) {
    providers.setPacks?.([]);
    return api.core.Item.pluginAliases.install(new Map());
  }
  const ownerOf = existingOwners(api, providers.sprites);
  const ids = new Map(), packages = new Map(), animations = [], next = {};
  bundles.sort((a, b) => a?.namespace < b?.namespace ? -1 : a?.namespace > b?.namespace ? 1 : 0);
  for (const bundle of bundles) {
    try {
      if (bundles.filter(other => other?.namespace === bundle?.namespace).length > 1) throw new Error("Duplicate namespace");
      const candidate = { ...next };
      const source = readBundle(bundle, ownerOf, candidate);
      if (source.rows.length || source.assets.length) {
        const packets = load(api, source, providers, animations);
        if (source.pack.size) published.set(source.namespace, { hash: source.pack.hash, packets });
      }
      Object.assign(next, candidate);
      packages.set(source.namespace, source.owner);
      for (const [name, id] of source.ids) ids.set(name, id);
    } catch (error) {
      console.error(`[plugin-cache] ${bundle?.namespace}: ${error.message}`);
    }
  }
  providers.setPacks?.([...new Set([...published.values()].map(p => p.hash))]);
  const aliases = api.core.Item.pluginAliases;
  aliases.install(ids, packages);
  if (ids.size) api.emitCustomEvent("cache:ready", { idOf: (name, kind) => aliases.resolve(cacheKind(kind), name) });
}

module.exports = {
  name: "PluginCache",
  description: "Registers plugin cache bundles and advertises verified Hub packs.",
  dependsOn: ["CacheEditorCatalog", "ItemDefinitionLoader", "CustomAnimations", "CustomSprites"],
  register(api) {
    const published = new Map();
    api.onCustomEvent("plugins:loaded", collect.bind(null, api, published));
    api.onPlayerLogin(({ player }) => {
      for (const { packets } of published.values()) {
        for (const dataset of packets) player.getPacketSender().sendContentData("server", [dataset]);
      }
    });
  },
};
