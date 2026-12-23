/**
 * Lost crates, an ocean encounter (Wiki: Lost crate, rev 15436933; 25 crates in rsprox recordings, rev 231-242, nine of
 * them retrieved, e.g. 235/907 t5195-5218). ClueTurtle.Sailing rolls the encounters.
 *
 * - A crate of a tier the player's Sailing level allows floats ahead for 100 ticks (sound 10969), once Pandemonium is
 *   complete.
 * - Retrieve, from the deck: EncounterReach.Sailing has the way there. A crate right beside the player is
 *   picked up. For one further off they throw a net; it lands 3 ticks later, and from the next tick drags the crate a
 *   tile a tick, onto their own tile. As it gets there they pick it up; the tick after, the loot is in the
 *   inventory with the box saying what the crate held, the tier's experience, and the crate gone.
 * - The loot is one of eight kinds, 1/8 each.
 * Ours: the tiers' odds (even, of those the level allows), that only the player it came for may take it and the line
 * that says so, that a full inventory refuses it, how near counts as beside, and that a Barracuda Trial has none.
 */
const { playSound } = require("./SailingContent.Sailing");
const { castNet, ANIM_PICK_UP, GRAPHIC, SLOT } = require("./seacombat/LootNet.SeaCombat");
const crewCommon = require("./crew/Common.Crew");
const Creatures = require("./seacombat/Creatures.SeaCombat");
const Reach = require("./EncounterReach.Sailing");

const LIFETIME_TICKS = 100;
const SOUND_ENCOUNTER = 10969;
/** Ticks from the throw until the net is on the crate. */
const NET_LANDS = 3;
/** A crate this near the player is picked up rather than netted. */
const BESIDE = 1;
/** Ours: a boat still under way can't keep a crate in tow for longer. */
const MAX_DRAG_TICKS = 10;
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
const NO_ROOM = "You don't have enough inventory space.";
const NOT_YOURS = "That isn't yours to retrieve.";

/** What each kind of loot says. The Wiki's transcript has the lines; five are also recorded. */
const KINDS = Object.freeze({
  ammunition: "ammunition. You take what you find inside.",
  construction: "construction supplies. You take the ones not damaged by water.",
  farming: "farming goods. You take what's left of the seeds inside.",
  potions: "potions. You take the one that is still corked.",
  hides: "treated animal hides. You find a piece in good condition.",
  weapons: "weapons. You find just one left in the crate.",
  metals: "metals. You find a piece that looks unweathered.",
  runes: "runes. You take what's left of them.",
});
/** By tier: the crate, its Sailing level and experience, and each kind's item (with its amount, if not 1). */
const TIERS = Object.freeze([
  { key: "wooden", npc: 15125, level: 5, xp: 25, loot: {
    ammunition: ["STEEL_ARROW", 40], construction: ["SAWMILL_COUPON_WOOD_PLANK_", 20], farming: ["SWEETCORN_SEED", 6],
    potions: ["STRENGTH_POTION_4_"], hides: ["LEATHER"], weapons: ["STEEL_SCIMITAR"], metals: ["SILVER_BAR"], runes: ["MIND_RUNE", 80] } },
  { key: "oak", npc: 15126, level: 26, xp: 50, loot: {
    ammunition: ["MITHRIL_ARROW", 40], construction: ["SAWMILL_COUPON_OAK_PLANK_", 12], farming: ["WILLOW_SEED", 2],
    potions: ["SUPERANTIPOISON_2_"], hides: ["SNAKESKIN"], weapons: ["BLACK_WARHAMMER"], metals: ["GOLD_BAR"], runes: ["LAW_RUNE", 10] } },
  { key: "teak", npc: 15127, level: 51, xp: 150, loot: {
    ammunition: ["ADAMANT_ARROW", 40], construction: ["TEAK_PLANK"], farming: ["RANARR_SEED", 2],
    potions: ["PRAYER_POTION_4_"], hides: ["GREEN_DRAGON_LEATHER"], weapons: ["ADAMANT_SCIMITAR"], metals: ["MITHRIL_BAR"], runes: ["CHAOS_RUNE", 100] } },
  { key: "mahogany", npc: 15128, level: 71, xp: 235, loot: {
    ammunition: ["RUNE_ARROW", 30], construction: ["MAHOGANY_PLANK"], farming: ["WATERMELON_SEED", 6],
    potions: ["STAMINA_POTION_2_"], hides: ["RED_DRAGON_LEATHER"], weapons: ["RUNE_DAGGER"], metals: ["ADAMANTITE_BAR"], runes: ["NATURE_RUNE", 100] } },
  { key: "camphor", npc: 15129, level: 86, xp: 335, loot: {
    ammunition: ["AMETHYST_ARROW", 25], construction: ["CAMPHOR_PLANK"], farming: ["YEW_SEED"],
    potions: ["SUPER_COMBAT_POTION_2_"], hides: ["BLACK_DRAGON_LEATHER"], weapons: ["RUNE_BATTLEAXE"], metals: ["RUNITE_BAR"], runes: ["BLOOD_RUNE", 85] } },
  { key: "ironwood", npc: 15130, level: 95, xp: 450, loot: {
    ammunition: ["DRAGON_ARROW", 20], construction: ["IRONWOOD_PLANK"], farming: ["SPIRIT_SEED"],
    potions: ["PRAYER_REGENERATION_POTION_1_"], hides: ["MIXED_HIDE_BASE"], weapons: ["DRAGON_SHORTSWORD"], metals: ["DRAGON_METAL_SHEET"], runes: ["WRATH_RUNE", 20] } },
]);

