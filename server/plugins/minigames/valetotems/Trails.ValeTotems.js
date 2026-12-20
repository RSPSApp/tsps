"use strict";

const Shared = require("./Shared.ValeTotems");

const TRAIL_VARP = "ent_totems_transmit_1";
// Cache rev 242: eight destination indicators in bits 0–7, XP charges in bits 8–10.
const TRANSIENT_MASK = (1 << 11) - 1;
const XP_ACTIONS = "ent_totems_trail_xp_buff_actions";
const XP_CHARGES = 4;
const COMPLETE_PAIR = 0b11;
const XP_PERCENT = 115;
const EMPTY_SITE_LIMIT = 3;
const ACTIVATION_MESSAGE = "You feel closer to the ent! It will leave you more offerings during its next totem visit.";
const FLOWERS = ["ent_totems_trail_part_0", "ent_totems_trail_part_1"];
const FLOWER_FACES = [0, 2];
const FLOWER_SHAPE = 10;
const ACTIVE_FLOWER_SEQUENCE = "nature_ent01_trail01_active_idle";
const INACTIVE_FLOWER_SEQUENCE = "nature_ent01_trail01_inactive_idle";
// 243/923340 (normal world): every viewer sees spawn_to_idle with each flower's loc_add and despawn one tick
// before its loc_del; a player whose flower is open also gets active_despawn that tick (242/900262 t866).
const SPAWN_FLOWER_SEQUENCE = "nature_ent01_trail01_inactive_spawn_to_idle";
const DESPAWN_FLOWER_SEQUENCE = "nature_ent01_trail01_inactive_despawn";
const OPEN_DESPAWN_FLOWER_SEQUENCE = "nature_ent01_trail01_active_despawn";
const BLOOM_GRAPHIC = "druidicspirit_bloom_spotanim";
// Live sends these with the stepped flower's animation and with the completing step's bloom (232/03127, 242/900262).
const STEP_SOUND = 10393;
const BLOOM_SOUND = 10385;
const bonuses = new WeakMap();
const visibleFlowers = new Map();
const openedFlowers = new WeakMap();

function varbit(name) {
  return Shared.core().CacheDefinitions.getVarbitId(name);
}

function updateEntIndicators(player) {
  const active = bonuses.get(player);
  if (!active) return;
  const destinations = new Set(Array.from(active.keys(), (ent) => ent.destination));
  const sender = player.getPacketSender();
  for (const { site } of Shared.DATA.sites) {
    const id = varbit(`ent_totems_site_${site}_trail_buff_active`);
    const visible = destinations.has(site) ? 1 : 0;
    if (sender.getVarbit(id) !== visible) sender.sendVarbit(id, visible);
  }
  if (active.size === 0) bonuses.delete(player);
}

/** Record a new step and return the player's updated flower mask. */
function step(player, pair, part) {
  if (!pair.parts[part]) return;
  const progress = pair.progress ??= new WeakMap();
  const previous = progress.get(player) ?? 0;
  const current = previous | (1 << part);
  if (current === previous) return;
  progress.set(player, current);
  // The flower each player opened last in this pair, for its active_despawn (243/923074 t4209). Ours, inferred:
  // stepAt drops it when another pair is started, as that flower was reset to inactive_idle.
  (pair.lastSteps ??= new Map()).set(player, part);
  // "vale-totems:ent-trail-stepped" { player }: a step onto an ent's flower.
  Shared.api().emitCustomEvent("vale-totems:ent-trail-stepped", { player });
  if (current !== COMPLETE_PAIR) return current;

  let active = bonuses.get(player);
  if (!active) bonuses.set(player, active = new Map());
  active.set(pair.ent, EMPTY_SITE_LIMIT);
  updateEntIndicators(player);
  player.getPacketSender().sendVarbit(varbit(XP_ACTIONS), XP_CHARGES);
  player.sendMessage(`<col=229628>${ACTIVATION_MESSAGE}</col>`);
  return current;
}

