"use strict";

/**
 * The inner vault after Ocellus: a chest for each player, their loot, and the Rift out.
 *
 * Captured as a spectator (docs/fractured-archive.md):
 * - Travel on the Blade takes the party to the vault (level 2), arriving at 4127,5779.
 * - Eight chests stand round the island (4124,5793 to 4133,5803), one per party slot. Each is a
 *   multinpc on tfa_vault_own_chest, so a player's own chest shows as theirs. Opened, it plays
 *   chest_guthixian02_open01 and becomes a Rift ("Search").
 * - Searching it opens the Archive's reward chest (tfa_chests, 973: the Tombs of Amascut's
 *   layout) on its six-slot inventory (1029), with Take / Take-5 / Take-10 / Take-All on an
 *   item, Bank-all, Take-all and Discard-all.
 * - The Merit scroll reads the records. The Rift out ("Leave", "Quick-leave") fades in at
 *   4126,5796 about 15 ticks after the party arrives.
 * - The loot itself was never seen. It follows the Wiki's chest table (data
 *   fractured-archive.json): three standard rolls (1/51 for five times as much) when no unique,
 *   and tertiaries. Jagex published the rates on 3 November 2026 (Update 15396686) and on
 *   11 November raised the fragments' rate and the amount of ascension shards (Update 15399840).
 * - The party rolls once for a unique, at a fixed rate for its size (Wiki, The Fractured Archive
 *   15434770). On OSRS each player's contribution decides whose it is, and deaths lower it.
 *   Estimate: here every player has the same chance, as the raid counts no contribution.
 *   Ours: a party that changed size rolls for the smallest it had in a challenge (smallestSize),
 *   so nobody who was logged out for the fights raises the chance. No source covers that.
 * - Ours: a member logged out as the party arrives has their loot rolled when they come back
 *   (no unique), or at their next login, into the bank, if the raid has ended by then.
 * Estimates: the unique chest's tile, a player
 * opening only their own chest, the chest's item options (as the Tombs of Amascut's), and
 * leftovers going to the bank when a player leaves (the Wiki says the lobby's Loot Wheelbarrow
 * keeps them).
 */

const path = require("path");
const fs = require("fs");
const Shared = require("./Shared.FracturedArchive");
const Raid = require("./RaidState.FracturedArchive");
const Records = require("./Records.FracturedArchive");
const awardClue = require("../../treasuretrails/Award.ClueCapacity");

const { named, anim } = Shared;

const LOOT = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "fractured-archive.json"), "utf8")).loot;

const LAYOUT = {
  chests: [[4124, 5793], [4130, 5793], [4121, 5796], [4133, 5796], [4120, 5800], [4134, 5800], [4121, 5803], [4133, 5803]],
  unique: { x: 4126, y: 5806, z: 2 },
  rift: { x: 4126, y: 5796, z: 2 },
  exitLoc: { x: 4127, y: 5773, z: 2 },
  scoreboard: { x: 4129, y: 5778, z: 2 },
  braziers: [[4131, 5805], [4123, 5805]],
};
const RIFT_AFTER = 15;
/** Minigame category, as used by the other raid chests. */
const LOOT_TRACKER_CATEGORY = 3;
/** The reward chest's inventory (gameval inv tfa_chests) and its size in the cache. */
const CHEST_INV = 1029;
const CHEST_SLOTS = 6;
const EMPTY_MESSAGE = "There's nothing left in here for you.";
/** interface_inv_init: the items' grid and their options. */
const INV_INIT_SCRIPT = 149;
/** The items' click events: Take, Take-5, Take-10, Take-All and Examine. */
const ITEM_EVENTS = (1 << 1) | (1 << 2) | (1 << 3) | (1 << 4) | (1 << 10);

