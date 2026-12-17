"use strict";

/**
 * Wardrobes (Wiki: Wardrobe (skeleton, cobweb) / (skeleton, tidy)), as the live capture
 * captures/draynor_manor.bin (rev 243.1) plays them:
 *
 * - Open: the client BUSY varbit, human_openbigcupboard (545) and wardrobe_open (96) on the click
 *   tick; the closed loc becomes its open leaf on the NEXT tick.
 * - Search on the open wardrobe: "The wardrobe is empty." (capture tick 55). The skeleton
 *   variant (1/21, Mod Ash) answers "Eek! There's a skeleton in there!" (Wiki).
 * - Close: human_closechest (535) and wardrobe_close (95) on the click tick, the closed loc back
 *   on the next tick.
 * - Open and Close each change the wardrobe for 299 ticks, then the map's wardrobe is back
 *   (LocRevert: rsprox 365 and 3202).
 *
 * The variants come from the cache's gameval names: the two cobweb/tidy families, `spookywardrobe`
 * and `draynor_wardrobe`, are the ones the cache names with BOTH `_open` and `_open_skeleton`
 * (388 -> 389/390 and 5622 -> 5623/5624). Other Wardrobe families (quest wardrobes such as the
 * Dragon Slayer and Grim Tales ones, and Dark Squall's `_closed`/`_open_empty`/`_open_full`) do
 * not match and keep their own handlers, so this hook is no wider than the feature.
 */
const LocRevert = require("./LocRevert");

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
/** The closed loc each actor is opening/closing, so a second click does not queue another swap. */
const OPENING = new WeakSet();
const CLOSING = new WeakSet();

/** True while this exact loc still stands where it was clicked (nobody else has swapped it). */
function stillStands(object) {
  const current = core.MapObjects.get(object.getId(), object.getLocation(), object.getPrivateArea?.() ?? null);
  return current != null && current.getId() === object.getId()
    && current.getType() === object.getType() && current.getFace() === object.getFace();
}

/** The open leaves of one of our wardrobe families, or null when the cache does not name both. */
function variants(closedId) {
  const name = core.CacheDefinitions.getLocNames().get(closedId);
  if (!name) return null;
  const open = core.CacheDefinitions.getLocId(`${name}_open`);
  const skeleton = core.CacheDefinitions.getLocId(`${name}_open_skeleton`);
  if (open == null || skeleton == null) return null;
  return { open, skeleton };
}

/** The closed wardrobe an open leaf belongs to, or null. */
function closedIdFor(openId) {
  const name = core.CacheDefinitions.getLocNames().get(openId);
  if (!name) return null;
  for (const suffix of CLOSED_SUFFIXES) {
    if (!name.endsWith(suffix)) continue;
    const closed = core.CacheDefinitions.getLocId(name.slice(0, -suffix.length));
    // A quest's own wardrobe (named differently, or without a skeleton leaf) keeps its handler.
    return closed != null && variants(closed) != null ? closed : null;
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
  LocRevert.swapped(core, object, next);
}

function playSound(player, id) {
  player.getPacketSender().sendSoundEffect(id, 1, 0);
}

function openWardrobe({ player, object, objectId }) {
  const leaves = variants(objectId);
  if (!leaves) return false;
  // Two clicks on one tick, by one player or two, are one opening and one skeleton roll.
  if (OPENING.has(object)) return true;
  OPENING.add(object);
  const skeleton = core.Misc.getRandom(SKELETON_CHANCE) === 0;
  const openId = skeleton ? leaves.skeleton : leaves.open;
  player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
  player.performAnimation(new core.Animation(seq(OPEN_ANIMATION, 545)));
  playSound(player, OPEN_SOUND);
  core.TaskManager.submit(new core.CountdownTask(null, 1, () => {
    OPENING.delete(object);
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
    if (stillStands(object)) replace(object, openId);
  }));
  return true;
}

function closeWardrobe({ player, object, objectId }) {
  const closed = closedIdFor(objectId);
  if (closed == null) return false;
  if (CLOSING.has(object)) return true;
  CLOSING.add(object);
  player.performAnimation(new core.Animation(seq(CLOSE_ANIMATION, 535)));
  playSound(player, CLOSE_SOUND);
  core.TaskManager.submit(new core.CountdownTask(null, 1, () => {
    CLOSING.delete(object);
    if (stillStands(object)) replace(object, closed);
  }));
  return true;
}

function searchWardrobe({ player, objectId }) {
  if (closedIdFor(objectId) == null) return false;
  const name = core.CacheDefinitions.getLocNames().get(objectId);
  player.sendMessage(name.endsWith("_open_skeleton") ? SKELETON_FOUND : EMPTY);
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
