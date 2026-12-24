"use strict";

/**
 * Everything gathered and made inside the prison: bruma roots, kindling, bruma herbs, the
 * crates by the doors and rejuvenation potions.
 *
 * Captures (recordings 3254, 3262): chopping swings on tick 2 ("You swing your axe at the
 * roots.") and gives a root every 3 ticks from tick 3 ("You get a bruma root."); fletching is
 * anim 1248, a kindling every 4 ticks ("You carefully fletch the root into a bundle of
 * kindling."), then every 3 while a fletching knife is carried or worn, from the second
 * kindling on (Wiki); refused in the safe area ("Your hands are too cold to fletch here - move closer
 * to the braziers."); picking is anim 2282 and a herb every 3 ticks with synth 2581 ("You pick a
 * bruma herb."); potions are mixed on the click, 2 ticks later, then every 3; drinking is anim
 * 829 and synth 2401 ("You drink some of your potion.", "You have 3 doses of potion left.");
 * these skilling lines are all on the spam channel. "You take a knife from the crate."; Swap
 * turns the bruma torch into its off-hand form and back.
 * Wiki: roots give 0.3x Woodcutting level XP, kindling 0.6x Fletching, a potion 0.1x Herblore;
 * herbs no longer give Farming XP; a dose of rejuvenation potion restores 30% warmth; potions
 * can only be made "within the influence of the Bruma tree"; the hammer, knife, axe and
 * tinderbox crates give one only while you have none; Brew'ma makes every potion you can.
 * Near-Reality: the crate messages besides the knife's, and roots, kindling, herbs and potions
 * shattering when dropped.
 */

const { EquipmentSounds } = require("../../../src/main/typescript/elvarg/game/definition/EquipmentSounds");
const Herblore = require("../../skills/herblore/Common.Herblore");
const Shared = require("./Shared.Wintertodt");
const Round = require("./Round.Wintertodt");
const Warmth = require("./Warmth.Wintertodt");
const Woodcutting = require("../../skills/Woodcutting.plugin");
const SkillActions = require("../../skills/SkillActions");

const CHOP_TICKS = 3;
/** The swing (animation and line) comes on tick 2, a tick before the first root. */
const SWING_TICK = 2;
const FLETCH_TICKS = 4;
/** A carried or worn fletching knife makes every kindling after the first a tick faster (Wiki). */
const FLETCH_KNIFE_TICKS = 3;
const PICK_TICKS = 3;
/** The second potion is mixed 2 ticks after the first, then one every 3 ticks. */
const MIX_SECOND_TICK = 2;
const MIX_TICKS = 3;
const DRINK_DELAY = 3;
const XP = { ROOT: 0.3, KINDLING: 0.6, POTION: 0.1 };

function newItem(id, amount = 1) {
  const { Item } = Shared.core();
  return new Item(id, amount);
}

function slotOf(player, id) {
  return player.getInventory().getItems().findIndex((item) => item?.getId?.() === id);
}

function isFull(player) {
  return player.getInventory().getFreeSlots() <= 0;
}

function give(player, id, amount = 1) {
  player.getInventory().adds(id, amount);
  player.getInventory().refreshItems();
}

// ------------------------------------------------------------------ roots

/** Wiki: better levels and axes cut faster; at 99 with a dragon axe every try succeeds. */
function chopChance(player, axe) {
  return Math.min(1, 0.55 + Shared.level(player, "WOODCUTTING") * 0.004 + axe.speed);
}

