"use strict";

/**
 * Wardrobes (Wiki: Wardrobe (skeleton, cobweb) / (skeleton, tidy)), as the live capture
 * captures/draynor_manor.bin (rev 243.1) plays them:
 *
 * - Open: the client BUSY varbit, human_openbigcupboard (545) and wardrobe_open (96) on the click
 *   tick; the closed loc becomes its open leaf on the NEXT tick, and stays open until Close.
 * - Search on the open wardrobe: "The wardrobe is empty." (capture tick 55). The skeleton
 *   variant (1/21, Mod Ash) answers "Eek! There's a skeleton in there!" (Wiki).
 * - Close: human_closechest (535) and wardrobe_close (95) on the click tick, the closed loc back
 *   on the next tick.
 *
 * The variants come from the cache's gameval names — `spookywardrobe` -> `spookywardrobe_open` /
 * `spookywardrobe_open_skeleton` — so every family the cache names this way works. Families with
 * other open variants (Dark Squall's `_closed`/`_open_empty`/`_open_full`) do not match and keep
 * their own handlers.
 */
let core;

const SKELETON_CHANCE = 20; // getRandom(20) is 0..20: one in 21
const EMPTY = "The wardrobe is empty.";
const SKELETON_FOUND = "Eek! There's a skeleton in there!";
const CLOSED_SUFFIXES = ["_open_skeleton", "_open"];
/** The client's BUSY varbit while the opening animation plays (capture tick 46-47). */
const BUSY_VARBIT = 12393;
const OPEN_SOUND = 96; // wardrobe_open
const CLOSE_SOUND = 95; // wardrobe_close
const OPEN_ANIMATION = "human_openbigcupboard";
const CLOSE_ANIMATION = "human_closechest";

/** The open leaves of a closed wardrobe, by the cache's names, or null when it is not one. */
function variants(closedId) {
  const name = core.CacheDefinitions.getLocNames().get(closedId);
  if (!name) return null;
  const open = core.CacheDefinitions.getLocId(`${name}_open`);
  if (open == null) return null;
  return { open, skeleton: core.CacheDefinitions.getLocId(`${name}_open_skeleton`) };
}

/** The closed wardrobe an open leaf belongs to, or null. */
function closedIdFor(openId) {
  const name = core.CacheDefinitions.getLocNames().get(openId);
  if (!name) return null;
  for (const suffix of CLOSED_SUFFIXES) {
    if (!name.endsWith(suffix)) continue;
    return core.CacheDefinitions.getLocId(name.slice(0, -suffix.length));
  }
  return null;
}

function seq(name, fallback) {
  return core.CacheDefinitions.getSeqId(name) ?? fallback;
}

function replace(object, id) {
  const at = object.getLocation();
  const next = new core.GameObject(
    id, at.clone(), object.getType(), object.getFace(), object.getPrivateArea?.() ?? null,
  );
  core.ObjectManager.replaceInPlace(object, next);
}

function playSound(player, id) {
  player.getPacketSender().sendSoundEffect(id, 1, 0);
}

function openWardrobe({ player, object, objectId }) {
  const leaves = variants(objectId);
  if (!leaves) return false;
  const skeleton = leaves.skeleton != null && core.Misc.getRandom(SKELETON_CHANCE) === 0;
  const openId = skeleton ? leaves.skeleton : leaves.open;
  player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
  player.performAnimation(new core.Animation(seq(OPEN_ANIMATION, 545)));
  playSound(player, OPEN_SOUND);
  core.TaskManager.submit(new core.CountdownTask(null, 1, () => {
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
    replace(object, openId);
  }));
  return true;
}

function closeWardrobe({ player, object, objectId }) {
  const closed = closedIdFor(objectId);
  if (closed == null) return false;
  player.performAnimation(new core.Animation(seq(CLOSE_ANIMATION, 535)));
  playSound(player, CLOSE_SOUND);
  core.TaskManager.submit(new core.CountdownTask(null, 1, () => replace(object, closed)));
  return true;
}

function searchWardrobe({ player, objectId }) {
  const name = core.CacheDefinitions.getLocNames().get(objectId);
  if (!name) return false;
  if (name.endsWith("_open_skeleton")) {
    player.sendMessage(SKELETON_FOUND);
    return true;
  }
  if (!name.endsWith("_open")) return false;
  player.sendMessage(EMPTY);
  return true;
}

module.exports = {
  name: "Wardrobes",
  description: "Wardrobe Open/Close swaps the cache's open leaves, with the 1/21 skeleton and its Search lines.",
  _test: { variants, closedIdFor, SKELETON_CHANCE },
  register(pluginApi) {
    core = pluginApi.core;
    pluginApi.onObjectInteraction("Wardrobe", {
      Open: openWardrobe,
      Search: searchWardrobe,
      Close: closeWardrobe,
    });
  },
};
