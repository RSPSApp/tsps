/**
 * The explosive: Doug's chest of powder, the barrel of liquid, Terry naming both, the mixing,
 * and what happens to anyone who drops one.
 */
const S = require("./State.DigSite");
const LocRevert = require("../../objects/LocRevert");

const { STAGE, PAGE } = S;

const CHEST_SHUT_ID = 2361; // digchestclosed
const CHEST_OPEN_ID = 2360; // digchestopen
/** The barrel multiloc (itdigsitebarrel) and the shut and open locs it shows. */
const BARREL_IDS = new Set([2359, 17296, 17297]);
const TERRY_NPC_ID = 3639;
const CHEST_LOCKED_SOUND = 2402; // RSProx 232/03231, tick 2416
/** The broken sample chest in the Digsite house: shut gives the hint, opening gives the rock sample (rsprox 3231 t4949-4986). */
const SAMPLE_CHEST_SHUT_ID = 2380; // brokensamplechestclosed
const SAMPLE_CHEST_OPEN_ID = 378; // chestopen, the generic open loc it swaps to
const SAMPLE_OPEN_ANIMATION = 536; // human_openchest
const SAMPLE_OPEN_SOUND = 58; // rsprox 3231 t4985
const CHEST_OPEN_ANIMATION = 536; // human_openchest
const CHEST_OPEN_SOUND = 52; // chest_open
/** Wiki (Chest, Chemical powder): the chest stays open for three minutes. */
const CHEST_OPEN_TICKS = 300;

/** Counts openings of the one chest, so an earlier opening's timer cannot shut a later one. */
let chestOpenings = 0;

const items = () => S.shared.core.ItemIdentifiers;
const barrelOpen = (player) => player.getAttribute(S.BARREL_OPEN_ATTRIBUTE) === true;

function play(player, npcId, variant, npc = null) {
  const { startTranscript } = require("../QuestRuntime");
  startTranscript(S.shared.api, player, npcId, PAGE, variant, null, npc);
}

const VARIANT_PREFIX = "making-a-discovery-creating-the-explosive-";
const playOwn = (player, variant, npc) => play(player, TERRY_NPC_ID, `${VARIANT_PREFIX}${variant}`, npc);

function replaceChest(from, to, at) {
  const { GameObject, Location, MapObjects, ObjectManager } = S.shared.core;
  const object = MapObjects.get(from, at);
  if (!object) return;
  ObjectManager.deregister(object, true);
  ObjectManager.register(new GameObject(to, new Location(at.getX(), at.getY(), at.getZ()),
    object.getType(), object.getFace(), object.getPrivateArea() ?? null), true);
}

function unlockChest(at) {
  const { Task, TaskManager } = S.shared.core;
  replaceChest(CHEST_SHUT_ID, CHEST_OPEN_ID, at);
  const opening = ++chestOpenings;
  TaskManager.submit(new (class extends Task {
    constructor() { super(CHEST_OPEN_TICKS, false); }
    execute() {
      this.stop();
      if (opening === chestOpenings) replaceChest(CHEST_OPEN_ID, CHEST_SHUT_ID, at);
    }
  })());
}

function openChest({ player, object, objectId }) {
  if (objectId !== CHEST_SHUT_ID) return false;
  if (S.held(player, items().CHEST_KEY_2)) {
    unlockChest(object.getLocation().clone());
  } else {
    player.sendMessage("The chest is locked.");
    player.getPacketSender().sendSound(CHEST_LOCKED_SOUND, 1, 0);
  }
  return true;
}

function closeChest({ object, objectId }) {
  if (objectId !== CHEST_OPEN_ID) return false;
  replaceChest(CHEST_OPEN_ID, CHEST_SHUT_ID, object.getLocation().clone());
  return true;
}

/**
 * The broken sample chest: Search on the shut chest only hints (t4951, two ticks after the click
 * as the player walks up); Open plays the swing and sound, then a tick later swaps to chestopen
 * with the sample's item box (t4983-4986). The swap is the generic open loc, whose Search and
 * Shut the household-chest plugin already answers.
 */
function searchSampleChest({ player, objectId }) {
  if (objectId !== SAMPLE_CHEST_SHUT_ID) return false;
  player.sendMessage("Perhaps I'd better open it!");
  return true;
}

