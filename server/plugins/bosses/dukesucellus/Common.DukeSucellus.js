"use strict";
const data = require("../data/duke-sucellus.json");
const sessions = new Map();
const INSIDE_ATTRIBUTE = "duke-sucellus:inside";
const KILLS_ATTRIBUTE = "duke-sucellus:kills";
const BEST_ATTRIBUTE = "duke-sucellus:best-ticks";
const AWAKENED_KILLS_ATTRIBUTE = "duke-sucellus:awakened-kills";
const AWAKENED_BEST_ATTRIBUTE = "duke-sucellus:awakened-best-ticks";
const DEMONBANE_ATTRIBUTE = "combat:demonbane-vulnerability";
const combatMethods = new Map();
let api;
function init(pluginApi) {
  api = pluginApi;
}
function sessionOf(player) {
  const session = sessions.get(player);
  return session && !session.ended ? session : null;
}
function random(maximum) {
  return Math.floor(Math.random() * (Math.max(0, maximum) + 1));
}
function count(player, key) {
  return Math.max(0, Math.trunc(Number(player.getAttribute(key)) || 0));
}
function kills(player) {
  const request = { player, monster: "Duke Sucellus", total: 0 };
  api.emitCustomEvent("combat-achievements:count", request);
  return Math.max(count(player, KILLS_ATTRIBUTE), Math.max(0, Math.trunc(Number(request.total) || 0)));
}
/** Translate an instance tile back to the source room used by the encounter data. */
function source(session, location) {
  // A session in another copied map (Desert Treasure II's prison) names its own source origin.
  const [originX, originY] = session.origin ?? [data.instance.sourceChunkX * 8, data.instance.sourceChunkY * 8];
  return [
    (location.getX?.() ?? location.x) - session.area.getBaseX() + originX,
    (location.getY?.() ?? location.y) - session.area.getBaseY() + originY,
  ];
}
function protectedFrom(player, prayer) {
  const handler = api.core.PrayerHandler;
  return handler.isActivated(player, handler[prayer]);
}
function graphic(session, id, tile, delay = 0, height = 0) {
  const location = tile?.getX ? tile : session.tile(tile);
  session.player.getPacketSender().sendGraphic(api.core.Graphic.delayed(id, delay, height), location);
}
/** A positioned sound ({ id, radius }) on a source-room tile, as the recordings send them. */
function areaSound(session, spec, tile, delay = 0) {
  const location = tile?.getX ? tile : session.tile(tile);
  session.player.getPacketSender().sendAreaSound(spec.id, location.getX(), location.getY(), location.getZ(), 1, delay, spec.radius);
}
/** A loc animation on the six extremities, sent to the session's player. */
function animateEyes(session, animation) {
  const { GameObject, Animation } = api.core;
  for (const eye of data.extremities)
    session.player.getPacketSender().sendObjectAnimation(new GameObject(eye.id, session.tile(eye.tile), 10, eye.face, session.area), new Animation(animation));
}
/** Swap every extremity to its sleeping (offset 0), awake (3) or dead (6) loc. */
function placeEyes(session, offset) {
  for (const eye of data.extremities)
    session.place(eye.id + offset, eye.tile, eye.face);
}
/**
 * On every tick the player's hit lands on him he plays one positioned sound on his centre tile (rsprox 91, 555, 1703,
 * 1751, 3285: 657 of 657 hit ticks). A splash lands nothing and plays nothing, as the engine's own hit sound (226/01696).
 */
function hitSound(session, hit) {
  if (hit?.getCombatType?.() === api.core.CombatType.MAGIC && !hit.isAccurate())
    return;
  const cycle = api.core.World.getProcessCycle();
  if (session.hitSoundCycle === cycle)
    return;
  session.hitSoundCycle = cycle;
  areaSound(session, data.sounds.hit, data.sounds.hit.tile);
}
/**
 * What a feeding shows besides the animation: the player turns to him as an entity on the click tick and lets go on the
 * next (1703, 1751), not to the tile the click set, and he roars the tick after with no delay (156 of 156 feedings in
 * 91, 555, 1703, 1751, 1827 and 3285).
 */
function fed(player, boss) {
  player.setPositionToFace(null);
  player.faceMobileBriefly(boss);
  const { Task, TaskManager } = api.core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1, null, false);
    }
    execute() {
      this.stop();
      if (player.isRegistered())
        sound(player, data.sounds.roar);
    }
  })());
}
/**
 * Widens how far the player sees NPCs for a visit to the asylum, where live lists him from the tick of arrival, 20 tiles
 * from the entrance (6 of 6 captured entries). Returns what to put back: null, the world's own (world.json, which an
 * operator may change during the visit), unless another area had set it.
 */
