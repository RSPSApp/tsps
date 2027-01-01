/**
 * Pickable scenery (Wheat, Potato, Onion, Cabbage, Sweetcorn, Flax, Nettles), from
 * plugins/objects/data/pickables.json.
 *
 * As in rsprox captures of picking potatoes and wheat: the pick animation (827) plays on the tick
 * the player is beside the plant; a tick later come the message, the item, sound 2581 and, when
 * the plant depletes, its removal for everyone (or its "empty" version), until it respawns.
 * Nettles (rsprox recs 1001702, 1000376): two ticks later instead, with sound 2581 on the first
 * tick as well (the data's pickTicks/startSound).
 * On members worlds a potato, onion, cabbage or sweetcorn pick can give that crop's seed in place
 * of the crop (Wiki drop tables, 3/103 each). A seed sends its own pick line: "You pick a cabbage
 * seed." is recorded (rsprox local 1003006, rev 243, members world 508, tick 982); the other
 * three follow that pattern.
 * Wheat (the data's stepOnto) is picked from its own tile, as live: the player steps onto it first.
 * Matched by object name + "Pick", so decorative variants without the option fall through.
 */
const fs = require("fs");
const path = require("path");
const { GameConstants } = require("../../src/main/typescript/elvarg/game/GameConstants");
const { Animation } = require("../../src/main/typescript/elvarg/game/model/Animation");
const { Task } = require("../../src/main/typescript/elvarg/game/task/Task");
const { GameObject } = require("../../src/main/typescript/elvarg/game/entity/impl/object/GameObject");
const { ObjectManager } = require("../../src/main/typescript/elvarg/game/entity/impl/object/ObjectManager");
const { Equipment } = require("../../src/main/typescript/elvarg/game/model/container/impl/Equipment");
const { ItemDefinition } = require("../../src/main/typescript/elvarg/game/definition/ItemDefinition");
const { ChatType } = require("../../src/main/typescript/elvarg/net/protocol/ClientProtocol");
const { HitDamage } = require("../../src/main/typescript/elvarg/game/content/combat/hit/HitDamage");
const { HitMask } = require("../../src/main/typescript/elvarg/game/content/combat/hit/HitMask");
const { Sound } = require("../../src/main/typescript/elvarg/game/Sound");
const { Sounds } = require("../../src/main/typescript/elvarg/game/Sounds");

const PICK_ANIMATION = new Animation(827);
const NETTLE_DAMAGE_MAX = 2;
const PICKABLES = JSON.parse(
  fs.readFileSync(path.join(__dirname, "data", "pickables.json"), "utf8"),
).pickables;
const PICKABLE_BY_NAME = new Map(PICKABLES.map((pickable) => [pickable.name, pickable]));

/** Plants picked bare that have not respawned yet, so nobody picks the same one twice. */
const picked = new Set();

let TaskManager;
let pluginApi;

function plantKey(object) {
  const at = object.getLocation();
  return `${at.getX()},${at.getY()},${at.getZ()}`;
}

function respawnTicks(pickable, random = Math.random) {
  const ticks = pickable.respawnTicks;
  return Array.isArray(ticks) ? ticks[0] + Math.floor(random() * (ticks[1] - ticks[0] + 1)) : ticks;
}

/** The seed this pick gives in place of the crop, or null. Seeds only drop on members worlds. */
function seedDrop(pickable, object, random = Math.random) {
  const seed = pickable.seed;
  if (!seed || !pluginApi.core.WorldDefinition.isMembersWorld()) return null;
  if ((seed.exclude ?? []).includes(object?.getId?.())) return null;
  return random() < seed.numerator / seed.denominator ? seed : null;
}

/**
 * Wiki (Nettles): gloves, not Beekeeper's. `rule` is the pickable's needsGloves: hands items whose
 * name says glove/gauntlet/vambrace/bracers, or one of its `also` names (the Regen bracelet is the
 * Wiki list's only bracelet), never its `not` names.
 */
function wearsGloves(player, rule) {
  const id = player.getEquipment().get(Equipment.HANDS_SLOT)?.getId?.() ?? -1;
  if (id <= 0) return false;
  const name = String(ItemDefinition.forId(id)?.getName?.() ?? "").toLowerCase();
  const base = name.replace(/\s*\([^)]*\)$/, "");
  const named = (list) => (list ?? []).some((entry) => [name, base].includes(entry.toLowerCase()));
  if (named(rule?.not)) return false;
  return named(rule?.also) || (rule?.names ?? []).some((word) => name.includes(word));
}

/** `nettles:gloves-worn` { player, protects }: whether what the player wears on their hands keeps nettles off. */
function answerNettleGloves(request) {
  request.protects = wearsGloves(request.player, PICKABLE_BY_NAME.get("Nettles").needsGloves);
}

/** Removes the plant for everyone (or swaps in its empty version) until it respawns. */
function deplete(object, pickable, random = Math.random) {
  const key = plantKey(object);
  picked.add(key);
  const emptyId = pickable.empty?.[object.getId()];
  const empty = emptyId === undefined ? null
    : new GameObject(emptyId, object.getLocation().clone(), object.getType(), object.getFace(), object.getPrivateArea());
  ObjectManager.deregister(object, true);
  if (empty) ObjectManager.register(empty, true);
  // The respawn counts from the pick's first tick; the removal comes pickTicks after it.
  TaskManager.submit(new RespawnTask(Math.max(1, respawnTicks(pickable, random) - pickTicks(pickable)), object, empty, key));
}