class VaultRoom extends Raid.Room {
  onBuild() {
    this.placeObject(named("loc", "tfa_vault_exit"), LAYOUT.exitLoc);
    this.placeObject(named("loc", "tfa_vault_scoreboard"), LAYOUT.scoreboard);
    for (const [x, y] of LAYOUT.braziers) this.placeObject(named("loc", "tfa_brazier_guthixloot01_fire01"), { x, y, z: 2 });
    this.chests = new Map();
    this.loot = new Map();
    this.raid.roster.forEach((player, slot) => {
      const [x, y] = LAYOUT.chests[slot];
      const chest = this.spawn(named("npc", `tfa_rewards_chest_vault_${slot + 1}_closed`), { x, y, z: 2 }, { scripted: true });
      if (chest) this.chests.set(slot, { npc: chest, open: false });
    });
    /** Who has had their loot rolled, by username: each member of the party once, whether they claim it or not. */
    this.rolled = new Set();
    const chance = 1 / this.scaled(LOOT.uniqueOneIn, this.raid.smallestSize ?? this.size);
    const lucky = Math.random() < chance ? Shared.randomOf(this.raid.players) : null;
    for (const player of this.raid.players) this.rollFor(player, player === lucky);
    if ([...this.loot.values()].some((loot) => loot.unique)) {
      this.uniqueChest = this.spawn(named("npc", "tfa_unique_chest_vault_closed"), LAYOUT.unique, { scripted: true });
    }
    this.later(RIFT_AFTER, () => this.spawn(named("npc", "tfa_vault_exit_small"), LAYOUT.rift, { scripted: true, fadeIn: 90 }));
  }

  /**
   * A member's loot, rolled once. A member who was logged out when the party got here has theirs
   * rolled as they come back (the unique was decided among those present, as before).
   */
  rollFor(player, getsUnique = false) {
    const name = player.getUsername();
    if (this.rolled.has(name) || this.raid.slotOf(player) < 0) return;
    this.rolled.add(name);
    this.loot.set(name, toEntries(rollLoot(player, getsUnique)));
  }

  onArrive(player) {
    this.rollFor(player);
    const slot = this.raid.slotOf(player);
    player.getPacketSender().sendVarbit(named("varbit", "tfa_vault_own_chest"), slot + 1);
    sendClaimable(player, this.loot.has(player.getUsername()));
  }

  /** Open: their own chest opens into a Rift (captured); someone else's is left alone (estimate). */
  open(player, npc) {
    const slot = this.raid.slotOf(player);
    const own = this.chests.get(slot);
    if (!own || own.npc !== npc) {
      player.sendMessage("That isn't your chest.");
      return;
    }
    if (own.open) return;
    own.open = true;
    npc.performAnimation(anim("chest_guthixian02_open01"));
    this.later(1, () => npc.setNpcTransformationId(named("npc", `tfa_rewards_chest_vault_${slot + 1}_open`)));
    player.getPacketSender().sendVarbit(named("varbit", `tfa_vault_chest_${slot}_state`), 1);
  }

  /** Search the Rift: the reward chest, to take, bank or discard the loot. */
  search(player, npc) {
    const slot = this.raid.slotOf(player);
    const own = this.chests.get(slot);
    const unique = npc === this.uniqueChest;
    if (!unique && (!own || own.npc !== npc || !own.open)) return;
    const loot = this.loot.get(player.getUsername());
    if (!loot) {
      player.sendMessage(EMPTY_MESSAGE);
      return;
    }
    if (loot.unique && !unique) {
      player.sendMessage("Something special waits for you in the chest at the north end of the vault.");
      return;
    }
    this.openChest(player, loot);
  }

  /** Reveal the chest's items and record its rewards the first time. */
  openChest(player, loot) {
    if (logLoot(player, loot)) {
      Shared.api().emitCustomEvent("loot-tracker:add-loc", {
        player,
        locId: named("loc", "tfa_loottracker_source"),
        category: LOOT_TRACKER_CATEGORY,
        items: loot.entries.map(({ id, amount }) => [id, amount]),
      });
    }
    const sender = player.getPacketSender();
    this.sendChest(player, loot);
    sender.sendInterface(Shared.id("iface", "CHESTS"));
    const items = Shared.id("component", "CHEST_ITEMS");
    sender.sendClientScript(INV_INIT_SCRIPT, items, CHEST_INV, 2, 3, 0, -1, "Take", "Take-5", "Take-10", "Take-All", "");
    sender.sendInterfaceFlagsRange(items, 0, CHEST_SLOTS - 1, ITEM_EVENTS);
  }

  sendChest(player, loot) {
    const shown = loot.entries.slice(0, CHEST_SLOTS);
    player.getPacketSender().sendInventory(CHEST_INV, CHEST_SLOTS, shown.map(({ id, amount }) => ({ id, amount })));
    if (loot.entries.length === 0) {
      this.loot.delete(player.getUsername());
      sendClaimable(player);
    }
  }

