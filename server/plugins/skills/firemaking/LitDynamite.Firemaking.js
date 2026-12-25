/**
 * Lighting dynamite(p), or using it on a monster (Wiki: Dynamite(p), revision in docs/firemaking.md). A tinderbox lights
 * one at a time, in the inventory or on the ground: it stands there as a pot and goes off after 5 ticks, on one monster
 * at full health in the 3x3 around it. Used on a monster it says "Fizzz..." and goes off 5 ticks later; several can be on
 * their way, and those after the first to hurt it find it below full health. The use on a monster is recorded: rsprox.com
 * face14dfa3d440b9bcc2c6d26e89c002 (revision 242, world 389, a normal one), ticks 26673 to 26688, on Gorad. No recording
 * shows the pot. docs/firemaking.md lists what is ours.
 */
const { canLightFireAt, firemakingXpMultiplier, stepAwayFromFire } = require("./Logs.Firemaking");

const LEVEL = 50;
/** For lighting it or using it on a monster (Wiki: Firemaking info). */
const XP = 10;
/** The kneeling before it is lit, as for logs; then the fuse. */
const KNEEL_TICKS = 3;
const FUSE_TICKS = 5;
/** From using it on a monster to its line; the fuse starts there (26673, 26674, 26679). */
const USED_ON_TICKS = 1;
const USED_ON_LINE = "Fizzz...";
const REACH = 1;
const POISON_CHANCE = 0.25;
/** Poison starting at 6 (CombatPoisonEffect.damageFromSeverity: five severity a point). */
const POISON_SEVERITY = 30;
/** Firemaking level (boosts count) to the most it hits for. */
const MAX_HITS = [[90, 4], [70, 3], [0, 2]];
const FIRE_SHAPE = 10;
/** Wiki: refused in Evil Dave's Basement of Doom, whichever way it is lit. The cellar's rooms, by the map. */
const BASEMENT_OF_DOOM = { minX: 3066, maxX: 3086, minY: 9872, maxY: 9904 };
/** Lizardman shamans, the Chambers of Xeric's (7573, 7574) included. Wiki: "Poison dynamite cannot be used on" them. */
const SHAMANS = new Set([6766, 6767, 7573, 7574, 7744, 7745, 8565]);
const KNEEL = "human_createfire";
/** Recorded (26679), and the Wiki's animation of the pot shows the same blast; the cache calls it only by number. */
const BLAST_GRAPHIC = 40;
const BLAST_HEIGHT = 40;
/** The blast's is recorded (26679); the others are blast mining's (areas/BlastMine.plugin.js, rsprox 228/00603). */
const SOUND = { light: 2598, fuse: 3470, blast: 1021 };
const FUSE_RADIUS = 4;
const BLAST_RADIUS = 8;
const NOT_HERE = "You can't light that here.";

let api = null;
let core = null;
let ITEM = -1;
let POT = -1;
/** The monster whose blast is being worked out. */
let blasted = null;
/** Players with a lit pot on the ground. */
const lit = new Set();

const alive = (player) => player.isRegistered() && player.getHitpoints() > 0;
const firemaking = (player) => player.getSkillManager().getCurrentLevel(core.Skill.FIREMAKING);
const maxHit = (level) => MAX_HITS.find(([from]) => level >= from)[1];
const within = (location, { minX, maxX, minY, maxY }) =>
  location.getX() >= minX && location.getX() <= maxX && location.getY() >= minY && location.getY() <= maxY;
/** Whether the map lets a player walk off their tile; a player who is only held in place still can. */
const canStepAside = (player) => [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([x, y]) => {
  const at = player.getLocation();
  return core.RegionManager.canMovestart(at, at.transform(x, y), 1, 1, player.getWalkClipArea());
});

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
  // Wiki: not "in the Basement of Doom, or any 1x1 area".
  if (within(player.getLocation(), BASEMENT_OF_DOOM) || !canStepAside(player)) {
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
  light(event.player, event.player.getLocation().clone());
}

function onItemOnGroundItem(event) {
  const { player, inventoryItemId, groundItemId, location } = event;
  if (inventoryItemId !== core.ItemIdentifiers.TINDERBOX || groundItemId !== ITEM) return;
  event.handled = true;
  const tile = new core.Location(location.x, location.y, location.z);
  player.getMovementQueue().walkToGroundItem(tile, () => {
    const ground = api.getItemOnGroundManager();
    const item = ground.getOperableGroundItem(player, ITEM, tile, ground.takeOperation(ITEM));
    if (player.busy() || !item) return;
    const permission = { player, groundItem: item, allow: true };
    api.emitCustomEvent("ground-item:can-store", permission);
    if (!permission.allow) return;
    player.setPositionToFace(tile);
    light(player, tile, item);
  });
}

