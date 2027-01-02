"use strict";

/**
 * Opening a chest with its key (Open/Unlock, or the key used on it) and Check. The order is
 * the rsprox captures' (docs/key-chests.md), from the tick the chest is opened:
 *
 * - Crystal, brimstone and Elven chests: the open-chest animation, sound 2402 and "You unlock
 *   the chest with your key." as spam; a tick later "You find some treasure in the chest!", then
 *   the key goes, the loot comes and the chest shows open (a varbit, or the Taverley chest's open loc
 *   for everyone); a tick after that it closes, with the opened count (the Elven chest says its
 *   count with the loot). The H.A.M. small chests open the same way, with only "Your <metal> key
 *   breaks in the lock." (Wiki: the keys' pages) before the key and the loot, then a line for each
 *   item ("You find 54 coins!", "You find a ruby!"), and show open for four ticks (YouTube, 2023,
 *   2:51-2:58: https://www.youtube.com/watch?v=m8FpSbzquxo). Without the right key they say "You
 *   don't have the right key for that chest." (YouTube, 2023, 2:59). What is Ours is listed in
 *   docs/key-chests.md.
 * - The sinister chest (Yanille Agility Dungeon) opens as the crystal chest does, with a gas line and
 *   poison before the loot, and can be opened again 10 ticks after an open (Wiki; docs/key-chests.md).
 * - Larran's chests: the pick-up animation and sound 1227; a tick later sound 52, the key goes
 *   and the chest opens; then sound 51, the loot, the count, and the chest closes. The big chest tells everyone
 *   around the ship, the opener included, what came out, just before the count (`announceWithin`, in tiles).
 * - The moon key chest (Ruins of Tapoyauik): the open-chest animation, sound 77 and the unlock
 *   line as spam; a tick later the loot line, then the key goes, the loot comes, sound 76 plays and
 *   the chest shows open for everyone for two ticks. The unlock line's channel and the loot line's
 *   place follow the crystal and brimstone recordings (2963, 2962); the moon chest's own is not
 *   checked for them.
 * - The Zombie Pirate's Locker: the open-chest animation and sound 58; a tick later the key goes
 *   and the locker shows open for everyone; a tick after that the animation again; then sound 51,
 *   the loot with its line, the count and any valuable-drop line, and the locker closes. It needs
 *   two free inventory slots.
 * - The Ancient Vault's chest takes a quartz for a key, and each of the four has its own loot: the quartz goes with the
 *   open-chest animation and sound 52; a tick later the line, the loot, sounds 51 and 2582 and a box of the item, and the
 *   chest shows open for a tick (rsprox 1827). Without one, its line comes as spam and in a box, with sound 2402 (3168).
 * - The Guildmaster's chest (Hunter Guild) keeps Guildmaster Apatura's key and gives her note in a box (Wiki; docs/key-chests.md).
 *
 * A player who walked up opens the chest after live's arrive delay (../ArriveDelay.js): the crystal
 * chest's recording 2963 steps at tick S, faces the chest at S+1 and plays the animation at S+2.
 * A chest with an open loc that someone else opened during the delay is left alone.
 *
 * Ours: a logout while a chest opens keeps the key and gives no loot, as the save is written before the loot; the
 * locker and the quartz chest, which take the key first, give it back, or drop it under the player when it no longer fits.
 * The same goes for a player at 0 Hitpoints.
 */
const Data = require("./Data.KeyChests");
const Loot = require("./Loot.KeyChests");
const { ownsAnywhere } = require("../../quests/OwnedItems.Quests");
const { afterArrival, ignoreInputWhenDue } = require("../ArriveDelay");
const { hold } = require("../HeldOpen");

