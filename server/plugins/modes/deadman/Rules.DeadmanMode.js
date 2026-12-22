"use strict";

/**
 * Small permanent-Deadman rules, each from the Wiki's Deadman Mode page:
 * - "Looting bags may not be filled inside of safezones, but unlike other game modes, can be freely used anywhere
 *   outside of these guarded areas" (Town protection): `looting-bag:usable` is true outside the safezones
 *   (Safezones.DeadmanMode.js) and false inside them, whatever the Wilderness says.
 * - "Minigame Teleports" are disabled (Other disabled content and restrictions): `minigame-teleport:allowed`.
 * - "Players can no longer pick up food or potions within 15 ticks" of combat (change of 1 October 2025, "in Deadman
 *   worlds"): an item with Eat or Drink stays on the floor that soon after the player hit, or was hit by, another player.
 * - "Naturally occurring (not player-grown) yew trees, magic trees and flax within safezones" are disabled (same
 *   list): refused inside the safezones. A grown tree stands on a farming patch, which is looked up and left out.
 * - "Healing by monks and the Emir's Arena nurses" is disabled (same list): `npc-healing:allowed` (the Elidinis
 *   statuette's Hitpoints boost asks it too; Abbot Langley still heals, Wiki: Abbot Langley).
 * - "Players who have recently been in combat cannot trade" (same list), "within 20 ticks of combat" (the page's
 *   change of 1 October 2025): neither side of a trade may have hit or been hit that recently, outside multi-combat. The line shown is the usual refusal.
 * The bag's refusal is the recorded line (rsprox 241/911423 ticks 17097, 17104); the teleports' is ours.
 */
const Safezones = require("./Safezones.DeadmanMode");

const PROFILE = "deadman";
const CONFIG = "DeadmanMode:enabled";
const Common = {
  enabled: (api) => api.getPluginConfig(CONFIG, false) === true,
  participant: (player) => player?.getProfile?.() === PROFILE,
};

const PICKUP_BLOCK_TICKS = 15;
const WILD_RESOURCES = new Set(["Yew tree", "Magic tree", "Flax"]);
const TRADE_BLOCK_TICKS = 20;

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  api.onCustomEvent("looting-bag:usable", (request) => {
    if (!Common.participant(request.player)) return;
    request.usable = !Safezones.zoneAt(request.player.getLocation());
    if (!request.usable) request.message = "You can't put items in the looting bag in a guarded area.";
  });
  // Player combat only (recordings 241/911423 pick food up straight after a monster's hit), hitting or being hit,
  // and not in multi-combat ("Multi-combat zones are unaffected", update of 1 October 2025).
  const noPickup = (player, itemId) => {
    if (!Common.participant(player) || api.core.AreaManager.inMulti(player)) return false;
    const combat = player.getCombat();
    if (Math.min(combat.ticksSinceAttackedByPlayer(), combat.ticksSinceSwingAtPlayer()) >= PICKUP_BLOCK_TICKS) return false;
    const ops = api.core.CacheDefinitions.getItem(itemId).inventoryActions ?? [];
    if (!ops.includes("Eat") && !ops.includes("Drink")) return false;
    player.sendMessage("You can't pick that up so soon after combat.");
    return true;
  };
  api.onGroundItemPickup((event) => {
    if (!event.handled && noPickup(event.player, event.groundItemId)) event.handled = true;
  });
  api.onCustomEvent("magic:can-telekinetic-grab", (request) => {
    if (request.allow !== false && noPickup(request.player, request.groundItem.getItem().getId())) request.allow = false;
  });
  api.onBeforeObjectInteraction((event) => {
    const { player } = event;
    if (event.handled || !Common.participant(player) || !Safezones.zoneAt(player.getLocation())) return;
    // The loc this player sees names it (most are multi-locs); a player-grown tree stands on a farming patch.
    const definition = event.definition ?? api.core.ObjectDefinition.forPlayer(event.objectId, player);
    if (!WILD_RESOURCES.has(definition?.getName?.()) ) return;
    // Required here: the Farming units need the core api their plugin hands them on load.
    if (require("../../skills/farming/Patches.Farming").findPatch(event.objectId, event.location)) return;
    player.sendMessage("That isn't available on this world.");
    event.handled = true;
  });
  api.onCustomEvent("npc-healing:allowed", (request) => {
    if (Common.participant(request.player)) request.allowed = false;
  });
  api.onCanTrade((event) => {
    // In combat is hitting or being hit; "Multi-combat zones are unaffected" (update of 1 October 2025).
    const recent = (player) => Common.participant(player) && !api.core.AreaManager.inMulti(player) &&
      Math.min(player.getCombat().ticksSinceAttacked(), player.getCombat().ticksSinceSwing()) < TRADE_BLOCK_TICKS;
    if (recent(event.player) || recent(event.target)) event.allow = false;
  });
  api.onCustomEvent("minigame-teleport:allowed", (request) => {
    if (Common.participant(request.player)) request.allowed = false;
  });
};