function openSampleChest({ player, object, objectId }) {
  if (objectId !== SAMPLE_CHEST_SHUT_ID) return false;
  if (!S.mayStart(player)) return true;
  const I = items();
  if (!S.owned(player, I.CRACKED_SAMPLE) && player.getInventory().getFreeSlots() === 0) {
    player.getInventory().full();
    return true;
  }
  S.onArrival(player, () => {
    if (!S.shared.core.MapObjects.get(object.getId(), object.getLocation())) return;
    player.performAnimation(new S.shared.core.Animation(SAMPLE_OPEN_ANIMATION));
    player.getPacketSender().sendSound(SAMPLE_OPEN_SOUND, 1, 0);
    S.work(player, 1, () => {
      const at = object.getLocation().clone();
      const current = S.shared.core.MapObjects.get(SAMPLE_CHEST_SHUT_ID, at);
      if (!current) return;
      // Registered with LocRevert like the household chests: unshut, the spot goes back to the
      // broken chest after 299 ticks (rsprox 3231: shut as 375 at t5249, 2380 again at t5548).
      const next = new S.shared.core.GameObject(SAMPLE_CHEST_OPEN_ID, at.clone(), current.getType(), current.getFace(), current.getPrivateArea() ?? null);
      S.shared.core.ObjectManager.deregister(current, true);
      S.shared.core.ObjectManager.register(next, true);
      LocRevert.swapped(S.shared.core, current, next);
      if (!S.owned(player, I.CRACKED_SAMPLE)) {
        player.getInventory().adds(I.CRACKED_SAMPLE, 1);
        S.dialogue(player, S.itemBox(I.CRACKED_SAMPLE, "You find a rock sample."));
      }
    });
  });
  return true;
}

function searchChest({ player, objectId }) {
  if (objectId !== CHEST_OPEN_ID) return false;
  const I = items();
  if (S.stageOf(player) < STAGE.SHAFTS || S.owned(player, I.CHEMICAL_POWDER) || S.owned(player, I.AMMONIUM_NITRATE)) {
    // No capture of an empty chest: the wording is ours.
    player.sendMessage("You search the chest but find nothing.");
  } else if (player.getInventory().getFreeSlots() === 0) {
    player.getInventory().full();
  } else {
    player.getInventory().adds(I.CHEMICAL_POWDER, 1);
    S.dialogue(player, S.itemBox(I.CHEMICAL_POWDER, "You find some unusual powder inside..."));
  }
  return true;
}

function openBarrel({ player, objectId }) {
  if (!BARREL_IDS.has(objectId) || barrelOpen(player)) return false;
  playOwn(player, "opening-the-barrel");
  return true;
}

function searchBarrel({ player, objectId }) {
  if (!BARREL_IDS.has(objectId)) return false;
  playOwn(player, barrelOpen(player) ? "searching-the-barrel-2" : "searching-the-barrel");
  return true;
}

/** One item for another in the slot it is in. */
function replaceItem(player, slot, from, to) {
  const inventory = player.getInventory();
  if (inventory.forSlot(slot)?.getId() !== from) return false;
  inventory.setItem(slot, new S.shared.core.Item(to, 1));
  inventory.refreshItems();
  return true;
}

function itemOnBarrel(player, itemId, slot) {
  const I = items();
  if (itemId === I.TROWEL && !barrelOpen(player)) {
    playOwn(player, "using-a-trowel-on-the-barrel");
  } else if (itemId === I.VIAL && barrelOpen(player)) {
    if (!replaceItem(player, slot, I.VIAL, I.UNIDENTIFIED_LIQUID)) return false;
    playOwn(player, "using-a-vial-on-the-barrel");
  } else {
    return false;
  }
  return true;
}

/**
 * The key in the chest: the message and the locked sound, the opening animation and chest sound with them for a player
 * who stood there (rsprox.com 996209c9 ticks 5656-5657) and a tick later for one who walked up (f363cd11 ticks
 * 3740-3743), then the key is used up as the chest opens. Doug hands over another key to anyone without one.
 */
function useKeyOnChest({ player, object }) {
  if (!S.mayStart(player)) return;
  const I = items();
  if (!S.held(player, I.CHEST_KEY_2)) {
    player.sendMessage("The chest is locked.");
    player.getPacketSender().sendSound(CHEST_LOCKED_SOUND, 1, 0);
    return;
  }
  const at = object.getLocation().clone();
  const stillShut = () => S.shared.core.MapObjects.get(CHEST_SHUT_ID, at) != null;
  player.sendMessage("You use the key in the chest.");
  player.getPacketSender().sendSound(CHEST_LOCKED_SOUND, 1, 0);
  S.onArrival(player, () => {
    if (!stillShut() || !S.held(player, I.CHEST_KEY_2)) return;
    player.performAnimation(new S.shared.core.Animation(CHEST_OPEN_ANIMATION));
    player.getPacketSender().sendSound(CHEST_OPEN_SOUND, 1, 0);
    S.work(player, 1, () => {
      if (stillShut() && S.takeOne(player, I.CHEST_KEY_2)) unlockChest(at);
    });
  });
}

function handleItemOnObject(event) {
  if (event.objectId === CHEST_SHUT_ID && event.itemId === items().CHEST_KEY_2) {
    event.handled = true;
    useKeyOnChest(event);
  } else if (BARREL_IDS.has(event.objectId)) {
    event.handled = itemOnBarrel(event.player, event.itemId, event.itemSlot);
  }
}

