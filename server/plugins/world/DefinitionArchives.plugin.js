"use strict";

const DATASET = "definitionArchives";

/** The whole set a client keeps: what every world has on top of the cache, then the open events' bundles. */
function rows(api, bundles) {
  return [...api.core.CacheDefinitions.getCacheAdditions(), ...bundles];
}

function install(api, request) {
  const { CacheDefinitions, ItemDefinition, NpcDefinition, ObjectDefinition, encodeContentData, World } = api.core;
  // Check the actual wire encoder before publishing a registry the client could
  // not receive. It also enforces the packet's own framing limits.
  if (encodeContentData("server", [{ key: DATASET, rows: rows(api, request.bundles) }]).length > 0xffff) {
    throw new Error("Definition archives exceed the content transport limit");
  }
  const candidate = CacheDefinitions.getDefinitionArchiveChanges(request.bundles);
  const locs = new Set(candidate.loc);
  // World objects retain collision materialized from the old definition. Their
  // owning content must deregister them while that definition is still present.
  if (locs.size && World.getObjects().some(object => locs.has(object.getId()))) {
    request.handled = false;
    request.error = "Despawn affected world objects before changing archived definitions.";
    return;
  }
  const changed = CacheDefinitions.registerDefinitionArchives(request.bundles);
  for (const id of changed.obj) ItemDefinition.invalidateCache(id);
  for (const id of changed.npc) NpcDefinition.invalidateCache(id);
  for (const id of changed.loc) ObjectDefinition.invalidateCache(id);
  request.handled = true;
  for (const player of World.getPlayers()) {
    if (player) send(api, { player });
  }
}

function send(api, { player }) {
  if (!player.getSession()) return;
  player.getPacketSender().sendContentData("server", [{
    key: DATASET,
    rows: rows(api, api.core.CacheDefinitions.getDefinitionArchiveBundles()),
  }]);
  // What a bundle carries (a varbit, say) means nothing to a client before this: its owner sends the player's values now.
  api.emitCustomEvent("definition-archives:sent", { player });
}

/**
 * GET /api/definition-archives: every installed archived definition as a cache file ({ files: [{ kind, id,
 * dataBase64 }] }). The RuneLite gateway serves them over JS5, since it drops the content data the browser
 * client reads them from.
 */
function files(api) {
  return { files: api.core.CacheDefinitions.getDefinitionArchiveFiles() };
}

module.exports = {
  name: "DefinitionArchives",
  description: "Installs bundled item, NPC and object definition changes at runtime, sends them (and the additions every world has on top of the cache) to every client on login and when they change, and serves them at /api/definition-archives for the RuneLite gateway.",
  register(api) {
    api.onCustomEvent("definition-archives:install", install.bind(null, api));
    api.onPlayerLogin(send.bind(null, api));
    api.onCustomEvent?.("client:content", send.bind(null, api));
    api.registerContentEndpoint("definition-archives", files.bind(null, api));
  },
};