  /** Take / Take-5 / Take-10 / Take-All on one item, or Take-all / Bank-all on the lot. */
  take(player, slot, amount, destination) {
    const loot = this.loot.get(player.getUsername());
    const entry = loot?.entries[slot];
    if (!entry) return;
    entry.amount -= move(player, entry, amount, destination);
    if (entry.amount <= 0) loot.entries.splice(slot, 1);
    this.sendChest(player, loot);
  }

  takeAll(player, destination) {
    const loot = this.loot.get(player.getUsername());
    if (!loot || loot.entries.length === 0) {
      player.sendMessage(`There is nothing to ${destination === "bank" ? "bank" : "put in your inventory"}.`);
      return;
    }
    if (destination === "bank" && !Shared.core().Bank.takesDeliveries(player)) return;
    loot.entries = loot.entries.filter((entry) => (entry.amount -= move(player, entry, entry.amount, destination)) > 0);
    this.sendChest(player, loot);
  }

  discardAll(player) {
    const loot = this.loot.get(player.getUsername());
    if (!loot || loot.entries.length === 0) {
      player.sendMessage("There is nothing to discard.");
      return;
    }
    Shared.options(player, "Are you sure you want to discard everything?",
      "No.", () => this.openChest(player, loot),
      "Yes.", () => {
        loot.entries = [];
        this.sendChest(player, loot);
      });
  }

  /** Leaving with loot still unclaimed sends it to the bank (estimate). */
  leave(player) {
    this.bankUnclaimed(player);
    this.raid.leaveFinished(player);
  }

  /** A member who logs out, drops or abandons, in the vault or in a room behind it, has their unclaimed loot banked. */
  onPlayerGone(player) {
    this.bankUnclaimed(player);
  }

  /**
   * The raid ends with the vault reached: a member still logged out has their loot owed, rolled and
   * banked when they next log in (OWED_ATTRIBUTE), as nobody is left for them to come back to.
   */
  destroy() {
    if (!this.destroyed && this.rolled) {
      for (const name of this.raid.away?.keys() ?? []) {
        const member = this.raid.roster.find((other) => other.getUsername() === name);
        if (member && !this.rolled.has(name)) owe(member);
      }
    }
    super.destroy();
  }

  bankUnclaimed(player) {
    const loot = this.loot.get(player.getUsername());
    if (!loot) return;
    logLoot(player, loot);
    const result = deliver(player, [...held(player), ...loot.entries]);
    this.loot.delete(player.getUsername());
    player.sendMessage(deliveredMessage(result));
  }
}

// ---------------------------------------------------------------- the loot

function weightedPick(rows, weightAt) {
  const total = rows.reduce((sum, row) => sum + row[weightAt], 0);
  let roll = Math.random() * total;
  for (const row of rows) {
    roll -= row[weightAt];
    if (roll < 0) return row;
  }
  return rows[rows.length - 1];
}

const oneIn = (chance) => Math.random() < 1 / chance;

/** Carried, worn, banked or waiting among the unclaimed rewards. */
function owns(player, id) {
  return [player.getInventory(), player.getEquipment(), ...player.getBanks()].some((container) => container?.getAmount(id) > 0)
    || held(player).some((entry) => entry.id === id);
}

/** Whether the player has this elemental fragment, or has broken one ("elemental-spells:fragment-absorbed"). */
function hasFragment(player, id) {
  if (owns(player, id)) return true;
  const request = { player, itemId: id, absorbed: false };
  Shared.api().emitCustomEvent("elemental-spells:fragment-absorbed", request);
  return request.absorbed;
}

/** The elite clue, the folio and one fragment. Neither a second folio nor a second fragment of an element drops. */
function rollTertiaries(player) {
  const { ItemIdentifiers } = Shared.core();
  const items = [];
  const [clue, clueChance] = LOOT.clue;
  if (oneIn(clueChance)) {
    const won = awardClue(Shared.api(), player, "elite", itemId(clue));
    if (won !== null) items.push([won, 1]);
  }
  const [folio, folioChance] = LOOT.folio;
  if (oneIn(folioChance) && ![ItemIdentifiers.ARCHIVISTS_FOLIO_INERT_, ItemIdentifiers.ARCHIVISTS_FOLIO].some((id) => owns(player, id))) {
    items.push([folio, 1]);
  }
  if (oneIn(LOOT.fragments.oneIn)) {
    const missing = LOOT.fragments.items.filter((name) => !hasFragment(player, itemId(name)));
    if (missing.length > 0) items.push([Shared.randomOf(missing), 1]);
  }
  return items;
}

