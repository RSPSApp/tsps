/**
 * The Shade Catacombs, as recorded (rsprox 227/01858 [15240]-[15298]; shades-of-mortton.json
 * `catacombs`, `chests`):
 * - the hillside's wooden doors: "You use your Shade key to unlock the door.", they swing open and
 *   the player is inside 2 ticks later; the key is kept; a player who walked up waits out the arrive
 *   delay first (in reach at 15238, unlocked at 15240), and varbit busy is set until inside; without one "The door seems locked. Perhaps
 *   you need a key." (local 1003264 t1417);
 * - a tomb door of a metal opens to a key of that metal or better ("You open the ominous tomb
 *   door."; back the other way needs none: "You walk back through the ominous door."), else "You
 *   need a key to open this door.";
 * - a chest opens to its own key (metal and trim): the key dissolves, the treasure and coins, then
 *   "You find N doses of swamp paste at the bottom of the chest."; the chest stands open 4 ticks.
 *   With another key: "You don't have the correct key. You need a <metal> key with a <colour>
 *   trim to open this chest."
 * Wiki: legacy red-key tables for other metals; silver uses Rewards.ShadesOfMortton\n * (see docs/shades-silver-rewards.md). One main reward, then coins for what remains; coins
 * of (roll - the loot's value) / 3.
 */
const Common = require("./Common.ShadesOfMortton");
const Rewards = require("./Rewards.ShadesOfMortton");
const awardClue = require("../../treasuretrails/Award.ClueCapacity");
const LocRevert = require("../../objects/LocRevert");
const ArriveDelay = require("../../objects/ArriveDelay");

const COINS = 995;
const SWAMP_PASTE = "swamppaste";
const BUSY_VARBIT = 12393;
/** A wall's facing to the step through it: west, north, east, south. */
const THROUGH = [[-1, 0], [0, 1], [1, 0], [0, -1]];

const cat = () => Common.data.catacombs;
const spam = (player, name) => player.getPacketSender().sendTypedMessage(Common.core.ChatType.SPAM, Common.message(name));
const sound = (player, id) => player.getPacketSender().sendSound?.(id, 100, 0);

function swap(object, toName, ticks) {
  const { GameObject, ObjectManager } = Common.core;
  const open = new GameObject(Common.locId(toName), object.getLocation().clone(), object.getType(), object.getFace(), object.getPrivateArea?.() ?? null);
  // A loc registered over another of its type on the tile replaces it, and back again.
  ObjectManager.register(open, true);
  Common.later(ticks, () => ObjectManager.register(object, true));
}

// ---------------------------------------------------------------- the entrance

/** The leaf called `name`, if it stands shut on this tile. */
function shutLeaf(name, x, y, like) {
  const { MapObjects, Location } = Common.core;
  return MapObjects.get(Common.locId(name), new Location(x, y, like.getLocation().getZ()), like.getPrivateArea?.() ?? null);
}

/** Puts the open leaf in the shut one's place for 2 ticks. */
function swapDoor(leaf, name) {
  const { GameObject, ObjectManager } = Common.core;
  const open = new GameObject(Common.locId(cat().openDoors[name]), leaf.getLocation().clone(), leaf.getType(), leaf.getFace(), leaf.getPrivateArea?.() ?? null);
  ObjectManager.replaceInPlace(leaf, open);
  LocRevert.swapped(Common.core, leaf, open, 2);
}

/**
 * Both leaves swing open for 2 ticks, whichever was clicked (rsprox.com ea2716803db74e4eaff10031ee015b01 t54-t56).
 * They are open already when another player unlocked them on the same tick: then this changes nothing.
 */
function swingOpen(object, name) {
  const x = object.getLocation().getX(), y = object.getLocation().getY();
  const clicked = shutLeaf(name, x, y, object);
  if (!clicked) return;
  swapDoor(clicked, name);
  const otherName = cat().entranceDoors.find((n) => n !== name);
  const other = THROUGH.map(([dx, dy]) => shutLeaf(otherName, x + dx, y + dy, object)).find(Boolean);
  if (other) swapDoor(other, otherName);
}

/** Still in the world, alive, and on the tile the door was unlocked from, not teleporting away. */
function stillAt(player, tile) {
  return player.isRegistered?.() !== false && (player.getHitpoints?.() ?? 1) > 0 &&
    !player.isTeleportingReturn?.() && !player.getMovementQueue?.()?.isMovementBlocked?.() && player.getLocation().equals(tile);
}

