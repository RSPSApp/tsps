"use strict";

/**
 * Wardrobes (Wiki: Wardrobe (skeleton, cobweb), Wardrobe (skeleton, tidy)).
 *
 * Open swaps the closed wardrobe for its open leaf; there is a 1/21 chance of the version with a
 * skeleton inside (Mod Ash, 7 March 2022). Search on that one answers "Eek! There's a skeleton
 * in there!" (the Wiki's line) and Close puts the closed loc back. The wardrobe stays open until
 * it is closed, as scenery does.
 *
 * The variants come from the cache's gameval names — `spookywardrobe` -> `spookywardrobe_open` /
 * `spookywardrobe_open_skeleton`, `draynor_wardrobe` -> `draynor_wardrobe_open` /
 * `draynor_wardrobe_open_skeleton` — so every family the cache names this way works, not only
 * Draynor Manor's (bug report 2026-12-05: object 388 at 3112,3360, plane 2, did nothing).
 * Families with other open variants (Dark Squall's `_closed`/`_open_empty`/`_open_full`) do not
 * match and keep their own handlers.
 *
 * No source quotes the empty wardrobe's search line, so Search on the empty one stays silent
 * rather than inventing a message.
 */
let core;

const SKELETON_CHANCE = 20; // getRandom(20) is 0..20: one in 21
const SKELETON_FOUND = "Eek! There's a skeleton in there!";
const CLOSED_SUFFIXES = ["_open_skeleton", "_open"];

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

function replace(object, id) {
  const at = object.getLocation();
  const next = new core.GameObject(
    id, at.clone(), object.getType(), object.getFace(), object.getPrivateArea?.() ?? null,
  );
  core.ObjectManager.replaceInPlace(object, next);
  return next;
}

function openWardrobe({ object, objectId }) {
  const leaves = variants(objectId);
  if (!leaves) return false;
  const skeleton = leaves.skeleton != null && core.Misc.getRandom(SKELETON_CHANCE) === 0;
  replace(object, skeleton ? leaves.skeleton : leaves.open);
  return true;
}

function closeWardrobe({ object, objectId }) {
  const closed = closedIdFor(objectId);
  if (closed == null) return false;
  replace(object, closed);
  return true;
}

function searchWardrobe({ player, objectId }) {
  const name = core.CacheDefinitions.getLocNames().get(objectId);
  if (!name?.endsWith("_open_skeleton")) return false;
  player.sendMessage(SKELETON_FOUND);
  return true;
}

module.exports = {
  name: "Wardrobes",
  description: "Wardrobe Open/Close swaps the cache's open leaves, with the 1/21 skeleton and its Search line.",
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
