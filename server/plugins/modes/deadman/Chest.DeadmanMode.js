"use strict";

/**
 * The permanent-Deadman chest (https://oldschool.runescape.wiki/w/Deadman%27s_chest_(scenery)): once an hour a chest
 * appears at one of the pinned places in data/chest-locations.json, announced to the world in purple ("A Deadman's
 * Chest has spawned at [location]!"). Opening it takes 60 seconds, 30 in multicombat, and any combat or inventory action
 * restarts the count; the character must not be in an instance, must be risking 250,000 in alchemy value (permanent
 * Deadman) and must have no PvP protection. The first to open it gets a tier 5 archaic emblem, rarely an Ancient
 * Warriors' armour piece.
 *
 * Not known: how long an unopened chest stays, what the refusals say, the armour's rate ("rare chance"; ours is
 * 1 in 10), the location text as the message shows it (the recorded wording: lower case, " (multi)" in multicombat (rsprox 911423)), and the dogsword's: its
 * "very rare" drop has no item in the cache. Zemouregal, who guards the chest, is not built.
 */
const Common = require("./Common.DeadmanMode");
const { locations } = require("./data/chest-locations.json");

const CLOSED = 60248; // "Loot"; 60250 is the open chest
const OPEN = 60250;
const INTERVAL_TICKS = 6000; // one hour
const OPEN_TICKS = 100; // 60 seconds
const MULTI_OPEN_TICKS = 50; // 30 seconds
const RISK = 250_000;
const SPAWN_MESSAGE = (where) => `<col=a53fff>A Deadman's Chest has spawned at ${where}!</col>`;
const OPENED_TICKS = 10; // how long the open chest stays
// ponytail: unconfirmed rate ("a rare chance"); 1 in 10 until a source gives it.
const ARMOUR_CHANCE = 1 / 10;
const EMBLEM = 12751; // Archaic emblem (tier 5)
/** Statius's full helm, platebody and platelegs; Vesta's chainbody and plateskirt; Zuriel's hood, top and bottom; Morrigan's coif, body and chaps. */
const ARMOUR = [22625, 22628, 22631, 22616, 22619, 22650, 22653, 22656, 22638, 22641, 22644];

let api;
let core;
/** The chest in the world: { location, object, openers: Map(player -> { left, seen }), openedTicks }. */
let chest = null;
let countdown = INTERVAL_TICKS;

function place(id, at) {
  const object = new core.GameObject(id, new core.Location(at[0], at[1], at[2]), 10, 0, null);
  core.ObjectManager.register(object, true);
  return object;
}

function remove() {
  if (chest?.object) core.ObjectManager.deregister(chest.object, true);
  chest = null;
}

function spawn(entry = locations[Math.floor(Math.random() * locations.length)]) {
  remove();
  chest = { entry, object: place(CLOSED, entry.tile), openers: new Map(), openedTicks: 0 };
  for (const player of core.World.getPlayers()) player?.sendMessage(SPAWN_MESSAGE(entry.multi ? `${entry.name} (multi)` : entry.name));
}

function signature(player) {
  return player.getInventory().getItems().map((item) => (item && item.getId() > 0 ? `${item.getId()}:${item.getAmount()}` : "-")).join(",");
}

function opening(player) {
  const combat = player.getCombat();
  return !combat.getTarget() && !combat.getAttacker();
}

/** The refusal for a character who may not open the chest now, or null. */
function refusal(player) {
  if (player.getPrivateArea?.()) return "You can't open the chest from an instance.";
  if (Common.protectedPlayer(player)) return "You can't open the chest while you have PvP protection.";
  if (Common.riskOf(player) < RISK) return "You must be risking at least 250,000 in alchemy value to open this chest.";
  return null;
}

function loot(event) {
  const { player } = event;
  if (!chest || event.objectId !== CLOSED || !Common.participant(player)) return false;
  const message = refusal(player);
  if (message) {
    player.sendMessage(message);
    return true;
  }
  chest.openers.set(player, { left: api.getAreaManager().inMulti(player) ? MULTI_OPEN_TICKS : OPEN_TICKS, seen: signature(player) });
  return true;
}

function reward(player) {
  const item = new core.Item(Math.random() < ARMOUR_CHANCE ? ARMOUR[Math.floor(Math.random() * ARMOUR.length)] : EMBLEM, 1);
  if (player.getInventory().canTake(item)) player.getInventory().addItem(item);
  else api.getItemOnGroundManager().registerLocation(player, item, player.getLocation());
  player.sendMessage(`You find ${item.getDefinition().getName()} in the chest.`);
}

/** One tick of every character opening the chest: the count, restarted by combat or an inventory change; the first to finish wins. */
function tickChest() {
  if (!chest) return;
  if (chest.openedTicks > 0) {
    if (--chest.openedTicks === 0) remove();
    return;
  }
  const multi = (player) => (api.getAreaManager().inMulti(player) ? MULTI_OPEN_TICKS : OPEN_TICKS);
  for (const [player, state] of chest.openers) {
    const here = player.getLocation();
    const away = !player.isRegistered() || here.getZ() !== chest.entry.tile[2]
      || Math.abs(here.getX() - chest.entry.tile[0]) > 2 || Math.abs(here.getY() - chest.entry.tile[1]) > 2 || refusal(player);
    if (away) { chest.openers.delete(player); continue; }
    const now = signature(player);
    if (!opening(player) || now !== state.seen) { state.left = multi(player); state.seen = now; continue; }
    if (--state.left > 0) continue;
    chest.openers.clear();
    core.ObjectManager.deregister(chest.object, true);
    chest.object = place(OPEN, chest.entry.tile);
    chest.openedTicks = OPENED_TICKS;
    reward(player);
    return;
  }
}

function tick() {
  if (--countdown <= 0) {
    countdown = INTERVAL_TICKS;
    spawn();
  }
  if (chest) tickChest();
}

module.exports = function attach(pluginApi) {
  if (!Common.enabled(pluginApi)) return;
  api = pluginApi;
  core = api.core;
  api.onObjectInteraction("Deadman's chest", { Loot: loot });
  api.getTaskManager().submit(new (class DeadmanChestTask extends core.Task {
    constructor() { super(1); }
    execute() { tick(); }
  })());
};

module.exports._test = { spawn, tick, tickChest, refusal, state: () => chest, locations, setCountdown: (ticks) => { countdown = ticks; }, remove };