/** One player's loot: the party's unique if it is theirs, or three standard rolls; then the tertiaries and the pet. */
function rollLoot(player, getsUnique = false) {
  const items = [];
  let unique = null;
  if (getsUnique) {
    unique = weightedPick(LOOT.uniques, 1)[0];
    items.push([unique, 1]);
  } else {
    for (let i = 0; i < LOOT.rolls; i++) {
      const [name, min, max] = weightedPick(LOOT.standard, 3);
      const bonus = oneIn(LOOT.bonusChance) ? LOOT.bonusFactor : 1;
      items.push([name, Shared.random(min, max) * bonus]);
    }
  }
  items.push(...rollTertiaries(player));
  const [pet, petChance] = LOOT.pet;
  return { unique, items, pet: oneIn(petChance) ? pet : null };
}

/** An item by its gameval name (or an ItemIdentifiers constant, for the elite clue); an id is itself. */
function itemId(name) {
  if (Number.isInteger(name)) return name;
  const { ItemIdentifiers } = Shared.core();
  if (ItemIdentifiers[name] !== undefined) return ItemIdentifiers[name];
  return named("obj", name);
}

/** A player's loot as chest entries (items by id), with the pet kept apart for the follower path. */
function toEntries(loot) {
  return {
    unique: loot.unique,
    entries: loot.items.map(([name, amount]) => ({ id: itemId(name), amount })),
    pet: loot.pet ? itemId(loot.pet) : null,
    logged: false,
  };
}

/** The pet goes through Pets; if that consumer refuses or is absent, the item still reaches the player. */
function awardPet(player, loot) {
  if (!Number.isInteger(loot.pet)) return;
  const request = { player, itemId: loot.pet, source: "fractured-archive" };
  Shared.api().emitCustomEvent("pets:award", request);
  if (request.awarded === true) {
    loot.pet = null;
    return;
  }
  // A refused award is the owned-pet "would have been followed" policy; a missing consumer is not.
  const owns = { player, itemId: loot.pet, owns: false };
  Shared.api().emitCustomEvent("pets:owns", owns);
  if (owns.owns) {
    loot.pet = null;
    return;
  }
  giveItem(player, loot.pet, 1);
  logItem(player, loot.pet, 1);
  loot.pet = null;
}

/** Into the inventory, or on the floor under the player when it is full. */
function giveItem(player, itemId, amount) {
  const { Item, ItemOnGroundManager } = Shared.core();
  if (player.getInventory().getFreeSlots() > 0) {
    player.getInventory().adds(itemId, amount);
    return;
  }
  ItemOnGroundManager.registerLocation(player, new Item(itemId, amount), player.getLocation().clone());
}

/** Log an item only when it was actually granted; a prior log entry is not incremented again. */
function logItem(player, itemId, amount) {
  const query = { player, itemId, count: 0 };
  Shared.api().emitCustomEvent("collection-log:obtained", query);
  if (!query.count) Shared.api().emitCustomEvent("collection-log:obtain", { player, itemId, amount });
}

/** Log the chest for the collection log and return whether its entries were newly recorded. */
function logLoot(player, loot) {
  awardPet(player, loot);
  if (loot.logged) return false;
  loot.logged = true;
  for (const { id, amount } of loot.entries) Shared.api().emitCustomEvent("collection-log:obtain", { player, itemId: id, amount });
  return true;
}

/** Unclaimed loot neither the bank nor the inventory could take, kept for the next login rather than deleted. */
const HELD_ATTRIBUTE = "tfa:unclaimed-held";
/** Not captured (inferred). */
const MESSAGE_HELD = "Your bank couldn't hold all of your unclaimed rewards from the Archive; the rest will be given to you when you have space.";
/** Ours: an Ultimate Ironman, who has no bank. */
const MESSAGE_HELD_NO_BANK = "You couldn't carry all of your unclaimed rewards from the Archive; the rest will be given to you when you have space.";