function entrance({ player, object }) {
  const names = cat().entranceDoors;
  const name = names.find((n) => Common.locId(n) === object?.getId?.());
  if (!name) return false;
  ArriveDelay.afterArrival(Common.core, player, () => unlock(player, object, name));
  return true;
}

function unlock(player, object, name) {
  if (!Common.bestKey(player)) {
    player.sendMessage(Common.message("locked"));
    sound(player, cat().sounds.locked);
    return;
  }
  const busy = (value) => player.getPacketSender().sendVarbit(BUSY_VARBIT, value);
  busy(1);
  spam(player, "keyUnlock");
  player.performAnimation?.(new Common.core.Animation(cat().unlockAnimation));
  sound(player, cat().sounds.locked);
  const tile = player.getLocation().clone();
  Common.later(1, () => {
    if (!stillAt(player, tile)) return busy(0);
    swingOpen(object, name);
    sound(player, cat().sounds.ironDoor);
    Common.later(1, () => {
      busy(0);
      if (stillAt(player, tile)) player.moveTo(new Common.core.Location(...cat().inside));
    });
  });
}

// ---------------------------------------------------------------- the tomb doors

function tombDoor({ player, object }) {
  const name = object?.getDefinition?.()?.getName?.() ?? "";
  const metal = cat().doors[name];
  if (!metal) return false;
  const door = object.getLocation();
  const here = player.getLocation();
  const exit = cat().exit;
  if (object.getId() === Common.locId(exit.loc) && door.equals(new Common.core.Location(...exit.at))) {
    // The north door leaves the map; the other bronze doors connect rooms.
    if (!here.isWithinDistance(door, 1) || here.getY() > door.getY()) return true;
    spam(player, "leave");
    sound(player, cat().sounds.ironDoor);
    player.moveTo(new Common.core.Location(...exit.outside));
    return true;
  }
  const [dx, dy] = THROUGH[object.getFace() & 3];
  const beyond = here.getX() === door.getX() + dx && here.getY() === door.getY() + dy;
  if (beyond) {
    // Coming back the other way needs no key.
    player.sendMessage(Common.message("tombDoorBack"));
    sound(player, cat().sounds.door);
    player.moveTo(new Common.core.Location(door.getX(), door.getY(), door.getZ()));
    return true;
  }
  const key = Common.bestKey(player);
  if (!key || Common.tier(key.metal) < Common.tier(metal)) {
    player.sendMessage(Common.message("needKey"));
    return true;
  }
  player.sendMessage(Common.message("tombDoor"));
  sound(player, cat().sounds.door);
  player.moveTo(new Common.core.Location(door.getX() + dx, door.getY() + dy, door.getZ()));
  return true;
}

// ---------------------------------------------------------------- the chests

function chestOf(object) {
  const name = Common.core.CacheDefinitions.getLocNames().get(object?.getId?.()) ?? "";
  const match = /^shadechest_([a-z]+)_([a-z]+)$/.exec(name);
  return match ? { metal: match[1], colour: match[2] } : null;
}

function openChestName({ metal, colour }) {
  return Common.locId(`shadechestopen_${metal}_${colour}`) != null ? `shadechestopen_${metal}_${colour}` : "shadelairchestopen";
}

const value = (id) => Number(Common.core.CacheDefinitions.getItem(id)?.price) || 0;

/**
 * One roll on the metal's table (its weights over the page's denominator), or nothing. A clue is the plain scroll
 * with its `tier`: settle() decides on it as the chest opens.
 */
function rollLoot(metal, player, colour = "bloodred") {
  if (metal === "silver") {
    if (!player) throw new Error("Silver chest loot requires player context");
    return Rewards.rollSilver(player, colour);
  }
  const { denominator, items } = Common.data.chests.loot[metal];
  let roll = Math.random() * denominator;
  for (const [id, min, max, weight, name] of items) {
    if (roll < weight) {
      const tier = /^Clue scroll \((\w+)\)$/.exec(name)?.[1];
      return { id, amount: Common.randomInt(min, max), ...(tier && { tier }) };
    }
    roll -= weight;
  }
  return null;
}

const rollCoins = (metal) => Common.randomInt(...Common.data.chests.coinRolls[metal]);

/** Wiki: coins are what the roll leaves over the loot's value, a third of it. */
function coinsFor(metal, loot, roll = rollCoins(metal)) {
  const worth = loot ? value(loot.id) * loot.amount : 0;
  return worth >= roll ? 0 : Math.floor((roll - worth) / Common.data.chests.coinDivisor);
}

