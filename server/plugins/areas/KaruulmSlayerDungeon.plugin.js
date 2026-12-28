"use strict";

/**
 * Extreme heat in the Karuulm Slayer Dungeon (docs/karuulm-slayer-dungeon.md).
 *
 * Wiki (Extreme heat, Karuulm Slayer Dungeon, Mount Karuulm): beyond the entrance chamber, where
 * the three Tasakaal stand, the floor burns a player for 4 damage every tick. Boots of stone,
 * Boots of Brimstone or granite boots keep it off, and so does the reward of the elite Kourend &
 * Kebos Diary, with any footwear or none.
 *
 * The entrance chamber is the cache map's walkable room around the elevator landing
 * (1311,10188): 1303-1320, 10185-10214 on level 0. Its exits are the three "Rocks" stepovers at
 * 1321,10205, 1302,10205 and 1311,10215 and the Mysterious pipe at 1316,10214 (to 1346,10232).
 * The Alchemical Hydra's chamber is its own private area: it asks for the heat with
 * `karuulm-dungeon:heat` { player } every tick (Lair.AlchemicalHydra.js; Wiki, Alchemical Hydra: "as it is found within
 * the volcano" the boots are needed there too).
 *
 * rsprox 227/910513 (Leagues V, a player without the boots or the diary):
 * - t12979, t13271, t13273: the rocks out of the entrance chamber warn first, then ask "Proceed regardless?";
 * - the climb starts at t13004 and ends with its line at t13006; t13007 the burn line, a tick before the first 4 damage,
 *   and again 16 ticks on (t13023).
 * The pipe warns too: players "will be warned if they attempt to explore beyond the entrance chamber" (Wiki, Extreme heat).
 * Its heat starting the tick after the crossing, as at the rocks, is ours: nobody without protection is recorded there.
 */
const ObstacleRunner = require("../skills/agility/ObstacleRunner.Agility");

const DAMAGE_PER_TICK = 4;
const BURN_MESSAGE = "The heat of the dungeon floor rapidly burns you.";
const BURN_MESSAGE_TICKS = 16;
const WARNING = {
  mesbox: "Warning: The heat of the ground beyond this point can burn you as<br>you walk upon it. It is recommended you wear appropriate boots for<br>this.",
  question: "Proceed regardless?",
  yes: "Yes.",
  no: "No",
};
/** The ways out of the entrance chamber: karuulm_safe_stepover, the three "Rocks", and the Mysterious pipe. */
const WAYS_OUT = new Set([34544, 34655]);
/** player -> the cycle their crossing out of the entrance chamber ended on, null while it lasts: the floor burns from the next. */
const leaving = new WeakMap();
/** player -> { ticks, cycle }: how long they have been burning, for the line's repeat. */
const burning = new WeakMap();
/**
 * Every level of the dungeon, west of the Alchemical Hydra's chamber (level 0, x 1356+). By
 * collision map flood fill, level 1's cave floor runs on to x 1361 (the drakes at 1356,10239) and
 * level 2's to x 1356 (y 10194-10203, beside the hellhounds).
 */
const DUNGEON = [
  { minX: 1230, maxX: 1355, minY: 10130, maxY: 10290, z: 0 },
  { minX: 1230, maxX: 1361, minY: 10130, maxY: 10290, z: 1 },
  { minX: 1230, maxX: 1356, minY: 10130, maxY: 10290, z: 2 },
];
/** The Tasakaal's chamber the elevator lands in, the one cool room. */
const ENTRANCE_CHAMBER = { minX: 1303, maxX: 1320, minY: 10185, maxY: 10214, z: 0 };

let core;
let pluginApi;
let protectiveBoots = null;

function inside(location, box) {
  return location.getZ() === box.z
    && location.getX() >= box.minX && location.getX() <= box.maxX
    && location.getY() >= box.minY && location.getY() <= box.maxY;
}

function inHeat(location) {
  return !inside(location, ENTRANCE_CHAMBER);
}

/** Wiki (Extreme heat): the three boots that keep the floor's heat off. */
function bootsIds() {
  const items = core.ItemIdentifiers;
  protectiveBoots ??= new Set([items.BOOTS_OF_STONE, items.BOOTS_OF_BRIMSTONE, items.GRANITE_BOOTS]);
  return protectiveBoots;
}