let api;
let core;
/** crate npc -> `{ owner, tier, kind, left, retrieving, walking }`: `left` its ticks to go. */
const crates = new Map();

/** A tier the level allows, or null below the first. */
function rollTier(level, random = Math.random) {
  const open = TIERS.filter((tier) => level >= tier.level);
  return open[Math.floor(random() * open.length)] ?? null;
}

/** Whether crates come to this player at all. */
function canMeet(player) {
  return player.getSkillManager().getCurrentLevel(core.Skill.SAILING) >= TIERS[0].level && crewCommon.pandemoniumDone(player);
}

function spawn(player, tile, random = Math.random, tier = rollTier(player.getSkillManager().getCurrentLevel(core.Skill.SAILING), random)) {
  const npc = tier && api.spawnNpc({ id: tier.npc, x: tile.x, y: tile.y, z: tile.z, wanderRadius: 0 });
  if (!npc) return null;
  const kinds = Object.keys(KINDS);
  const kind = kinds[Math.floor(random() * kinds.length)];
  crates.set(npc, { owner: player, tier, kind, left: LIFETIME_TICKS, retrieving: false });
  playSound(player, SOUND_ENCOUNTER);
  return npc;
}

function remove(npc) {
  crates.delete(npc);
  npc.setScriptedMovement?.(false);
  npc.setFlag?.(IGNORE_CLIPPING_FLAG, false);
  if (npc.isRegistered?.()) core.World.getRemoveNPCQueue().push(npc);
}

function onTick() {
  for (const [npc, crate] of crates) {
    if (!npc.isRegistered?.()) crates.delete(npc);
    else if (!crate.retrieving && --crate.left <= 0) remove(npc);
  }
}

function route(event) {
  if (crates.has(event.npc)) Reach.fromDeck(event);
}

function retrieve(event) {
  const { player, npc } = event;
  const crate = crates.get(npc);
  if (!crate) return false;
  event.handled = true;
  if (crate.retrieving || crate.walking === player || !core.BoatManager.getBoatAboard(player)) return true;
  Reach.approach(player, npc, crate, () => crates.has(npc), () => arrive(player, npc, crate));
  return true;
}

function lootOf(crate) {
  const [name, amount = 1] = crate.tier.loot[crate.kind];
  return new core.Item(core.ItemIdentifiers[name], amount);
}

/** Tiles between the crate and the player, where they are on the sea. */
function distance(player, npc) {
  const at = npc.getLocation();
  const from = core.BoatManager.rootLocation(player);
  return Math.max(Math.abs(at.getX() - from.getX()), Math.abs(at.getY() - from.getY()));
}

function arrive(player, npc, crate) {
  if (crates.get(npc) !== crate || crate.retrieving) return;
  if (crate.owner !== player) return void player.sendMessage(NOT_YOURS);
  if (!player.getInventory().canTake(lootOf(crate))) return void player.sendMessage(NO_ROOM);
  crate.retrieving = true;
  if (distance(player, npc) <= BESIDE) return void pickUp(player, npc, crate);
  castNet(player, npc);
  npc.setScriptedMovement?.(true);
  npc.setFlag?.(IGNORE_CLIPPING_FLAG, true);
  Reach.later(npc, NET_LANDS, () => {
    npc.performGraphicInSlot(SLOT.CATCH, new core.Graphic(GRAPHIC.NET_IMPACT));
    Reach.later(npc, 1, () => drag(player, npc, crate, MAX_DRAG_TICKS));
  });
}

/** One tick of the net's pull; the last, which brings the crate onto the player's own tile, has the net gone. */
function drag(player, npc, crate, ticksLeft) {
  const towards = core.BoatManager.rootLocation(player);
  const last = distance(player, npc) <= BESIDE || ticksLeft <= 1;
  const moved = Creatures.step(npc, towards.getX(), towards.getY());
  npc.performGraphicInSlot(SLOT.CATCH, new core.Graphic(last || !moved ? GRAPHIC.NET_DESPAWN : GRAPHIC.NET_DRAG));
  if (last || !moved) pickUp(player, npc, crate);
  else Reach.later(npc, 1, () => drag(player, npc, crate, ticksLeft - 1));
}

function pickUp(player, npc, crate) {
  player.performAnimation(new core.Animation(ANIM_PICK_UP));
  // On the crate, so that it goes even if the player has left.
  Reach.later(npc, 1, () => {
    if (player.isRegistered() && core.BoatManager.getBoatAboard(player)) reward(player, crate);
    remove(npc);
  });
}

function reward(player, crate) {
  const item = lootOf(crate);
  player.getInventory().forceAdd(player, item);
  const { DialogueChainBuilder, ItemStatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, item.getId(),
    `This appears to have been a shipment of ${KINDS[crate.kind]}`)));
  player.getSkillManager().addExperiences(core.Skill.SAILING, crate.tier.xp);
}

module.exports = {
  TIERS,
  KINDS,
  crates,
  rollTier,
  canMeet,
  spawn,
  onTick,
  route,
  retrieve,
  attach(pluginApi) {
    api = pluginApi;
    core = api.core;
    crewCommon.init(api);
  },
};
