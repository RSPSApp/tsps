"use strict";

/**
 * Verzik Vitur's vault: the monumental chests, their loot interface, the teleport crystal out,
 * and the Rewards Chest outside the bank in Ver Sinhaza for loot left behind.
 *
 * Wiki (Monumental chest):
 * - One chest per player, an arrow over the player's own; a unique makes it glow purple.
 * - Without deaths a unique comes 1 time in 9.1 for the whole team, whatever its size; dying
 *   lowers the chance. It goes to one player, weighted by deaths and damage dealt to the bosses.
 *   Weights: hilt 8/19, rapier, sanguinesti staff and the three Justiciar pieces 2/19 each,
 *   scythe 1/19. A unique replaces the common loot.
 * - Otherwise three rolls of the common table (vials of blood 2/30, the rest 1/30 each), with
 *   non-stackables noted; deaths lower the amounts for everyone. A player with no contribution
 *   gets a cabbage and a message.
 * - Tertiaries, scaled by the player's own performance: an elite clue (3/25), Lil' Zik (1/650).
 * - Unclaimed loot can be claimed from the chest outside the bank in Ver Sinhaza; it is lost
 *   on logging out. Players also report it lost on starting another raid, so entering one
 *   clears it too. Lil' Zik is delivered first rather than lost.
 * Cache: the chests (33086-33090), each a multiloc on its varbit (6450-6454): 0 someone else's,
 * 1 someone else's with a unique, 2 the player's, 3 the player's with a unique; opened 32994
 * (41746 with a unique). Interface 23: Bank-all (6), Take-all (8), Discard-all (10), the items
 * (12). The Rewards Chest (41437) shows on varbit 11958.
 * Captured: the loot interface (23), "Your completed Theatre of Blood count is: N.".
 * Estimates: the chests' tiles and order (party slot), their facing, the player's opening
 * animation (536), inventory 612 for the loot.
 * Inventory 612 has six slots in the cache, but a Hard Mode roll in the target time can hold
 * seven items (three commons, the clue, the dust and both kits). The Wiki gives no rule, so the
 * interface shows the first six; Bank-all, Take-all and Discard-all act on those, and the rest
 * move into view as slots empty (our handling; the line saying so is our wording).
 * Estimates (the Wiki gives no formula): each death costs a fifth of a player's share - of the
 * unique chance (averaged over the team), of the unique weighting (with damage dealt), of the
 * common amounts (averaged) and of their tertiary odds; Rewards Chest varbit values (0 empty,
 * 1 loot waiting).
 * Collection log: opening the loot interface logs what is in it (as the Tombs' sarcophagus
 * does); Lil' Zik is logged through the pet delivery.
 */

const Shared = require("./Shared.TheatreOfBlood");
const Raid = require("./RaidState.TheatreOfBlood");
const awardClue = require("../../treasuretrails/Award.ClueCapacity");

const ATTR_LOOT = "tob:loot";
const INTERFACE = 23;
const LOOT_INVENTORY = 612;
const LOOT_SLOTS = 6;
const COMPONENT = { BANK_ALL: 6, TAKE_ALL: 8, DISCARD_ALL: 10, ITEMS: 12 };
const ITEMS_UID = (INTERFACE << 16) | COMPONENT.ITEMS;
const SCRIPT_ITEM_OPS = 149;
const EMPTY_MESSAGE = "Your reward chest is empty.";
const OPS = (1 << 1) | (1 << 10);
const OPEN_ANIMATION = 536;

