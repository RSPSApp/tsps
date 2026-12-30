"use strict";

/**
 * The run's loot and Glory, and the rewards chest.
 *
 * Capture: opening the intermission sends the three reward inventories in full - 843 what has
 * been earned, 844 the next wave's loot (80 sunfire splinters before wave 1), 845 the last
 * wave's - and script 4931's three values after the offer are theirs (0, 30560, 0: the
 * splinters at 382 each). rsprox labels them longs, but this cache's 4931 takes 8 ints. Dying empties the preview, and
 * the chest's value line (246:3) reads "Total Value: 0".
 * Wiki ("Fortis Colosseum", "Rewards Chest (Fortis Colosseum)", "Glory"):
 * - Dying, teleporting or logging out loses the loot. Ending the run between waves, or beating
 *   Sol Heredit, brings the rewards chest out in the middle of the arena with Minimus beside
 *   it to leave by; leaving through Minimus restores the player's stats.
 * - Glory per wave: the completion bonus (100 x wave, plus 1,000 on wave 12), the same again
 *   while the wave's damage counter is 0 (the Wiki's "no damage from NPCs": environmental damage -
 *   Solarflare, molten sand, the sky javelin - does not count), every active modifier's Glory times
 *   its tier, and a time bonus of 500 x wave less wave points a tick, floored at 0 and not
 *   rounded (the Wiki rounds it down to even; live does not). Only the best
 *   run counts, and dying keeps a run's Glory; teleporting out doesn't.
 * - Wave 12's pet roll (Smol Heredit, 1/200).
 * rsprox 1227 and 4117: the rewards modal, item withdrawal, banking and discard confirmation.
 * RSProx 237/01150 t25440-25449 and t14991-15002: the chest's and Minimus's tiles and timing.
 * RuneLite (gameval): the chest's appearing animation 10825.
 */

const Shared = require("./Shared.Colosseum");
const Loot = require("./Loot.Colosseum");
const { byKey } = require("./Modifiers.Colosseum");
const Scoreboard = require("./Scoreboard.Colosseum");

const INVENTORY = { REWARDS: 843, FUTURE: 844, PREVIOUS: 845 };
const INVENTORY_SIZE = 28;
const CHEST = { id: 50741, x: 1829, y: 3105, rotation: 1, appear: 10825 };
const MINIMUS_BY_CHEST = { x: 1830, y: 3103 };
/** The chest stands on 3x3 tiles from its south-west corner (the capture's facing at the open reads sizes 3 x 3). */
const CHEST_SIZE = 3;
/** Where a player standing on the chest's tiles when it appears is put (capture: two of two). */
const CHEST_CLEARANCE_TILE = { x: 1826, y: 3107 };
/**
 * The fly-back that carries them there (capture, both samples): the player is on the clearance tile
 * from that tick, the exact move runs from where they stood over 60 client cycles facing east (the
 * encoder's direction 1, angle 1536) with the troll fly-back animation, and the player is busy for
 * the two ticks it takes.
 */
const CHEST_FLYBACK = { anim: 1157, cycles: 60, ticks: 2, direction: 1 };
const VARP_CURRENT_GLORY = 4132;

const CHEST_INTERFACE = 864;
const LEGACY_INTERFACE = 246;
const COMPONENT = { MODIFIERS: 11, DISCARD_ALL: 13, TAKE_ALL: 14, BANK_ALL: 15, ITEMS: 17 };
const LEGACY_COMPONENT = { VALUE: 3, ITEMS: 11 };
const ITEMS_UID = (CHEST_INTERFACE << 16) | COMPONENT.ITEMS;
const LEGACY_ITEMS_UID = (LEGACY_INTERFACE << 16) | LEGACY_COMPONENT.ITEMS;
const VALUE_UID = (LEGACY_INTERFACE << 16) | LEGACY_COMPONENT.VALUE;
const SCRIPT_CHEST_INIT = 4923;
const SCRIPT_CHEST_VALUE = 4929;
const VARBIT_LOOT_OPENED = 9802;
const SCRIPT_ITEM_OPS = 149;
const OP1 = 1 << 1;

const GLORY = { completion: 100, noDamage: 100, final: 1000, timeStart: 500 };

function runOf(player) {
  return require("./Run.Colosseum").runOf(player);
}

function valueOf(items) {
  const { ItemDefinition } = Shared.core();
  return items.reduce((sum, { id, amount }) => sum + (ItemDefinition.forId(id)?.getValue?.() ?? 0) * amount, 0);
}

