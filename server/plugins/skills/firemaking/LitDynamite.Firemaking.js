/**
 * Lighting dynamite(p), or using it on a monster (Wiki: Dynamite(p), revision in docs/firemaking.md). A tinderbox lights
 * one at a time, in the inventory or on the ground: it stands there as a pot and goes off after 5 ticks, on one monster
 * at full health in the 3x3 around it. Used on a monster it goes off after a short delay; several can be on their way,
 * and those after the first to hurt it find it below full health. No recording shows any of it: docs/firemaking.md
 * lists what is ours.
 */
const { canLightFireAt, firemakingXpMultiplier, stepAwayFromFire } = require("./Logs.Firemaking");

const LEVEL = 50;
/** For lighting it or using it on a monster (Wiki: Firemaking info). */
const XP = 10;
/** The kneeling before it is lit, as for logs; then the fuse. */
const KNEEL_TICKS = 3;
const FUSE_TICKS = 5;
/** From using it on a monster to the blast. Ours. */
const USED_ON_TICKS = 3;
const REACH = 1;
const POISON_CHANCE = 0.25;
/** Poison starting at 6 (CombatPoisonEffect.damageFromSeverity: five severity a point). */
const POISON_SEVERITY = 30;
/** Firemaking level (boosts count) to the most it hits for. */
const MAX_HITS = [[90, 4], [70, 3], [0, 2]];
const FIRE_SHAPE = 10;
/** Wiki: refused in Evil Dave's Basement of Doom, whichever way it is lit. The cellar's rooms, by the map. */
const BASEMENT_OF_DOOM = { minX: 3066, maxX: 3086, minY: 9872, maxY: 9904 };
const SEQ = { kneel: "human_createfire", use: "human_light_torch" };
/** The Wiki's animation of the blast; the cache calls it only by number. */
const BLAST_GRAPHIC = 40;
/** Blast mining's, recorded there (docs/blast-mine.md). */
const SOUND = { light: 2598, fuse: 3470, blast: 163 };
const SOUND_RADIUS = 4;
const NOT_HERE = "You can't light that here.";

let api = null;
let core = null;
let ITEM = -1;
let POT = -1;
/** Players with a lit pot on the ground. */
const lit = new Set();

const alive = (player) => player.isRegistered() && player.getHitpoints() > 0;
const firemaking = (player) => player.getSkillManager().getCurrentLevel(core.Skill.FIREMAKING);
const maxHit = (level) => MAX_HITS.find(([from]) => level >= from)[1];
const within = (location, { minX, maxX, minY, maxY }) =>
  location.getX() >= minX && location.getX() <= maxX && location.getY() >= minY && location.getY() <= maxY;
const canStepAside = (player) => [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([x, y]) => player.getMovementQueue().canWalk(x, y));

/** Runs `done` in `ticks` ticks. With a `key` (the player's index), a walk or another click stops it. */
function after(ticks, done, key = null) {
  const { Task, TaskManager } = core;
  let left = ticks;
  TaskManager.submit(new (class DynamiteTask extends Task {
    constructor() { super(1, key ?? {}, false); }
    execute() {
      if (--left > 0) return;
      this.stop();
      done();
    }
  })());
}

/** Whether it may be used here; says why not. `way` is "inventory", "ground" or "npc". */
function allowed(player, way) {
  if (firemaking(player) < LEVEL) {
    player.sendMessage(`You need a Firemaking level of ${LEVEL} to light that.`);
    return false;
  }
  if (within(player.getLocation(), BASEMENT_OF_DOOM)) {
    player.sendMessage(NOT_HERE);
    return false;
  }
  // "firemaking:dynamite" { player, way, allowed, message }: a place it can't be used in (the Fight Caves).
  const request = { player, way, allowed: true, message: null };
  api.emitCustomEvent("firemaking:dynamite", request);
  if (!request.allowed && request.message) player.sendMessage(request.message);
  return request.allowed;
}

function onItemOnItem(event) {
  const pair = [event.usedItemId, event.usedWithItemId];
  if (!pair.includes(ITEM) || !pair.includes(core.ItemIdentifiers.TINDERBOX)) return;
  event.handled = true;
  light(event.player, "inventory", event.player.getLocation().clone());
}