/** Set while a chest opens, so a second click can't open it twice with one key. */
const OPENING_ATTRIBUTE = "key-chests:opening";
/** How many times each chest has been opened, by chest key in key-chests.json. */
const OPENED_ATTRIBUTES = {
  brimstone: "key-chests:brimstone-opened",
  larranSmall: "key-chests:larran-small-opened",
  larranBig: "key-chests:larran-big-opened",
  elven: "key-chests:elven-opened",
  grubby: "key-chests:grubby-opened",
  zombiePirateLocker: "key-chests:zombie-pirate-locker-opened",
};
/** The Grubby Chest's "Open anyway (do not show this again)" choice. */
const GRUBBY_WARNING_OFF_ATTRIBUTE = "key-chests:grubby-warning-off";
const OPEN_CHEST_SOUND = 2402;
const SLAYER_CHEST_SOUNDS = { start: 1227, unlock: 52, loot: 51 };
const SLAYER_CHEST_START_DELAY = 5;
/** Poison severity per point of the first hit (Wiki: Poison). */
const SEVERITY_PER_HIT = 5;
const LOCKER_SOUNDS = { open: 58, loot: 51 };
/** [sound, delay], and the animation's delay (rsprox 1827). */
const GEM_CHEST = { unlock: [52, 10], loot: [[51, 15], [2582, 0]], animDelay: 10 };
/** The colour of "<name> received a drop: ..." (rsprox 820 and 821). */
const ANNOUNCE_COLOUR = "005f00";
/** Slot 2 of the equipment: the amulet of avarice notes a locker's loot (not its pre-roll). */
const AMULET_SLOT = 2;
const AMULET_OF_AVARICE = "wild_cave_amulet";

/** Players whose key the locker or the quartz chest has taken while its loot is still to come, with their chest. */
const takenKeys = new Map();

let api = null;
let core = null;

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

function later(ticks, action) {
  core.TaskManager.submit(new core.CountdownTask({}, ticks, action));
}

function opened(chest, player) {
  return Math.max(0, Number(player.getAttribute(OPENED_ATTRIBUTES[chest.key])) || 0);
}

function countMessage(chest, player) {
  const count = opened(chest, player);
  const colour = chest.count.colour;
  const times = count === 1 ? "once" : count.toLocaleString("en-US");
  const text = colour ? `<col=${colour}>${times}</col>` : times;
  return chest.count.message.replace("{count}", count === 1 ? text : `${text} times`);
}

function animate(player, seq, delay = 0) {
  player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId(seq), delay));
}

/**
 * Shows the chest open: its varbit, or its open loc for everyone in place of the closed one. In the
 * player's private area (the H.A.M. snipe) the open loc goes into that area over the map's chest,
 * which stays for everyone else. Returns the close, which puts back the closed loc in the area the
 * open one went into, unless that area is gone by then; null when another open of this chest still
 * shows it open (that one closes it).
 */
function showOpen(chest, player, object) {
  if (chest.varbitId != null) {
    player.getPacketSender().sendVarbit(chest.varbitId, 1);
    return () => player.getPacketSender().sendVarbit(chest.varbitId, 0);
  }
  const area = object.getPrivateArea?.() ?? player.getPrivateArea?.() ?? null;
  const location = object.getLocation().clone();
  if (core.ObjectManager.objectsAt(location).some((loc) => loc.getId() === chest.openLocId && loc.getPrivateArea() === area)) return null;
  const open = new core.GameObject(chest.openLocId, location.clone(), object.getType(), object.getFace(), area);
  hold(open);
  if (area) core.ObjectManager.register(open, true);
  else core.ObjectManager.replaceInPlace(object, open);
  return () => {
    if (area?.isDestroyed?.()) return;
    const closed = new core.GameObject(chest.locId, location.clone(), open.getType(), open.getFace(), area);
    if (area) core.ObjectManager.register(closed, true);
    else core.ObjectManager.replaceInPlace(open, closed);
  };
}

/** Whether the player is dead, or dying: a chest gives them nothing. */
function isDead(player) {
  return player.isDyingReturn?.() === true || (player.getHitpoints?.() ?? 1) <= 0;
}

