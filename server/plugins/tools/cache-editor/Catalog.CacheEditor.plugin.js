// Read-only cache resources for the editor page, on the same origin the client already connects to.
// `api.registerContentEndpoint` is public and read-only by design, and everything served here is
// cache-derived data the browser could read out of its own cache — so nothing player-specific and
// nothing writable belongs in this file.
const path = require("node:path");
const inspect = require("./Inspect.CacheEditor");
const Document = require("./Document.CacheEditor.cjs");
const Assets = require("./Assets.CacheEditor.cjs");

function need(query, name) {
  const value = query.get(name);
  if (value === null || value === "") throw new Error(`Missing ?${name}`);
  return value;
}

function number(query, name) {
  const value = Number(need(query, name));
  if (!Number.isInteger(value) || value < 0) throw new Error(`?${name} must be a non-negative integer`);
  return value;
}

function limitOf(query) {
  const limit = Number(query.get("limit") ?? 20);
  return Number.isInteger(limit) && limit > 0 && limit <= 100 ? limit : 20;
}

function editorTools(api) {
  const event = { tools: [] };
  api.emitCustomEvent?.("cache-editor:tools", event);
  return { tools: event.tools };
}

function register(api) {
  const { core } = api;
  api.registerContentEndpoint("cache-editor-tools", editorTools.bind(null, api));
  // Apply the overlay document once at startup, so an authored row is live on the next boot without
  // an encoder or a cache repack. Load failures are reported, never silently ignored.
  const root = path.resolve(__dirname, "../../..");
  let applied = 0;
  try {
    // NPC/object spawn loaders run before startup hooks, so definitions must exist at registration.
    applied = Document.apply(core, root);
  } catch (error) {
      console.error("[cache-editor] overlay document not applied:", error.message);
  }
  api.onServerStartup(() => {
    try {
      const models = Assets.customModels(root);
      for (const model of models) {
        if (core.encodeContentData("server", [{ key: "customModels", rows: [model] }]).length > 65535) throw new Error(`Model ${model.id} exceeds the transport budget`);
      }
      if (models.length) {
        const oldModels = core.CacheDefinitions.getCustomModels();
        if (models.some(model => oldModels.some(old => old.id === model.id && old.data !== model.data))) throw new Error("Custom model IDs collide with custom items");
        core.CacheDefinitions.setCustomModels([...oldModels, ...models]);
      }
      inspect.setAssetNames(Assets.assetNames(root));
      if (applied || models.length) console.log(`[cache-editor] applied ${applied} overlay definition(s), ${models.length} model asset(s)`);
    } catch (error) {
      console.error("[cache-editor] overlay document not applied:", error.message);
    }
  });

  // Every login replaces the client overlay, including an empty world.
  const sendDefinitions = ({ player }) => {
    if (!player.getSession()) return;
    const sender = player.getPacketSender();
    for (const dataset of core.CacheDefinitions.getCustomDefinitionDatasets()) {
      sender.sendContentData("server", [dataset]);
    }
  };
  api.onPlayerLogin(sendDefinitions);
  api.onCustomEvent?.("client:content", sendDefinitions);
  api.registerContentEndpoint("cache-kinds", () => ({ kinds: inspect.kinds(core) }));
  // Every custom model (custom items' and the model assets), as players get them at login: the editor
  // page never logs in, and its previews draw them (a graphic's model is a model asset).
  api.registerContentEndpoint("cache-custom-models", () => ({ rows: core.CacheDefinitions.getCustomModels() }));
  api.registerContentEndpoint("cache-inspect", (query) => inspect.describe(core, {
    kind: need(query, "kind"),
    id: number(query, "id"),
    skipUnset: query.get("unset") !== "1",
  }));
  api.registerContentEndpoint("cache-search", (query) => ({
    hits: inspect.search(core, {
      kind: query.get("kind") || null,
      text: need(query, "text"),
      limit: limitOf(query),
    }),
  }));
  // The field table a form is generated from: every reference field, with the kind it points at, so
  // a picker can search that kind by gameval name instead of asking for an id.
  api.registerContentEndpoint("cache-fields", (query) => ({
    kind: need(query, "kind"),
    fields: inspect.fields(need(query, "kind"), { referencesOnly: query.get("all") !== "1" }),
  }));
  /**
   * The asset lookup: the cache's own groups in one index, plus everything uploaded here. The cache
   * has no names for models or sprites, so an uploaded asset's name is the only human label there is.
   */
  api.registerContentEndpoint("cache-assets", (query) => {
    const kind = need(query, "kind");
    const entry = Assets.kindOf(kind);
    const needle = String(query.get("q") ?? "").trim().toLowerCase();
    const offset = Math.max(0, Number(query.get("offset") ?? 0) | 0);
    const limit = Math.min(500, Math.max(1, Number(query.get("limit") ?? 100) | 0));
    const mine = Assets.assetsOf(root).filter((asset) => asset.kind === kind);
    // Animations and graphics have no index of their own to page through: only the uploads are listed.
    if (entry.folder) return { kind, index: null, total: mine.length, offset: 0, limit: mine.length, cache: [], mine };
    const store = core.CachePipeline?.getStore?.();
    const cacheIds = [];
    if (store) {
      // `core` exposes both, so no relative path into dist.
      const { CacheIndexDat2 } = core;
      const { IndexType } = require("../../../dist/game/cache/codec/rs/cache/IndexType");
      const indexType = kind === "model" ? IndexType.DAT2.models : kind === "sprite" ? IndexType.DAT2.sprites : IndexType.DAT2.textures;
      const index = CacheIndexDat2.fromStore(indexType, store);
      const ids = index.getArchiveIds();
      for (let position = offset; position < ids.length && cacheIds.length < limit; position += 1) cacheIds.push(ids[position]);
      return {
        kind,
        index: entry.index,
        total: ids.length,
        offset,
        limit,
        cache: cacheIds,
        mine,
      };
    }
    return { kind, index: entry.index, total: mine.length, offset, limit, cache: [], mine };
  });
  api.registerContentEndpoint("cache-used-by", (query) => inspect.usedBy(core, {
    kind: need(query, "kind"),
    id: number(query, "id"),
    limit: limitOf(query),
  }));
}

module.exports = { name: "CacheEditorCatalog", description: "Serves read-only cache data to the cache editor page and applies its saved overlay rows at startup so authored changes are live on the next boot.", register };