const CHEST_BASE = { x: 3200, y: 4288 };
const CHESTS = [[33, 42], [40, 39], [26, 39], [26, 35], [40, 35]].map(([x, y], slot) => ({
  id: 33086 + slot, varbit: 6450 + slot, x: CHEST_BASE.x + x, y: CHEST_BASE.y + y, z: 0, face: x === 40 ? 1 : x === 26 ? 3 : 0,
}));
const CHEST_STATE = { OTHERS: 0, OTHERS_UNIQUE: 1, MINE: 2, MINE_UNIQUE: 3 };
const OPENED = { REGULAR: 32994, UNIQUE: 41746 };
const CLAIM_CHEST = { id: 41437, varbit: 11958 };
/** "Message (Theatre of Blood)", the Wiki's id. */
const DEADWEIGHT_MESSAGE = 22475;

/**
 * By mode (Wiki, Monumental chest; Hard Mode): Entry has no uniques or pet, and 80% less common
 * loot; Hard has 1/7.7, the hilt's weight down by one, 15% more common loot and 15% more within
 * the target time, whose tertiaries (dust, kits) need the target met. Clue: 1/25, 3/25, 3.5/25.
 */
const LOOT_BY_MODE = {
  entry: { unique: 0, hilt: 8, common: 0.2, clue: 1 / 25, pet: 0 },
  normal: { unique: 1 / 9.1, hilt: 8, common: 1, clue: 3 / 25, pet: 1 / 650 },
  hard: { unique: 1 / 7.7, hilt: 7, common: 1.15, targetCommon: 1.3, clue: 3.5 / 25, pet: 1 / 500, dust: 1 / 275, sanguineKit: 1 / 150, holyKit: 1 / 100 },
};
const DEATH_PENALTY = 0.2;
const COMMON_ROLLS = 3;

function uniqueTable(I, hilt = 8) {
  return [
    [I.AVERNIC_DEFENDER_HILT, hilt], [I.GHRAZI_RAPIER, 2], [I.SANGUINESTI_STAFF_UNCHARGED_, 2],
    [I.JUSTICIAR_FACEGUARD, 2], [I.JUSTICIAR_CHESTGUARD, 2], [I.JUSTICIAR_LEGGUARDS, 2],
    [I.SCYTHE_OF_VITUR_UNCHARGED_, 1],
  ];
}

/** [item, weight out of 30, min, max] */
function commonTable(I) {
  return [
    [I.VIAL_OF_BLOOD_2, 2, 45, 60], [I.DEATH_RUNE, 1, 500, 600], [I.BLOOD_RUNE, 1, 500, 600],
    [I.SWAMP_TAR, 1, 500, 600], [I.COAL, 1, 500, 600], [I.GOLD_ORE, 1, 300, 360],
    [I.MOLTEN_GLASS, 1, 200, 240], [I.ADAMANTITE_ORE, 1, 130, 156], [I.RUNITE_ORE, 1, 60, 72],
    [I.WINE_OF_ZAMORAK, 1, 50, 60], [I.POTATO_CACTUS, 1, 50, 60], [I.GRIMY_CADANTINE, 1, 50, 60],
    [I.GRIMY_AVANTOE, 1, 40, 48], [I.GRIMY_TOADFLAX, 1, 37, 44], [I.GRIMY_KWUARM, 1, 36, 43],
    [I.GRIMY_IRIT_LEAF, 1, 34, 40], [I.GRIMY_RANARR_WEED, 1, 30, 36], [I.GRIMY_SNAPDRAGON, 1, 27, 32],
    [I.GRIMY_LANTADYME, 1, 26, 31], [I.GRIMY_DWARF_WEED, 1, 24, 28], [I.GRIMY_TORSTOL, 1, 20, 24],
    [I.BATTLESTAFF, 1, 15, 18], [I.RUNE_BATTLEAXE, 1, 4, 4], [I.RUNE_PLATEBODY, 1, 4, 4],
    [I.RUNE_CHAINBODY, 1, 4, 4], [I.PALM_TREE_SEED, 1, 3, 3], [I.YEW_SEED, 1, 3, 3],
    [I.MAGIC_SEED, 1, 3, 3], [I.MAHOGANY_SEED, 1, 10, 12],
  ];
}

// ------------------------------------------------------------------ rolling

