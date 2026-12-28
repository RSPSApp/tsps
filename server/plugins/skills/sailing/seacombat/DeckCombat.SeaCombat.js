// Fighting from a boat's deck with ordinary weapons (Wiki: Boat combat): a player aboard can
// attack sea creatures with ranged and magic, measured from where the boat is on the sea (core's
// CombatPosition), but not with melee, and nothing ashore. So can an enemy ship's crew be, and those
// of it with a bow shoot back (EnemyCrew.SeaCombat.js). Core leaves any fight across a deck to
// content, so this says yes to those and nothing else. Only from the player's own boat: a creature
// fights back by attacking that boat (Creatures.SeaCombat.js), which another ship's deck isn't.
// A global hook, as the rule spans two areas (a deck and the sea); its first checks are the cheap
// ones, so attacks elsewhere pass through at once.
// Whoever is at the helm, a trawling net or a salvaging hook attacks no NPC at all, and stays at it (rsprox, 13 clicks
// at the helm on sea creatures and on NPCs ashore, such as 948 ticks 1800 and 18074; a net and a hook are inferred from
// the line). A cannon is for attacking and is none of these. The click is answered before Combat gets it, since
// Combat resets the sequence and the facing of an attack it refuses; canAttack has the spells and what is no click.
const common = require("./Common.SeaCombat");
const { fightOf } = require("./Creatures.SeaCombat");
const EnemyCrew = require("./EnemyCrew.SeaCombat");
const { isSalvaging } = require("../Salvaging.Sailing");
const { BUSY_AT_FACILITY, later } = require("../SailingContent.Sailing");
const { isWorking } = require("../trawling/Operate.Trawling");

const CANT_REACH = "I can't reach that!";
/**
 * How near an NPC has to be for the facility's line. Inferred: 11 of the 13 clicks are from ten tiles or less (948 tick
 * 1800 and 966 tick 12247 from 14), and all 19 answered "I can't reach that!" at the helm from 12 or more.
 */
const FACILITY_LINE_RANGE = 10;

function atHelm(player) {
  const boat = common.core().BoatManager.getBoatAboard(player);
  return !!boat && boat.helmPlayerId === player.getIndex();
}

function atFacility(player) {
  return isWorking(player) || isSalvaging(player) || atHelm(player);
}

/** What a player at the helm, a net or a hook is told for attacking an NPC, or undefined for anyone else. */
function facilityRefusal(player, npc) {
  if (!atFacility(player)) return undefined;
  return common.core().CombatPosition.edgeDistance(player, npc) > FACILITY_LINE_RANGE ? CANT_REACH : BUSY_AT_FACILITY;
}

/** They face their work again a tick after a refusal (948 tick 1801), which would leave them turned to the NPC. */
function turnBack(player) {
  const faced = player.getPositionToFace();
  later(player, 1, () => { if (faced) player.setPositionToFace(faced); });
}

/** The Attack click: they look at the NPC for a tick, as recorded, and no more comes of it. */
function attackOption(event) {
  const { player, npc } = event;
  const line = facilityRefusal(player, npc);
  if (!line) return;
  event.handled = true;
  turnBack(player);
  // As any click on an NPC, it takes the place of a walk or another click still under way.
  player.getMovementQueue().walkToReset();
  player.getMovementQueue().reset();
  player.sendMessage(line);
  player.faceMobileBriefly(npc);
}

/** A spell or an auto-retaliation, which turns the player before canAttack hears of it. */
function interactionCleared({ player, reason }) {
  if (reason === "attack" && atFacility(player)) turnBack(player);
}

/**
 * A sea creature attacks someone ashore only in retaliation (Wiki, Bull shark: "they will not attack except in
 * retaliation"). Inferred for the aggressive kinds: rsprox 1203, 3998 and 1211 have a player ashore 12 and 13 tiles from
 * krakens for some 260 ticks, unattacked, where they fire at a boat from 13; none comes nearer. One fighting a boat
 * (Creatures.SeaCombat.js) stays at that.
 */
function fightsBack(creature, player) {
  if (fightOf(creature)) return false;
  const combat = creature.getCombat();
  return combat.getAttacker() === player || combat.getTarget() === player;
}

function canAttack(event) {
  const { attacker, target, method } = event;
  if (attacker?.isNpc?.() && target?.isPlayer?.() && common.creatureOf(attacker)) {
    if (!fightsBack(attacker, target)) event.allow = false;
    return;
  }
  if (target?.isPlayer?.()) {
    const ship = EnemyCrew.shipOf(attacker);
    const { CombatPosition, Sailing } = common.core();
    if (!ship || !CombatPosition.acrossDeck(attacker, target)) return;
    event.allow = EnemyCrew.shoots(attacker, ship) && !!Sailing.instanceAboard(target);
    return;
  }
  if (!attacker?.isPlayer?.() || !target?.isNpc?.()) return;
  const line = facilityRefusal(attacker, target);
  if (line) {
    event.allow = false;
    // An auto-retaliation is dropped without a word.
    if (!attacker.getCombat().isAutoRetaliating()) event.message = line;
    return;
  }
  if (!common.creatureOf(target) && !EnemyCrew.shipOf(target)) return;
  const { CombatPosition, CombatType, Sailing } = common.core();
  if (!CombatPosition.acrossDeck(attacker, target) || !Sailing.instanceAboard(attacker)) return;
  if (method?.type?.() === CombatType.MELEE) {
    event.allow = false;
    event.message = CANT_REACH;
    return;
  }
  event.allow = true;
}

function attach(api) {
  common.init(api);
  api.onNpcAttackOption(attackOption);
  api.onCanAttack(canAttack);
  api.onCustomEvent("player:interaction-cleared", interactionCleared);
}

module.exports = attach;
module.exports.canAttack = canAttack;
module.exports.atFacility = atFacility;