function give(player, id, amount) {
  const inventory = player.getInventory();
  const stacks = Common.core.ItemDefinition.forId(id)?.isStackable?.() === true;
  if (stacks || amount === 1) inventory.add(new Common.core.Item(id, amount));
  else for (let i = 0; i < amount; i++) inventory.add(new Common.core.Item(id, 1));
}

/**
 * Whether every reward fits: the new slots against the free ones, and a stack the inventory
 * already holds against its cap (add() would clamp the surplus away, after the key is gone).
 */
function fits(inventory, rewards) {
  // Keys don't stack, so the one that dissolves always frees exactly one slot, spares or not.
  let room = inventory.getFreeSlots() + 1;
  for (const [id, amount] of rewards) {
    const stacks = Common.core.ItemDefinition.forId(id)?.isStackable?.() === true;
    if (!stacks) {
      room -= amount;
    } else if (inventory.getAmount(id) > 0) {
      if (inventory.getAddableAmount(new Common.core.Item(id, amount)) < amount) return false;
    } else {
      room -= 1;
    }
  }
  return room >= 0;
}

/** Zealots still standing, by the player who raised them (server hygiene: removed at logout). */
const zealots = new Map();

/**
 * Wiki: a chest opened in the catacombs raises an Undead Zealot 1 time in 20, fought by the
 * opener alone (an owner, so anyone else is refused; not hidden from others, nor made multi-combat).
 */
function raiseZealot(player, object) {
  const { npc, chance } = Common.data.zealot;
  if (Math.random() >= chance) return;
  const at = object.getLocation();
  const raised = Common.api.spawnNpc({ id: Common.npcId(npc), x: at.getX(), y: at.getY(), z: at.getZ(), owner: player, wanderRadius: 0 });
  if (!raised) return;
  const standing = (zealots.get(player) ?? []).filter((z) => z.isRegistered?.());
  zealots.set(player, [...standing, raised]);
}

/** A zealot left alive when its opener logs out would stay in the world for good, unreachable. */
function forgetZealots({ player }) {
  for (const zealot of zealots.get(player) ?? []) Common.api.removeNpc(zealot);
  zealots.delete(player);
}

function talk(player, pages) {
  const { DialogueChainBuilder, ItemStatementDialogue, ActionDialogue } = Common.core;
  const manager = player.getDialogueManager();
  const chain = new DialogueChainBuilder();
  pages.forEach(([text, itemId], index) => chain.add(new ItemStatementDialogue(index, itemId, text)));
  chain.add(new ActionDialogue(pages.length, { execute: () => { manager.reset(); player.getPacketSender().sendInterfaceRemoval(); } }));
  manager.startDialogues(chain);
}

/** The roll a chest without room for its reward holds for its key, by metal and trim, until it is opened. */
const ATTR_KEPT = "shades-of-mortton:chest-rewards";

const kept = (player) => player.getAttribute?.(ATTR_KEPT) ?? {};

function rollChest(player, { metal, colour }) {
  const loot = rollLoot(metal, player, colour);
  const [pasteLow, pasteHigh] = Common.data.chests.swampPaste[metal];
  return {
    loot, coinRoll: rollCoins(metal), paste: Common.randomInt(pasteLow, pasteHigh),
    secondary: metal === "silver" ? Rewards.rollSecondary(player) : null,
  };
}

/**
 * What a roll gives as the chest opens. A kept roll may be older than the player's other rewards, so a clue is
 * checked against the cap here, a first book already received is its runescroll, and a Flamtaer bag already owned
 * is the paste. Ours: a clue past the cap leaves only the coins and paste.
 */
function settle(player, metal, { loot: rolled, coinRoll, paste, secondary }) {
  let loot = rolled;
  let missed = null;
  if (rolled?.tier) {
    const id = awardClue(Common.api, player, rolled.tier, rolled.id, () => { missed = rolled.tier; });
    loot = id === null ? null : { id, amount: rolled.amount };
  } else if (rolled?.receivedAttribute) {
    const book = Rewards.BOOKS.find(({ received }) => received === rolled.receivedAttribute);
    if (Rewards.hasBook(player, book)) loot = { id: Common.objId(book.scroll), amount: 1 };
  }
  return {
    loot, missed, coins: coinsFor(metal, loot, coinRoll), paste,
    secondary: secondary && !Rewards.owns(player, secondary.id) ? secondary : null,
  };
}