/**
 * Banks what it can of `entries` (nothing for an Ultimate Ironman), puts what's left in the inventory, and
 * keeps the rest in HELD_ATTRIBUTE (saved with the player). Returns what is kept.
 */
function deliver(player, entries) {
  const banks = Shared.core().Bank.takesDeliveries(player);
  const kept = [];
  let carried = false;
  for (const entry of entries) {
    let left = entry.amount - (banks ? move(player, entry, entry.amount, "bank", true) : 0);
    if (left > 0) {
      const moved = move(player, { ...entry, amount: left }, left, "inventory", true);
      carried ||= moved > 0;
      left -= moved;
    }
    if (left > 0) kept.push({ id: entry.id, amount: left });
  }
  player.setAttribute(HELD_ATTRIBUTE, kept.length > 0 ? kept : null);
  sendClaimable(player);
  return { kept, carried, banks };
}

/** What became of the rewards (the inventory and held lines are not captured). */
function deliveredMessage({ kept, carried, banks }) {
  if (kept.length > 0) return banks ? MESSAGE_HELD : MESSAGE_HELD_NO_BANK;
  if (!banks) return "Your unclaimed rewards from the Archive are in your inventory.";
  return carried
    ? "Your bank couldn't hold all of your unclaimed rewards from the Archive; the rest are in your inventory."
    : "Your unclaimed rewards from the Archive have been sent to your bank.";
}

function held(player) {
  const value = player.getAttribute(HELD_ATTRIBUTE);
  return Array.isArray(value) ? value : [];
}

/** The lobby's Loot Wheelbarrow looks full while loot is owed: in the player's chest (`inChest`), or kept for want of space. */
function sendClaimable(player, inChest = false) {
  player.getPacketSender().sendVarbit(named("varbit", "tfa_has_claimable_loot"), inChest || held(player).length > 0 ? 1 : 0);
}

/** Saved on a member logged out when the raid ended past Ocellus: their loot, still to be rolled. */
const OWED_ATTRIBUTE = "tfa:unclaimed-owed";

/**
 * Marks an offline member's save as owed loot. The raid was won, so their logout no longer counts
 * as a fall: the saved logout goes in the same write, or their login would take the wipe's items
 * and say they failed before banking the vault's loot.
 */
function owe(member) {
  const persistence = Shared.core().GameConstants?.PLAYER_PERSISTENCE;
  if (!persistence) return;
  const name = member.getUsername();
  const update = (save) => {
    const attributes = { ...(save.attributes ?? {}), [OWED_ATTRIBUTE]: true };
    delete attributes[Raid.ATTR_LOGOUT];
    save.attributes = attributes;
  };
  Promise.resolve()
    .then(() => persistence.updateOffline(name, update, "tfa-owed-loot", member.getProfile()))
    .catch((error) => console.warn(`[fractured-archive] could not keep ${name}'s vault loot`, error));
}

/** Each login rolls loot owed from a vault the member missed, then tries the held rewards again. */
function deliverHeld({ player }) {
  if (player.getAttribute(OWED_ATTRIBUTE)) {
    player.setAttribute(OWED_ATTRIBUTE, null);
    const loot = toEntries(rollLoot(player));
    logLoot(player, loot);
    player.sendMessage(deliveredMessage(deliver(player, [...held(player), ...loot.entries])));
    return;
  }
  if (held(player).length === 0) return;
  const result = deliver(player, held(player));
  player.sendMessage(result.kept.length > 0
    ? `You still have unclaimed rewards from the Archive waiting for ${result.banks ? "bank or inventory" : "inventory"} space.`
    : deliveredMessage(result));
}

/**
 * Up to `amount` of an entry into the inventory (bulky drops noted, as the other raids' chests
 * give them) or the bank (unnoted); how many moved.
 */