function merge(into, items) {
  for (const { id, amount, meta } of items) {
    // One with metadata (a Varlamore token) is a copy of its own.
    const existing = meta ? null : into.find((entry) => entry.id === id && !entry.meta);
    if (existing) existing.amount += amount;
    else into.push(meta ? { id, amount, meta } : { id, amount });
  }
}

// ---------------------------------------------------------------- the run

function start(run) {
  run.loot = { rewards: [], future: Loot.roll(1, run.player, run.random), previous: [] };
  run.glory = 0;
  run.player.getPacketSender().sendConfig(VARP_CURRENT_GLORY, 0);
}

/** An Echo run skips the waves: the chest starts with wave 12's loot ready (Wiki: it rolls wave 12's drops). */
function startEcho(run) {
  run.loot = { rewards: [], future: Loot.roll(Shared.FINAL_WAVE, run.player, run.random), previous: [] };
  run.glory = 0;
  run.player.getPacketSender().sendConfig(VARP_CURRENT_GLORY, 0);
}

/**
 * Sol (Echo) has fallen: wave 12's loot, the Varlamore orb's absence aside, and the Echo equipment `extra` go into the
 * chest. Ours: no Glory for an Echo run (the Wiki gives none).
 */
function echoCompleted(run, extra) {
  const earned = run.loot.future;
  const equipment = extra.map(({ itemId, amount }) => ({ id: itemId, amount }));
  merge(run.loot.rewards, earned);
  merge(run.loot.rewards, equipment);
  Loot.received(run.player, earned);
  run.loot.previous = earned;
  run.loot.future = [];
  run.loot.victoryLoot = [...earned, ...equipment];
  if (Loot.rollsPet(run.random)) {
    Shared.api().emitCustomEvent("npc-drops:roll", { player: run.player, drops: [{ itemId: Loot.SMOL_HEREDIT, amount: 1 }] });
  }
}

function sendInventories(run) {
  const sender = run.player.getPacketSender();
  sender.sendInventory(INVENTORY.REWARDS, INVENTORY_SIZE, run.loot.rewards);
  sender.sendInventory(INVENTORY.FUTURE, INVENTORY_SIZE, run.loot.future);
  sender.sendInventory(INVENTORY.PREVIOUS, INVENTORY_SIZE, run.loot.previous);
}

const INT_MAX = 2147483647;

/** Before the intermission screen: the three inventories, and their values for script 4931. */
function intermission(run) {
  sendInventories(run);
  const { rewards, future, previous } = run.loot;
  return [rewards, future, previous].map((items) => Math.min(INT_MAX, valueOf(items)));
}

function modifierGlory(run) {
  let total = 0;
  for (const [key, tier] of run.modifiers.tiers) total += (byKey(key)?.glory ?? 0) * tier;
  return total;
}

/**
 * A wave's Glory, in the Wiki's four parts: the completion bonus (100 x wave, and 1,000 more on
 * wave 12), a second 100 x wave while no damage is on the wave's counter, the active modifiers'
 * Glory times their tier, and the time bonus, wave x (500 - the wave's ticks) floored at 0.
 *
 * The time bonus is **not** rounded, which differs from the Wiki ("it is impossible to receive an
 * odd-numbered time bonus ... rounded down to the next even number"). Normal-world rev 243
 * completions keep the odd figure (wave 1 in 63 ticks gives 837 = 100 + 100 + 200 + 437, local ids
 * 1002662, 1002664 and 1002665; wave 3 in 253 ticks gives 1941 with a 741 bonus, 1002663), as do 125
 * of the twelve Leagues VI captures' 482 completions (rsprox.net 1150, 1156 and 1239, revisions
 * 237-238). The recording of the mode whose content it is outranks the Wiki. The no-damage part
 * is awarded when `colosseum_wave_damage_taken` (4134) is 0, which is also how the intermission's
 * own script (4943) draws the summary tab's "Damage taken" line.
 */
function gloryFor(run, wave) {
  const time = Math.max(0, (GLORY.timeStart - run.waveTicks) * wave);
  return GLORY.completion * wave
    + (wave >= Shared.FINAL_WAVE ? GLORY.final : 0)
    + (run.waveDamage > 0 ? 0 : GLORY.noDamage * wave)
    + modifierGlory(run)
    + time;
}

