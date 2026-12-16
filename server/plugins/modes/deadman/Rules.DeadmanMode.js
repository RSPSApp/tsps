"use strict";

/**
 * Small permanent-Deadman rules, each from the Wiki's Deadman Mode page:
 * - "Attacking players first will always give you a 5-minute skull" (Skull status): the PvP skull lasts 5 minutes
 *   (`combat:pvp-skull-seconds`), restarted by attacking again, in place of the usual 30.
 * - "Looting bags may not be filled inside of safezones, but unlike other game modes, can be freely used anywhere
 *   outside of these guarded areas" (Town protection): `looting-bag:usable` is true outside the guarded zones
 *   (data/guarded-zones.json) and false inside them, whatever the Wilderness says.
 * - "Minigame Teleports" are disabled (Other disabled content and restrictions): `minigame-teleport:allowed`.
 * - The "Bolt pouch" is disabled (same list): `bolt-pouch:disabled` (store, Open and ground pickup).
 * - "Players can no longer pick up food or potions within 15 ticks" of combat (change of 1 October 2025, "in Deadman
 *   worlds"): an item with Eat or Drink stays on the floor that soon after a hit.
 * - "Naturally occurring (not player-grown) yew trees, magic trees and flax within safezones" are disabled (same
 *   list): refused inside the guarded zones. A grown tree is a farming patch, whose own loc has another name.
 * The refusal lines for the bag, the pouch and the teleports are ours (the Wiki gives none).
 */
const Common = require("./Common.DeadmanMode");
const Zones = require("./Zones.DeadmanMode");

const PICKUP_BLOCK_TICKS = 15;
const WILD_RESOURCES = new Set(["Yew tree", "Magic tree", "Flax"]);

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  api.onCustomEvent("combat:pvp-skull-seconds", (request) => {
    const { skullSeconds } = Common.iteration(); // data/iterations.json
    if (skullSeconds && Common.participant(request.player)) request.seconds = skullSeconds;
  });
  api.onCustomEvent("looting-bag:usable", (request) => {
    if (!Common.participant(request.player)) return;
    request.usable = !Zones.inGuarded(request.player.getLocation());
    if (!request.usable) request.message = "You can't put items in the looting bag inside a guarded area.";
  });
  api.onCustomEvent("bolt-pouch:disabled", (request) => {
    if (Common.participant(request.player)) request.disabled = true;
  });
  api.onGroundItemPickup((event) => {
    const { player } = event;
    if (event.handled || !Common.participant(player) || player.getCombat().ticksSinceAttacked() >= PICKUP_BLOCK_TICKS) return;
    const ops = api.core.CacheDefinitions.getItem(event.groundItemId).inventoryActions ?? [];
    if (!ops.includes("Eat") && !ops.includes("Drink")) return;
    player.sendMessage("You can't pick that up so soon after combat.");
    event.handled = true;
  });
  api.onBeforeObjectInteraction((event) => {
    const { player } = event;
    if (event.handled || !Common.participant(player) || !Zones.inGuarded(player.getLocation())) return;
    if (!WILD_RESOURCES.has(api.core.ObjectDefinition.forId(event.objectId)?.getName?.())) return;
    player.sendMessage("That isn't available on this world.");
    event.handled = true;
  });
  api.onCustomEvent("minigame-teleport:allowed", (request) => {
    if (Common.participant(request.player)) request.allowed = false;
  });
};
