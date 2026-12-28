"use strict";

const Progress = require("./Progress.AllTrickNoTreats");
const Scene = require("./Scene.AllTrickNoTreats");

/** Sends the player's hw26 varbits, which only the event's own scenery and NPCs read. */
function refresh(api, { player }) {
  if (!player?.isRegistered() || !Scene.active()) return;
  const sender = player.getPacketSender();
  for (const [symbol, value] of Object.entries(Progress.varbits(Progress.read(player)))) {
    sender.sendVarbit(api.core.CacheDefinitions.getVarbitId(symbol), value);
  }
}
function all(api) { for (const player of api.core.World.getPlayers()) refresh(api, { player }); }

module.exports = { refresh, all };
