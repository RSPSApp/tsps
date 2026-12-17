"use strict";

/**
 * The Combat Ring in the Shayzien Encampment (docs/shayzien-combat-ring.md): five soldiers, one per
 * tier of Shayzien armour, duel a player one at a time and drop a piece of their tier when beaten.
 *
 * Recorded (rsprox 101580, 26 won duels over all five tiers): at "To the arena!" varbit 4904 takes the
 * tier, which hides that soldier from the challenger, and his fighting form appears the same tick on a
 * tile in the middle of the ring under a hint arrow, waiting to be attacked. Beaten, he says "You win!"
 * as he falls; two ticks on one piece lies where he stood, only for the winner, and the varbit clears.
 * Five wins gave the five pieces of a tier in no fixed order.
 *
 * Wiki (Combat Ring (Shayzien), Shayzien Encampment, the soldiers' transcripts): 20 Defence, a full set
 * of the tier below (bank and house count), melee only, and running away ends the duel.
 */

const DEFENCE_LEVEL = 20;
const TIERS = [1, 2, 3, 4, 5];
const ARENA_LINE = "To the arena!";
const WIN_SHOUT = "You win!";
/** Not captured or on the Wiki: what a Magic or Ranged attack is told. */
const MELEE_ONLY_MESSAGE = "You can only use melee in the combat ring.";
/** The tiles the 26 recorded soldiers appeared on span exactly this square. */
const SPAWN = { minX: 1541, maxX: 1545, minY: 3621, maxY: 3625, z: 0 };
/** The palisade around the ring (the cache map); past it the player has run away. */
const RING = { minX: 1538, maxX: 1549, minY: 3618, maxY: 3628, z: 0 };
/** Ours: a duel accepted from just outside the palisade lasts this far from it until the player steps in. */
const OUTSIDE_RANGE = 8;
/** The transcripts still file their variants under the favour each tier needed before January 2024. */
const OLD_FAVOUR = { 1: 60, 2: 70, 3: 80, 4: 90, 5: 100 };

let api = null;
let core = null;
/** Any of a soldier's ids (spawned, Talk-to form) -> tier. */
const talkers = new Map();
/** A soldier's fighting form -> tier. */
const fighters = new Map();
/** tier -> its five pieces. */
const sets = new Map();
let challengeVarbit = -1;
/** player -> { tier, npc, entered }: the duel they are in. */
const duels = new Map();

function buildIds() {
  const { CacheDefinitions, ItemIdentifiers: I } = core;
  challengeVarbit = CacheDefinitions.getVarbitId("shayzien_armour_challenge");
  for (const tier of TIERS) {
    talkers.set(CacheDefinitions.getNpcId(`shayzien_armour_${tier}_challenge`), tier);
    talkers.set(CacheDefinitions.getNpcId(`shayzien_armour_${tier}_noncombat`), tier);
    fighters.set(CacheDefinitions.getNpcId(`shayzien_armour_${tier}_combat`), tier);
    sets.set(tier, [
      I[`SHAYZIEN_GLOVES_${tier}_`], I[`SHAYZIEN_BOOTS_${tier}_`], I[`SHAYZIEN_HELM_${tier}_`],
      I[`SHAYZIEN_GREAVES_${tier}_`], I[tier === 5 ? "SHAYZIEN_BODY_5_" : `SHAYZIEN_PLATEBODY_${tier}_`],
    ]);
  }
}

/** Wiki: pieces in the bank or the player-owned house (its armour case) count like those carried or worn. */
function owns(player, itemId) {
  const containers = [player.getInventory(), player.getEquipment(), ...(player.getBanks?.() ?? [])];
  if (containers.some((container) => container?.getAmount(itemId) > 0)) return true;
  const stored = { player, itemIds: [itemId], mode: "inspect", count: 0 };
  api.emitCustomEvent("construction:costume-retrieve", stored);
  return stored.count > 0;
}

function missingPieces(player, tier) {
  return sets.get(tier).filter((itemId) => !owns(player, itemId));
}

function hasDefence(player) {
  return player.getSkillManager().getMaxLevel(core.Skill.DEFENCE) >= DEFENCE_LEVEL;
}

function ownsTierBelow(player, tier) {
  return tier === 1 || missingPieces(player, tier - 1).length === 0;
}

function soldierVariant({ player, npcId }) {
  const tier = talkers.get(npcId);
  if (!tier) return null;
  if (duels.has(player)) return "if-talked-to-whilst-fighting-another-soldier";
  if (!hasDefence(player)) return `if-the-player-has-less-than-${OLD_FAVOUR[tier]}-shayzien-favour-and-20-defence`;
  if (!ownsTierBelow(player, tier)) return `if-the-player-does-not-have-a-full-set-of-tier-${tier - 1}-armour`;
  const missing = missingPieces(player, tier).length;
  if (missing === 0) return `if-the-player-has-the-full-set-of-tier-${tier}-armour`;
  if (missing < sets.get(tier).length) return `if-the-player-does-not-have-the-full-set-of-tier-${tier}-armour`;
  return tier === 1 ? "if-the-player-has-60-shayzien-favour-and-20-defence"
    : `if-the-player-has-a-full-set-of-tier-${tier - 1}-armour`;
}

/** The fighting form appears on the tick "To the arena!" shows. */
function arenaLine(line) {
  const tier = talkers.get(line.npcId);
  if (!tier || line.text !== ARENA_LINE) return;
  line.before = () => {
    if (!startDuel(line.player, tier)) line.player.getPacketSender().sendInterfaceRemoval();
  };
}