/** A wave cleared: its loot joins the chest, the next wave's is rolled, and Glory is earned. */
function waveCompleted(run) {
  const wave = run.wave;
  const earned = run.loot.future;
  merge(run.loot.rewards, earned);
  Loot.received(run.player, earned);
  // The collection log counts the chest when the player opens it (countChest), not here: the
  // player may still press Continue into a run that dies and loses everything.
  run.loot.previous = earned;
  run.loot.future = wave < Shared.FINAL_WAVE ? Loot.roll(wave + 1, run.player, run.random) : [];
  if (wave >= Shared.FINAL_WAVE) {
    // `colosseum:victory-drops` { player, source, drops }: a league adds its own (Raging Echoes' Varlamore echo orb).
    const extra = [];
    Shared.api().emitCustomEvent("colosseum:victory-drops", { player: run.player, source: "Fortis Colosseum", drops: extra });
    const orbs = extra.map((drop) => ({ id: drop.id ?? drop.itemId, amount: drop.amount }));
    merge(run.loot.rewards, orbs);
    run.loot.victoryLoot = [...earned, ...orbs];
  }
  if (wave >= Shared.FINAL_WAVE && Loot.rollsPet(run.random)) {
    Shared.api().emitCustomEvent("npc-drops:roll", { player: run.player, drops: [{ itemId: Loot.SMOL_HEREDIT, amount: 1 }] });
  }
  run.glory += gloryFor(run, wave);
  run.player.getPacketSender().sendConfig(VARP_CURRENT_GLORY, run.glory);
  // "colosseum:glory" { player, glory }: the run's Glory so far, for a league's "Obtain 40,000/58,000 Glory".
  Shared.api().emitCustomEvent("colosseum:glory", { player: run.player, glory: run.glory });
}

/**
 * Opening the chest counts its whole contents in the collection log, one tick later and before
 * any item is taken - not at Sol's death or the wave end, and not on the take. Every public
 * Colosseum capture with a new log entry shows the open: 237/1150 opens the chest on t15012 and
 * logs Dizana's quiver and Echo crystal on t15013 (the player takes them on t15014-15), opens on
 * t24640 and logs the fanatic helm and cuirass on t24641, opens on t25457 and logs the chausses
 * on t25458; 237/1156 opens on t10632 and logs Uncut onyx on t10633 and opens on t11408 and logs
 * Tonalztics of Ralos on t11409. Sol's death is 4 to 21 ticks before those opens, so the kill is
 * not the moment. Reopening a chest counts nothing.
 */
function countChest(run) {
  if (run.loot.counted) return;
  run.loot.counted = true;
  const entries = run.loot.rewards.map(({ id, amount }) => ({ id, amount }));
  Shared.later(run, 1, () => {
    if (!run.chest) return;
    for (const entry of entries) {
      Shared.api().emitCustomEvent("collection-log:obtain", { player: run.player, itemId: entry.id, amount: entry.amount });
    }
  });
}

/** Only the best run's Glory counts. */
function keepGlory(run) {
  const player = run.player;
  if (run.glory > Shared.gloryOf(player)) {
    player.setAttribute(Shared.ATTR.GLORY, run.glory);
    Shared.syncGlory(player);
  }
  Scoreboard.gloryKept(run);
}

/** Died, teleported or logged out: the loot is gone. */
function lost(run) {
  run.loot = { rewards: [], future: [], previous: [] };
  sendInventories(run);
  run.player.getPacketSender().sendString("Total Value: 0", VALUE_UID);
}

function bringOutMinimus(run, options = { face: Shared.core().Direction.WEST.getId() }) {
  run.spawnMinimus(MINIMUS_BY_CHEST, options);
  // Capture (R1 t5366): the Minimus who comes out with the chest carries enabled ops 0b00100 -
  // only his third option, Leave; Start-wave is gone once the run is won.
  run.minimus?.setEnabledOps?.(0b00100);
}

/**
 * Capture: the kill clears the track to silence, plays the jingle with its own 4671ms length, then
 * leaves silence fading out. The track is not re-sent here - the engine's sendJingle re-sends the
 * current one - so the three sends are made directly.
 */
function announceVictory(run) {
  bringOutMinimus(run);
  // Capture: the track is cleared to silence, the jingle plays with its own 4671ms length, then
  // silence is left fading out. The track is not re-sent (the engine's sendJingle would).
  Shared.playVictoryJingle(run.player);
  // Capture: the chest is pointed out on the tick Minimus comes out beside it.
  run.player.sendMessage("<col=00ff00>Search the chest nearby to retrieve your earned rewards!</col>");
}

