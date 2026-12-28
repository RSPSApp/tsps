"use strict";

// Examine texts for the NPCs and objects an event brings in its own archive. Their ids are given out when the event
// opens, so the examine tables can't name them: the event's scene data has the Wiki's text by the start of the cache name.
const KINDS = Object.freeze({
  npc: { event: "world:npc-examine", id: "npcId", chat: "NPC_EXAMINE" },
  loc: { event: "world:object-examine", id: "objectId", chat: "LOC_EXAMINE" },
});

function symbolOf(api, bundle, kind, id) {
  const installed = api.core.CacheDefinitions.getDefinitionArchiveBundles().find(row => row.id === bundle);
  return installed?.definitions.find(row => row.kind === kind && row.id === id)?.symbol;
}
/** `texts` is { npc: { "<start of the cache name>": "<text>" }, loc: { ... } }. */
function registerArchiveExamines(api, bundle, texts) {
  for (const [kind, { event, id, chat }] of Object.entries(KINDS)) {
    if (!texts[kind]) continue;
    api.onCustomEvent(event, request => {
      if (request.handled) return;
      const symbol = symbolOf(api, bundle, kind, request[id]);
      const start = symbol && Object.keys(texts[kind]).find(name => symbol.startsWith(name));
      if (!start) return;
      request.handled = true;
      request.player.getPacketSender().sendTypedMessage(api.core.ChatType[chat], texts[kind][start]);
    });
  }
}

module.exports = { registerArchiveExamines };