function move(player, entry, amount, destination, quiet = false) {
  const { Item, ItemDefinition, Bank } = Shared.core();
  const wanted = Math.max(0, Math.min(entry.amount, amount));
  if (wanted === 0) return 0;
  if (destination === "bank") {
    const bank = player.getBank(Bank.getTabForItem(player, entry.id));
    const banked = bank.getAddableAmount(new Item(entry.id, wanted));
    if (banked <= 0) {
      if (!quiet) player.sendMessage("You need more space in your bank.");
      return 0;
    }
    bank.add(new Item(entry.id, banked), false);
    return banked;
  }
  const inventory = player.getInventory();
  const definition = ItemDefinition.forId(entry.id);
  const id = !definition.isStackable() && wanted > 1 && definition.getNoteId() >= 0 ? definition.getNoteId() : entry.id;
  const moved = inventory.getAddableAmount(new Item(id, wanted));
  if (moved <= 0) {
    if (!quiet) player.sendMessage("You don't have enough inventory space.");
    return 0;
  }
  inventory.add(new Item(id, moved), false);
  inventory.refreshItems();
  return moved;
}

// ---------------------------------------------------------------- clicks

function vaultOf(player) {
  const room = Raid.raidOf(player)?.room;
  return room instanceof VaultRoom ? room : null;
}

function openChest(event) {
  const room = vaultOf(event.player);
  if (!room) return false;
  if (event.npc === room.uniqueChest) {
    event.npc.performAnimation(anim("chest_guthixian02_open01"));
    event.npc.setNpcTransformationId(named("npc", "tfa_unique_chest_vault_open"));
    return true;
  }
  room.open(event.player, event.npc);
  return true;
}

function searchChest(event) {
  const room = vaultOf(event.player);
  if (!room) return false;
  room.search(event.player, event.npc);
  return true;
}

function leaveVault(event) {
  const room = vaultOf(event.player);
  if (!room) return false;
  room.leave(event.player);
  return true;
}

function chestRoomOf(player) {
  const room = vaultOf(player);
  return room && room.loot.has(player.getUsername()) ? room : null;
}

/** The reward chest's buttons and items (their ids resolved at click time, from the cache). */
function chestClick(event) {
  if (event.scriptTrigger) return;
  const { player, buttonId } = event;
  const id = (key) => Shared.id("component", key);
  if (![id("CHEST_BANK_ALL"), id("CHEST_TAKE_ALL"), id("CHEST_DISCARD_ALL"), id("CHEST_ITEMS")].includes(buttonId)) return;
  event.handled = true;
  const room = chestRoomOf(player);
  if (!room) return;
  if (buttonId === id("CHEST_BANK_ALL")) room.takeAll(player, "bank");
  else if (buttonId === id("CHEST_TAKE_ALL")) room.takeAll(player, "inventory");
  else if (buttonId === id("CHEST_DISCARD_ALL")) room.discardAll(player);
  else {
    // Take / Take-5 / Take-10 / Take-All on one slot.
    const op = event.opId ?? event.action;
    const amount = op === 2 ? 5 : op === 3 ? 10 : op === 4 ? Number.MAX_SAFE_INTEGER : 1;
    room.take(player, Number.isInteger(event.slot) ? event.slot : -1, amount, "inventory");
  }
}

function readMerits({ player }) {
  if (!vaultOf(player)) return false;
  Records.open(player);
  return true;
}

module.exports = function registerVault(api) {
  Shared.bind(api);
  Raid.registerRoom("VAULT", VaultRoom);
  api.onNpcInteraction("<col=00ffff>Chest</col>", { Open: openChest, Search: searchChest });
  api.onNpcInteraction("<col=00ffff>Rift</col>", { Search: searchChest, Leave: leaveVault, "Quick-leave": leaveVault });
  api.onObjectInteraction("Merit scroll", { Read: readMerits });
  api.onInterfaceActionClick(chestClick);
  api.persistAttribute(HELD_ATTRIBUTE, null);
  api.persistAttribute(OWED_ATTRIBUTE, null);
  api.onPlayerLogin(deliverHeld);
  // The vault's chest, and what neither the bank nor the inventory could take, count towards the clue cap.
  api.onCustomEvent("treasure-trails:unclaimed", ({ player, items }) =>
    items.push(...(vaultOf(player)?.loot.get(player.getUsername())?.entries ?? []), ...held(player)));
};

Object.assign(module.exports, { VaultRoom, LAYOUT, CHEST_INV, EMPTY_MESSAGE, rollLoot, toEntries, awardPet, logLoot, HELD_ATTRIBUTE, OWED_ATTRIBUTE, deliverHeld });