/** A player's standing: a fifth off per death, never below nothing. */
function standing(member) {
  return Math.max(0, 1 - DEATH_PENALTY * (member?.deaths ?? 0));
}

function damageDealt(member) {
  let total = 0;
  for (const stats of Object.values(member?.rooms ?? {})) total += stats.damage ?? 0;
  return total;
}

function weightedPick(entries, weightOf, random = Math.random) {
  const total = entries.reduce((sum, entry) => sum + weightOf(entry), 0);
  if (total <= 0) return null;
  let roll = random() * total;
  for (const entry of entries) {
    roll -= weightOf(entry);
    if (roll < 0) return entry;
  }
  return entries[entries.length - 1];
}

/** The noted form of a non-stackable item, as the chest hands them out. */
function noted(id) {
  const definition = Shared.core().ItemDefinition.forId(id);
  if (!definition || definition.isStackable?.()) return id;
  const note = definition.getNoteId?.() ?? -1;
  return note > 0 ? note : id;
}

function addLoot(loot, id, amount, extra = null) {
  const existing = loot.find((entry) => entry.id === id);
  if (existing) existing.amount += amount;
  else loot.push({ id, amount, ...extra });
}

/** The source the chest's unique roll names on "drops:chance". */
const CHANCE_SOURCE = "Theatre of Blood";

/**
 * A raider's unique multiplier: "drops:chance" { player, source: "Theatre of Blood", rules }
 * (a league's boosted drops), the rules naming a unique; 1 without any.
 */
function uniqueBoost(player, I) {
  const rules = [];
  Shared.api()?.emitCustomEvent?.("drops:chance", { player, source: CHANCE_SOURCE, rules });
  if (rules.length === 0) return 1;
  const names = uniqueTable(I).map(([id]) => Shared.core().ItemDefinition.forId(id)?.getName?.() ?? "");
  return rules.reduce((value, rule) => (names.some((name) => rule.pattern.test(name)) ? value * rule.multiplier : value), 1);
}

/**
 * Rolls everyone's loot once, as the party reaches the vault. Boosted (uniqueBoost), each
 * raider's share of the unique is that many times as large: the chance grows by the shares'
 * boosted mean and the finder is drawn by boosted shares.
 */