/**
 * The intermission's Claim, once confirmed: the same pointing out as a win, without the jingle -
 * Minimus beside the chest, the track fading to silence and the line, all on the confirm click's
 * tick, the chest on the next (RSProx: three of our claims, one a tick late, and 237/1235
 * t7043 -> t7044, 237/1239 t159 -> t160, 237/1245 t8517 -> t8518).
 */
function announceClaim(run) {
  bringOutMinimus(run);
  Shared.playSong(run.player, Shared.MUSIC.SILENCE, Shared.MUSIC_KILL_TAIL_FADES);
  run.player.sendMessage("<col=00ff00>Search the chest nearby to retrieve your earned rewards!</col>");
}

/** Whether a tile is one of the chest's. */
function onChest({ x, y }) {
  return x >= CHEST.x && x < CHEST.x + CHEST_SIZE && y >= CHEST.y && y < CHEST.y + CHEST_SIZE;
}

/** The exact move to the clearance tile, as Yama's stones do it: the player is there already, the move is drawn from where they stood. */
function flyBack(run) {
  const { Animation, ForceMovement, Location } = Shared.core();
  const player = run.player;
  const from = player.getLocation().clone();
  const to = Shared.loc(CHEST_CLEARANCE_TILE);
  const movement = new ForceMovement(
    from, new Location(to.getX() - from.getX(), to.getY() - from.getY()), 0, CHEST_FLYBACK.cycles, CHEST_FLYBACK.direction, CHEST_FLYBACK.anim,
  );
  player.getMovementQueue().reset();
  player.performAnimation(new Animation(CHEST_FLYBACK.anim));
  player.setForceMovement(movement);
  player.moveTo(to);
  player.setPositionToFace?.(Shared.loc({ x: to.getX() + 1, y: to.getY() }));
  const sender = player.getPacketSender();
  sender.setBusyModal(true);
  // The move was sent with this tick's update; the next tick clears it.
  Shared.later(run, 1, () => player.getForceMovement() === movement && player.setForceMovement(null));
  Shared.later(run, CHEST_FLYBACK.ticks, () => {
    if (run.stage !== "ended") sender.setBusyModal(false);
  });
}

/**
 * The run is over with loot to claim: bring out the rewards chest. It falls with its two sounds
 * (captured on every appearance, not on the open: the drop at 10 cycles and the claim "ding" at
 * 45, at the chest, range 15) and a player standing on its tiles is put on the clearance tile in
 * the same tick, flying back (our claims: from the corner tiles 1831,3107 and 1829,3105 to 1826,3107; a player
 * outside the tiles, at 1826,3108, stayed). The public captures carry no player tiles.
 */
function bringOutChest(run) {
  const { Animation, GameObject, ObjectManager } = Shared.core();
  const chest = new GameObject(CHEST.id, Shared.loc(CHEST), 10, CHEST.rotation, run.area);
  ObjectManager.register(chest, true);
  run.player.getPacketSender().sendObjectAnimation?.(chest, new Animation(CHEST.appear));
  run.chest = chest;
  const standing = run.player.getLocation();
  if (onChest({ x: standing.getX(), y: standing.getY() })) flyBack(run);
  Shared.areaSound(run.player, Shared.SOUND.MODIFIER_CLAIM_CHEST, { x: CHEST.x, y: CHEST.y }, { radius: 15, delay: 10 });
  Shared.areaSound(run.player, Shared.SOUND.MODIFIER_CLAIM, { x: CHEST.x, y: CHEST.y }, { radius: 15, delay: 45 });
  // Capture (R1 5367 -> 5376): the Sol kill's loot notifications (ValueWarnings' "Valuable
  // drop:"/"Untradeable drop:" lines) come nine ticks after the chest appears, six of each
  // valuable stack and the untradeable quiver - not the earlier waves' loot, which stays quiet.
  if (run.loot.victoryLoot?.length) {
    Shared.later(run, 9, () => {
      if (run.stage !== "finished" && run.stage !== "won") return;
      Shared.api().emitCustomEvent("drops:received", { player: run.player, drops: run.loot.victoryLoot });
    });
  }
}

function removeChest(run) {
  if (!run.chest) return;
  Shared.core().ObjectManager.deregister(run.chest, true);
  run.chest = null;
  run.player.getPacketSender().sendVarbit(VARBIT_LOOT_OPENED, 0);
}

// ---------------------------------------------------------------- the chest

function rewardsOf(player) {
  const run = runOf(player);
  return run?.chest ? run.loot.rewards : null;
}