function outsideBy(player, box) {
  const at = player.getLocation();
  if (at.getZ() !== box.z) return Infinity;
  return Math.max(box.minX - at.getX(), at.getX() - box.maxX, box.minY - at.getY(), at.getY() - box.maxY, 0);
}

function randomBetween(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

/** The requirements are read again here: the conversation may have been left open while they changed. */
function startDuel(player, tier) {
  if (duels.has(player) || player.getHitpoints() <= 0 || outsideBy(player, RING) > OUTSIDE_RANGE
    || !hasDefence(player) || !ownsTierBelow(player, tier)) return false;
  const npc = api.spawnNpc({
    id: core.CacheDefinitions.getNpcId(`shayzien_armour_${tier}_combat`),
    x: randomBetween(SPAWN.minX, SPAWN.maxX), y: randomBetween(SPAWN.minY, SPAWN.maxY), z: SPAWN.z,
    owner: player, wanderRadius: 0,
  });
  if (!npc) return false;
  const duel = { tier, npc, entered: false };
  duels.set(player, duel);
  player.getPacketSender().sendVarbit(challengeVarbit, tier);
  player.getPacketSender().sendEntityHint(npc);
  watch(player, duel);
  return true;
}

function dying(duel) {
  return duel.npc.isDyingFunction() === true;
}

function gone(npc) {
  return !npc.isRegistered() && !core.World.getAddNPCQueue().includes(npc);
}

/** Follows one duel until it ends, so nobody outside a duel costs anything. */
function watch(player, duel) {
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(1, null, false); }
    execute() {
      if (duels.get(player) !== duel) this.stop();
      else if (gone(duel.npc)) endDuel(player);
      else if (!dying(duel) && ranAway(player, duel)) endDuel(player);
    }
  })());
}

/** Wiki: "It is possible to run away from the combat area during the fight to end the duel." */
function ranAway(player, duel) {
  const distance = outsideBy(player, RING);
  if (distance === 0) duel.entered = true;
  return distance > (duel.entered ? 0 : OUTSIDE_RANGE);
}

/** Ends the duel. A beaten soldier is left to finish falling, so his piece still drops. */
function endDuel(player) {
  const duel = duels.get(player);
  if (!duel) return;
  duels.delete(player);
  if (!dying(duel)) api.removeNpc(duel.npc);
  player.getPacketSender().sendVarbit(challengeVarbit, 0);
  player.getPacketSender().sendEntityHintRemoval(false);
}

function leaveDuel({ player }) {
  endDuel(player);
}

/** He speaks as the death animation starts: the tick after the last hit, later if he was still walking. */
function soldierBeaten({ npc }) {
  if (!fighters.has(npc.getId()) || !npc.getOwner()) return;
  const ticks = Math.max(1, core.NPCDeathTask.ticksUntilAnimation(npc));
  core.TaskManager.submit(new core.CountdownTask(npc, ticks, () => npc.forceChat(WIN_SHOUT)));
}

function soldierDead({ npc }) {
  const owner = npc.getOwner?.();
  if (owner && duels.get(owner)?.npc === npc) endDuel(owner);
}

/**
 * The drop table lists all five pieces as certain (the Wiki's 100% table); a win gives one. Wiki:
 * "Soldiers will not drop duplicate armour pieces until after the player has obtained the complete set".
 */
function onePiece({ player, npcId, drops }) {
  const tier = fighters.get(npcId);
  if (!tier) return;
  const pieces = sets.get(tier);
  const missing = missingPieces(player, tier);
  const choices = missing.length > 0 ? missing : pieces;
  const itemId = choices[randomBetween(0, choices.length - 1)];
  for (let index = drops.length - 1; index >= 0; index--) {
    if (pieces.includes(drops[index].itemId)) drops.splice(index, 1);
  }
  drops.push({ itemId, amount: 1 });
}

/**
 * Wiki: "Magic and Ranged combat cannot be used during the battle." A rule of the soldier, wherever he is hit from.
 * A check with no method is not the player's own attack (a dwarf cannon, a blast spreading from another target), so
 * it is refused as well, without a message.
 */
function meleeOnly(event) {
  if (!event.attacker?.isPlayer?.() || !event.target?.isNpc?.() || !fighters.has(event.target.getId())) return;
  if (event.method?.type?.() === core.CombatType.MELEE) return;
  event.allow = false;
  if (event.method) event.message = MELEE_ONLY_MESSAGE;
}

function initialize(pluginApi) {
  api = pluginApi;
  core = api.core;
  buildIds();
}

module.exports = {
  name: "ShayzienCombatRing",
  description: "The Shayzien Encampment's combat ring: duel the five soldiers with melee to earn Shayzien armour, one tier after another.",
  members: true,
  register(pluginApi) {
    pluginApi.onServerStartup(initialize.bind(null, pluginApi));
    pluginApi.onNpcDialogueVariant(soldierVariant);
    pluginApi.onCustomEvent("npc-dialogue:line", arenaLine);
    pluginApi.onCustomEvent("npc-drops:roll", onePiece);
    pluginApi.onCanAttack(meleeOnly);
    pluginApi.onNpcBeforeDeath(soldierBeaten);
    pluginApi.onNpcDeath(soldierDead);
    pluginApi.onCustomEvent("player:died", leaveDuel);
    pluginApi.onPlayerLogout(leaveDuel);
  },
};