function chop(event) {
  const { player } = event;
  if (!Round.isActive()) {
    // rsprox_transcripts/233/03262: spam.
    Shared.spam(player, "There's no use for bruma roots at this time.");
    return true;
  }
  const axe = Woodcutting.findBestUsableAxe(player);
  if (!axe) {
    player.sendMessage("You do not have an axe which you have the woodcutting level to use.");
    return true;
  }
  if (isFull(player)) {
    player.sendMessage("Your inventory is too full to hold any more roots.");
    return true;
  }
  // Content may pace the chops ("skills:action-interval", a league relic's 2 ticks).
  const chopTicks = SkillActions.actionInterval(Shared.api(), player, Shared.core().Skill.WOODCUTTING, "roots", CHOP_TICKS);
  Shared.startAction(player, "chop", (ticks) => {
    if (!Round.isActive()) return false;
    if (ticks === SWING_TICK) {
      Shared.animate(player, axe.animationId);
      Shared.spam(player, "You swing your axe at the roots.");
    }
    if (ticks % chopTicks !== 0) return true;
    Shared.animate(player, axe.animationId);
    if (Math.random() >= chopChance(player, axe)) return true;
    give(player, Shared.ITEM.BRUMA_ROOT);
    Shared.spam(player, "You get a bruma root.");
    Shared.addXp(player, "WOODCUTTING", XP.ROOT * Shared.level(player, "WOODCUTTING"));
    if (!isFull(player)) return true;
    player.sendMessage("Your inventory is too full to hold any more roots.");
    return false;
  });
  return true;
}

// ------------------------------------------------------------------ kindling

function fletchOne(player) {
  const slot = slotOf(player, Shared.ITEM.BRUMA_ROOT);
  if (slot < 0 || !player.getInventory().contains(Shared.ITEM.KNIFE)) return false;
  player.getInventory().setItem(slot, newItem(Shared.ITEM.BRUMA_KINDLING)).refreshItems();
  Shared.spam(player, "You carefully fletch the root into a bundle of kindling.");
  Shared.addXp(player, "FLETCHING", XP.KINDLING * Shared.level(player, "FLETCHING"));
  return true;
}

function fletch(event) {
  const { player } = event;
  if (Shared.inSafeArea(player.getLocation())) {
    player.sendMessage("Your hands are too cold to fletch here - move closer to the braziers.");
    return true;
  }
  /**
   * The first kindling keeps the full interval; the knife speeds up every one after it. Content may
   * pace them ("skills:action-interval"), the knife's tick still coming off after (SkillActions).
   */
  const fletchTicks = (knife) => SkillActions.actionInterval(Shared.api(), player, Shared.core().Skill.FLETCHING, "roots", FLETCH_TICKS, knife ? FLETCH_TICKS - FLETCH_KNIFE_TICKS : 0);
  let nextTick = fletchTicks(false) - 1;
  Shared.startAction(player, "fletch", (ticks) => {
    if (ticks < nextTick) return true;
    if (!fletchOne(player)) return false;
    nextTick = ticks + fletchTicks(Shared.hasItem(player, Shared.ITEM.FLETCHING_KNIFE));
    if (slotOf(player, Shared.ITEM.BRUMA_ROOT) < 0) return false;
    Shared.animate(player, Shared.ANIM.FLETCH);
    return true;
  });
  Shared.animate(player, Shared.ANIM.FLETCH);
  return true;
}

// ------------------------------------------------------------------ herbs

function pick(event) {
  const { player } = event;
  if (!Round.isActive()) {
    player.sendMessage("There's no need to do that at this time.");
    return true;
  }
  if (isFull(player)) {
    player.sendMessage("You don't have enough inventory space.");
    return true;
  }
  Shared.startAction(player, "pick", (ticks) => {
    if (ticks % PICK_TICKS !== 0) return true;
    give(player, Shared.ITEM.BRUMA_HERB);
    Shared.sound(player, Shared.SOUND.PICK);
    Shared.spam(player, "You pick a bruma herb.");
    if (isFull(player)) return false;
    Shared.animate(player, Shared.ANIM.PICK);
    return true;
  });
  Shared.animate(player, Shared.ANIM.PICK);
  return true;
}

// ------------------------------------------------------------------ crates

const CRATE_TOOLS = {
  "Take-hammer": { name: "hammer", give: Shared.ITEM.HAMMER, has: [Shared.ITEM.HAMMER] },
  "Take-knife": { name: "knife", give: Shared.ITEM.KNIFE, has: [Shared.ITEM.KNIFE] },
  "Take-tinderbox": { name: "tinderbox", give: Shared.ITEM.TINDERBOX, has: [Shared.ITEM.TINDERBOX] },
  "Take-axe": { name: "axe", give: Shared.ITEM.BRONZE_AXE, has: null },
};