/** The buff follows this individual ent, and a decorated totem consumes it. */
function offeringMultiplier(player, ent, totem) {
  const active = bonuses.get(player);
  const remaining = active?.get(ent);
  if (remaining === undefined) return 1;
  if (totem.carved && totem.decorations > 0) {
    active.delete(ent);
    return 2;
  }
  if (totem.wood === 0) {
    if (remaining === 1) active.delete(ent);
    else active.set(ent, remaining - 1);
  }
  return 1;
}

function grantFletchingXp(player, xp) {
  const sender = player.getPacketSender();
  const id = varbit(XP_ACTIONS);
  const charges = sender.getVarbit(id);
  if (charges > 0) {
    Shared.spam(player, "Your connection to the ents inspires your carving.");
    if (charges === 1) Shared.spam(player, "Your connection to the ents fades.");
    Shared.addXp(player, "FLETCHING", xp * XP_PERCENT / 100);
    sender.sendVarbit(id, charges - 1);
  } else {
    Shared.addXp(player, "FLETCHING", xp);
  }
}

function tileKey(location) {
  return location.getX() * 16384 + location.getY();
}

function placeFlower(pair, part, location) {
  const { Animation, CacheDefinitions, GameObject, ObjectManager } = Shared.core();
  const key = tileKey(location);
  // Two routes can cross. Keep the first live flower on a tile until its own pair expires.
  if (visibleFlowers.has(key)) return;
  const flower = new GameObject(Shared.loc(FLOWERS[part]), location, FLOWER_SHAPE, FLOWER_FACES[part], null);
  ObjectManager.register(flower, true);
  pair.parts[part] = flower;
  visibleFlowers.set(key, { pair, part });
  const spawn = CacheDefinitions.getSeqId(SPAWN_FLOWER_SEQUENCE);
  if (spawn != null) flower.performAnimation(new Animation(spawn));
}

/** The tick before removePair: the public despawn, and active_despawn on each player's open flower. */
function despawnPair(pair) {
  const { Animation, CacheDefinitions } = Shared.core();
  const despawn = CacheDefinitions.getSeqId(DESPAWN_FLOWER_SEQUENCE);
  if (despawn != null) for (const flower of pair.parts) flower?.performAnimation(new Animation(despawn));
  const open = CacheDefinitions.getSeqId(OPEN_DESPAWN_FLOWER_SEQUENCE);
  if (open == null) return;
  for (const [player, part] of pair.lastSteps ?? []) {
    const flower = pair.parts[part];
    if (flower && player.isRegistered()) player.getPacketSender().sendObjectAnimation(flower, new Animation(open));
  }
}

function removePair(pair) {
  const { ObjectManager } = Shared.core();
  for (const flower of pair.parts) {
    if (!flower) continue;
    visibleFlowers.delete(tileKey(flower.getLocation()));
    ObjectManager.deregister(flower, true);
  }
  pair.lastSteps?.clear();
}

function stepAt(player, location) {
  const flower = visibleFlowers.get(tileKey(location));
  if (!flower) return;
  const progress = step(player, flower.pair, flower.part);
  if (!progress) return;

  const { Animation, CacheDefinitions, Graphic } = Shared.core();
  const sender = player.getPacketSender();
  const opened = openedFlowers.get(player);
  if (opened && opened.pair !== flower.pair) {
    // Only unfinished pairs are tracked in openedFlowers.
    opened.pair.progress.delete(player);
    opened.pair.lastSteps.delete(player);
    const previous = opened.pair.parts[opened.part];
    // Only reset the same live flower. A new trail may have occupied this tile since it opened.
    if (visibleFlowers.get(tileKey(previous.getLocation())) === opened) {
      const inactive = CacheDefinitions.getSeqId(INACTIVE_FLOWER_SEQUENCE);
      if (inactive != null) sender.sendObjectAnimation(previous, new Animation(inactive));
    }
  }
  Shared.sound(player, STEP_SOUND);
  const sequence = CacheDefinitions.getSeqId(ACTIVE_FLOWER_SEQUENCE);
  if (sequence != null) sender.sendObjectAnimation(flower.pair.parts[flower.part], new Animation(sequence));

  // Recording 237/1100 shows the visual reset when changing pairs and the bloom on completion.
  if (progress !== COMPLETE_PAIR) {
    openedFlowers.set(player, flower);
    return;
  }
  openedFlowers.delete(player);
  Shared.sound(player, BLOOM_SOUND);
  const bloom = CacheDefinitions.getSpotanimId(BLOOM_GRAPHIC);
  if (bloom != null) sender.sendGraphic(new Graphic(bloom), location);
}

