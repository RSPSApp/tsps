/**
 * The trapped chests: the cache's trapchest1 to trapchest4, all named "Chest" with the options Open and Search for
 * traps. One row a chest in KINDS, from its own Wiki page:
 * - 10 coins (trapchest1, 11735), https://oldschool.runescape.wiki/w/Chest_(10_coins): East Ardougne, the Rogues' Den,
 *   Rellekka, the magic axe hut and the Pirates' Hideout.
 * - nature rune (trapchest2, 11736), https://oldschool.runescape.wiki/w/Chest_(nature_rune).
 * - 50 coins (trapchest3, 11737), https://oldschool.runescape.wiki/w/Chest_(50_coins).
 * - blood runes (trapchest4, 11738), https://oldschool.runescape.wiki/w/Chest_(blood_runes): the Chaos Druid Tower
 *   dungeon's two (issue #8337). Once looted "a second magical trap" teleports the player to the house west of Elena
 *   in East Ardougne (the page's Teleport destination map: 2584,3337).
 * trapchest5 is the Ardougne Castle chest (ArdougneCastleChestDiary.AchievementDiaries.js).
 *
 * Search for traps disarms the trap and gives the loot, always; Open sets the trap off for the page's damage and gives
 * nothing. A looted chest locks for the page's own time (the Thieving page's list gives shorter ones: 3.5, 8, 45 and
 * 120 seconds; each chest's page is followed). Damage by current Hitpoints: the nature rune page's
 * floor(Hitpoints * 12 / 100) + 3 and the blood rune page's (9 * Hitpoints + 225) / 50, rounded (22 at 99, and 6 at 6,
 * which the page says can kill).
 *
 * No capture clicks these chests. The timeline and lines are the Rogues' Castle chest's (rsprox.net recording 462,
 * rev 233; the same trap-chest script family: its loc is trapchest-style with the same two options), ticks from the
 * click on the adjacent chest:
 * - Search for traps, 0: "You search the chest for traps." and "You find a trap on the chest." (both spam),
 *   human_lockedchest; 2: "You disable the trap." (spam), sound 2402; 4: "You open the chest." (spam),
 *   human_lockedchest, sound 52; 6: "You find some <loot> inside." (spam), human_openchest, the loot, the XP and
 *   the chest's loc swapped.
 * - Open, 0: "You have activated a trap on the chest." (spam), human_lockedchest, sound 2400; 1: the hit, with the
 *   player's own hurt voice (sound 518, delay 20).
 *
 * Ours (nothing captured): the loot lines' wording; the looted chest shown as the cache's emptytrapchest loc until the
 * respawn; the two coin chests' trap damage, which their pages only call "substantial" (the nature rune chest's
 * formula); the blood rune chests' teleport on the tick after the loot, announced with the trap line; the level refusal
 * (PicklockChests' line), the full-pack refusal (the Dark Chest's captured line) and "The chest is empty." (the
 * Hemenster chest's line here) for a looted chest, on either option.
 */
const ObstacleRunner = require("../agility/ObstacleRunner.Agility");
const PlayerHitSounds = require("../../combat/PlayerHitSounds.plugin");

const CHEST_EMPTY = "emptytrapchest";
const seconds = (n) => Math.round((n * 1000) / 600);
/** The nature rune page's damage by current Hitpoints. */
const scaledDamage = (hitpoints) => Math.floor((hitpoints * 12) / 100) + 3;

/** One row a chest: `tiles` limits a row to those placements, `teleport` is a second trap's destination. */
const KINDS = Object.freeze([
  {
    chest: "trapchest1", target: "10 coins chest", level: 13, xp: 7.8, respawn: seconds(7),
    loot: [["COINS", 10]], found: "some coins", damage: scaledDamage,
  },
  {
    chest: "trapchest2", target: "nature rune chest", level: 28, xp: 25, respawn: seconds(15),
    loot: [["NATURE_RUNE", 1], ["COINS", 3]], found: "a nature rune and some coins", damage: scaledDamage,
  },
  {
    chest: "trapchest3", target: "50 coins chest", level: 43, xp: 125, respawn: seconds(50),
    loot: [["COINS", 50]], found: "some coins", damage: scaledDamage,
  },
  {
    chest: "trapchest4", target: "Chaos Druid Tower chest", level: 59, xp: 250, respawn: seconds(135),
    loot: [["BLOOD_RUNE", 2], ["COINS", 500]], found: "some blood runes and coins",
    damage: (hitpoints) => Math.round((9 * hitpoints + 225) / 50),
    tiles: ["2586,9734,0", "2586,9737,0"], teleport: [2584, 3337, 0],
  },
]);