function rollRaid(raid, random = Math.random) {
  const I = Shared.core().ItemIdentifiers;
  const memberOf = new Map(raid.roll?.() ?? raid.players.map((player) => [player, raid.member(player)]));
  const players = [...memberOf.keys()];
  const members = [...memberOf.values()];
  const teamStanding = members.reduce((sum, member) => sum + standing(member), 0) / Math.max(1, members.length);
  const result = new Map();
  let uniqueWinner = null;
  let uniqueId = -1;
  const table = LOOT_BY_MODE[raid.mode];
  const target = Shared.MODES[raid.mode].challengeTicks?.[raid.size];
  const inTarget = !!target && raid.overallTicks <= target;
  const commonScale = (inTarget ? table.targetCommon : table.common) * teamStanding;
  const boosts = new Map(players.map((player) => [player, uniqueBoost(player, I)]));
  const shareOf = (player) => {
    const member = memberOf.get(player);
    return standing(member) * Math.max(1, damageDealt(member));
  };
  const shares = players.reduce((sum, player) => sum + shareOf(player), 0);
  const boost = shares > 0 ? players.reduce((sum, player) => sum + shareOf(player) * boosts.get(player), 0) / shares : 1;
  // player -> the unique in their chest: the finder's, and with team uniques everyone's own.
  const uniques = new Map();
  const giveUnique = (player) => {
    // "drops:rolled" { player, source, drops }: content may change the unique before it is kept (a league's finished items).
    const drops = [{ id: weightedPick(uniqueTable(I, table.hilt), ([, weight]) => weight, random)[0], amount: 1 }];
    Shared.api()?.emitCustomEvent?.("drops:rolled", { player, source: CHANCE_SOURCE, drops });
    if (drops[0]?.id >= 0) uniques.set(player, drops[0].id);
  };
  if (random() < table.unique * teamStanding * boost) {
    const pick = weightedPick(players, (player) => shareOf(player) * boosts.get(player), random);
    if (pick) {
      uniqueWinner = pick;
      giveUnique(pick);
      uniqueId = uniques.get(pick) ?? -1;
      if (uniqueId < 0) uniqueWinner = null;
      // "raid:team-uniques" { player, raid, hardMode, raidLevel, team }: content may give every raider a unique of their own (the leagues' Hard Mode).
      const request = { player: pick, raid: "tob", hardMode: raid.mode === "hard", team: false };
      if (uniqueWinner) Shared.api()?.emitCustomEvent?.("raid:team-uniques", request);
      if (request.team) for (const player of players) if (player !== pick) giveUnique(player);
    }
  }
  const commons = commonTable(I);
  for (const player of players) {
    const member = memberOf.get(player);
    const loot = [];
    if (uniques.has(player)) {
      // Marked so the party hears of it when its finder first opens the loot (announceUnique).
      loot.push({ id: uniques.get(player), amount: 1, unique: true });
    } else if (damageDealt(member) <= 0) {
      loot.push({ id: I.CABBAGE, amount: 1 }, { id: DEADWEIGHT_MESSAGE, amount: 1 });
    } else {
      for (let roll = 0; roll < COMMON_ROLLS; roll++) {
        const [id, , min, max] = weightedPick(commons, ([, weight]) => weight, random);
        const amount = Math.max(1, Math.floor((min + Math.floor(random() * (max - min + 1))) * commonScale));
        addLoot(loot, noted(id), amount);
      }
    }
    const own = standing(member);
    if (random() < table.clue * own) {
      const clue = awardClue(Shared.api(), player, "elite", I.CLUE_SCROLL_ELITE_);
      if (clue !== null) addLoot(loot, clue, 1);
    }
    if (random() < table.pet * own) addLoot(loot, I.LIL_ZIK, 1);
    if (inTarget) {
      // The dust and the kits are announced like a unique (Leagues V 227/910318, 227/910403, 227/910344).
      if (random() < table.dust * own) addLoot(loot, I.SANGUINE_DUST, 1, { unique: true });
      if (random() < table.sanguineKit * own) addLoot(loot, I.SANGUINE_ORNAMENT_KIT, 1, { unique: true });
      if (random() < table.holyKit * own) addLoot(loot, I.HOLY_ORNAMENT_KIT, 1, { unique: true });
    }
    result.set(player, loot);
  }
  return { loot: result, uniqueWinner, uniqueId, uniques };
}

function lootOf(player) {
  const loot = player.getAttribute(ATTR_LOOT);
  return Array.isArray(loot) ? loot : [];
}

function setLoot(player, loot) {
  player.setAttribute(ATTR_LOOT, loot.length > 0 ? loot : null);
  player.getPacketSender().sendVarbit(CLAIM_CHEST.varbit, loot.length > 0 ? 1 : 0);
}

/**
 * Unclaimed loot is lost on logging out (Wiki) and on starting another raid (players' reports).
 * Lil' Zik still goes to the pet delivery rather than being lost with the rest.
 */
function loseLoot(player) {
  if (lootOf(player).length === 0) return;
  claimPetLoot(player);
  setLoot(player, []);
}

/** Entering a raid that hasn't reached its vault starts a new run. */
function enterRaid({ raid, player }) {
  if (!(raid.room instanceof RewardsRoom)) loseLoot(player);
}

/** The collection log takes the raid's own weapon, also when a league got it as the megarare voucher (rsprox 227/01757 t26210). */
function loggedId(id) {
  const { CacheDefinitions, ItemIdentifiers } = Shared.core();
  return id === CacheDefinitions.getObjId("leagues_megarare_voucher") ? ItemIdentifiers.SCYTHE_OF_VITUR_UNCHARGED_ : id;
}