function registerTrailArea() {
  const api = Shared.api();
  const { Area, Boundary } = api.core;
  const { minX, maxX, minY, maxY } = Shared.DATA.valley;
  class AuburnValleyTrails extends Area {
    process(mobile) {
      if (!mobile.isPlayer()) return;
      const player = mobile.getAsPlayer();
      if (!player.getMovementQueue().didMoveThisCycle()) return;
      const location = player.getLocation();
      const running = player.getRunningDirection();
      if (running.getId() !== -1) stepAt(player, location.transform(-running.getX(), -running.getY()));
      stepAt(player, location);
    }
  }
  api.registerArea(new AuburnValleyTrails([new Boundary(minX, maxX, minY, maxY, 0)]));
}

/**
 * Wiki (Ent seed): used on an ent, it is exchanged for a bird nest (ring, seeds or one of three
 * eggs or a clue nest; woodcutting's ids). Only the Vale Totems ents take one. ponytail: equal odds
 * over the six, the Wiki gives none; the Wiki's only tier hint is the beginner icon, so it is a beginner clue nest, and a
 * player who cannot hold one gets another nest instead. The clue nest comes from Woodcutting's own award
 * ("woodcutting:give-clue-nest"): the scroll box and an empty nest after X Marks the Spot.
 * "vale-totems:ent-seed-exchanged" { player }.
 */
const ENT_SEED = 31018;
const SEED_NESTS = [5074, 22798, 5070, 5071, 5072];
const CLUE_NEST_TIER = "beginner";
function exchangeSeed(event) {
  const { player, itemId } = event;
  if (event.handled || itemId !== ENT_SEED
    || !Shared.DATA.sites.some((_, index) => Shared.npc(`ent_totems_ent_destination_${index + 1}`) === event.target?.getId?.())) return;
  event.handled = true;
  // Seeds stack: a stack of more than one frees no slot for the nest.
  if (player.getInventory().getAmount(ENT_SEED) > 1 && player.getInventory().getFreeSlots() === 0) {
    player.sendMessage("You don't have enough inventory space."); // ours: no recording
    return;
  }
  player.getInventory().deleteNumber(ENT_SEED, 1);
  const clue = { player, tier: CLUE_NEST_TIER, given: false };
  if (Math.floor(Math.random() * (SEED_NESTS.length + 1)) === SEED_NESTS.length) Shared.api().emitCustomEvent("woodcutting:give-clue-nest", clue);
  if (!clue.given) player.getInventory().adds(SEED_NESTS[Math.floor(Math.random() * SEED_NESTS.length)], 1);
  Shared.api().emitCustomEvent("vale-totems:ent-seed-exchanged", { player });
}

function attach(api) {
  api.onServerStartup(registerTrailArea);
  api.onItemOnNpc(exchangeSeed);
}

function persistentValue(name, value) {
  return name === TRAIL_VARP ? value & ~TRANSIENT_MASK : value;
}

module.exports = {
  attach, step, placeFlower, despawnPair, removePair, offeringMultiplier, updateEntIndicators, grantFletchingXp,
  persistentValue,
};