/**
 * The barrel opens on the Continue of "Great! It's opened.", the vial's filling comes in a box, and the lid goes back,
 * with its message, only once the player has said what they think of the liquid: who walks off leaves it open
 * (rsprox.com 97746f92 ticks 860-881, f363cd11 ticks 3779-3788).
 */
const BARREL_OPENED_LINE = /^Great! It's opened/;
/** Terry's last line about each: its item changes on that Continue (f363cd11 ticks 3858 and 3881). */
const LIQUID_NAMED_LINE = /^This is a VERY dangerous liquid/;
const POWDER_NAMED_LINE = /^Really, you do find the most unusual items/;
const COMPOUND_MIXED_LINE = /^Excellent! This looks just right!/;
const VIAL_FILLED_MESSAGE = "LDH6dJ";
const LID_BACK_MESSAGE = "I7_JSu";

function handleBarrelMessage(event) {
  if (event.end) return;
  if (event.stepId === VIAL_FILLED_MESSAGE) event.box = { items: [items().UNIDENTIFIED_LIQUID] };
  else if (event.stepId === LID_BACK_MESSAGE) S.setFlag(event.player, S.BARREL_OPEN_ATTRIBUTE, false);
}

function handleOwnLine(event) {
  if (!String(event.playing?.variant ?? "").startsWith(VARIANT_PREFIX)) return;
  const { player, text } = event;
  const I = items();
  if (BARREL_OPENED_LINE.test(text)) event.after = () => S.setFlag(player, S.BARREL_OPEN_ATTRIBUTE);
  else if (COMPOUND_MIXED_LINE.test(text)) event.after = () => combineCompound(player);
  else if (LIQUID_NAMED_LINE.test(text)) event.after = () => identify(player, I.UNIDENTIFIED_LIQUID, I.NITROGLYCERIN);
  else if (POWDER_NAMED_LINE.test(text)) event.after = () => identify(player, I.CHEMICAL_POWDER, I.AMMONIUM_NITRATE);
}

/** Terry names one at a time; all of them once the quest is done (Wiki, Nitroglycerin, 9 January 2014). */
function identify(player, from, to) {
  const inventory = player.getInventory();
  const amount = S.stageOf(player) >= STAGE.COMPLETE ? inventory.getAmount(from) : Math.min(1, inventory.getAmount(from));
  for (let i = 0; i < amount; i++) replaceItem(player, inventory.getSlotForItemId(from), from, to);
}

function handleItemOnNpc(event) {
  const { player, itemId } = event, npc = event.npc ?? event.target;
  if ((event.npcId ?? npc?.getId?.()) !== TERRY_NPC_ID) return;
  const I = items();
  if (itemId === I.UNIDENTIFIED_LIQUID) {
    playOwn(player, "identifying-the-liquid", npc);
  } else if (itemId === I.CHEMICAL_POWDER) {
    playOwn(player, "identifying-the-powder", npc);
  } else {
    return;
  }
  event.handled = true;
}

/** human_herbing_vial, on every mix (243/920849 ticks 3885, 3893, 3899). */
const MIX_ANIMATION = 363;
const SIZZLE_SOUND = 2412;
const GRIND_SOUND = 2608;

/**
 * Wiki (Mixed chemicals): the two reagents, then ground charcoal, then arcenia root. The lines and
 * sounds are recording 243/920849's (ticks 3885, 3893 and 3899). The experience is the Wiki's 2, 2.5 and 3: the client is
 * sent 2, 3 and 3 (f363cd11, 996209c9) or 2, 2 and 3 (28086fb8, 97746f92), which three times 2.5 never gives.
 */
function mixes() {
  const I = items();
  return [
    { parts: [I.NITROGLYCERIN, I.AMMONIUM_NITRATE], product: I.MIXED_CHEMICALS, level: 6, xp: 2, sound: SIZZLE_SOUND,
      lines: ["You mix the nitrate powder into the liquid.", "It has produced a foul mixture."] },
    { parts: [I.MIXED_CHEMICALS, I.GROUND_CHARCOAL], product: I.MIXED_CHEMICALS_2, level: 8, xp: 2.5, sound: SIZZLE_SOUND,
      lines: ["You mix the charcoal into the liquid.", "It has produced an even fouler mixture."] },
    { parts: [I.MIXED_CHEMICALS_2, I.ARCENIA_ROOT], product: I.CHEMICAL_COMPOUND, level: 10, xp: 3, sound: GRIND_SOUND,
      lines: ["You mix the root into the mixture.", "You produce a potentially explosive compound."] },
  ];
}