/**
 * The chest's loot reaches the collection log when the interface is opened, as the Tombs' loot
 * does. Lil' Zik is left to the pet delivery (`npc-drops:roll`), which already logs it, so it
 * is not counted twice. `loggedAmount` is marked, so reopening a part-claimed chest adds
 * nothing.
 */
function logLoot(player) {
  const loot = lootOf(player);
  let changed = false;
  const tracked = [];
  const { LIL_ZIK } = Shared.core().ItemIdentifiers;
  for (const entry of loot) {
    const seen = Math.min(entry.amount, Number(entry.loggedAmount) || 0);
    const amount = entry.amount - seen;
    if (amount > 0 && entry.id !== LIL_ZIK) {
      tracked.push([entry.id, amount]);
      // The popup a tick after the line, as for other loot (227/01779 t8334-8335, 227/01837 t7061-7062).
      Shared.api().emitCustomEvent("collection-log:obtain", { player, itemId: loggedId(entry.id), amount, popupLater: true });
    }
    if (entry.loggedAmount !== entry.amount) {
      entry.loggedAmount = entry.amount;
      changed = true;
    }
  }
  if (changed) player.setAttribute(ATTR_LOOT, loot);
  if (tracked.length > 0) {
    // Enum 4976: 71 = "Theatre of Blood" (category 3 matches minigame sources on live)
    Shared.api().emitCustomEvent("loot-tracker:add", { player, source: 71, category: 3, items: tracked });
  }
}

// ------------------------------------------------------------------ the vault

/**
 * The raid's loot and whose chest is whose, settled once as the party first reaches the vault. By name: a player
 * who logs out and back in is a new Player, and the chest is still theirs. A member who is logged out at the time has
 * a place and a roll like everyone else's, `waiting` for their return.
 */
function fillVault(raid) {
  const { loot, uniques } = rollRaid(raid);
  const slots = new Map([...loot.keys()].map((player, slot) => [player.getUsername(), slot]));
  const waiting = new Map();
  for (const [player, items] of loot) {
    if (raid.players.includes(player)) setLoot(player, items);
    else waiting.set(player.getUsername(), items);
  }
  return { slots, waiting, opened: new Set(), uniqueSlots: new Set([...uniques.keys()].map((player) => slots.get(player.getUsername()))) };
}

/** Nothing is fought here, so the room never starts. */
class RewardsRoom extends Raid.Room {
  onBuild() {
    this.raid.vault ??= fillVault(this.raid);
    const { slots, opened, uniqueSlots } = this.raid.vault;
    Object.assign(this, { slots, opened, uniqueSlots, chests: [] });
    for (const slot of slots.values()) {
      const chest = CHESTS[slot];
      if (chest) this.chests[slot] = this.placeObject(opened.has(slot) ? this.openedId(slot) : chest.id, chest, 10, chest.face);
    }
  }

  openedId(slot) {
    return this.uniqueSlots.has(slot) ? OPENED.UNIQUE : OPENED.REGULAR;
  }

  slotOf(player) {
    return this.slots.get(player.getUsername());
  }

  onArrive(player) {
    const { waiting } = this.raid.vault;
    const items = waiting.get(player.getUsername());
    if (items) {
      waiting.delete(player.getUsername());
      setLoot(player, items);
    }
    this.sendChests(player);
  }

  sendChests(player) {
    const mine = this.slotOf(player);
    const sender = player.getPacketSender();
    CHESTS.forEach((chest, slot) => {
      const unique = this.uniqueSlots.has(slot);
      const state = slot === mine ? (unique ? CHEST_STATE.MINE_UNIQUE : CHEST_STATE.MINE) : (unique ? CHEST_STATE.OTHERS_UNIQUE : CHEST_STATE.OTHERS);
      sender.sendVarbit(chest.varbit, state);
    });
  }

