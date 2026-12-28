"use strict";

const Progress = require("./Progress.ChangeOfClaus");
const Scene = require("./Scene.ChangeOfClaus");

/**
 * Sends the player's xmas26 varbits. They are part of the event's own archive, so there is nothing to send while the
 * event is not running: no loc or NPC of the live map reads them.
 */
function refresh(api, { player }) {
  if (!player?.isRegistered() || !Scene.active()) return;
  const sender = player.getPacketSender();
  for (const [symbol, value] of Object.entries(Progress.varbits(Progress.read(player)))) {
    sender.sendVarbit(api.core.CacheDefinitions.getVarbitId(symbol), value);
  }
}
function all(api) { for (const player of api.core.World.getPlayers()) refresh(api, { player }); }

module.exports = { refresh, all };
