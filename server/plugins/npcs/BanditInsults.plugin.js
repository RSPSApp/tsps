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
 * "If a player ... attacks other bandits, the bandits will exclaim "You picked the wrong place to start
 * trouble!" and become aggressive": a blow at one sets the standing ones within hunting range on the player, by the
 * same rules (5 tiles, npc-combat-defs.json). The one attacked only fights back, and those sitting at the
 * tables stay seated. Recorded (227/01757, Leagues V): the first blow lands on tick 20256, and six shout and
 * turn on the player on 20258. TROUBLE_TICKS is ours.
 * "bandit:offended" { player }.
 */
const { isGodItem, factionByKey } = require("../bosses/godwars/Common.GodWars");

const SHOUTS = { saradomin: "Time to die, Saradominist filth!", zamorak: "Prepare to suffer, Zamorakian scum!" };
const TROUBLE_SHOUT = "You picked the wrong place to start trouble!";
/** How long after the player's last blow at a bandit the others still join in. */
const TROUBLE_TICKS = 16;
/** From the first blow landing to the others joining in (227/01757 ticks 20256, 20258). */
const JOIN_TICKS = 2;
const STANDING = ["fourdiamonds_sword_bandit_1", "fourdiamonds_sword_bandit_free"];
/** The camp's bounds: other "Bandit"s (Wilderness, Pollnivneach) don't care. */
const CAMP = { minX: 3150, maxX: 3200, minY: 2955, maxY: 3000 };

let api;
let core;
// Once per bandit and player until the bandit is gone.
const shouted = new WeakMap();
/** Player -> the ticks { from, until } in which the camp's bandits join the fight they started. */
const trouble = new WeakMap();
let standing;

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

function joinsFight(npc, player) {
  const fight = trouble.get(player);
  const now = core.World.getProcessCycle();
  return fight != null && now >= fight.from && now < fight.until && standing.has(npc.getId());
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
  if (player === attacker && campBandit(npc)) {
    const now = core.World.getProcessCycle();
    const fight = trouble.get(player);
    trouble.set(player, { from: now < fight?.until ? fight.from : now + JOIN_TICKS, until: now + TROUBLE_TICKS });
  }
  shoutAt(npc, player);
}

function onEngaged({ npc, player }) {
  if (campBandit(npc) && !offendedBy(player) && joinsFight(npc, player)) npc.forceChat(TROUBLE_SHOUT);
  shoutAt(npc, player);
}

const hunts = (npc, player) => campBandit(npc) && (offendedBy(player) || joinsFight(npc, player));

/** The camp's area: its bandits hunt a player wearing a Saradomin or Zamorak item, or attacking one of them, whatever their combat level. */
function createCampArea() {
  const boundary = new core.Boundary(CAMP.minX, CAMP.maxX, CAMP.minY, CAMP.maxY, 0);
  class BanditCampArea extends core.Area {
    // Not `npcAggression` (true): that would also drop the aggression range from the bandit's spawn and the sight check.
    npcAggressionOverride(player, npc) {
      return hunts(npc, player) ? { aggressive: true, ignoreCombatLevel: true } : null;
    }
    npcAggressionTolerance(player, npc) {
      return hunts(npc, player) ? true : null;
    }
  }
  return new BanditCampArea([boundary]);
}

module.exports = {
  name: "BanditInsults",
  description: "Desert bandits attack and shout at players wearing Saradomin or Zamorak items, or attacking one of them.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    standing = new Set(STANDING.map((name) => core.CacheDefinitions.getNpcId(name)));
    api.registerArea(createCampArea());
    api.onCombatHitResolved(onHit);
    api.onCustomEvent("npc:engaged", onEngaged);
  },
};