function sendChestValue(player, rewards) {
  const sender = player.getPacketSender();
  const { ItemDefinition } = Shared.core();
  const total = rewards.reduce((sum, { id, amount }) => sum + BigInt(ItemDefinition.forId(id)?.getValue?.() ?? 0) * BigInt(amount), 0n);
  const value = total > 9223372036854775807n ? 9223372036854775807n : total;
  sender.sendString(`Total Value: ${value.toLocaleString("en-US")}`, VALUE_UID);
  sender.sendInterfaceScript(SCRIPT_CHEST_VALUE, [value]);
}

function refreshChest(player, rewards) {
  player.getPacketSender().sendInventory(INVENTORY.REWARDS, INVENTORY_SIZE, rewards);
  sendChestValue(player, rewards);
}

function openChest(event) {
  const { player } = event;
  const rewards = rewardsOf(player);
  if (!rewards) return false;
  if (rewards.length === 0) {
    player.sendMessage(EMPTY_CHEST);
    return true;
  }
  const sender = player.getPacketSender();
  sender.sendVarbit(VARBIT_LOOT_OPENED, 1);
  const run = runOf(player);
  if (!run.loot.tracked && rewards.length > 0) {
    run.loot.tracked = true;
    // Enum 4976: 115 = "Fortis Colosseum" (category 3 matches minigame sources on live)
    Shared.api().emitCustomEvent("loot-tracker:add", {
      player,
      source: 115,
      category: 3,
      items: rewards.filter((r) => r.amount > 0).map((r) => [r.id, r.amount]),
    });
  }
  sender.sendInventory(INVENTORY.REWARDS, INVENTORY_SIZE, rewards);
  sender.sendInterface(CHEST_INTERFACE);
  // Capture (R1 5391): the wave the chest closed on (12) and the run's modifier mask, e.g.
  // (12, 1841) - not a fixed pair.
  sender.sendClientScript(SCRIPT_CHEST_INIT, run.wave, run.modifiers.activeMask());
  sendChestValue(player, rewards);
  sender.sendInterfaceFlagsRange((CHEST_INTERFACE << 16) | COMPONENT.MODIFIERS, 0, 26, OP1);
  sender.sendInterfaceFlagsRange(ITEMS_UID, 0, 30, OP1 | (1 << 2) | (1 << 3) | (1 << 4) | (1 << 5));
  sender.sendClientScript(SCRIPT_ITEM_OPS, LEGACY_ITEMS_UID, INVENTORY.REWARDS, 4, 4, 0, -1, "Take", "Take-5", "Take-All", "Take-X", "");
  countChest(run);
  return true;
}

function bankFor(player, id) {
  const { Bank } = Shared.core();
  for (let tab = 0; tab < Bank.TOTAL_BANK_TABS; tab++) {
    if (tab !== Bank.BANK_SEARCH_TAB_INDEX && player.getBank(tab).contains(id)) return player.getBank(tab);
  }
  for (let tab = 0; tab < Bank.TOTAL_BANK_TABS; tab++) {
    if (tab !== Bank.BANK_SEARCH_TAB_INDEX && player.getBank(tab).getFreeSlots() > 0) return player.getBank(tab);
  }
  return null;
}

/** Moves up to `amount` of one entry to the inventory or bank; returns how many moved. */
function take(player, entry, amount, destination) {
  const { Item } = Shared.core();
  const wanted = Math.max(0, Math.min(entry.amount, amount));
  if (wanted === 0) return 0;
  const item = (count) => new Item(entry.id, count, entry.meta);
  if (destination === "bank") {
    const bank = bankFor(player, entry.id);
    const banked = bank ? bank.getAddableAmount(item(wanted)) : 0;
    if (banked <= 0) return 0;
    bank.add(item(banked), false);
    return banked;
  }
  const inventory = player.getInventory();
  const moved = inventory.getAddableAmount(item(wanted));
  if (moved <= 0) return 0;
  inventory.add(item(moved), false);
  inventory.refreshItems();
  return moved;
}

const EMPTY_CHEST = "The chest appears to be empty.";
const TAKE_ALL_REFUSAL = {
  bank: "Your bank cannot hold your items.",
  inventory: "You don't have enough space to take anything.",
};

/**
 * Takes or banks everything that fits, with one line if nothing does.
 * Bank-all on an empty chest: "You have nothing to deposit." Either way the value line is resent.
 */