function article(name) {
  return /^[aeiou]/.test(name) ? "an" : "a";
}

function takeTool(event, option) {
  const { player } = event;
  const tool = CRATE_TOOLS[option];
  const has = tool.has ? tool.has.some((id) => Shared.hasItem(player, id)) : Woodcutting.findBestUsableAxe(player) != null
    || Woodcutting.AXES.some((axe) => Shared.hasItem(player, axe.id));
  if (has) {
    player.sendMessage(`You already have ${article(tool.name)} ${tool.name}.`);
    return true;
  }
  if (isFull(player)) {
    player.sendMessage(`You need space in your inventory to take ${article(tool.name)} ${tool.name}.`);
    return true;
  }
  give(player, tool.give);
  player.sendMessage(`You take ${article(tool.name)} ${tool.name} from the crate.`);
  return true;
}

function takeConcoctions(event, amount) {
  const { player } = event;
  const free = player.getInventory().getFreeSlots();
  if (free <= 0) {
    player.sendMessage("You need space in your inventory to take an unfinished potion.");
    return true;
  }
  const count = Math.min(amount, free);
  for (let i = 0; i < count; i++) give(player, Shared.ITEM.REJUVENATION_UNF);
  player.sendMessage(count > 1 ? "You take the unfinished potions from the crate." : "You take an unfinished potion from the crate.");
  return true;
}

const crateActions = {
  ...Object.fromEntries(Object.keys(CRATE_TOOLS).map((option) => [option, (event) => takeTool(event, option)])),
  "Take-concoction": (event) => takeConcoctions(event, 1),
  "Take-concoctions": (event) => takeConcoctions(event, 1),
  "Take-5 concoctions": (event) => takeConcoctions(event, 5),
  "Take-10 concoctions": (event) => takeConcoctions(event, 10),
};

// ------------------------------------------------------------------ potions

function mixOne(player, awardExperience = true, quiet = false) {
  const unf = slotOf(player, Shared.ITEM.REJUVENATION_UNF);
  const herb = slotOf(player, Shared.ITEM.BRUMA_HERB);
  if (unf < 0 || herb < 0) return false;
  player.getInventory().setItem(unf, newItem(Shared.ITEM.REJUVENATION_4));
  player.getInventory().setItem(herb, newItem(-1, 0));
  player.getInventory().refreshItems();
  if (!quiet) Shared.spam(player, "You combine the bruma herb into the unfinished potion.");
  if (awardExperience) Shared.addXp(player, "HERBLORE", XP.POTION * Shared.level(player, "HERBLORE"));
  return true;
}

function mix(event) {
  const { player } = event;
  if (!Round.inPrison(player)) {
    player.sendMessage("You can only do that within the influence of the Bruma tree.");
    return true;
  }
  if (!Herblore.canUseHerblore(player)) return true;
  if (!mixOne(player)) return true;
  Shared.startAction(player, "mix", (ticks) => ticks < MIX_SECOND_TICK
    || (ticks - MIX_SECOND_TICK) % MIX_TICKS !== 0 || mixOne(player));
  return true;
}

function npcName(npc) {
  const id = npc?.getNpcTransformationId?.() > 0 ? npc.getNpcTransformationId() : npc?.getId?.();
  return Shared.core().CacheDefinitions.getNpc(id)?.name ?? null;
}

/** Brew'ma mixes every pair at once. */
function brewma(event) {
  if (npcName(event.target) !== Shared.NPC.BREWMA) return;
  if (event.itemId !== Shared.ITEM.BRUMA_HERB && event.itemId !== Shared.ITEM.REJUVENATION_UNF) return;
  event.handled = true;
  let made = 0;
  while (mixOne(event.player, false, true)) made++;
  if (made === 0) {
    event.player.sendMessage("You need both a bruma herb and an unfinished potion.");
    return;
  }
  // rsprox_transcripts/233/03262.txt:35549-35569: the mesbox chat line, then objectbox_double with both potions; no
  // per-potion "You combine..." line. One potion's wording is not recorded (ours: "a Rejuvenation potion").
  const words = ["", "a", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen"];
  const text = made === 1 ? "Brew'ma quickly mixes a Rejuvenation potion."
    : `Brew'ma quickly mixes ${words[made] ?? made} Rejuvenation potions.`;
  const { DialogueChainBuilder, ItemStatementDialogue, DoubleItemStatementDialogue } = Shared.core();
  const potion = Shared.ITEM.REJUVENATION_4;
  event.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(made === 1
    ? new ItemStatementDialogue(0, potion, text) : new DoubleItemStatementDialogue(0, potion, potion, text)));
}