/** False when the key is gone, or the player is: a logged-out player's save already holds the key, and a dead one keeps it. */
function holdsKey(chest, player) {
  return player.isRegistered?.() !== false && !isDead(player) && player.getInventory().contains(chest.keyId);
}

/** Takes one key, unless the chest leaves it (`keepsKey`); false when it is gone. */
function takeKey(chest, player) {
  if (!holdsKey(chest, player)) return false;
  if (!chest.keepsKey) player.getInventory().deleteNumber(chest.keyId, 1);
  return true;
}

function wearsAvarice(player) {
  const amulet = player.getEquipment?.()?.getItems?.()[AMULET_SLOT]?.getId?.();
  return amulet != null && amulet === core.CacheDefinitions.getObjId(AMULET_OF_AVARICE);
}

/** Rolls and gives the loot, counts the open and tells the listeners. */
function reward(chest, player, tell) {
  const rules = [];
  // "drops:chance" { player, source, rules }: a league's boosted drops for this chest's pre-rolls.
  if (chest.loot.preRolls.length) api.emitCustomEvent("drops:chance", { player, source: chest.name, rules });
  const drops = Loot.roll(chest, player.getSkillManager().getMaxLevel(core.Skill.FISHING), Math.random, rules);
  // "drops:rolled" { player, source, drops }: content may change the loot before it is given (a league's finished items).
  api.emitCustomEvent("drops:rolled", { player, source: chest.name, drops });
  if (chest.avariceNotes && wearsAvarice(player)) for (const entry of drops) if (!entry.preRoll) entry.noted = true;
  Loot.give(player, drops);
  if (chest.count) player.setAttribute(OPENED_ATTRIBUTES[chest.key], opened(chest, player) + 1);
  // What a chest says about its loot stands before the collection log's line (rsprox 820, 821).
  tell?.(drops);
  // `noLog`: items this chest gives that don't count towards the collection log (moon chest's splinters and huasca seeds).
  for (const { itemId, amount } of drops) {
    if (!chest.noLogIds?.has(itemId)) api.emitCustomEvent("collection-log:obtain", { player, itemId, amount });
  }
  if (chest.diaryTask) api.emitCustomEvent("diary:task", { player, ...chest.diaryTask });
  // "chests:opened" { player, chest }: a key chest opened, by its name (a league's "Open the Crystal Chest").
  api.emitCustomEvent("chests:opened", { player, chest: chest.name, key: chest.key });
  return drops;
}

/** Takes the key and gives the loot, with `tell` for its lines; null when the key is gone. */
function unlock(chest, player, tell) {
  return takeKey(chest, player) ? reward(chest, player, tell) : null;
}

/**
 * The Grubby Chest's picture box. Wiki Transcript:Grubby Chest: a shark and red dragonhide,
 * or the orange and blue egg sacs when an egg sac came up (the data's two pictures each).
 */
function showItemBox(chest, player, drops) {
  const bonus = drops.find((entry) => entry.bonus);
  const { DialogueChainBuilder, ItemStatementDialogue, DoubleItemStatementDialogue, EndDialogue } = core;
  const text = bonus ? chest.itemBox.bonus : chest.itemBox.plain;
  const pictures = (bonus ? chest.itemBox.bonusItems : chest.itemBox.plainItems)?.map((name) => core.CacheDefinitions.getObjId(name));
  const box = pictures?.length === 2 && pictures.every((id) => id != null)
    ? new DoubleItemStatementDialogue(0, pictures[0], pictures[1], text)
    : new ItemStatementDialogue(0, (bonus ?? drops[0]).itemId, text);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(box, new EndDialogue(1)));
}

function finish(player) {
  player.setAttribute(OPENING_ATTRIBUTE, false);
}

function sayLocked(chest, player) {
  if (chest.lockedSound) player.getPacketSender().sendSound(OPEN_CHEST_SOUND, 1, 0);
  if (!chest.lockedBox) return player.sendMessage(chest.locked);
  if (chest.gemChest) player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, chest.locked);
  const { DialogueChainBuilder, StatementDialogue, EndDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, chest.locked), new EndDialogue(1)));
}