/** Ticks from the animation to the item: 1 for crops, 2 for nettles (rsprox captures). */
function pickTicks(pickable) {
  return pickable.pickTicks ?? 1;
}

class RespawnTask extends Task {
  constructor(ticks, object, empty, key) {
    super(ticks);
    this.object = object;
    this.empty = empty;
    this.key = key;
  }

  execute() {
    if (this.empty) ObjectManager.deregister(this.empty, true);
    ObjectManager.register(this.object, true);
    picked.delete(this.key);
    this.stop();
  }
}

/** The pick's last tick: what the plant gives, and whether it goes. */
class PickTask extends Task {
  constructor(player, object, pickable) {
    // Not keyed to the player: a new click must not lose a pick already under way.
    super(pickTicks(pickable));
    this.player = player;
    this.object = object;
    this.pickable = pickable;
  }

  execute() {
    this.stop();
    const { player, object, pickable } = this;
    if (!player.isRegistered() || (pickable.stepOnto && !player.getLocation().equals(object.getLocation()))) {
      picked.delete(plantKey(object));
      return;
    }
    if (pickable.needsGloves && !wearsGloves(player, pickable.needsGloves)) {
      picked.delete(plantKey(object));
      player.sendMessage("You have been stung by the nettles!");
      // Wiki (Nettles): "Although the resulting hitsplat is green, similar to poison, the player will not be poisoned."
      player.getCombat().getHitQueue().addPendingDamage([new HitDamage(1 + Math.floor(Math.random() * NETTLE_DAMAGE_MAX), HitMask.GREEN)]);
      return;
    }
    const seed = seedDrop(pickable, object);
    const itemId = seed ? seed.item : pickable.item;
    player.getInventory().adds(itemId, 1);
    // Every recording has the pick line as spam (rsprox_transcripts/242/900282.txt: "You pick a handful of nettles.").
    player.getPacketSender().sendTypedMessage(ChatType.SPAM, seed?.message ?? pickable.message);
    // "world:picked" { player, itemId, plant, region }: something picked from a field (a league's "Pick 6 flax").
    const at = object.getLocation();
    const region = ((at.getX() >> 6) << 8) | (at.getY() >> 6);
    pluginApi?.emitCustomEvent?.("world:picked", { player, itemId, plant: pickable.name, region });
    Sounds.sendSound(player, Sound.PICK);
    if (Math.random() < pickable.deplete) deplete(object, pickable);
    else picked.delete(plantKey(object));
  }
}

function pick(event) {
  const { player, object } = event;
  const pickable = PICKABLE_BY_NAME.get(event.definition?.getName?.() ?? object?.getDefinition?.()?.getName?.());
  if (!pickable || !object) return false;
  const key = plantKey(object);
  if (picked.has(key)) return true;
  if (player.getInventory().getFreeSlots() <= 0) {
    player.sendMessage("Your inventory is too full to hold any more.");
    return true;
  }
  picked.add(key);
  // Wheat (rsprox 3181 ticks 1623-1627, 1718 t5-t8): live reaches the tile beside it, then a tick later steps onto
  // the wheat's own tile and picks there, so the grain comes the tick after that step. PickTask drops the pick if
  // the player is not on the wheat by then.
  const at = object.getLocation();
  if (pickable.stepOnto && !player.getLocation().equals(at)) {
    player.getMovementQueue().walkToTile(at.clone(), () => {});
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, player, false); }
      execute() {
        this.stop();
        if (player.isRegistered()) startPick(player, object, pickable);
        else picked.delete(key);
      }
    })());
    return true;
  }
  startPick(player, object, pickable);
  return true;
}

function startPick(player, object, pickable) {
  player.setPositionToFace(object.getLocation());
  player.performAnimation(PICK_ANIMATION);
  // rsprox captures (nettles): sound 2581 with the animation as well as with the item.
  if (pickable.startSound) Sounds.sendSound(player, Sound.PICK);
  TaskManager.submit(new PickTask(player, object, pickable));
}

module.exports = {
  name: "Pickable",
  description: "Picking wheat, potatoes, onions, cabbages, sweetcorn, flax and nettles from the fields, with respawn timers, nettle stings and rare crop seeds on members worlds.",
  register(api) {
    api.onCustomEvent("objects:query-pickables", answerContent);
    TaskManager = api.getTaskManager();
    pluginApi = api;
    for (const pickable of PICKABLES) {
      api.onObjectInteraction(pickable.name, { Pick: pick, pick: pick, "pick-flax": pick });
    }
    api.onCustomEvent("nettles:gloves-worn", answerNettleGloves);
  },
};

module.exports._test = { pick, deplete, respawnTicks, pickTicks, wearsGloves, seedDrop, picked, PICKABLES };

function answerContent(request) {
  request.rows = structuredClone(PICKABLES);
}
