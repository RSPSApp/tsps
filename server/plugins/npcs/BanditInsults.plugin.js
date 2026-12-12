/**
 * The Desert Bandit Camp's bandits take offence at a Saradomin or Zamorak item
 * (https://oldschool.runescape.wiki/w/Bandit_(Bandit_Camp), "Overhead dialogue"): the first blow
 * between one and such a player has the bandit shout, once, including when the bandit starts the
 * fight on approach. Both worn: Saradomin's line (ours).
 * "bandit:offended" { player }.
 */
const { isGodItem, factionByKey } = require("../bosses/godwars/Common.GodWars");

const SHOUTS = { saradomin: "Time to die, Saradominist filth!", zamorak: "Prepare to suffer, Zamorakian scum!" };
/** The camp's bounds: other "Bandit"s (Wilderness, Pollnivneach) don't care. */
const CAMP = { minX: 3150, maxX: 3200, minY: 2955, maxY: 3000 };

let api;
let core;
// Once per bandit and player until the bandit is gone.
const shouted = new WeakMap();

function offendedBy(player) {
  const worn = player.getEquipment().getItems().filter((item) => item && item.getId() > 0);
  return ["saradomin", "zamorak"].find((god) => worn.some((item) =>
    isGodItem(factionByKey(god), item.getId(), core.ItemDefinition.forId(item.getId())?.getName?.() ?? "")));
}

function shoutAt(npc, player) {
  if (!player?.isPlayer?.() || !npc?.isNpc?.() || npc.getDefinition?.()?.getName?.() !== "Bandit") return;
  const at = npc.getLocation();
  if (at.getX() < CAMP.minX || at.getX() > CAMP.maxX || at.getY() < CAMP.minY || at.getY() > CAMP.maxY) return;
  const god = offendedBy(player);
  if (!god || shouted.get(npc) === player) return;
  shouted.set(npc, player);
  npc.forceChat(SHOUTS[god]);
  api.emitCustomEvent("bandit:offended", { player });
}

function onHit({ attacker, target }) {
  const [player, npc] = attacker?.isPlayer?.() ? [attacker, target] : [target, attacker];
  shoutAt(npc, player);
}

function onEngaged({ npc, player }) {
  shoutAt(npc, player);
}

module.exports = {
  name: "BanditInsults",
  description: "Desert bandits shout at players wearing Saradomin or Zamorak items.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.onCombatHitResolved(onHit);
    api.onCustomEvent("npc:engaged", onEngaged);
  },
};
