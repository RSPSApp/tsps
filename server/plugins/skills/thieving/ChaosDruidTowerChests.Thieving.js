/**
 * The Chaos Druid Tower dungeon's two blood-rune chests (issue #8337): loc trapchest4 ("Chest", options Open and
 * Search for traps) at 2586,9734 and 2586,9737 on plane 0. Nothing answered either option before.
 * Wiki: https://oldschool.runescape.wiki/w/Chest_(Chaos_Druid_Tower).
 *
 * Wiki: 59 Thieving, 250 Thieving experience, always 2 blood runes and 500 coins, the loot back "once every 135
 * seconds" (the Chaos Druid Tower page says 210; the chest's own page is followed). "Open" without searching sets
 * off the trap for up to 22 damage, Damage = (9 * Hitpoints + 225) / 50 (rounded: 22 at 99, and 6 at 6, which the
 * page says can kill). Once looted "a second magical trap" teleports the player to the house west of Elena in East
 * Ardougne (the page's Teleport destination map: 2584,3337).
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
 * Ours (nothing captured): the loot line's wording ("blood runes and coins"); the looted chest shown as the cache's
 * emptytrapchest loc until the respawn; the teleport on the tick after the loot, announced with the trap line; the
 * level refusal (PicklockChests' line), the full-pack refusal (the Dark Chest's captured line) and "The chest is
 * empty." (the Hemenster chest's line here) for a looted chest, on either option.
 */
const ObstacleRunner = require("../agility/ObstacleRunner.Agility");
const PlayerHitSounds = require("../../combat/PlayerHitSounds.plugin");

const CHEST = "trapchest4";
const CHEST_EMPTY = "emptytrapchest";
/** The two placements (the Wiki's map and the cache map agree); other trapchest4 placements, if any, are not these. */
const CHEST_TILES = Object.freeze(["2586,9734,0", "2586,9737,0"]);
const LEVEL = 59;
const XP = 250;
const LOOT = Object.freeze([["BLOOD_RUNE", 2], ["COINS", 500]]);
const RESPAWN_TICKS = Math.round(135_000 / 600);
const TELEPORT_TO = Object.freeze([2584, 3337, 0]);
const DAMAGE = Object.freeze({ perHitpoint: 9, plus: 225, over: 50 });

const SOUND = Object.freeze({ TRAP: 2400, DISABLE: 2402, OPEN: 52 });
const MESSAGE = Object.freeze({
  SEARCH: { spam: "You search the chest for traps." },
  FIND: { spam: "You find a trap on the chest." },
  DISABLE: { spam: "You disable the trap." },
  OPEN: { spam: "You open the chest." },
  LOOT: { spam: "You find some blood runes and coins inside." },
  TRAP: { spam: "You have activated a trap on the chest." },
});
const LEVEL_MESSAGE = `You need a Thieving level of at least ${LEVEL} to do this.`;
const FULL_MESSAGE = "You don't have enough inventory space to take anything from the chest.";
const EMPTY_MESSAGE = "The chest is empty.";

let api;
let core;
let ids = null;
/** ObstacleRunner is set up on the first attempt, not at attach (unit tests attach with a partial api). */
let runnerReady = false;
/** Players mid-search or mid-trap. */
const attempts = new WeakSet();
/** Looted chests by tile: { closed, empty }. */
const looted = new Map();

function resolveIds() {
  if (ids) return ids;
  const cache = core.CacheDefinitions;
  ids = {
    chest: cache.getLocId(CHEST),
    empty: cache.getLocId(CHEST_EMPTY),
    lockedChest: cache.getSeqId("human_lockedchest"),
    openChest: cache.getSeqId("human_openchest"),
  };
  return ids;
}

const tileKey = (location) => `${location.getX()},${location.getY()},${location.getZ()}`;

/** One of the two tower chests: closed, or looted and shown empty. */
function isTowerChest(object) {
  if (!object) return false;
  const id = resolveIds();
  return (object.getId() === id.chest || object.getId() === id.empty) && CHEST_TILES.includes(tileKey(object.getLocation()));
}

/** Wiki: (9 * Hitpoints + 225) / 50, so 22 at 99 Hitpoints and lethal at 6 or less. */
function trapDamage(hitpoints) {
  return Math.round((DAMAGE.perHitpoint * hitpoints + DAMAGE.plus) / DAMAGE.over);
}