function onItemOnGroundItem(event) {
  const { player, inventoryItemId, groundItemId, location } = event;
  if (inventoryItemId !== core.ItemIdentifiers.TINDERBOX || groundItemId !== ITEM) return;
  event.handled = true;
  const tile = new core.Location(location.x, location.y, location.z);
  player.getMovementQueue().walkToGroundItem(tile, () => {
    if (player.busy() || !lying(player, tile)) return;
    player.setPositionToFace(tile);
    light(player, "ground", tile);
  });
}

const lying = (player, tile) =>
  api.getItemOnGroundManager().getGroundItem(player.getUsername(), ITEM, tile, player.getPrivateArea());

/** Kneels at `tile`; one from the inventory is put down first and lit there, as a log is. */
function light(player, way, tile) {
  const { Animation, CacheDefinitions, Item, TaskManager, WorldDefinition } = core;
  if (player.getForceMovement() != null || !allowed(player, way)) return;
  if (lit.has(player)) {
    player.sendMessage("You already have some dynamite lit.");
    return;
  }
  if (!canStepAside(player)) {
    player.sendMessage(NOT_HERE);
    return;
  }
  if (!canLightFireAt(player, tile, player.getPrivateArea())) return;
  player.getSkillManager().stopSkillable?.();
  TaskManager.cancelTasks(player.getIndex());
  player.getMovementQueue().reset();
  player.performAnimation(new Animation(CacheDefinitions.getSeqId(SEQ.kneel)));
  // Wiki: on a free world players can try, "however it will never light".
  if (!WorldDefinition.isMembersWorld()) return;
  if (way === "inventory") {
    if (!player.getInventory().contains(ITEM)) return;
    player.getInventory().deleteNumber(ITEM, 1);
    api.getItemOnGroundManager().registerLocation(player, new Item(ITEM, 1), tile, player.getPrivateArea());
  }
  after(KNEEL_TICKS, () => catchLight(player, tile), player.getIndex());
}

function catchLight(player, tile) {
  const { Animation, GameObject, Sounds } = core;
  const item = lying(player, tile);
  if (!alive(player) || !item || lit.has(player) || !player.getInventory().contains(core.ItemIdentifiers.TINDERBOX)) return;
  if (!canLightFireAt(player, tile, player.getPrivateArea())) return;
  api.getItemOnGroundManager().deregister(item);
  const area = player.getPrivateArea();
  const pot = new GameObject(POT, tile.clone(), FIRE_SHAPE, 0, area);
  api.getObjectManager().register(pot, true);
  lit.add(player);
  player.getSkillManager().addExperience(core.Skill.FIREMAKING, XP * firemakingXpMultiplier(player));
  Sounds.playAreaSound({ soundId: SOUND.fuse, x: tile.getX(), y: tile.getY(), level: tile.getZ(), radius: SOUND_RADIUS, source: player });
  player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
  if (player.getLocation().equals(tile)) {
    stepAwayFromFire(player);
    player.setPositionToFace(tile);
  }
  after(FUSE_TICKS, () => {
    lit.delete(player);
    api.getObjectManager().deregister(pot, true);
    showBlast(player, tile);
    if (!alive(player) || player.getPrivateArea() !== area) return;
    const target = nearest(player, tile);
    if (target) blast(player, target);
  });
}

function onItemOnNpc(event) {
  const { player, target } = event;
  if (event.itemId !== ITEM || !core.WorldDefinition.isMembersWorld()) return;
  if (!target.getCurrentDefinition(player)?.isAttackable()) return;
  event.handled = true;
  if (!allowed(player, "npc")) return;
  if (!canHurt(player, target)) {
    player.sendMessage(atFullHealth(target) ? "You can't use that on them now." : "That only works on something at full health.");
    return;
  }
  player.getInventory().deleteNumber(ITEM, 1);
  player.getSkillManager().addExperience(core.Skill.FIREMAKING, XP * firemakingXpMultiplier(player));
  player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId(SEQ.use)));
  player.getPacketSender().sendSoundEffect(SOUND.light, 1, 0, 255);
  after(USED_ON_TICKS, () => {
    if (!alive(player) || !target.isRegistered() || target.getHitpoints() <= 0) return;
    showBlast(player, target.getLocation());
    if (canHurt(player, target)) blast(player, target);
  });
}

function showBlast(player, tile) {
  player.getPacketSender().sendGlobalGraphic(new core.Graphic(BLAST_GRAPHIC), tile);
  core.Sounds.playAreaSound({ soundId: SOUND.blast, x: tile.getX(), y: tile.getY(), level: tile.getZ(), radius: SOUND_RADIUS, source: player });
}

