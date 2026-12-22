/**
 * The Desert Bandit Camp's bandits take offence at a Saradomin or Zamorak item
 * (https://oldschool.runescape.wiki/w/Bandit_(Bandit_Camp)): "if a player wears a Saradomin/Zamorakian
 * item and approaches a bandit, they will shout ... and become aggressive toward the player", and "will
 * never stop attacking". So inside the camp the bandits are aggressive to such a player (the camp's
 * `npcAggressionOverride` and `npcAggressionTolerance` rules: no combat-level gate and no tolerance timer; the
 * aggression range from the spawn and the sight check still apply) and shout
 * once as they engage; a blow between one and such a player shouts too, when the bandit did not get
 * there first. Both worn: Saradomin's line (ours). No normal-world recording of the god-item lines
 * exists (the Leagues V ones, 227/00559, show them as the bandits come into view).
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

function campBandit(npc) {
  if (!npc?.isNpc?.() || npc.getDefinition?.()?.getName?.() !== "Bandit") return false;
  const at = npc.getLocation();
  return at.getX() >= CAMP.minX && at.getX() <= CAMP.maxX && at.getY() >= CAMP.minY && at.getY() <= CAMP.maxY;
}

function shoutAt(npc, player) {
  if (!player?.isPlayer?.() || !campBandit(npc)) return;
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

/** The camp's area: its bandits hunt a player wearing a Saradomin or Zamorak item, whatever their combat level. */
function createCampArea() {
  const boundary = new core.Boundary(CAMP.minX, CAMP.maxX, CAMP.minY, CAMP.maxY, 0);
  class BanditCampArea extends core.Area {
    // Not `npcAggression` (true): that would also drop the aggression range from the bandit's spawn and the sight check.
    npcAggressionOverride(player, npc) {
      return campBandit(npc) && offendedBy(player) ? { aggressive: true, ignoreCombatLevel: true } : null;
    }
    npcAggressionTolerance(player, npc) {
      return campBandit(npc) && offendedBy(player) ? true : null;
    }
  }
  return new BanditCampArea([boundary]);
}

module.exports = {
  name: "BanditInsults",
  description: "Desert bandits attack and shout at players wearing Saradomin or Zamorak items.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.registerArea(createCampArea());
    api.onCombatHitResolved(onHit);
    api.onCustomEvent("npc:engaged", onEngaged);
  },
};