function lootItems() {
  return LOOT.map(([key, amount]) => new core.Item(core.ItemIdentifiers[key], amount));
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
function emptyChest(object) {
  const key = tileKey(object.getLocation());
  if (looted.has(key)) return;
  const closed = object;
  const empty = new core.GameObject(resolveIds().empty, closed.getLocation().clone(), closed.getType(), closed.getFace(), closed.getPrivateArea());
  const state = { closed, empty };
  looted.set(key, state);
  core.ObjectManager.deregister(closed, true);
  core.ObjectManager.register(empty, true);
  core.TaskManager.submit(new core.CountdownTask(empty, RESPAWN_TICKS, () => respawn(key)));
}

function respawn(key) {
  const state = looted.get(key);
  if (!state) return;
  looted.delete(key);
  core.ObjectManager.deregister(state.empty, true);
  core.ObjectManager.register(state.closed, true);
}

function loot(player, object, run) {
  // Checked again as it lands: another player may have emptied the chest, or the pack filled, since the click.
  if (looted.has(tileKey(object.getLocation()))) {
    player.sendMessage(EMPTY_MESSAGE);
    run.task?.stop();
    return;
  }
  const items = lootItems();
  if (!fits(player, items)) {
    player.sendMessage(FULL_MESSAGE);
    run.task?.stop();
    return;
  }
  give(player, items);
  player.getSkillManager().addExperiences(core.Skill.THIEVING, XP);
  emptyChest(object);
  api.emitCustomEvent("chest:opened", { player, objectId: object.getId() });
  api.emitCustomEvent("thieving:success", { player, skill: core.Skill.THIEVING, method: "chest", target: "Chaos Druid Tower chest" });
}

function searchSteps(player, object, run) {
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
    { run: () => loot(player, object, run) },
    { msg: MESSAGE.LOOT },
    { anim: id.openChest },
    { wait: 1 },
    { msg: MESSAGE.TRAP },
    { anim: -1 },
    { tele: [...TELEPORT_TO] },
  ];
}

/** The trap: the Wiki's damage, in the player's own hurt voice (the Rogues' chest's sound 518, delay 20). */
function spring(player) {
  const damage = trapDamage(player.getSkillManager().getCurrentLevel(core.Skill.HITPOINTS));
  const hit = new core.HitDamage(damage, core.HitMask.RED).onApplied((taken) => {
    if (taken > 0) PlayerHitSounds.playOwnHurtSound(player);
  });
  player.getCombat().getHitQueue().addPendingDamage([hit]);
}

function trapSteps(player) {
  const id = resolveIds();
  return [
    { msg: MESSAGE.TRAP },
    { anim: id.lockedChest },
    { sound: SOUND.TRAP },
    { wait: 1 },
    { run: () => spring(player) },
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
  if (!player || !isTowerChest(object)) return false;
  if (attempts.has(player) || ObstacleRunner.isBusy(player)) return true;
  if (looted.has(tileKey(object.getLocation()))) {
    player.sendMessage(EMPTY_MESSAGE);
    return true;
  }
  if (player.getSkillManager().getCurrentLevel(core.Skill.THIEVING) < LEVEL) {
    player.sendMessage(LEVEL_MESSAGE);
    return true;
  }
  if (!fits(player, lootItems())) {
    player.sendMessage(FULL_MESSAGE);
    return true;
  }
  start(player, object, (run) => searchSteps(player, object, run));
  return true;
}

/** Open: the trap, and nothing from the chest. */
function open(event) {
  const { player, object } = event;
  if (!player || !isTowerChest(object)) return false;
  if (attempts.has(player) || ObstacleRunner.isBusy(player)) return true;
  if (looted.has(tileKey(object.getLocation()))) {
    player.sendMessage(EMPTY_MESSAGE);
    return true;
  }
  start(player, object, () => trapSteps(player));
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
  CHEST, CHEST_EMPTY, CHEST_TILES, LEVEL, XP, LOOT, RESPAWN_TICKS, TELEPORT_TO, looted,
  trapDamage, resolveIds, search, open,
  reset() { for (const key of [...looted.keys()]) respawn(key); ids = null; },
};
