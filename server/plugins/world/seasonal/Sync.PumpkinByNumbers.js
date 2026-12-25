"use strict";

const Progress = require("./Progress.PumpkinByNumbers");
const Scene = require("./Scene.PumpkinByNumbers");
/** player -> { main, pumpkins }: the hw24_main they are still shown while that many pumpkins they harvested are in the air. */
const held = new WeakMap();

/** Sends the player's hw24 varbits, which only the event's own scenery and crows read. */
function refresh(api, { player }) {
  if (!player?.isRegistered() || !Scene.active()) return;
  const sender = player.getPacketSender(), values = Progress.varbits(Progress.read(player));
  if (held.has(player)) values.hw24_main = held.get(player).main;
  for (const [symbol, value] of Object.entries(values)) sender.sendVarbit(api.core.CacheDefinitions.getVarbitId(symbol), value);
}
function all(api) { for (const player of api.core.World.getPlayers()) refresh(api, { player }); }
/** Keeps showing the hw24_main of now until this pumpkin and any before it have landed. */
function hold(player) {
  const row = held.get(player) ?? { main: Progress.main(Progress.read(player)), pumpkins: 0 };
  row.pumpkins++;
  held.set(player, row);
}
function release(api, player) {
  const row = held.get(player);
  if (!row || --row.pumpkins > 0) return;
  held.delete(player);
  refresh(api, { player });
}
function clear({ player }) { held.delete(player); }

module.exports = { refresh, all, hold, release, clear };