function handleItemOnItem(event) {
  const { player, usedItemId, usedWithItemId, usedItemSlot, usedWithItemSlot } = event;
  const mix = mixes().find(({ parts: [a, b] }) =>
    (a === usedItemId && b === usedWithItemId) || (a === usedWithItemId && b === usedItemId));
  if (!mix || S.stageOf(player) < STAGE.SHAFTS) return;
  event.handled = true;
  if (!hasLevelFor(player, mix)) return;
  for (const line of mix.lines) player.sendMessage(line);
  player.performAnimation(new S.shared.core.Animation(MIX_ANIMATION));
  player.getPacketSender().sendSound(mix.sound, 1, 0);
  const clicked = { mix, slots: [[usedItemSlot, usedItemId], [usedWithItemSlot, usedWithItemId]] };
  // The last mix is made, and pays, on the Continue of "Excellent! This looks just right!" (f363cd11 ticks 3899-3905).
  if (mix.product !== items().CHEMICAL_COMPOUND) return combine(player, clicked);
  lastMix.set(player, clicked);
  playOwn(player, "adding-the-arcenia-root-to-the-mixed-chemicals");
}

/** The compound's two items as they were clicked, until the Continue that makes it. */
const lastMix = new WeakMap();

function hasLevelFor(player, mix) {
  if (player.getSkillManager().getCurrentLevel(S.shared.core.Skill.HERBLORE) >= mix.level) return true;
  player.sendMessage(`You need a Herblore level of ${mix.level} to mix these.`);
  return false;
}

/** Both go and the mixture takes the first free slot, in all twelve recorded mixes (f363cd11, 28086fb8, 97746f92, 996209c9). */
function combine(player, { mix, slots }) {
  const inventory = player.getInventory();
  if (slots.some(([slot, itemId]) => inventory.forSlot(slot)?.getId() !== itemId)) return;
  for (const [slot] of slots) inventory.deleteAtSlot(slot, 1, false);
  inventory.adds(mix.product, 1);
  player.getSkillManager().addExperiences(S.shared.core.Skill.HERBLORE, mix.xp);
}

/** On the Continue, so a boost that has run out since the click makes nothing. */
function combineCompound(player) {
  const clicked = lastMix.get(player);
  lastMix.delete(player);
  if (clicked && hasLevelFor(player, clicked.mix)) combine(player, clicked);
}

/** Wiki (Nitroglycerin, Chemical compound, Mixed chemicals): none of them kills. */
function explosives() {
  const I = items();
  const liquid = "Ow! The liquid exploded!";
  return new Map([
    [I.UNIDENTIFIED_LIQUID, { damage: 25, message: liquid }],
    [I.NITROGLYCERIN, { damage: 35, message: "Ow! the nitroglycerin exploded!" }],
    [I.MIXED_CHEMICALS, { damage: 45, message: liquid }],
    [I.MIXED_CHEMICALS_2, { damage: 55, message: liquid }],
    [I.CHEMICAL_COMPOUND, { damage: 65, message: "Ow! That really hurt!" }],
  ]);
}

function dropExplosive(event) {
  const explosive = explosives().get(event.itemId);
  if (!explosive || event.dropToGround === false) return;
  const { player, slot } = event;
  const { HitDamage, HitMask } = S.shared.core;
  event.handled = true;
  player.getInventory().deleteAtSlot(slot, 1);
  // Wiki: forced speech, and "at most reducing them to a single hitpoint", counting hits not yet landed.
  player.forceChat(explosive.message);
  const damage = Math.min(explosive.damage, player.getHitpointsAfterPendingDamage() - 1);
  if (damage > 0) player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.RED)]);
}

function emptyLiquid({ player, itemId, slot }) {
  const I = items();
  if (itemId !== I.UNIDENTIFIED_LIQUID) return false;
  player.getInventory().setItem(slot, new S.shared.core.Item(I.VIAL, 1));
  player.getInventory().refreshItems();
  return true;
}

function attach(api) {
  api.persistAttribute(S.BARREL_OPEN_ATTRIBUTE, false);
  api.onObjectInteraction("Chest", {
    Open: (event) => openSampleChest(event) || openChest(event),
    Close: closeChest,
    Search: (event) => searchSampleChest(event) || searchChest(event),
  });
  api.onObjectInteraction("Barrel", { Open: openBarrel, Search: searchBarrel });
  api.onItemOnObject(handleItemOnObject);
  api.onCustomEvent("npc-dialogue:line", handleOwnLine);
  api.onCustomEvent("npc-dialogue:action", handleBarrelMessage);
  api.onItemOnNpc(handleItemOnNpc);
  api.onItemOnItem(handleItemOnItem);
  api.onItemDropPolicy(dropExplosive);
  api.onItemAction("Unidentified liquid", { Empty: emptyLiquid });
}

module.exports = { attach };