const SOUND = Object.freeze({ TRAP: 2400, DISABLE: 2402, OPEN: 52 });
const MESSAGE = Object.freeze({
  SEARCH: { spam: "You search the chest for traps." },
  FIND: { spam: "You find a trap on the chest." },
  DISABLE: { spam: "You disable the trap." },
  OPEN: { spam: "You open the chest." },
  TRAP: { spam: "You have activated a trap on the chest." },
});
const FULL_MESSAGE = "You don't have enough inventory space to take anything from the chest.";
const EMPTY_MESSAGE = "The chest is empty.";

let api;
let core;
let ids = null;
/** ObstacleRunner is set up on the first attempt, not at attach (unit tests attach with a partial api). */
let runnerReady = false;
/** Players mid-search or mid-trap. */
const attempts = new WeakSet();
/** Looted chests by tile: { closed, empty, kind }. */
const looted = new Map();

function resolveIds() {
  if (ids) return ids;
  const cache = core.CacheDefinitions;
  ids = {
    kinds: new Map(KINDS.map((kind) => [cache.getLocId(kind.chest), kind])),
    empty: cache.getLocId(CHEST_EMPTY),
    lockedChest: cache.getSeqId("human_lockedchest"),
    openChest: cache.getSeqId("human_openchest"),
  };
  return ids;
}

const tileKey = (location) => `${location.getX()},${location.getY()},${location.getZ()}`;

/** The row of a closed or looted chest, or null for any other chest. */
function kindOf(object) {
  if (!object) return null;
  const id = resolveIds();
  const key = tileKey(object.getLocation());
  if (object.getId() === id.empty) return looted.get(key)?.kind ?? null;
  const kind = id.kinds.get(object.getId());
  return kind && (!kind.tiles || kind.tiles.includes(key)) ? kind : null;
}

function lootItems(kind) {
  return kind.loot.map(([key, amount]) => new core.Item(core.ItemIdentifiers[key], amount));
}

/** Every loot item fits: a stack it joins, or a free slot each. */
function fits(player, items) {
  const inventory = player.getInventory();
  let slots = 0;
  for (const item of items) {
    if (inventory.getAddableAmount(item) < item.getAmount()) return false;
    if (!inventory.contains(item.getId())) slots++;
  }
  return inventory.getFreeSlots() >= slots;
}

function give(player, items) {
  const inventory = player.getInventory();
  for (const item of items) inventory.add(item, false);
  inventory.refreshItems();
}

/** The chest shows empty to everyone until the respawn. */
function emptyChest(object, kind) {
  const key = tileKey(object.getLocation());
  if (looted.has(key)) return;
  const closed = object;
  const empty = new core.GameObject(resolveIds().empty, closed.getLocation().clone(), closed.getType(), closed.getFace(), closed.getPrivateArea());
  const state = { closed, empty, kind };
  looted.set(key, state);
  core.ObjectManager.deregister(closed, true);
  core.ObjectManager.register(empty, true);
  core.TaskManager.submit(new core.CountdownTask(empty, kind.respawn, () => respawn(key)));
}

function respawn(key) {
  const state = looted.get(key);
  if (!state) return;
  looted.delete(key);
  core.ObjectManager.deregister(state.empty, true);
  core.ObjectManager.register(state.closed, true);
}