  /** Open: the player's own chest swings open; Search on an opened one shows the loot. */
  openChest(player, location) {
    const slot = this.slotOf(player);
    const index = CHESTS.findIndex((chest) => chest.x === location.x && chest.y === location.y);
    if (index === -1 || !this.chests[index]) return false;
    if (index !== slot) {
      player.sendMessage("This isn't your chest!");
      return true;
    }
    if (this.opened.has(slot)) {
      openLoot(player);
      return true;
    }
    this.opened.add(slot);
    claimPetLoot(player);
    const { Animation, ObjectManager } = Shared.core();
    player.performAnimation(new Animation(OPEN_ANIMATION));
    const chest = CHESTS[slot];
    // Live (227/01779 t8332-8334, 227/01837 t7059-7061): the opened chest the tick after the Open, then the
    // unique's line, the collection log's chat line and the loot interface a tick later.
    this.later(1, () => {
      ObjectManager.deregister(this.chests[slot], true);
      this.chests[slot] = this.placeObject(this.openedId(slot), chest, 10, chest.face);
    });
    this.later(2, () => openLoot(player));
    return true;
  }
}

// ------------------------------------------------------------------ the loot interface

function openLoot(player) {
  // Includes persisted rewards recovered outside the Theatre, not only this raid's chest.
  claimPetLoot(player);
  announceUnique(player);
  logLoot(player);
  const loot = lootOf(player);
  if (loot.length === 0) {
    player.sendMessage(EMPTY_MESSAGE);
    return;
  }
  const sender = player.getPacketSender();
  sendLoot(player, loot);
  sender.sendInterface(INTERFACE);
  sender.sendClientScript(SCRIPT_ITEM_OPS, ITEMS_UID, LOOT_INVENTORY, 2, 3, 0, -1, "Take", "", "", "", "");
  sender.sendInterfaceFlagsRange(ITEMS_UID, 0, LOOT_SLOTS - 1, OPS);
}

/**
 * The first time the finder opens loot holding a unique, an ornament kit or Sanguine dust, the party hears of each (captured: 227/01779 t8334 and
 * 227/01837 t7061 for the finder, 227/01779 t10738 for a teammate in the vault, both names in red). Claimed at the
 * Rewards Chest in Ver Sinhaza, out of the raid, only the finder sees it (our choice, as the Tombs of Amascut's
 * chest does; no recording has it). Loot lost unopened (a logout, a new raid) is never announced.
 */
function announceUnique(player) {
  const loot = lootOf(player);
  const found = loot.filter((item) => item.unique && !item.announced);
  if (found.length === 0) return;
  // Live's order (227/910403 t11150): the unique, the kits, then the dust.
  const { SANGUINE_DUST } = Shared.core().ItemIdentifiers;
  const entries = [...found.filter((item) => item.id !== SANGUINE_DUST), ...found.filter((item) => item.id === SANGUINE_DUST)];
  for (const entry of entries) entry.announced = true;
  player.setAttribute(ATTR_LOOT, loot);
  const raid = Raid.raidOf(player);
  for (const entry of entries) {
    const name = Shared.core().ItemDefinition.forId(entry.id)?.getName?.() ?? "a unique";
    const line = `<col=ff0000>${Shared.displayName(player)}</col> found something special: <col=ff0000>${name}</col>`;
    for (const member of raid ? raid.players : [player]) member.sendMessage(line);
  }
}

/** The pet follows on looting; Pets owns insurance, duplicates and full-backpack delivery. */
function claimPetLoot(player) {
  const consumed = new Set();
  for (const entry of lootOf(player)) {
    if (entry.id !== Shared.core().ItemIdentifiers.LIL_ZIK || entry.amount <= 0) continue;
    const drops = [{itemId: entry.id, amount: 1}];
    Shared.api().emitCustomEvent("npc-drops:roll", {player, drops});
    if (drops.length === 0) consumed.add(entry);
  }
  if (consumed.size > 0) {
    setLoot(player, lootOf(player).filter(entry => !consumed.has(entry)));
    Shared.api().emitCustomEvent("persistence:save", {player, reason: "tob-pet-claim"});
  }
  // Without the Pets plugin, leave the item in the ordinary chest fallback.
  return consumed;
}