function wearsProtectiveBoots(player) {
  const feet = player.getEquipment().get(core.Equipment.FEET_SLOT);
  return !!feet && bootsIds().has(feet.getId());
}

function hasEliteDiaryReward(player) {
  const request = { player, diary: "kourend", tier: "elite", claimed: false };
  pluginApi.emitCustomEvent("diary:is-reward-claimed", request);
  return request.claimed === true;
}

function isProtected(player) {
  const status = { target: player, kind: "karuulm-heat", allow: true };
  pluginApi.emitCustomEvent("combat:status-apply", status);
  return status.allow === false || wearsProtectiveBoots(player) || hasEliteDiaryReward(player);
}

function burn(player) {
  const cycle = core.World.getProcessCycle();
  const last = burning.get(player);
  const ticks = last && cycle - last.cycle <= 1 ? last.ticks + 1 : 0;
  burning.set(player, { ticks, cycle });
  if (ticks % BURN_MESSAGE_TICKS === 0) player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, BURN_MESSAGE);
  player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(DAMAGE_PER_TICK, core.HitMask.RED)]);
}

/** One tick on the hot floor: damage unless the player is protected. */
function heat({ player }) {
  if (!player.isRegistered() || player.getHitpoints() <= 0) return;
  if (isProtected(player)) burning.delete(player);
  else burn(player);
}

/** `agility:obstacle-start`: a crossing out of the entrance chamber. */
function crossingStarted({ player, objectId }) {
  if (WAYS_OUT.has(objectId) && !inHeat(player.getLocation())) leaving.set(player, null);
}

/** `agility:obstacle`: it is done. */
function crossingEnded({ player }) {
  if (leaving.has(player)) leaving.set(player, core.World.getProcessCycle());
}

/** Whether the player is still on the way out, or came out this very tick. */
function onTheWayOut(player) {
  if (!leaving.has(player)) return false;
  const ended = leaving.get(player);
  const cycle = core.World.getProcessCycle();
  // One cut short never ends: it only counts while it lasts.
  if (ended === null ? ObstacleRunner.isCrossingAgilityObstacle(player, cycle) : cycle <= ended) return true;
  leaving.delete(player);
  return false;
}

/** `agility:confirm`: the ways out of the entrance chamber warn a player without protection; the way back in does not. */
function warnOnTheWayOut(request) {
  if (!WAYS_OUT.has(request.objectId) || inHeat(request.player.getLocation()) || isProtected(request.player)) return;
  request.confirm = WARNING;
}

function karuulmSlayerDungeon() {
  class KaruulmSlayerDungeon extends core.Area {
    getName() {
      return "Karuulm Slayer Dungeon";
    }

    process(mobile) {
      if (!mobile.isPlayer?.()) return;
      const player = mobile.getAsPlayer();
      if (inHeat(player.getLocation()) && !onTheWayOut(player)) heat({ player });
    }
  }
  return new KaruulmSlayerDungeon(DUNGEON.map(
    (box) => new core.Boundary(box.minX, box.maxX, box.minY, box.maxY, box.z),
  ));
}

module.exports = {
  name: "KaruulmSlayerDungeon",
  description: "The Karuulm Slayer Dungeon's extreme heat: 4 damage a tick beyond the entrance chamber without boots of stone, brimstone or granite boots, or the elite Kourend & Kebos Diary reward.",
  members: true,
  _test: { BURN_MESSAGE, WARNING, DAMAGE_PER_TICK, DUNGEON, ENTRANCE_CHAMBER, inHeat, isProtected, karuulmSlayerDungeon },
  register(api) {
    core = api.core;
    pluginApi = api;
    api.registerArea(karuulmSlayerDungeon());
    api.onCustomEvent("karuulm-dungeon:heat", heat);
    api.onCustomEvent("agility:confirm", warnOnTheWayOut);
    api.onCustomEvent("agility:obstacle-start", crossingStarted);
    api.onCustomEvent("agility:obstacle", crossingEnded);
  },
};