function nextDose(id) {
  const index = Shared.POTIONS.indexOf(id);
  return index >= 0 && index < Shared.POTIONS.length - 1 ? Shared.POTIONS[index + 1] : -1;
}

function drink(event) {
  const { player, slot, itemId } = event;
  const now = Round._round.ticks;
  if (player.__wintertodtDrankAt != null && now - player.__wintertodtDrankAt < DRINK_DELAY && now >= player.__wintertodtDrankAt) return true;
  player.__wintertodtDrankAt = now;
  const next = nextDose(itemId);
  // "potions:dose": Grid Master's Bottomless Brew may keep the dose (a sipped potion, like the rest).
  const dose = { player, itemId, name: "Rejuvenation potion", sipped: true, keep: false, keptLine: null };
  Shared.api().emitCustomEvent("potions:dose", dose);
  if (!dose.keep) player.getInventory().setItem(slot, newItem(next, next > 0 ? 1 : 0)).refreshItems();
  Shared.animate(player, Shared.ANIM.DRINK);
  Shared.sound(player, Shared.SOUND.DRINK);
  Warmth.restore(player, Warmth.POTION_RESTORE);
  Shared.spam(player, "You drink some of your potion.");
  // A sip for tracking_potions_sipped, between the two lines (rsprox 233/03262.txt:4957-4960).
  Shared.api().emitCustomEvent("potions:sip", { player });
  Shared.spam(player, dose.keep && dose.keptLine ? dose.keptLine : dosesLeftLine(next));
  return true;
}

/** The dose line after a drink; the last dose has the usual potion line (no capture of it). */
function dosesLeftLine(next) {
  const left = next > 0 ? Shared.POTIONS.length - Shared.POTIONS.indexOf(next) : 0;
  if (left === 0) return "You have finished your potion.";
  return `You have ${left} ${left === 1 ? "dose" : "doses"} of potion left.`;
}

/** Takes one dose from the potion with the fewest left (Wiki); false with none. */
function useDose(player) {
  for (const id of [...Shared.POTIONS].reverse()) {
    const slot = slotOf(player, id);
    if (slot < 0) continue;
    const next = nextDose(id);
    player.getInventory().setItem(slot, newItem(next, next > 0 ? 1 : 0)).refreshItems();
    return true;
  }
  return false;
}

/** Wiki: food healing 4 or more restores 35% warmth in the prison. */
function ateFood({ player, itemId, restores }) {
  if (Round.inPrison(player)) Warmth.ateFood(player, itemId, restores);
}

// ------------------------------------------------------------------ torch

const TORCH_SWAP = new Map([
  [Shared.ITEM.BRUMA_TORCH, Shared.ITEM.BRUMA_TORCH_OFFHAND],
  [Shared.ITEM.BRUMA_TORCH_OFFHAND, Shared.ITEM.BRUMA_TORCH],
]);

/** "Swap" turns the bruma torch between its weapon and off-hand forms: in the same slot of the pack, or in the other hand. */
function swapTorch(event) {
  const { player, item, slot, itemId, interfaceId } = event;
  const other = TORCH_SWAP.get(itemId);
  if (other == null) return false;
  const { Equipment, Item } = Shared.core();
  const torch = new Item(other, 1, item?.getMeta());
  if (interfaceId === Equipment.INVENTORY_INTERFACE_ID) return swapHands(player, slot, torch);
  player.getInventory().setItem(slot, torch).refreshItems();
  return true;
}

/** The refusal of an equip that needs more room in the pack: rsprox 227/00075 tick 12292, 226/01637 tick 6870. */
const NO_SPACE = "You don't have enough free inventory space to do that.";

