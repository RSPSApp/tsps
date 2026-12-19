/**
 * The apple presses beside the brewery vats and in the Tree Gnome Stronghold's orchard (Wiki: Apple press,
 * Apple mush): four cooking apples go in with one use (video: all four leave on one tick), Cooking 14
 * (boosts count) and no XP. The press shows full and the player crushes on it (see `climb`); 15 ticks after
 * the apples went in (Wiki) the mush fills an empty bucket the player carries by itself (video: the bucket
 * turned to apple mush with no click), or waits in the press for a bucket used on it. Sounds: squish_apples
 * twice while crushing, liquid with the mush (Wiki sound table). No line is recorded for any of it, so only
 * the refusals speak (Ours).
 *
 * The full press is a loc of the player's own (registered with the ObjectManager, built from the map's
 * empty press, its shape and face), so the scene shows it again after a region change or a login, and
 * the client's clicks name it.
 */
const Common = require("./Common.Brewing");
const ObstacleRunner = require("../agility/ObstacleRunner.Agility");

const { PRESS } = Common;
const APPLES = 4;
const LEVEL = 14;
const CRUSH_TICKS = 15;
/** i73YlA4oifM ticks 1662-1668: on the press from the tick after the apples, down on the eighth. */
const ON_PRESS_TICKS = 7;
/** Ours: the second squish three ticks after the first; the Wiki gives two and no timing. */
const SQUISH_TICKS = [1, 4];
/** The Wiki's sound table, by the synths' cache names (CacheDefinitions has no lookup for synths). */
const SQUISH_APPLES = 1213;
const LIQUID = 2401;
const TEXT = Object.freeze({
  // Ours, no source.
  level: `You need a Cooking level of ${LEVEL} to make apple mush.`,
  apples: "You need four cooking apples to fill the press.",
  full: "The press is already full.",
});

/** player -> press key -> the token of the crush running there (a press's tasks check their own). */
const crushing = new WeakMap();
/** player -> press key -> the full press loc they are shown. */
const shown = new WeakMap();

function core() {
  return Common.core;
}

/** The press at the event's tile whose empty or full loc was used, or null. */
function pressAt(event) {
  const at = event.location ?? event.object?.getLocation?.();
  const x = at?.x ?? at?.getX?.();
  const y = at?.y ?? at?.getY?.();
  const z = at?.z ?? at?.getZ?.();
  return Common.allPresses().find((press) => press.tile[0] === x && press.tile[1] === y && press.tile[2] === z
    && (event.objectId === press.emptyId || event.objectId === press.fullId)) ?? null;
}

/** Shows this player the press full: a loc of their own over the map's empty one. */
function showFull(player, press) {
  const { GameObject, Location, MapObjects, ObjectManager } = core();
  hideFull(player, press);
  const at = new Location(...press.tile);
  const base = MapObjects.get(press.emptyId, at, null);
  if (!base) return;
  const object = new GameObject(press.fullId, at, base.getType(), base.getFace(), null).setOwner(player);
  ObjectManager.register(object, true);
  if (!shown.has(player)) shown.set(player, new Map());
  shown.get(player).set(press.key, object);
}

/** Takes the player's full press away, showing the map's empty one again. */
function hideFull(player, press) {
  const { MapObjects, ObjectManager } = core();
  const object = shown.get(player)?.get(press.key);
  if (!object) return;
  shown.get(player).delete(press.key);
  ObjectManager.deregister(object, true);
  const base = MapObjects.get(press.emptyId, object.getLocation(), null);
  if (base) player.getPacketSender().sendObject(base);
}

function setPress(player, press, value) {
  const entry = Common.breweryState(player, press);
  if (value) entry.press = value;
  else delete entry.press;
  Common.save(player, press, entry);
}

/** The mush into an empty bucket the player carries; true when it went. */
function fillBucket(player, press) {
  const { ItemIdentifiers: I } = core();
  const inventory = player.getInventory();
  if (!inventory.contains(I.BUCKET)) return false;
  inventory.deleteNumber(I.BUCKET, 1);
  inventory.adds(I.APPLE_MUSH, 1);
  player.getPacketSender().sendSound(LIQUID, 1, 0);
  setPress(player, press, PRESS.EMPTY);
  hideFull(player, press);
  return true;
}

