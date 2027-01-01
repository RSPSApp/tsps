/**
 * Phoenix necklace (https://oldschool.runescape.wiki/w/Phoenix_necklace).
 *
 * When a hit leaves the wearer alive at 20% of their maximum Hitpoints or less, a hit for 0 on one
 * already that low included (Wiki: Passive effect), the necklace heals 30% of their base Hitpoints
 * level (rounded down: 29 at level 99) and is destroyed - its one use. It also clears the attacks
 * still on their way in (delayed spells and arrows, the rest of a multi-hit special), and it fires
 * before a ring of life or Redemption could (the Wiki says the necklace activates first, and the
 * Redemption prayer is then not used).
 *
 * Inside the Wintertodt's prison warmth stands in for Hitpoints, and the necklace answers it the same way
 * (Wiki, Warmth: it "will also activate at 20% or less and restore the warmth meter"): the Wintertodt asks
 * through "phoenix-necklace:activate", puts back the share it is given and drops the blows still to land.
 *
 * It does nothing where food cannot be eaten (a duel with No Food, the Tombs of Amascut's On a
 * Diet invocation, answered by `onCanEat`) or in the Bounty Hunter arena (it answers
 * "phoenix-necklace:eligible"). The Wiki does not quote the activation message, so ours is
 * our own wording.
 */
const PHOENIX_NECKLACE = "Phoenix necklace";
const ACTIVATION_PERCENT = 20;
const HEAL_PERCENT = 30;
const ACTIVATED_MESSAGE = "Your phoenix necklace heals you, but is destroyed in the process.";
const ELIGIBLE_EVENT = "phoenix-necklace:eligible";
const WILL_TRIGGER_EVENT = "phoenix-necklace:will-trigger";
const ACTIVATE_EVENT = "phoenix-necklace:activate";

let pluginApi = null;
let Equipment = null;
let Skill = null;

function wornNecklace(player) {
  const necklace = player.getEquipment().get(Equipment.AMULET_SLOT);
  return necklace?.getDefinition?.()?.getName?.() === PHOENIX_NECKLACE ? necklace : null;
}

/** Whether `hitpoints` is low enough to trigger the necklace (20% of the maximum or below). */
function isLowEnough(hitpoints, maxHitpoints) {
  return hitpoints > 0 && hitpoints * 100 <= maxHitpoints * ACTIVATION_PERCENT;
}

/**
 * Not blocked by the area or the rules (Bounty Hunter, No Food duels, On a Diet, Last Stand). A
 * side-effect-free question: asking never eats, tallies food or sends a refusal message.
 */
function isUsable(player) {
  const eligibility = { player, blocked: false };
  pluginApi.emitCustomEvent(ELIGIBLE_EVENT, eligibility);
  return !eligibility.blocked;
}

/** Uses the worn necklace up, if it may work here. Asking `emitCanEat` is the one real "eat": the Tombs of Amascut count it as food, once per activation. */
function spend(player, necklace) {
  if (!isUsable(player) || pluginApi.emitCanEat(player, necklace.getId()) === false) {
    return false;
  }
  player.getEquipment().deleteNumber(necklace.getId(), 1);
  player.getEquipment().refreshItems();
  return true;
}

/** "combat:hit-landed" { target, hit }: every hit that reached someone, once its damage is off their Hitpoints. */
function onHitLanded({ target, hit }) {
  if (!target?.isPlayer?.()) {
    return;
  }
  // The 0 an escape crystal has answered, by taking them out, or of a hit called off as its fight ended (ours).
  if (hit.getDamage() === 0 && hit.isEscaped()) {
    return;
  }
  const player = target.getAsPlayer();
  const necklace = wornNecklace(player);
  const skills = player.getSkillManager();
  const max = skills.getMaxLevel(Skill.HITPOINTS);
  const hitpoints = skills.getCurrentLevel(Skill.HITPOINTS);
  if (!necklace || !isLowEnough(hitpoints, max) || !spend(player, necklace)) {
    return;
  }
  player.getCombat().getHitQueue().clearIncoming();
  player.heal(Math.floor((max * HEAL_PERCENT) / 100));
  player.sendMessage(ACTIVATED_MESSAGE);
}

/** "phoenix-necklace:activate" { player, remaining, max, restored }: a meter that stands in for Hitpoints got this low. */
function onMeterLow(request) {
  const { player, remaining, max } = request;
  const necklace = wornNecklace(player);
  if (player.getHitpoints() <= 0) {
    return; // dying of something else: the necklace saves nobody
  }
  if (!necklace || !isLowEnough(remaining, max) || !spend(player, necklace)) {
    return;
  }
  request.restored = Math.floor((max * HEAL_PERCENT) / 100);
  player.sendMessage(ACTIVATED_MESSAGE);
}

/** The ring of life asks first: a necklace that is about to heal the wearer leaves the ring alone. */
function onWillTrigger(request) {
  const player = request.player;
  const necklace = wornNecklace(player);
  if (!necklace) {
    return;
  }
  const max = player.getSkillManager().getMaxLevel(Skill.HITPOINTS);
  if (isLowEnough(request.remaining, max) && isUsable(player)) {
    request.active = true;
  }
}

module.exports = {
  name: "PhoenixNecklace",
  description: "Makes a worn Phoenix necklace heal 30% of Hitpoints and break when a hit leaves the wearer at 20% or less, except where food is banned.",
  members: true,
  _test: { onHitLanded, onWillTrigger, onMeterLow, isLowEnough },
  register(api) {
    pluginApi = api;
    Equipment = api.core.Equipment;
    Skill = api.core.Skill;
    api.onCustomEvent("combat:hit-landed", onHitLanded);
    api.onCustomEvent(WILL_TRIGGER_EVENT, onWillTrigger);
    api.onCustomEvent(ACTIVATE_EVENT, onMeterLow);
  },
};