/**
 * A worn torch moves to the other hand (update post "Slayer Partners", 14 August 2024: Swap works "from both the
 * Inventory and the Equipment tab", and its clip). What that hand held goes to the first free slot of the pack, with
 * its own sound: rsprox 233/03263 tick 106, a dragon axe making way for the off-hand torch. Ours: a pack without
 * room refuses as an equip does, and a move into an empty hand plays no sound.
 */
function swapHands(player, slot, torch) {
  const { Equipment, EquipPacketListener, PluginManager, BonusManager, Flag, Item, Sounds } = Shared.core();
  const equipment = player.getEquipment();
  const hand = slot === Equipment.WEAPON_SLOT ? Equipment.SHIELD_SLOT : Equipment.WEAPON_SLOT;
  if (player.getHitpoints() <= 0) return false;
  if (PluginManager.emitCanUnequip(player, slot, equipment.getItems()[slot]) === false ||
    PluginManager.emitCanEquip(player, hand, torch) === false) return true;
  // Read after onCanEquip, whose rules may empty a hand.
  const displaced = equipment.isSlotOccupied(hand) ? equipment.getItems()[hand] : null;
  const inventory = player.getInventory();
  if (displaced) {
    if (PluginManager.emitCanUnequip(player, hand, displaced, torch) === false) return true;
    if (inventory.getAddableAmount(displaced) < displaced.getAmount()) {
      player.sendMessage(NO_SPACE);
      return true;
    }
  }
  equipment.setItem(slot, new Item(-1, 0));
  equipment.setItem(hand, torch);
  if (displaced) inventory.add(displaced, false);
  EquipPacketListener.resetWeapon(player, true);
  BonusManager.update(player);
  equipment.refreshItems();
  player.getUpdateFlag().flag(Flag.APPEARANCE);
  if (displaced) {
    inventory.refreshItems();
    Sounds.sendSound(player, EquipmentSounds.soundFor(displaced.getDefinition()));
  }
  return true;
}

// ------------------------------------------------------------------ drops

const SHATTER = new Map([
  [Shared.ITEM.BRUMA_ROOT, "The root shatters as it hits the floor."],
  [Shared.ITEM.BRUMA_KINDLING, "The kindling shatters as it hits the floor."],
  [Shared.ITEM.BRUMA_HERB, "The herb shatters as it hits the floor."],
  [Shared.ITEM.REJUVENATION_UNF, "The vial shatters as it hits the floor."],
  ...Shared.POTIONS.map((id) => [id, "The potion shatters as it hits the floor."]),
]);

function shatter(event) {
  const message = SHATTER.get(event.itemId);
  if (!message) return;
  event.player.getInventory().setItem(event.slot, newItem(-1, 0)).refreshItems();
  event.player.sendMessage(message);
  event.dropToGround = false;
  event.handled = true;
}

module.exports = function registerWintertodtSupplies(api) {
  api.onObjectInteraction(Shared.OBJECT.ROOTS, { Chop: chop });
  api.onObjectInteraction(Shared.OBJECT.SPROUTING_ROOTS, { Pick: pick });
  api.onObjectInteraction(Shared.OBJECT.CRATE, crateActions);
  api.onItemOnItem("Knife", "Bruma root", fletch);
  api.onItemOnItem("Bruma herb", "Rejuvenation potion (unf)", mix);
  for (let dose = 1; dose <= 4; dose++) api.onItemAction(`Rejuvenation potion (${dose})`, { Drink: drink });
  api.onItemAction("Bruma torch", { Swap: swapTorch });
  api.onItemAction("Bruma torch (off-hand)", { Swap: swapTorch });
  api.onItemOnNpc(brewma);
  api.onItemDropPolicy(shatter);
  api.onCustomEvent("food:eaten", ateFood);
  api.onCustomEvent("food:delayed-heal", ateFood);
};

module.exports.useDose = useDose;
module.exports.npcName = npcName;
module.exports.chop = chop;
module.exports.fletch = fletch;
module.exports.mix = mix;
module.exports.drink = drink;
module.exports.swapTorch = swapTorch;
module.exports.crateActions = crateActions;
module.exports.chopChance = chopChance;