const atFullHealth = (npc) => npc.getHitpoints() >= npc.getMaxHitpoints();

/** A monster this player may attack now, at full health. */
function canHurt(player, npc) {
  const { CombatFactory, CanAttackResponse } = core;
  if (!npc.isRegistered() || !atFullHealth(npc) || !npc.getCurrentDefinition(player)?.isAttackable()) return false;
  // Asked before canAttackPermission, which would tell the player so.
  if (npc.getOwner() != null && npc.getOwner() !== player) return false;
  return CombatFactory.canAttackPermission(player, npc) === CanAttackResponse.CAN_ATTACK;
}

/** How far `tile` is from the nearest tile under `npc`. */
function distance(npc, tile) {
  const at = npc.getLocation();
  const gap = (from, value) => Math.max(0, from - value, value - (from + npc.getSize() - 1));
  return Math.max(gap(at.getX(), tile.getX()), gap(at.getY(), tile.getY()));
}

/** The one monster a pot at `tile` hits: the nearest within the 3x3. */
function nearest(player, tile) {
  let best = null;
  for (const npc of core.World.getNpcs()) {
    if (!npc || npc.getLocation().getZ() !== tile.getZ() || npc.getPrivateArea() !== player.getPrivateArea()) continue;
    if (distance(npc, tile) > REACH || !canHurt(player, npc)) continue;
    if (!best || distance(npc, tile) < distance(best, tile)) best = npc;
  }
  return best;
}

/** Runs `roll` as if no special attack were armed: its method and accuracy aren't part of the blast. */
function withoutSpecial(player, roll) {
  const { CombatFactory } = core;
  if (!player.isSpecialActivated()) return roll();
  player.setSpecialActivated(false);
  CombatFactory.clearHitRollCache(player);
  try {
    return roll();
  } finally {
    player.setSpecialActivated(true);
    CombatFactory.clearHitRollCache(player);
  }
}

/**
 * The hit: of the worn weapon's style, so what the monster is immune to counts, but not a swing of it. It pays no combat
 * XP, and neither the weapon's poison nor a serpentine helm's venom comes with it (Wiki). The monster fights back.
 */
function blast(player, npc) {
  const { AccuracyFormulasDpsCalc, CombatFactory, HitDamage, HitMask, NpcCombatSounds, PendingHit } = core;
  const { method, accurate } = withoutSpecial(player, () => {
    const method = CombatFactory.getMethod(player);
    const style = method.type();
    const attack = method.accuracyAttackType?.(style) ?? style;
    return { method, accurate: AccuracyFormulasDpsCalc.rollAccuracy(player, npc, attack, method.accuracyDefenceType(style)) };
  });
  const damage = accurate ? 1 + Math.floor(Math.random() * maxHit(firemaking(player))) : 0;
  const hit = npc.manipulateHit(new PendingHit(player, npc, method, {
    damage, delay: 0, rollAccuracy: false, experience: false, statusDamage: true, handleAfterHitEffects: false,
  }));
  const combat = npc.getCombat();
  const dealt = hit?.getTotalDamage() ?? 0;
  const splats = dealt > 0 ? hit.getHits() : [new HitDamage(0, HitMask.BLUE)];
  for (const splat of splats) {
    splat.setSource(player).onApplied((taken) => {
      if (!(taken > 0)) return;
      combat.addDamage(player, taken);
      if (npc.getHitpoints() > 0 && Math.random() < POISON_CHANCE) CombatFactory.poisonEntity(npc, POISON_SEVERITY);
    });
  }
  combat.getHitQueue().addPendingDamage(splats);
  combat.setUnderAttack(player);
  CombatFactory.handleRetaliation(player, npc);
  NpcCombatSounds.hit(npc, player);
}

function forget({ player }) {
  lit.delete(player);
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  ITEM = core.CacheDefinitions.getObjId("lovakengj_dynamite_poison");
  POT = core.CacheDefinitions.getLocId("lovakengj_dynamite_poison");
  api.onItemOnItem(onItemOnItem, { noted: false });
  api.onItemOnGroundItem(onItemOnGroundItem, { noted: false });
  api.onItemOnNpc(onItemOnNpc, { noted: false });
  api.onPlayerDisconnect(forget);
}

module.exports = { attach };