function loot(player, object, kind, run) {
  // Checked again as it lands: another player may have emptied the chest, or the pack filled, since the click.
  if (looted.has(tileKey(object.getLocation()))) {
    player.sendMessage(EMPTY_MESSAGE);
    run.task?.stop();
    return;
  }
  const items = lootItems(kind);
  if (!fits(player, items)) {
    player.sendMessage(FULL_MESSAGE);
    run.task?.stop();
    return;
  }
  give(player, items);
  player.getSkillManager().addExperiences(core.Skill.THIEVING, kind.xp);
  emptyChest(object, kind);
  api.emitCustomEvent("chest:opened", { player, objectId: object.getId() });
  api.emitCustomEvent("thieving:success", { player, skill: core.Skill.THIEVING, method: "chest", target: kind.target });
}

function searchSteps(player, object, kind, run) {
  const id = resolveIds();
  return [
    { msg: MESSAGE.SEARCH },
    { msg: MESSAGE.FIND },
    { anim: id.lockedChest },
    { wait: 2 },
    { msg: MESSAGE.DISABLE },
    { sound: SOUND.DISABLE },
    { wait: 2 },
    { msg: MESSAGE.OPEN },
    { anim: id.lockedChest },
    { sound: SOUND.OPEN },
    { wait: 2 },
    { run: () => loot(player, object, kind, run) },
    { msg: { spam: `You find ${kind.found} inside.` } },
    { anim: id.openChest },
    ...(kind.teleport ? [{ wait: 1 }, { msg: MESSAGE.TRAP }, { anim: -1 }, { tele: [...kind.teleport] }] : []),
  ];
}

/** The trap: the chest's damage, in the player's own hurt voice (the Rogues' chest's sound 518, delay 20). */
function spring(player, kind) {
  const damage = kind.damage(player.getSkillManager().getCurrentLevel(core.Skill.HITPOINTS));
  const hit = new core.HitDamage(damage, core.HitMask.RED).onApplied((taken) => {
    if (taken > 0) PlayerHitSounds.playOwnHurtSound(player);
  });
  player.getCombat().getHitQueue().addPendingDamage([hit]);
}

function trapSteps(player, kind) {
  const id = resolveIds();
  return [
    { msg: MESSAGE.TRAP },
    { anim: id.lockedChest },
    { sound: SOUND.TRAP },
    { wait: 1 },
    { run: () => spring(player, kind) },
  ];
}

function start(player, object, steps) {
  if (!runnerReady) {
    ObstacleRunner.init(api);
    runnerReady = true;
  }
  const run = {};
  player.setPositionToFace(object.getLocation());
  attempts.add(player);
  run.task = ObstacleRunner.run({ player, object }, steps(run), {
    keepAnimation: true,
    onFinish: () => attempts.delete(player),
  });
}

/** Search for traps: the loot. False for any other chest, so its own handler answers. */
function search(event) {
  const { player, object } = event;
  const kind = player ? kindOf(object) : null;
  if (!kind) return false;
  if (attempts.has(player) || ObstacleRunner.isBusy(player)) return true;
  if (looted.has(tileKey(object.getLocation()))) {
    player.sendMessage(EMPTY_MESSAGE);
    return true;
  }
  if (player.getSkillManager().getCurrentLevel(core.Skill.THIEVING) < kind.level) {
    player.sendMessage(`You need a Thieving level of at least ${kind.level} to do this.`);
    return true;
  }
  if (!fits(player, lootItems(kind))) {
    player.sendMessage(FULL_MESSAGE);
    return true;
  }
  start(player, object, (run) => searchSteps(player, object, kind, run));
  return true;
}

/** Open: the trap, and nothing from the chest. */
function open(event) {
  const { player, object } = event;
  const kind = player ? kindOf(object) : null;
  if (!kind) return false;
  if (attempts.has(player) || ObstacleRunner.isBusy(player)) return true;
  if (looted.has(tileKey(object.getLocation()))) {
    player.sendMessage(EMPTY_MESSAGE);
    return true;
  }
  start(player, object, () => trapSteps(player, kind));
  return true;
}

module.exports = function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  ids = null;
  runnerReady = false;
  pluginApi.onObjectInteraction("Chest", { Open: open, "Search for traps": search });
};
module.exports._test = {
  KINDS, CHEST_EMPTY, looted, resolveIds, search, open,
  reset() { for (const key of [...looted.keys()]) respawn(key); ids = null; },
};