/** What the six slots show; anything after them waits until slots empty. */
function shown(loot) {
  return loot.slice(0, LOOT_SLOTS);
}

function sendLoot(player, loot) {
  player.getPacketSender().sendInventory(LOOT_INVENTORY, LOOT_SLOTS, shown(loot).map(({ id, amount }) => ({ id, amount })));
  if (loot.length > LOOT_SLOTS) player.sendMessage("More rewards are waiting in the chest. Take some to make room for them.");
}

function bankFor(player, id) {
  const { Bank } = Shared.core();
  for (let tab = 0; tab < Bank.TOTAL_BANK_TABS; tab++) {
    if (tab !== Bank.BANK_SEARCH_TAB_INDEX && player.getBank(tab).contains(id)) return player.getBank(tab);
  }
  const preferred = player.getBank(Bank.getTabForItem(player, id));
  if (preferred.getFreeSlots() > 0) return preferred;
  for (let tab = 0; tab < Bank.TOTAL_BANK_TABS; tab++) {
    if (tab !== Bank.BANK_SEARCH_TAB_INDEX && player.getBank(tab).getFreeSlots() > 0) return player.getBank(tab);
  }
  return null;
}

/** Moves one loot entry into the inventory or bank; returns how many moved. */
function take(player, entry, destination) {
  // Also protect a saved pet reached through a transfer click without reopening the UI.
  if (entry.id === Shared.core().ItemIdentifiers.LIL_ZIK && claimPetLoot(player).has(entry)) return entry.amount;
  const { Item, ItemDefinition } = Shared.core();
  if (destination === "bank") {
    // A bank holds the item itself, never its note, as an ordinary deposit does it.
    const id = ItemDefinition.forId(entry.id).unNote();
    const bank = bankFor(player, id);
    const banked = bank ? bank.getAddableAmount(new Item(id, entry.amount)) : 0;
    if (banked <= 0) {
      player.sendMessage("You need more space in your bank.");
      return 0;
    }
    bank.add(new Item(id, banked), false);
    return banked;
  }
  const inventory = player.getInventory();
  const moved = inventory.getAddableAmount(new Item(entry.id, entry.amount));
  if (moved <= 0) {
    player.sendMessage("You don't have enough inventory space.");
    return 0;
  }
  inventory.add(new Item(entry.id, moved), false);
  inventory.refreshItems();
  return moved;
}

function takeAll(player, destination) {
  const loot = lootOf(player);
  for (const entry of shown(loot)) entry.amount -= take(player, entry, destination);
  const left = loot.filter((entry) => entry.amount > 0);
  setLoot(player, left);
  sendLoot(player, left);
}

function clickBankAll({ player }) {
  if (lootOf(player).length === 0 || !Shared.core().Bank.takesDeliveries(player)) return;
  takeAll(player, "bank");
}

function clickTakeAll({ player }) {
  if (lootOf(player).length === 0) {
    player.sendMessage(EMPTY_MESSAGE);
    return;
  }
  takeAll(player, "inventory");
}

function clickDiscardAll({ player }) {
  if (lootOf(player).length === 0) return;
  Shared.options(player, "Are you sure you want to destroy the items?",
    "<col=ff0000>DESTROY!", () => {
      // Only what the player could see; anything waiting behind it comes into view.
      const left = lootOf(player).slice(LOOT_SLOTS);
      setLoot(player, left);
      if (left.length > 0) openLoot(player);
      else sendLoot(player, left);
    },
    "Cancel", () => openLoot(player));
}