function chest({ player, object }) {
  const found = chestOf(object);
  if (!found) return false;
  const keyId = Common.objId(`shadekey_${found.metal}_${found.colour}`);
  const inventory = player.getInventory();
  if (keyId == null || inventory.getAmount(keyId) <= 0) {
    const colour = Common.data.keyColours[found.colour] ?? found.colour;
    player.sendMessage(Common.message("wrongKey", { metal: found.metal, colour }));
    sound(player, cat().sounds.locked);
    return true;
  }
  const key = `${found.metal}_${found.colour}`;
  const { [key]: waiting, ...others } = kept(player);
  const roll = waiting ?? rollChest(player, found);
  const { loot, missed, coins, paste, secondary } = settle(player, found.metal, roll);
  // Use noted ids only for delivery; coins use the unnoted item's value.
  const lootId = loot?.noted ? Common.core.ItemDefinition.forId(loot.id).getNoteId() : loot?.id;
  const extra = secondary ?? { id: Common.objId(SWAMP_PASTE), amount: paste };
  const rewards = [loot && [lootId, loot.amount], coins > 0 && [COINS, coins], [extra.id, extra.amount]].filter(Boolean);
  if (!fits(inventory, rewards)) {
    player.setAttribute(ATTR_KEPT, { ...others, [key]: roll });
    player.sendMessage(Common.message("noRoom"));
    return true;
  }
  inventory.delete(keyId, 1);
  if (waiting) player.setAttribute(ATTR_KEPT, others);
  if (missed) Common.api.emitCustomEvent("treasure-trails:missed-clue", { player, tier: missed });
  if (loot) {
    give(player, lootId, loot.amount);
    if (loot.receivedAttribute) player.setAttribute(loot.receivedAttribute, true);
    Common.api.emitCustomEvent("collection-log:obtain", { player, itemId: loot.id, amount: loot.amount });
  }
  if (coins > 0) give(player, COINS, coins);
  give(player, extra.id, extra.amount);
  if (secondary) Common.api.emitCustomEvent("collection-log:obtain", { player, itemId: extra.id, amount: extra.amount });
  inventory.refreshItems?.();
  sound(player, cat().sounds.chest);
  swap(object, openChestName(found), Common.data.chests.openTicks);
  raiseZealot(player, object);
  const treasure = coins > 0 ? Common.message("treasure", { coins }) : Common.message("noTreasureCoins");
  const pages = [[treasure, loot?.id ?? COINS]];
  // No fabricated bag dialogue: the inventory and collection log show its receipt.
  if (!secondary) pages.push([Common.message("swampPaste", { paste }), Common.objId(SWAMP_PASTE)]);
  talk(player, pages);
  // "chest:opened" { player, objectId }: the catacombs chest really gave its key's loot, for a league's
  // "Open a Bronze/Black/Gold Chest". The wrong-key and no-room refusals return above without it.
  Common.api.emitCustomEvent("chest:opened", { player, objectId: object.getId() });
  return true;
}

/**
 * Wiki: bleached bones offered on the Altar of the Damned restore full Prayer (no experience; the
 * bone is read as consumed). Only the effect is established: no animation, sound or line was
 * recorded, so none is made up. The bones must still be held on arrival (the walk can outlast a
 * drop), and at full Prayer the event is left to the engine, which consumes nothing.
 */
function bonesOnAltar(event) {
  const { player, object, itemId } = event;
  const { altar, bones } = Common.data.zealot;
  if ((object?.getId?.() ?? event.objectId) !== Common.locId(altar) || itemId !== Common.objId(bones)) return;
  const inventory = player.getInventory();
  if (inventory.getAmount(itemId) < 1) return;
  const skills = player.getSkillManager();
  const { Skill } = Common.core;
  if (skills.getCurrentLevel(Skill.PRAYER) >= skills.getMaxLevel(Skill.PRAYER)) return;
  event.handled = true;
  inventory.delete(itemId, 1);
  inventory.refreshItems?.();
  skills.setCurrentLevels(Skill.PRAYER, skills.getMaxLevel(Skill.PRAYER));
  skills.updateSkill(Skill.PRAYER);
}

function attachCatacombs(api) {
  api.persistAttribute(ATTR_KEPT);
  api.onItemOnObject(bonesOnAltar);
  api.onPlayerLogout(forgetZealots);
  ArriveDelay.ignoreInputWhenDue(api);
  api.onObjectInteraction("Wooden doors", { Open: entrance });
  for (const name of Object.keys(Common.data.catacombs.doors)) api.onObjectInteraction(name, { Open: tombDoor });
  for (const metal of Common.data.keyMetals) {
    api.onObjectInteraction(`${metal.charAt(0).toUpperCase()}${metal.slice(1)} Chest`, { Open: chest });
  }
}

module.exports = { attachCatacombs, bonesOnAltar, raiseZealot, forgetZealots, entrance, tombDoor, chest, rollLoot, coinsFor, chestOf };
