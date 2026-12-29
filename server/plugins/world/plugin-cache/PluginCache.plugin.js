"use strict";

// Cache-only extraction of JP-oss23's #10236. Enabled plugins contribute data through hooks.
const path = require("node:path");
const fs = require("node:fs");
const Files = require("../CustomAnimationFiles.cjs");
const Assets = require("../../tools/cache-editor/Assets.CacheEditor.cjs");
const Fields = require("../../tools/cache-editor/Fields.CacheEditor");
const Document = require("../../tools/cache-editor/Document.CacheEditor.cjs");

const ranges = {
  item: [55000, 65022], npc: [55000, 65534], loc: [64400, 65534],
  model: [5000000, 5999999], sprite: [2500000, 2599999],
  animation: [60000, 65534], graphic: [60000, 65534],
};
const NAME = /^([a-z0-9][a-z0-9-]*):([a-z0-9][a-z0-9_/-]*)$/;

const ROWS = { "items.json": "item", "npcs.json": "npc", "objects.json": "loc" };
const FOLDERS = { models: "model", animations: "animation", graphics: "graphic", sprites: "sprite" };
const cacheKind = kind => kind === "animation" ? "seq" : kind === "graphic" ? "spotanim" : kind;

function readBundle({ namespace, directory }, ownerOf) {
  if (typeof namespace !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(namespace)) throw new Error("Invalid cache namespace");
  const manifest = path.join(directory, "plugin.json");
  const cacheIds = fs.existsSync(manifest) ? JSON.parse(fs.readFileSync(manifest, "utf8")).cacheIds : undefined;
  if (cacheIds !== undefined && (!cacheIds || typeof cacheIds !== "object" || Array.isArray(cacheIds))) {
    throw new Error("plugin.json cacheIds must map asset names to IDs");
  }
  const rows = [], assets = new Map(), names = new Map(), ids = new Map(), claims = new Map();
  function claim(name, kind, id, file) {
    if (typeof name !== "string" || NAME.exec(name)?.[1] !== namespace) throw new Error(`Expected a name like ${namespace}:sword, got ${name}`);
    if (names.has(name)) throw new Error(`Duplicate plugin cache name: ${name}`);
    const owner = Number.isInteger(id) && ownerOf?.(kind, id);
    if (owner) throw new Error(`${kind} ${id} claimed by ${owner} and ${name}`);
    const [first, last] = ranges[kind];
    if (!Number.isInteger(id) || id < first || id > last) throw new Error(`cache/${file}: ${name} needs an explicit ${kind} ID in ${first}..${last}`);
    const key = `${kind}:${id}`;
    if (claims.has(key)) throw new Error(`${kind} ${id} claimed by ${claims.get(key)} and ${name}`);
    claims.set(key, name);
    names.set(name, kind);
    ids.set(name, id);
  }
  for (const [file, bytes] of Files.readFolder(path.join(directory, "cache"))) {
    const [group, ...rest] = file.split("/");
    if (rest.some(part => part.startsWith(".")) || group.startsWith(".")) continue;
    if (!rest.length && Object.hasOwn(ROWS, group)) {
      const list = JSON.parse(bytes);
      if (!Array.isArray(list)) throw new Error(`${file} must be a list`);
      for (const row of list) {
        if (!row || Object.keys(row).some(key => !["id", "add", "copyFrom", "fields"].includes(key))) throw new Error(`${file}: expected id, add, copyFrom and fields only`);
        const kind = ROWS[group];
        claim(row.add, kind, row.id, file);
        rows.push({ kind, name: row.add, baseId: row.copyFrom ?? null, fields: row.fields ?? {} });
      }
      continue;
    }
    if (!Object.hasOwn(FOLDERS, group)) throw new Error(`Unknown plugin cache file: ${file}`);
    const kind = FOLDERS[group];
    const folder = kind === "animation" || kind === "graphic";
    const suffix = kind === "model" ? ".dat" : ".png";
    if (folder ? rest.length < 2 : !file.endsWith(suffix)) throw new Error(`Invalid ${kind} file: ${file}`);
    const key = `${group}/${folder ? rest[0] : rest.join("/").slice(0, -suffix.length)}`;
    const name = `${namespace}:${key}`;
    if (!assets.has(name)) {
      claim(name, kind, cacheIds?.[key], file);
      assets.set(name, { kind, name, files: new Map() });
    }
    const asset = assets.get(name);
    if (kind === "graphic" && rest.join("/") === `${rest[0]}/graphic.json`) {
      asset.links = JSON.parse(bytes);
      if (!asset.links || typeof asset.links !== "object" || Array.isArray(asset.links) || Object.keys(asset.links).some(key => !["model", "animation"].includes(key))) throw new Error(`${name}: expected model and animation`);
    } else asset.files.set(folder ? rest.slice(1).join("/") : "", bytes);
  }
  for (const key of Object.keys(cacheIds ?? {})) {
    if (!assets.has(`${namespace}:${key}`)) throw new Error(`plugin.json cacheIds: missing asset cache/${key}`);
  }
  return { namespace, rows, assets: [...assets.values()], names, ids, claims };
}