function widenView(player) {
  const own = player.getNpcViewDistance();
  player.setNpcViewDistance(Math.max(own, data.npcViewDistance));
  return own === api.core.WorldDefinition.getNpcViewDistance() ? null : own;
}
/** Precise timing, m:ss.cc, as the kill messages show it. */
function formatTicks(ticks) {
  const centis = Math.round(ticks * 60);
  const minutes = Math.floor(centis / 6000);
  const seconds = Math.floor((centis % 6000) / 100);
  return `${minutes}:${String(seconds).padStart(2, "0")}.${String(centis % 100).padStart(2, "0")}`;
}
function messageBox(player, text) {
  const { DialogueChainBuilder, StatementDialogue } = api.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
}
function sound(player, id, delay = 0) {
  player.getPacketSender().sendSoundEffect(id, 1, delay, 1);
}
/** Leave the inventory unchanged when an encounter reward cannot fit. */
function give(player, id, amount = 1) {
  const item = new api.core.Item(id, amount);
  const inventory = player.getInventory();
  if (inventory.getAddableAmount(item) < amount) {
    player.sendMessage("You don't have enough inventory space.");
    return false;
  }
  inventory.add(item, true);
  return true;
}
function track(fight, hit, avoidable, evenZero = false) {
  fight.pending.add(hit);
  hit.onApplied((amount) => {
    fight.pending.delete(hit);
    if (fight.over || fight.stopped || fight.session.ended || fight.session.fight !== fight)
      return;
    if (avoidable && (amount > 0 || evenZero))
      fight.perfect = false;
  });
}
function hurt(fight, maximum, { min = 0, avoidable = true, evenZero = false, mask = api.core.HitMask.RED } = {}) {
  if (fight.over || fight.stopped || fight.session.ended || fight.player.getHitpoints() <= 0)
    return;
  const hit = new api.core.HitDamage(min + random(maximum - min), mask);
  hit.setSource(fight.boss);
  track(fight, hit, avoidable, evenZero);
  fight.player.getCombat().getHitQueue().addPendingDamage([hit]);
  return hit;
}
function strike(fight, style, maximum, { accurate = true, avoidable = true, evenZero = false } = {}) {
  if (fight.over || fight.stopped || fight.session.ended || fight.session.fight !== fight || fight.player.getHitpoints() <= 0)
    return;
  const { CombatMethod, CombatType, PendingHit, World } = api.core;
  if (!combatMethods.has(style)) {
    combatMethods.set(style, new (class extends CombatMethod {
      type() {
        return style === "magic" ? CombatType.MAGIC : CombatType.MELEE;
      }
      hits() {
        return [];
      }
    })());
  }
  const hit = new PendingHit(fight.boss, fight.player, combatMethods.get(style), {
    // Duke already chose the protected range; resolve its actual damage once so
    // armour reactions cannot run for both a dummy zero and the real strike.
    delay: 0, damage: random(maximum), bypassProtectionPrayer: true, rollAccuracy: !accurate, experience: false, handleAfterHitEffects: false,
  });
  fight.pendingStrikes ??= new Set();
  fight.pendingStrikes.add(hit);
  for (const part of hit.getHits()) {
    track(fight, part, avoidable, evenZero);
    part.onApplied(() => fight.pendingStrikes.delete(hit));
  }
  fight.player.getCombat().getHitQueue().addPendingHit(hit, World.getProcessCycle());
  return hit;
}
function cancelPending(fight) {
  for (const hit of fight.pending)
    hit.setDamage(0);
  // Retaliation reads the cached PendingHit total, not its displayed parts.
  for (const hit of fight.pendingStrikes ?? [])
    hit.updateTotalDamage();
  fight.pendingStrikes?.clear();
  fight.pending.clear();
}
function drainPrayer(player, amount) {
  const skills = player.getSkillManager();
  const prayer = api.core.Skill.PRAYER;
  skills.setCurrentLevels(prayer, Math.max(0, skills.getCurrentLevel(prayer) - amount));
}
function faceCovered(player) {
  const head = player.getEquipment().get(api.core.Equipment.HEAD_SLOT);
  const name = head?.getDefinition?.()?.getName?.()?.toLowerCase() || "";
  if (name === "gas mask" || name.includes("slayer helmet")) return true;
  const helmet = { player, worn: null }; // a league relic's helmet, unworn
  api.emitCustomEvent("slayer:helmet", helmet);
  return helmet.worn !== null;
}
function clearSupplies(player) {
  const { arder, musca, arderPowder, muscaPowder, salt, poison } = data.items;
  for (const id of [arder, musca, arderPowder, muscaPowder, salt, poison]) {
    player.getInventory().deleteNumber(id, player.getInventory().getAmount(id));
  }
}
module.exports = {
  init, data, sessions, sessionOf, random, count, kills, source, protectedFrom,
  graphic, areaSound, animateEyes, placeEyes, hitSound, fed, widenView, formatTicks, messageBox, sound, give, hurt, strike, cancelPending, drainPrayer, faceCovered, clearSupplies,
  INSIDE: INSIDE_ATTRIBUTE, KILLS: KILLS_ATTRIBUTE, AWAKENED_KILLS: AWAKENED_KILLS_ATTRIBUTE, BEST: BEST_ATTRIBUTE, AWAKENED_BEST: AWAKENED_BEST_ATTRIBUTE, DEMONBANE: DEMONBANE_ATTRIBUTE,
  get api() {
    return api;
  },
  get core() {
    return api.core;
  },
};