function crush(player, press) {
  const { ItemIdentifiers: I, TaskManager, CountdownTask } = core();
  player.getInventory().deleteNumber(I.COOKING_APPLE, APPLES);
  setPress(player, press, PRESS.CRUSHING);
  const key = {};
  if (!crushing.has(player)) crushing.set(player, new Map());
  crushing.get(player).set(press.key, key);
  const at = (ticks, run) => TaskManager.submit(new CountdownTask(key, ticks, () => {
    if (crushing.get(player)?.get(press.key) !== key || player.isRegistered?.() === false) return;
    run();
  }));
  at(1, () => showFull(player, press));
  for (const tick of SQUISH_TICKS) at(tick, () => player.getPacketSender().sendSound(SQUISH_APPLES, 1, 0));
  at(CRUSH_TICKS, () => {
    crushing.get(player)?.delete(press.key);
    setPress(player, press, PRESS.FULL);
    fillBucket(player, press);
  });
  climb(player, press);
}

const onPress = (player, press) => {
  const at = player.getLocation();
  return at.getX() === press.tile[0] && at.getY() === press.tile[1] && at.getZ() === press.tile[2];
};

/**
 * The player crushes standing on the press (i73YlA4oifM ticks 1661-1669): onto its tile the tick after the
 * apples, with one human_applecrush and the press's crushing spotanim on that tile, and back down to the tile
 * they came from seven ticks later. Ours: each move is a one-tick exact move (the obstacle runner's, which
 * holds the player meanwhile: no walking or teleport, and a logout lands them back), the crush and the
 * spotanim are the cache's by their names, the spotanim goes to this player alone (whose full press it
 * shows) and a run cut short (a death) puts them back off the press too.
 */
function climb(player, press, onDone = null) {
  const { Graphic, Location } = core();
  const from = player.getLocation();
  const back = [from.getX(), from.getY(), from.getZ()];
  ObstacleRunner.run({ player }, [
    { wait: 1 },
    { move: press.tile, ticks: 0 },
    { tele: press.tile, preserveForceMovement: true },
    { anim: Common.gameval("seq", "human_applecrush") },
    { run: () => player.getPacketSender().sendGraphic(new Graphic(press.spotanimId), new Location(...press.tile)) },
    // Content that moves the player off the press meanwhile (an admin or agent teleport) ends the run there
    // (the runner's own check, #7939).
    { wait: ON_PRESS_TICKS },
    { move: back, ticks: 0 },
    { tele: back, preserveForceMovement: true },
    // A tick more, so the move down is sent before the runner lets go of it.
    { wait: 1 },
  ], { keepAnimation: true, onFinish: (completed) => {
    if (!completed && onPress(player, press)) player.moveTo(new Location(...back));
    onDone?.(completed);
  } });
}

function itemOnPress(event) {
  if (event.handled) return;
  const press = pressAt(event);
  if (!press) return;
  const { player, itemId } = event;
  const { ItemIdentifiers: I } = core();
  if (itemId !== I.COOKING_APPLE && itemId !== I.BUCKET) return;
  const state = Common.breweryState(player, press).press | 0;
  if (itemId === I.BUCKET) {
    if (state !== PRESS.FULL) return;
    event.handled = true;
    if (!Common.locked(player, press)) fillBucket(player, press);
    return;
  }
  event.handled = true;
  if (Common.locked(player, press)) return;
  if (state !== PRESS.EMPTY) return Common.messageBox(player, TEXT.full);
  if (Common.cookingLevel(player) < LEVEL) return Common.messageBox(player, TEXT.level);
  if (player.getInventory().getAmount(I.COOKING_APPLE) < APPLES) return Common.messageBox(player, TEXT.apples);
  crush(player, press);
}

/** Ours: apples left crushing at a logout are mush waiting in the press at the next login. */
function login({ player }) {
  for (const press of Common.allPresses()) {
    const state = Common.breweryState(player, press).press | 0;
    if (state === PRESS.EMPTY) continue;
    if (state === PRESS.CRUSHING) setPress(player, press, PRESS.FULL);
    showFull(player, press);
  }
}

function logout({ player }) {
  for (const key of crushing.get(player)?.values() ?? []) core().TaskManager.cancelTasks(key);
  crushing.delete(player);
  for (const press of Common.allPresses()) hideFull(player, press);
  shown.delete(player);
}

module.exports = function attachPress(api) {
  Common.bind(api);
  ObstacleRunner.init(api);
  api.onItemOnObject(itemOnPress, { noted: false });
  api.onPlayerLogin(login);
  api.onPlayerLogout(logout);
};

module.exports._test = { TEXT, CRUSH_TICKS };
/** The crush on the press, for content that crushes something else there (Mourning's End Part I's rotten apples). */
Object.assign(module.exports, { climb, pressAt });