function openChest(chest, player, object) {
  if (player.getAttribute(OPENING_ATTRIBUTE)) return;
  if (!player.getInventory().contains(chest.keyId)) return sayLocked(chest, player);
  if (chest.taken && chest.loot.always.every(({ itemId }) => ownsAnywhere(api, player, itemId))) return player.sendMessage(chest.taken);
  if (chest.freeSlots && player.getInventory().getFreeSlots() < chest.freeSlots.needs) {
    player.sendMessage(chest.freeSlots.message);
    return;
  }
  const warn = chest.warnSlots != null && player.getInventory().getFreeSlots() < chest.warnSlots && !player.getAttribute(GRUBBY_WARNING_OFF_ATTRIBUTE);
  if (warn) return warnLowSpace(chest, player, object);
  beginOpening(chest, player, object);
}

function beginOpening(chest, player, object) {
  if (player.getAttribute(OPENING_ATTRIBUTE)) return;
  player.setAttribute(OPENING_ATTRIBUTE, true);
  if (chest.slayerChest) openSlayerChest(chest, player, object);
  else if (chest.locker) openLocker(chest, player, object);
  else if (chest.gemChest) openGemChest(chest, player, object);
  else openTreasureChest(chest, player, object);
}

/** Wiki Transcript:Grubby Chest: under 11 free slots, a choice; what won't fit drops to the floor. */
function warnLowSpace(chest, player, object) {
  const open = () => beginOpening(chest, player, object);
  const openAndSilence = () => {
    player.setAttribute(GRUBBY_WARNING_OFF_ATTRIBUTE, true);
    open();
  };
  api.sendMultiChatboxPrompt(
    player,
    `You do require at least ${chest.warnSlots} spaces in your inventory to loot this chest.<br><col=ff0000>Any items you cannot hold will be dropped to the floor.</col>`,
    "Open anyway", open,
    "Open anyway (do not show this again)", openAndSilence,
    "Do not open", () => {},
  );
}

/** [sound, delay]: a chest's own open and loot sounds (the moon key chest's), else sound 2402 on opening. */
function playSound(player, sound) {
  if (sound) player.getPacketSender().sendSound(sound[0], 1, sound[1] ?? 0);
}

/** "You find 54 coins!" or "You find an emerald necklace!": one item of a chest's loot (`findLines`). */
function findLine({ itemId, amount }) {
  if (itemId === core.ItemIdentifiers.COINS) return `You find ${amount} coins!`;
  const name = String(core.ItemDefinition.forId(itemId).getName()).toLowerCase();
  return `You find ${/^[aeiou]/.test(name) ? "an" : "a"} ${name}!`;
}

/**
 * Poisons the player and starts the wait for the next poison hit again, so chest after chest keeps it off (Wiki, Sinister
 * chest: repeated keys stall the poison). Venom and a protected player's antipoison clock are left alone.
 */
function poison(chest, player) {
  core.CombatFactory.poisonEntity(player, chest.poison * SEVERITY_PER_HIT);
  const clock = player.getCombat().getPoisonClock();
  if (player.isPoisoned() && !player.isVenomed() && clock.finished()) clock.resetPhase();
}

/** busy (12393) while a `busy` chest opens: on from the unlock to the tick it closes (rsprox 1149, Elven chest only;
 * the crystal and brimstone recordings 2963, 2962 never set it). */
function setBusy(chest, player, on) {
  if (chest.busy) player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId("busy"), on ? 1 : 0);
}

