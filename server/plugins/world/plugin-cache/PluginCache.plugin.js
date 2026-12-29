"use strict";

// Cache-only extraction of JP-oss23's #10236. Enabled plugins contribute data through hooks.
const path = require("node:path");
const Ids = require("./Ids.PluginCache");
const Files = require("../CustomAnimationFiles.cjs");
const Assets = require("../../tools/cache-editor/Assets.CacheEditor.cjs");
const Fields = require("../../tools/cache-editor/Fields.CacheEditor");
const Document = require("../../tools/cache-editor/Document.CacheEditor.cjs");

const ROWS = { "items.json": "item", "npcs.json": "npc", "objects.json": "loc" };
const FOLDERS = { models: "model", animations: "animation", graphics: "graphic", sprites: "sprite" };
const cacheKind = kind => kind === "animation" ? "seq" : kind === "graphic" ? "spotanim" : kind;

function readBundle({ namespace, directory }, names) {
  if (typeof namespace !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(namespace)) throw new Error("Invalid cache namespace");
  const rows = [], assets = new Map();
  function claim(name, kind) {
    if (typeof name !== "string" || Ids.NAME.exec(name)?.[1] !== namespace) throw new Error(`Expected a name like ${namespace}:sword, got ${name}`);
    if (names.has(name)) throw new Error(`Duplicate plugin cache name: ${name}`);
    names.set(name, kind);
  }
  for (const [file, bytes] of Files.readFolder(path.join(directory, "cache"))) {
    const [group, ...rest] = file.split("/");
    if (rest.some(part => part.startsWith(".")) || group.startsWith(".")) continue;
    if (!rest.length && Object.hasOwn(ROWS, group)) {
      const list = JSON.parse(bytes);
      if (!Array.isArray(list)) throw new Error(`${file} must be a list`);
      for (const row of list) {
        if (!row || Object.keys(row).some(key => !["add", "copyFrom", "fields"].includes(key))) throw new Error(`${file}: expected add, copyFrom and fields only`);
        const kind = ROWS[group];
        claim(row.add, kind);
        rows.push({ kind, name: row.add, baseId: row.copyFrom ?? null, fields: row.fields ?? {} });
      }
      continue;
    }
    if (!Object.hasOwn(FOLDERS, group)) throw new Error(`Unknown plugin cache file: ${file}`);
    const kind = FOLDERS[group];
    const folder = kind === "animation" || kind === "graphic";
    const suffix = kind === "model" ? ".dat" : ".png";
    if (folder ? rest.length < 2 : !file.endsWith(suffix)) throw new Error(`Invalid ${kind} file: ${file}`);
    const name = `${namespace}:${group}/${folder ? rest[0] : rest.join("/").slice(0, -suffix.length)}`;
    if (!assets.has(name)) {
      claim(name, kind);
      assets.set(name, { kind, name, files: new Map() });
    }
    const asset = assets.get(name);
    if (kind === "graphic" && rest.join("/") === `${rest[0]}/graphic.json`) {
      asset.links = JSON.parse(bytes);
      if (!asset.links || typeof asset.links !== "object" || Array.isArray(asset.links) || Object.keys(asset.links).some(key => !["model", "animation"].includes(key))) throw new Error(`${name}: expected model and animation`);
    } else asset.files.set(folder ? rest.slice(1).join("/") : "", bytes);
  }
  return { namespace, rows, assets: [...assets.values()] };
}

function lookup(ids, name) {
  if (!ids.has(name)) throw new Error(`Unknown plugin cache name: ${name}`);
  return ids.get(name);
}

function load(api, bundle, { loadAnimations, sprites }, previous) {
  const { CacheDefinitions: cache, ItemDefinition, encodeContentData } = api.core;
  const root = api.root ?? path.resolve(__dirname, "../../..");
  const names = new Map();
  const source = readBundle(bundle, names);
  const taken = new Set(Assets.assetsOf(root).map(row => `${row.kind}:${row.id}`));
  for (const model of cache.getCustomModels()) taken.add(`model:${model.id}`);
  const { ids, commit } = Ids.stage(path.join(root, "data/saves/plugin-cache-ids.json"), names, (kind, id) =>
    taken.has(`${kind}:${id}`) || (kind === "sprite" && sprites.has(id)) || cache.hasDefinition(cacheKind(kind), id));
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
  // Registration is synchronous. Publish the ID file last, undoing the bundle if any step fails.
  cache.registerCustomDefinitions(rows, owner);
  try {
    for (const row of items) ItemDefinition.registerCustom(row.id, row.baseId ?? -1);
    cache.setCustomModels([...oldModels, ...models]);
    for (const { id, png } of images) sprites.set(id, png);
    if (entries.length) loadAnimations([...previous, ...entries]);
    commit();
  } catch (error) {
    cache.registerCustomDefinitions(oldRows, owner);
    for (const [id, item] of oldItems) {
      if (item) ItemDefinition.definitions.set(id, item);
      else ItemDefinition.definitions.delete(id);
    }
    cache.setCustomModels(oldModels);
    for (const { id } of images) sprites.delete(id);
    if (entries.length) loadAnimations(previous);
    throw error;
  }
  previous.push(...entries);
  return ids;
}

function collect(api) {
  const bundles = [];
  api.emitCustomEvent("cache:collect", { bundles });
  if (!bundles.length) return;
  const providers = {};
  api.emitCustomEvent("cache:providers", providers);
  const ids = new Map(), animations = [];
  for (const bundle of bundles) {
    try {
      if (bundles.filter(other => other?.namespace === bundle?.namespace).length > 1) throw new Error("Duplicate namespace");
      for (const [name, id] of load(api, bundle, providers, animations)) ids.set(name, id);
    } catch (error) {
      console.error(`[plugin-cache] ${bundle?.namespace}: ${error.message}`);
    }
  }
  if (ids.size) api.emitCustomEvent("cache:ready", { idOf: name => lookup(ids, name) });
}

module.exports = {
  name: "PluginCache",
  description: "Registers plugin cache bundles for the world's existing login and sprite delivery.",
  dependsOn: ["CacheEditorCatalog", "ItemDefinitionLoader", "CustomAnimations", "CustomSprites"],
  register(api) {
    api.onCustomEvent("plugins:loaded", collect.bind(null, api));
  },
};