/** Kneels at `tile` for `item`, lying there; without one, the inventory's is put down first and lit there, as a log is. */
function light(player, tile, item = null) {
  const { Animation, CacheDefinitions, Item, TaskManager, WorldDefinition } = core;
  if (player.getForceMovement() != null || !allowed(player, item ? "ground" : "inventory")) return;
  if (lit.has(player)) {
    player.sendMessage("You already have some dynamite lit.");
    return;
  }
  if (!canLightFireAt(player, tile, player.getPrivateArea())) return;
  player.getSkillManager().stopSkillable?.();
  TaskManager.cancelTasks(player.getIndex());
  player.getMovementQueue().reset();
  player.performAnimation(new Animation(CacheDefinitions.getSeqId(KNEEL)));
  // Wiki: on a free world players can try, "however it will never light".
  if (!WorldDefinition.isMembersWorld()) return;
  if (!item) {
    if (!player.getInventory().contains(ITEM)) return;
    player.getInventory().deleteNumber(ITEM, 1);
    item = api.getItemOnGroundManager().registerLocation(player, new Item(ITEM, 1), tile, player.getPrivateArea());
  }
  const from = player.getLocation().clone();
  after(KNEEL_TICKS, () => { if (player.getLocation().equals(from)) catchLight(player, tile, item); }, player.getIndex());
}

function catchLight(player, tile, item) {
  const { Animation, GameObject, Sounds } = core;
  if (!alive(player) || !core.World.getItems().includes(item) || item.isPendingRemoval() || lit.has(player) || !player.getInventory().contains(core.ItemIdentifiers.TINDERBOX)) return;
  if (!canLightFireAt(player, tile, player.getPrivateArea())) return;
  api.getItemOnGroundManager().deregister(item);
  const area = player.getPrivateArea();
  const pot = new GameObject(POT, tile.clone(), FIRE_SHAPE, 0, area);
  api.getObjectManager().register(pot, true);
  lit.add(player);
  player.getSkillManager().addExperience(core.Skill.FIREMAKING, XP * firemakingXpMultiplier(player));
  Sounds.playAreaSound({ soundId: SOUND.fuse, x: tile.getX(), y: tile.getY(), level: tile.getZ(), radius: FUSE_RADIUS, source: player });
  player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
  if (player.getLocation().equals(tile)) {
    stepAwayFromFire(player);
    player.setPositionToFace(tile);
  }
  after(FUSE_TICKS, () => {
    lit.delete(player);
    api.getObjectManager().deregister(pot, true);
    player.getPacketSender().sendGlobalGraphic(new core.Graphic(BLAST_GRAPHIC), tile);
    blastSound(player, tile);
    if (!alive(player) || player.getPrivateArea() !== area) return;
    const target = around(player, tile).find((npc) => canHurt(player, npc));
    if (target) blast(player, target);
  });
}

function onItemOnNpc(event) {
  const { player, target } = event;
  if (event.itemId !== ITEM || !core.WorldDefinition.isMembersWorld()) return;
  if (!target.getCurrentDefinition(player)?.isAttackable()) return;
  event.handled = true;
  if (!allowed(player, "npc")) return;
  if (!player.getInventory().contains(core.ItemIdentifiers.TINDERBOX)) {
    player.sendMessage("You need a tinderbox to light that.");
    return;
  }
  if (!canHurt(player, target)) {
    const reason = core.CombatFactory.takePluginDenialMessage(player);
    player.sendMessage(atFullHealth(target) ? reason ?? "You can't use that on them now." : "That only works on something at full health.");
    return;
  }
  player.getInventory().deleteNumber(ITEM, 1);
  player.getSkillManager().addExperience(core.Skill.FIREMAKING, XP * firemakingXpMultiplier(player));
  player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId(KNEEL)));
  player.getPacketSender().sendSoundEffect(SOUND.light, 1, 0, 255);
  after(USED_ON_TICKS, () => fizz(player, target));
}

const standing = (npc) => npc.isRegistered() && npc.getHitpoints() > 0;

function fizz(player, target) {
  if (alive(player)) player.performAnimation(core.Animation.DEFAULT_RESET_ANIMATION);
  if (!standing(target)) return;
  target.forceChat(USED_ON_LINE);
  after(FUSE_TICKS, () => {
    if (!alive(player) || !standing(target)) return;
    target.performGraphic(core.Graphic.atHeight(BLAST_GRAPHIC, BLAST_HEIGHT));
    blastSound(player, target.getLocation());
    if (canHurt(player, target)) blast(player, target);
  });
}

function blastSound(player, tile) {
  core.Sounds.playAreaSound({ soundId: SOUND.blast, x: tile.getX(), y: tile.getY(), level: tile.getZ(), radius: BLAST_RADIUS, source: player });
}

/** Damage that is queued and lands later this tick counts as taken: of two blasts at once only one hurts (Wiki). */
const atFullHealth = (npc) => npc.getHitpoints() >= npc.getMaxHitpoints() && !(npc.getCombat().getHitQueue().getQueuedDamage() > 0);