function openTreasureChest(chest, player, object) {
  const done = () => { setBusy(chest, player, false); finish(player); };
  setBusy(chest, player, true);
  animate(player, "human_openchest", chest.animDelay ?? 0);
  playSound(player, chest.sounds ? chest.sounds.open : [OPEN_CHEST_SOUND, 0]);
  if (!chest.itemBox && chest.unlockLine) player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, chest.unlockLine);
  later(1, () => {
    if (!holdsKey(chest, player)) return done();
    if (chest.gasLine) player.sendMessage(chest.gasLine);
    if (chest.poison) poison(chest, player);
    // The line goes out before the key and the loot change the inventory (rsprox 2963, 2962, 1149).
    if (!chest.itemBox && chest.lootLine) player.sendMessage(chest.lootLine);
    const drops = unlock(chest, player, (loot) => {
      if (chest.announceWithin) announce(chest, player, object, loot);
      if (chest.trackerNpcId != null) trackLoot(chest, player, loot);
    });
    if (!drops) return done();
    if (chest.findLines) for (const drop of drops) player.sendMessage(findLine(drop));
    playSound(player, chest.sounds?.loot);
    if (chest.itemBox) showItemBox(chest, player, drops);
    if (chest.count && chest.countWithLoot) player.sendMessage(countMessage(chest, player));
    const close = showOpen(chest, player, object);
    later(chest.openTicks ?? 1, () => {
      close?.();
      if (chest.count && !chest.countWithLoot) player.sendMessage(countMessage(chest, player));
      done();
    });
  });
}

/** "<name> received a drop: 183 x Gold ore" */
function dropLine(player, { itemId, amount }) {
  const name = core.ItemDefinition.forId(itemId).getName();
  return `<col=${ANNOUNCE_COLOUR}>${player.getDisplayName()} received a drop: ${amount > 1 ? `${amount.toLocaleString("en-US")} x ${name}` : name}</col>`;
}

/** The brimstone chest's loot is Konar's in the client's loot tracker, a note as a note (rsprox 2962 t131). */
function trackLoot(chest, player, drops) {
  const items = drops.map((drop) => [Loot.givenId(drop), drop.amount]);
  api.emitCustomEvent("loot-tracker:add-npc", { player, npcId: chest.trackerNpcId, items });
}

/**
 * The loot, to everyone within `announceWithin` tiles of the chest, on any floor. With `valuableInstead` the opener reads
 * "Valuable drop" in its place where their loot notifications have one (the brimstone chest: rsprox 819, 820, 821).
 */
function announce(chest, player, object, drops) {
  const at = object.getLocation();
  const near = [...core.World.getPlayers()].filter((other) => other && other.getPrivateArea() === player.getPrivateArea()
    && Math.max(Math.abs(other.getLocation().getX() - at.getX()), Math.abs(other.getLocation().getY() - at.getY())) <= chest.announceWithin);
  for (const drop of drops) {
    for (const other of near) if (other !== player || !chest.valuableInstead) other.sendMessage(dropLine(player, drop));
  }
  if (chest.valuableInstead) {
    const unnoticed = (drop) => player.sendMessage(dropLine(player, drop));
    const request = { player, drops, unnoticed, answered: false };
    api.emitCustomEvent("drops:notices", request);
    if (!request.answered) drops.forEach(unnoticed); // a world without the notifications
  }
}

function openSlayerChest(chest, player, object) {
  animate(player, "human_pickuptable");
  player.getPacketSender().sendSound(SLAYER_CHEST_SOUNDS.start, 1, SLAYER_CHEST_START_DELAY);
  later(1, () => {
    if (!holdsKey(chest, player)) return finish(player);
    player.getPacketSender().sendSound(SLAYER_CHEST_SOUNDS.unlock, 1, 0);
    const close = showOpen(chest, player, object);
    later(1, () => {
      if (holdsKey(chest, player)) player.getPacketSender().sendSound(SLAYER_CHEST_SOUNDS.loot, 1, 0);
      unlock(chest, player, (drops) => {
        if (chest.announceWithin) announce(chest, player, object, drops);
        player.sendMessage(countMessage(chest, player));
        // "Valuable drop", after the count (rsprox 820, 821).
        api.emitCustomEvent("drops:received", { player, source: chest.name, drops });
      });
      close?.();
      finish(player);
    });
  });
}

