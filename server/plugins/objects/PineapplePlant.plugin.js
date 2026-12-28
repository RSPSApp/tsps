"use strict";

/**
 * Karamja's wild pineapple plants (locs pineapple_plant 1408, _four 1409, _three 1410, _two 1411,
 * _one 1412; every stage has Pick). As captured (rsprox.net 552, 1102 and local 1000195, 1000359,
 * 1000412, revs 227 and 237): Pick gives, the tick after the arrival, synth 2581, "You pick a
 * pineapple." (spam), +1 pineapple, and the plant one stage down (pineapple_plant -> _four).
 * Emits "world:picked" { player, itemId, plant } as Pickable does (a league's "Pick a Pineapple on
 * Karamja").
 *
 * The last pineapple leaves `pineapple_plant_no_pineapples` (1413), placed bare on these tiles in
 * recordings 75, 549, 1104, 1710 and 1851 (1851 tick 17595: all five Karamja plants bare). Picking it
 * says "There are no pineapples left on this plant." (Wiki, Pineapple Plant (wild), oldid=15201800).
 *
 * "Once picked, the plant takes 5 minutes to regrow" (the same page): it is full again, whatever was picked, REGROW_TICKS
 * after its last pick. A bare plant goes straight to full (1710, 2760,3157: 1413 at tick 6301, 1408 at 6334) and a
 * part-picked one stays as it is meanwhile (75, 2752,3154: picked at 15507, unchanged at 15976). docs/karamja-pineapple-plants.md
 *
 * Ape Atoll's six plants (mm_pineapple_plant_one 4827) hold a single pineapple (the same page).
 * Ours: picked like Karamja's, and bare as those are; that each pick starts the five minutes again; a full pack gets
 * Pickable's "Your inventory is too full to hold any more.".
 */
const STAGES = [1408, 1409, 1410, 1411, 1412];
const BARE = 1413;
/** Ape Atoll's: one pineapple, then bare. */
const SINGLE = 4827;
const PICK_TICKS = 1;
const PICK_SOUND = 2581;
const REGROW_TICKS = 500;
const PICKED = "You pick a pineapple.";
const NONE_LEFT = "There are no pineapples left on this plant.";
const FULL = "Your inventory is too full to hold any more.";

let api = null;
/** Plant tile -> { stage (index into STAGES, or STAGES.length when bare), object, base, task }. */
const plants = new Map();

function key(location) {
  return `${location.getX()},${location.getY()},${location.getZ()}`;
}

function place(entry, stage) {
  const { core } = api;
  if (entry.object) core.ObjectManager.deregister(entry.object, true);
  entry.stage = stage;
  const { base } = entry;
  const id = stage >= STAGES.length ? BARE : STAGES[stage];
  entry.object = new core.GameObject(id, base.getLocation().clone(), base.getType(), base.getFace(), base.getPrivateArea());
  core.ObjectManager.register(entry.object, true);
}

/** The cache's own plant again, full, REGROW_TICKS from now. */
function regrow(tile, entry) {
  const { core } = api;
  entry.task = new core.CountdownTask(entry, REGROW_TICKS, () => {
    core.ObjectManager.deregister(entry.object, true);
    core.ObjectManager.register(entry.base, true);
    plants.delete(tile);
  });
  core.TaskManager.submit(entry.task);
}

function pick({ player, object }) {
  const { core } = api;
  const id = object?.getId?.();
  if (id === BARE) {
    player.sendMessage(NONE_LEFT);
    return true;
  }
  const stage = id === SINGLE ? STAGES.length - 1 : STAGES.indexOf(id);
  if (stage < 0) return false;
  if (player.getInventory().getFreeSlots() <= 0) {
    player.sendMessage(FULL);
    return true;
  }
  const tile = key(object.getLocation());
  player.setPositionToFace(object.getLocation());
  core.TaskManager.submit(new core.CountdownTask(player, PICK_TICKS, () => {
    // The plant clicked is gone: somebody else's pick got there first, or it grew back on this tick.
    if (!player.isRegistered() || !core.MapObjects.stillStands(player, id, object.getLocation(), object)) return;
    // An untracked plant is the map's own, which goes back there when it has grown.
    const entry = plants.get(tile) ?? { stage, object, base: object, task: null };
    if (entry.stage !== stage || (entry.object ?? null) !== object) return;
    if (player.getInventory().getFreeSlots() <= 0) {
      player.sendMessage(FULL);
      return;
    }
    player.getPacketSender().sendSoundEffect(PICK_SOUND, 1, 0);
    player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, PICKED);
    player.getInventory().adds(core.ItemIdentifiers.PINEAPPLE, 1);
    // Not Ape Atoll's: the leagues' task that listens is "Pick a Pineapple on Karamja".
    if (id !== SINGLE) api.emitCustomEvent("world:picked", { player, itemId: core.ItemIdentifiers.PINEAPPLE, plant: "Pineapple Plant" });
    if (!plants.has(tile)) plants.set(tile, entry);
    else if (entry.task) entry.task.stop();
    place(entry, stage + 1);
    regrow(tile, entry);
  }));
  return true;
}

module.exports = {
  name: "PineapplePlant",
  description: "Lets players pick Karamja's wild pineapple plants, a stage at a time, as captured, and Ape Atoll's, which hold one pineapple. A plant is full again five minutes after its last pick.",
  members: true,
  _test: { pick, plants, STAGES, PICKED, FULL, REGROW_TICKS },
  register(pluginApi) {
    api = pluginApi;
    api.onObjectInteraction("Pineapple Plant", { Pick: pick });
  },
};