function lookup(ids, name) {
  if (!ids.has(name)) throw new Error(`Unknown plugin cache name: ${name}`);
  return ids.get(name);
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
    const owner = owners.get(`${kind}:${id}`) ?? cache.getCustomDefinitionOwner(kind, id);
    if (owner) return owner;
    if (kind === "sprite" && sprites.has(id)) return "world sprites";
    if (kind === "model" || kind === "sprite") {
      if (!indexes.has(kind)) indexes.set(kind, CacheIndexDat2.fromStore(Assets.ASSET_KINDS[kind].index, CachePipeline.getStore()));
      if (indexes.get(kind).archiveExists(id)) return "base cache";
    } else if (cache.hasDefinition(cacheKind(kind), id)) return "base cache";
  }
  return { owners, ownerOf };
}

function load(api, source, { prepareAnimations, sprites }, previous) {
  const { CacheDefinitions: cache, ItemDefinition, encodeContentData } = api.core;
  const { names, ids } = source;
  function resolve(value, target) {
    if (Array.isArray(value)) return value.map(entry => resolve(entry, target));
    if (!target || typeof value !== "string") return value;
    const id = lookup(ids, value);
    if (cacheKind(names.get(value)) !== target) throw new Error(`${value} is not a ${target}`);
    return id;
  }

  const models = [], images = [], animated = [];
  const references = [...names].map(([name, kind]) => `${cacheKind(kind)}:${ids.get(name)}`);
  const rows = source.rows.map(({ kind, name, baseId, fields }) => {
    if (typeof fields !== "object" || Array.isArray(fields)) throw new Error(`${name}: fields must be an object`);
    for (const [key, value] of Object.entries(fields)) fields[key] = resolve(value, Fields.fieldOf(kind, key)?.ref);
    return { kind, id: ids.get(name), baseId, fields };
  });
  const result = Document.check(api.core, { rows }, references);
  if (!result.ok) throw new Error(result.problems.join(", "));
  for (const { kind, name, files, links } of source.assets) {
    const id = ids.get(name);
    const bytes = files.get("");
    if (kind === "sprite") {
      Assets.decodeSprite(bytes);
      images.push({ id, png: bytes.toString("base64") });
    } else if (kind === "model") {
      if (bytes.length > Assets.ASSET_KINDS.model.maxBytes || !Assets.isCacheModel(bytes)) throw new Error(`${name}: invalid model`);
      const model = { id, data: bytes.toString("base64") };
      encodeContentData("server", [{ key: "customModels", rows: [model] }]);
      models.push(model);
    } else {
      animated.push({ kind, id, name: `plugin_${kind}_${id}`, files,
        model: resolve(links?.model, "model"), animation: resolve(links?.animation, "seq") });
    }
  }

  const owner = `plugin:${source.namespace}`;
  const oldRows = cache.getCustomDefinitions().filter(row => cache.getCustomDefinitionOwner(row.kind, row.id) === owner);
  const oldModels = cache.getCustomModels();
  const items = rows.filter(row => row.kind === "item");
  const oldItems = items.map(({ id }) => [id, ItemDefinition.definitions.get(id)]);
  const entries = animated.length ? [...animated, ...models.map(({ id }) => ({ id, kind: "model" }))] : [];
  const applyAnimations = entries.length ? prepareAnimations([...previous, ...entries]) : undefined;
  cache.registerCustomDefinitions(rows, owner);
  try {
    for (const row of items) ItemDefinition.registerCustom(row.id, row.baseId ?? -1);
    cache.setCustomModels([...oldModels, ...models]);
    for (const { id, png } of images) sprites.set(id, png);
    applyAnimations?.();
  } catch (error) {
    cache.registerCustomDefinitions(oldRows, owner);
    for (const [id, item] of oldItems) {
      if (item) ItemDefinition.definitions.set(id, item);
      else ItemDefinition.definitions.delete(id);
    }
    cache.setCustomModels(oldModels);
    for (const { id } of images) sprites.delete(id);
    throw error;
  }
  previous.push(...entries);
}

function collect(api) {
  const bundles = [];
  api.emitCustomEvent("cache:collect", { bundles });
  if (!bundles.length) return;
  const providers = {};
  api.emitCustomEvent("cache:providers", providers);
  const { owners, ownerOf } = existingOwners(api, providers.sprites);
  const ids = new Map(), animations = [];
  bundles.sort((a, b) => a?.namespace < b?.namespace ? -1 : a?.namespace > b?.namespace ? 1 : 0);
  for (const bundle of bundles) {
    try {
      if (bundles.filter(other => other?.namespace === bundle?.namespace).length > 1) throw new Error("Duplicate namespace");
      const source = readBundle(bundle, ownerOf);
      load(api, source, providers, animations);
      for (const [key, name] of source.claims) owners.set(key, name);
      for (const [name, id] of source.ids) ids.set(name, id);
    } catch (error) {
      console.error(`[plugin-cache] ${bundle?.namespace}: ${error.message}`);
    }
  }
  if (ids.size) api.emitCustomEvent("cache:ready", { idOf: name => lookup(ids, name) });
}

module.exports = {
  name: "PluginCache",
  _test: { readBundle },
  description: "Registers plugin cache bundles for the world's existing login and sprite delivery.",
  dependsOn: ["CacheEditorCatalog", "ItemDefinitionLoader", "CustomAnimations", "CustomSprites"],
  register(api) {
    api.onCustomEvent("plugins:loaded", collect.bind(null, api));
  },
};