/** "You loot the locker and receive 4 x Blighted super restore(4)." */
function lootMessage(chest, drops) {
  const loot = drops.map(({ itemId, amount }) => `${amount.toLocaleString("en-US")} x ${core.ItemDefinition.forId(itemId).getName()}`).join(", ");
  return chest.lootMessage.replace("{loot}", loot);
}

function openLocker(chest, player, object) {
  const sounds = player.getPacketSender();
  animate(player, "human_openchest");
  sounds.sendSound(LOCKER_SOUNDS.open, 1, 0);
  later(1, () => {
    if (!takeKey(chest, player)) return finish(player);
    takenKeys.set(player, chest);
    const close = showOpen(chest, player, object);
    later(1, () => {
      animate(player, "human_openchest");
      later(1, () => {
        // The key went back to the player: the locker only closes.
        if (!usesTakenKey(player)) {
          close?.();
          return finish(player);
        }
        sounds.sendSound(LOCKER_SOUNDS.loot, 1, 0);
        const drops = reward(chest, player);
        player.sendMessage(lootMessage(chest, drops));
        player.sendMessage(countMessage(chest, player));
        // "drops:received" { player, source, drops }: loot given by something other than a kill (the loot notifications).
        api.emitCustomEvent("drops:received", { player, source: chest.name, drops });
        close?.();
        finish(player);
      });
    });
  });
}

/** The Ancient Vault's chest: "You open the chest and find 400 gold ores inside!", in the chat and in a box of the item. */
function openGemChest(chest, player, object) {
  if (!takeKey(chest, player)) return finish(player);
  takenKeys.set(player, chest);
  animate(player, "human_openchest", GEM_CHEST.animDelay);
  playSound(player, GEM_CHEST.unlock);
  later(1, () => {
    // The quartz went back to the player: the chest stays shut.
    if (!usesTakenKey(player)) return finish(player);
    const drops = reward(chest, player);
    const [{ itemId, amount }] = drops;
    // Without a wording of its own (a league's finished item) it is named as the locker names its loot.
    const found = chest.loot.main.find((entry) => entry.items[0].itemId === itemId)?.found
      ?? `${amount} x ${core.ItemDefinition.forId(itemId).getName()}`;
    const text = chest.lootLine.replace("{loot}", found);
    player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, text);
    for (const sound of GEM_CHEST.loot) playSound(player, sound);
    const { DialogueChainBuilder, ItemStatementDialogue, EndDialogue } = core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text), new EndDialogue(1)));
    const close = showOpen(chest, player, object);
    later(1, () => {
      close?.();
      finish(player);
    });
  });
}

/** Gives back a key whose loot is still to come: before the player is saved, or when they are dead. */
function returnTakenKey(player) {
  const chest = takenKeys.get(player);
  if (!chest) return;
  takenKeys.delete(player);
  Loot.give(player, [{ itemId: chest.keyId, amount: 1 }]);
}

/** Uses up the key the chest has taken; false when it has gone back to the player, as it does here to a dead one. */
function usesTakenKey(player) {
  if (isDead(player)) returnTakenKey(player);
  return takenKeys.delete(player);
}

function returnKeyOnLogout({ player }) {
  returnTakenKey(player);
}

/** A shutdown saves the players without logging them out. */
function returnKeysOnShutdown() {
  for (const player of [...takenKeys.keys()]) returnTakenKey(player);
}

/**
 * The chest this interaction is on: by loc id first (the Taverley and sinister chests are each a "Closed chest", the
 * moon key chest a plain "Chest"), then by name (the varbit chests' multilocs). The Ancient Vault's chest has an entry for
 * each quartz: the one used on it, else the first in the data that the player carries (ours: live's choice isn't recorded).
 */