function clickLootItem(event) {
  const { player } = event;
  const loot = lootOf(player);
  const entry = loot[Number.isInteger(event.slot) ? event.slot : -1];
  if (!entry) return;
  const op = event.opId ?? event.action;
  if (op === 10) {
    player.sendMessage(Shared.core().ItemDefinition.forId(entry.id)?.getExamine?.() ?? "");
    return;
  }
  entry.amount -= take(player, entry, "inventory");
  const left = loot.filter((other) => other.amount > 0);
  setLoot(player, left);
  sendLoot(player, left);
}

// ------------------------------------------------------------------ objects

function useChest(event) {
  const { player } = event;
  const raid = Raid.raidOf(player);
  const room = raid?.room;
  if (!(room instanceof RewardsRoom) || raid.member(player).roomKey !== room.key) return false;
  return room.openChest(player, event.location ?? Shared.tileOf(event.object));
}

/** The teleport crystal takes the player out of the theatre, asking first (captured, 227/01764). */
function useCrystal(event) {
  const { player } = event;
  const raid = Raid.raidOf(player);
  if (!raid) return false;
  Shared.options(player, "Make sure you've collected all your stuff!",
    "Leave the Theatre.", () => {
      if (lootOf(player).length > 0) player.sendMessage("Your unclaimed rewards can be collected from the Rewards Chest by the bank in Ver Sinhaza.");
      raid.leave(player, "");
    },
    "Stay in the Theatre.", () => {});
  return true;
}

function claimChest({ player }) {
  if (lootOf(player).length === 0) {
    player.sendMessage("You have nothing to collect.");
    return true;
  }
  openLoot(player);
  return true;
}

function showClaimChest({ player }) {
  player.getPacketSender().sendVarbit(CLAIM_CHEST.varbit, lootOf(player).length > 0 ? 1 : 0);
}

/**
 * The chest's buttons answer only while it is open: a click on them with it closed took or banked the loot from
 * anywhere (the Wilderness and other no-bank areas too).
 */
function whileOpen(handler) {
  return function openChestOnly(event) {
    if (event?.player?.getInterfaceId?.() !== INTERFACE) return true;
    return handler(event);
  };
}

module.exports = function registerTheatreRewards(api) {
  Shared.bind(api);
  Raid.registerRoom("REWARDS", RewardsRoom);
  api.persistAttribute(ATTR_LOOT);
  api.onCustomEvent("treasure-trails:unclaimed", ({ player, items }) => items.push(...lootOf(player)));
  Shared.onObject(api, ["Monumental chest", ...CHESTS.map((chest) => chest.id)], useChest);
  Shared.onObject(api, Shared.OBJECT.TELEPORT_CRYSTAL, useCrystal);
  Shared.onObject(api, CLAIM_CHEST.id, claimChest);
  api.onPlayerLogin(showClaimChest);
  api.onPlayerLogout(({ player }) => loseLoot(player));
  api.onCustomEvent("tob:raid-entered", enterRaid);
  api.onInterfaceActionButton((INTERFACE << 16) | COMPONENT.BANK_ALL, whileOpen(clickBankAll));
  api.onInterfaceActionButton((INTERFACE << 16) | COMPONENT.TAKE_ALL, whileOpen(clickTakeAll));
  api.onInterfaceActionButton((INTERFACE << 16) | COMPONENT.DISCARD_ALL, whileOpen(clickDiscardAll));
  api.onInterfaceActionButton(ITEMS_UID, whileOpen(clickLootItem));
};

Object.assign(module.exports, { RewardsRoom, rollRaid, standing, lootOf, setLoot, loseLoot, logLoot, openLoot, CHESTS, OPENED, CLAIM_CHEST, INTERFACE, COMPONENT, LOOT_INVENTORY, EMPTY_MESSAGE, ATTR_LOOT, LOOT_BY_MODE });