function takeAll(player, destination) {
  if (player.getInterfaceId() !== CHEST_INTERFACE) return;
  const rewards = rewardsOf(player);
  if (!rewards) return;
  if (rewards.length === 0) {
    if (destination === "bank") player.sendMessage("You have nothing to deposit.");
  } else {
    let moved = 0;
    for (const entry of [...rewards]) {
      const taken = take(player, entry, entry.amount, destination);
      moved += taken;
      entry.amount -= taken;
      if (entry.amount <= 0) rewards.splice(rewards.indexOf(entry), 1);
    }
    // Ours: when only some of the rewards fit, the rest stay in the chest without a line.
    if (moved === 0) player.sendMessage(TAKE_ALL_REFUSAL[destination]);
  }
  refreshChest(player, rewards);
}

function clickBankAll({ player }) {
  if (player.getInterfaceId() !== CHEST_INTERFACE || !Shared.core().Bank.takesDeliveries(player)) return;
  takeAll(player, "bank");
}

function clickTakeAll({ player }) {
  takeAll(player, "inventory");
}

function clickDiscardAll({ player }) {
  if (player.getInterfaceId() !== CHEST_INTERFACE) return;
  const rewards = rewardsOf(player);
  if (!rewards?.length) return;
  player.getPacketSender().sendInterfaceRemoval();
  Shared.options(player, "Are you sure? You can't get your discarded rewards back!",
    "Yes, discard my rewards.", () => {
      if (rewardsOf(player) !== rewards) return;
      rewards.length = 0;
      player.sendMessage("The chest empties before your eyes...");
      refreshChest(player, rewards);
    },
    "No, keep my rewards.", () => openChest({ player }));
}

function clickItem(event) {
  const { player } = event;
  if (player.getInterfaceId() !== CHEST_INTERFACE) return;
  const rewards = rewardsOf(player);
  const entry = rewards?.[Number.isInteger(event.slot) ? event.slot : -1];
  if (!entry || (event.itemId != null && event.itemId !== entry.id)) return;
  const op = event.opId ?? event.action;
  const withdraw = (amount) => {
    if (player.getInterfaceId() !== CHEST_INTERFACE || rewardsOf(player) !== rewards || !rewards.includes(entry) || !Number.isSafeInteger(amount) || amount <= 0) return;
    const moved = take(player, entry, amount, "inventory");
    if (moved === 0) player.sendMessage("You don't have enough inventory space to take any.");
    entry.amount -= moved;
    if (entry.amount <= 0) rewards.splice(rewards.indexOf(entry), 1);
    refreshChest(player, rewards);
  };
  if (op === 1) withdraw(1);
  else if (op === 2) withdraw(5);
  else if (op === 3) withdraw(entry.amount);
  else if (op === 4) {
    const action = { acceptsZero: false, execute(amount) {
      if (player.getEnteredAmountAction() !== action) return;
      player.setEnteredAmountAction(null);
      withdraw(amount);
    } };
    player.setEnteredAmountAction(action);
    player.getPacketSender().sendEnterAmountPrompt("Enter amount:");
  }
}

module.exports = function registerColosseumRewards(api) {
  Shared.bind(api);
  api.persistAttribute(Loot.ATTR_FANATIC);
  api.onObjectInteraction("Rewards Chest", { Search: openChest });
  api.onInterfaceActionButton((CHEST_INTERFACE << 16) | COMPONENT.BANK_ALL, clickBankAll);
  api.onInterfaceActionButton((CHEST_INTERFACE << 16) | COMPONENT.TAKE_ALL, clickTakeAll);
  api.onInterfaceActionButton((CHEST_INTERFACE << 16) | COMPONENT.DISCARD_ALL, clickDiscardAll);
  api.onInterfaceActionButton(ITEMS_UID, clickItem);
};

Object.assign(module.exports, {
  INVENTORY, CHEST, MINIMUS_BY_CHEST, VARP_CURRENT_GLORY,
  start, startEcho, echoCompleted, intermission, gloryFor, waveCompleted, keepGlory, lost, bringOutChest, bringOutMinimus, announceVictory, announceClaim, removeChest,
  openChest, valueOf, rewardsOf, countChest,
});
/** The rewards chest as a player uses it (Facts.Colosseum). */
module.exports.facts = { object: CHEST.id, option: "Search", interface: CHEST_INTERFACE, bankAll: COMPONENT.BANK_ALL, takeAll: COMPONENT.TAKE_ALL, inventory: INVENTORY.REWARDS, empty: EMPTY_CHEST };