function chestFor(event) {
  const name = (event.definition ?? core.ObjectDefinition.forPlayer(event.objectId, event.player))?.getName?.();
  const { chests } = Data.get();
  const here = chests.filter((chest) => chest.locId === event.objectId);
  if (here.length > 1) {
    return here.find((chest) => chest.keyId === event.itemId)
      ?? here.find((chest) => event.player.getInventory().contains(chest.keyId)) ?? here[0];
  }
  return here[0] ?? chests.find((chest) => chest.name === name) ?? null;
}

/** Runs `action` (opening, by default) on the chest after the arrive delay. */
function open(event, action = openChest) {
  const chest = chestFor(event);
  if (!chest || (chest.openLocId != null && event.objectId !== chest.locId)) return false;
  const { player, object } = event;
  afterArrival(core, player, () => {
    // Opened by someone else during the delay (its open loc stands there now): nothing happens.
    if (chest.openLocId != null && !core.MapObjects.stillStands(player, object.getId(), object.getLocation(), object, true)) return;
    action(chest, player, object);
  });
}

function check(event) {
  const chest = chestFor(event);
  if (!chest?.count) return false;
  event.player.sendMessage(countMessage(chest, event.player));
}

/**
 * A key used on its chest opens it; another chest's key finds it locked, whatever else the player carries (Ours: as Open
 * does without the key, the H.A.M. small chests' keys on each other's chests); any other item falls through.
 */
function useKey(event) {
  const chest = chestFor(event);
  if (!chest) return false;
  if (event.itemId === chest.keyId) return open(event);
  if (!Data.get().chests.some((other) => other.keyId === event.itemId)) return false;
  return open(event, (_, player) => {
    if (!player.getAttribute(OPENING_ATTRIBUTE)) sayLocked(chest, player);
  });
}

/** [object name, the option that opens it]. */
const CHEST_OPTIONS = [
  ["Closed chest", "Open"],
  ["Brimstone chest", "Unlock"],
  ["Larran's small chest", "Unlock"],
  ["Larran's big chest", "Unlock"],
  ["Elven Crystal Chest", "Open"],
  ["Grubby Chest", "Open"],
  ["Zombie Pirate's Locker", "Open"],
  ["Chest", "Open"],
  ["Chest", "Unlock"],
  ["Small chest", "Open"],
  ["Guildmaster's chest", "Open"],
];
const KEYS = [
  ["Crystal key", "Closed chest"],
  ["Sinister key", "Closed chest"],
  ["Brimstone key", "Brimstone chest"],
  ["Larran's key", "Larran's small chest"],
  ["Larran's key", "Larran's big chest"],
  ["Enhanced crystal key", "Elven Crystal Chest"],
  ["Grubby key", "Grubby Chest"],
  ["Zombie pirate key", "Zombie Pirate's Locker"],
  ["Moon key", "Chest"],
  ["Steel key", "Small chest"],
  ["Bronze key", "Small chest"],
  ["Silver key", "Small chest"],
  ["Iron key", "Small chest"],
  ["Blood quartz", "Chest"],
  ["Ice quartz", "Chest"],
  ["Shadow quartz", "Chest"],
  ["Smoke quartz", "Chest"],
  ["Apatura's key", "Guildmaster's chest"],
];

function attach(pluginApi) {
  ignoreInputWhenDue(pluginApi);
  for (const [name, option] of CHEST_OPTIONS) pluginApi.onObjectInteraction(name, { [option]: open, Check: check });
  for (const [key, chest] of KEYS) pluginApi.onItemOnObject(key, chest, useKey);
  for (const attribute of Object.values(OPENED_ATTRIBUTES)) pluginApi.persistAttribute(attribute, 0);
  pluginApi.persistAttribute(GRUBBY_WARNING_OFF_ATTRIBUTE, false);
  pluginApi.onPlayerLogout(returnKeyOnLogout);
  pluginApi.onServerShutdown(returnKeysOnShutdown);
}

module.exports = { init, attach, openChest, countMessage, lootMessage, showItemBox, OPENING_ATTRIBUTE, OPENED_ATTRIBUTES };