/** A monster this player may attack now with what they wear, at full health. Some plugins tell the player why not. */
function canHurt(player, npc) {
  const { CombatFactory, CanAttackResponse } = core;
  CombatFactory.takePluginDenialMessage(player);
  if (SHAMANS.has(npc.getId()) || !npc.isRegistered() || !atFullHealth(npc) || !npc.getCurrentDefinition(player)?.isAttackable()) return false;
  // Asked before canAttackPermission, which would tell the player so.
  if (npc.getOwner() != null && npc.getOwner() !== player) return false;
  return withoutSpecial(player, () => {
    // The blast spends none of the weapon's runes or tar, so it isn't asked for them.
    const method = Object.create(CombatFactory.getMethod(player), { canPursue: { value: () => true } });
    return CombatFactory.canAttackPermission(player, npc, false, method);
  }) === CanAttackResponse.CAN_ATTACK;
}

/** How far `tile` is from the nearest tile under `npc`. */
function distance(npc, tile) {
  const at = npc.getLocation();
  const gap = (from, value) => Math.max(0, from - value, value - (from + npc.getSize() - 1));
  return Math.max(gap(at.getX(), tile.getX()), gap(at.getY(), tile.getY()));
}

/** The monsters within the 3x3 around a pot at `tile`, the nearest first. */
function around(player, tile) {
  return [...core.World.getNpcs()]
    .filter((npc) => npc && npc.getLocation().getZ() === tile.getZ() && npc.getPrivateArea() === player.getPrivateArea()
      && distance(npc, tile) <= REACH)
    .sort((a, b) => distance(a, tile) - distance(b, tile));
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

function withoutFlatArmour(npc, build) {
  blasted = npc;
  try {
    return build();
  } finally {
    blasted = null;
  }
}

/** Wiki (Flat armour): dynamite(p) is one of the things it doesn't change. */
function flatArmour(question) {
  if (question.target === blasted) question.applies = false;
}

/**
 * The hit: of the worn weapon's style, so what the monster is immune to counts, but not a swing of it. It pays no combat
 * XP, and neither the weapon's poison nor a serpentine helm's venom comes with it (Wiki). The monster fights back once
 * hurt. A blast that does nothing only makes it flinch, with no hitsplat (26679: Gorad's block, and nothing else).
 */
function blast(player, npc) {
  const { AccuracyFormulasDpsCalc, Animation, CombatFactory, DamageFormulas, NpcCombatSounds, PendingHit, withHitVictim } = core;
  const { method, hurts } = withoutSpecial(player, () => {
    const method = CombatFactory.getMethod(player);
    const style = method.type();
    const attack = method.accuracyAttackType?.(style) ?? style;
    const accurate = AccuracyFormulasDpsCalc.rollAccuracy(player, npc, attack, method.accuracyDefenceType(style));
    // A vampyre's immunity is a maximum hit of 0 with the wrong weapon.
    return { method, hurts: accurate && withHitVictim(player, npc, () => DamageFormulas.sourceMaxHit(player, style)) > 0 };
  });
  if (npc.getBlockAnim() >= 0) npc.performAnimation(new Animation(npc.getBlockAnim()));
  if (!hurts) return;
  const damage = 1 + Math.floor(Math.random() * maxHit(firemaking(player)));
  const hit = npc.manipulateHit(withoutFlatArmour(npc, () => new PendingHit(player, npc, method, {
    damage, delay: 0, rollAccuracy: false, experience: false, handleAfterHitEffects: false,
  })));
  if (!(hit?.getTotalDamage() > 0)) return;
  const combat = npc.getCombat();
  for (const splat of hit.getHits()) {
    splat.setSource(player).onApplied((taken) => {
      if (!(taken > 0)) return;
      combat.addDamage(player, taken);
      // Poison names nobody: without this a kill by it a minute later would be no one's.
      if (npc.getHitpoints() > 0 && Math.random() < POISON_CHANCE && CombatFactory.poisonEntity(npc, POISON_SEVERITY)) combat.keepDamageCredit();
    });
  }
  combat.getHitQueue().addPendingDamage(hit.getHits());
  combat.setUnderAttack(player);
  CombatFactory.handleRetaliation(player, npc);
  NpcCombatSounds.hit(npc, player);
}

function forget({ player }) {
  lit.delete(player);
}

function bindApi(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  ITEM = core.CacheDefinitions.getObjId("lovakengj_dynamite_poison");
  POT = core.CacheDefinitions.getLocId("lovakengj_dynamite_poison");
}

function attach(api) {
  bindApi(api);
  api.onItemOnItem(onItemOnItem, { noted: false });
  api.onItemOnGroundItem(onItemOnGroundItem, { noted: false });
  api.onItemOnNpc(onItemOnNpc, { noted: false });
  api.onCustomEvent("flat-armour:applies", flatArmour);
  api.onPlayerDisconnect(forget);
}

module.exports = { attach };
