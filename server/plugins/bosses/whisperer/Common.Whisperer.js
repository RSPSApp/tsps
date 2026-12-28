const data = require('../data/whisperer.json');
const INSIDE_ATTRIBUTE = 'whisperer:inside';
const KILLS_ATTRIBUTE = 'whisperer:kills';
const AWAKENED_KILLS_ATTRIBUTE = 'whisperer:awakened-kills';
const BEST_ATTRIBUTE = 'whisperer:best-ticks';
const DEATHS_ATTRIBUTE = 'whisperer:deaths';
const MONSTER = 'Whisperer, The';
let api;
const sessions = new Map();
function init(value) {
  api = value;
}
function later(ticks, action) {
  const { Task, TaskManager } = api.core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(Math.max(1, ticks), null, false);
    }
    execute() {
      this.stop();
      action();
    }
  })());
}
/**
 * Awakened mode's combat override: its levels (data.awakened.stats) over the boss's own bonuses,
 * which the Wiki's Awakened infobox gives unchanged from the post-quest one.
 */
function awakenedStats(awakened) {
  const own = api.core.NpcDefinition.forId(data.npcs.boss).getStats();
  return [...awakened.stats, ...own.slice(awakened.stats.length)];
}
/** Her standing and her melee form: Desert Treasure II's fight has its own pair of NPCs. */
const formsOf = session => session.quest ? data.questFight.npcs : data.npcs;
const location = ([x, y, z = 0]) => new api.core.Location(x, y, z);
const random = (low, high) => low + Math.floor(Math.random() * (high - low + 1));
function protectedFrom(player, style) {
  const { PrayerHandler } = api.core;
  return PrayerHandler.isActivated(player, PrayerHandler[style === 'magic' ? 'PROTECT_FROM_MAGIC' : style === 'ranged' ? 'PROTECT_FROM_MISSILES' : 'PROTECT_FROM_MELEE']);
}
function damage(fight, amount, sanity = 0, avoidable = true) {
  if (!fight.alive())
    return;
  const { HitDamage, HitMask } = api.core;
  const hit = new HitDamage(amount, amount > 0 ? HitMask.RED : HitMask.BLUE);
  trackDamage(fight, hit, sanity, avoidable);
  fight.player.getCombat().getHitQueue().addPendingDamage([hit]);
}
function trackDamage(fight, hit, sanity, avoidable) {
  hit.setSource(fight.boss);
  fight.pendingDamage ??= new Set();
  fight.pendingDamage.add(hit);
  hit.onApplied(taken => {
    fight.pendingDamage.delete(hit);
    if (!fight.alive() || taken <= 0)
      return;
    if (avoidable)
      fight.perfectKill = false;
    if (sanity)
      fight.changeSanity(-sanity);
  });
}
function meleeDamage(fight, amount, avoidable) {
  if (!fight.alive())
    return;
  const { CombatMethod, CombatType, PendingHit, CombatFactory } = api.core;
  const method = new (class extends CombatMethod {
    type() { return CombatType.MELEE; }
    hits() { return []; }
  })();
  const hit = new PendingHit(fight.boss, fight.player, method,
    { delay: 0, damage: amount, bypassProtectionPrayer: true, rollAccuracy: false, experience: false, handleAfterHitEffects: false });
  // The paired attack already rolled damage and snapshotted partial prayer
  // mitigation. Ordinary armour reactions still apply once to each impact.
  fight.pendingMeleeHits ??= new Set();
  fight.pendingMeleeHits.add(hit);
  for (const part of hit.getHits()) {
    trackDamage(fight, part, 0, avoidable);
    part.onApplied(() => fight.pendingMeleeHits.delete(hit));
  }
  // Player-area attacks are queued after this tick's player HP pass. Resolve
  // next player turn so HP/perfect grading precedes lethal NPC retaliation.
  CombatFactory.addPendingHit(hit);
}
function cancelDamage(fight) {
  for (const hit of fight.pendingDamage ?? [])
    hit.cancel();
  // PendingHit also caches its total for recoil/Vengeance. Zeroing only the
  // displayed parts would still consume retaliation after finish/departure.
  for (const hit of fight.pendingMeleeHits ?? [])
    hit.updateTotalDamage();
  fight.pendingMeleeHits?.clear();
  fight.pendingDamage?.clear();
}
function remove(npc) {
  if (npc)
    api.removeNpc(npc);
}
function sync(fight) {
  const { player } = fight;
  const sender = player.getPacketSender();
  sender.sendVarbit(data.sanity.varbit, fight.sanity);
  sender.sendVarbit(data.sanity.realmVarbit, fight.shadow ? 1 : 0);
  sender.sendVarbit(data.sanity.switchVarbit, fight.special?.switchAllowed ? 1 : 0);
}
function fragment(fight, glowing) {
  let changed = false;
  for (const item of fight.player.getInventory().getItems())
    if (item.getId() === data.items.fragment || item.getId() === data.items.fragmentActive) {
      const next = glowing ? data.items.fragmentActive : data.items.fragment;
      if (item.getId() !== next) {
        item.setId(next);
        changed = true;
      }
    }
  if (changed)
    fight.player.getInventory().refreshItems();
  sync(fight);
}
function sessionOf(player) {
  return sessions.get(player);
}
function inBounds([minX, maxX, minY, maxY, plane], location) {
  return location?.getZ() === plane && location.getX() >= minX && location.getX() <= maxX && location.getY() >= minY && location.getY() <= maxY;
}
function sound(player, id, delay = 0) {
  player.getPacketSender().sendSoundEffect(id, 1, delay, 255);
}
/** A recorded group of [id, delay] SynthSounds sent on the same tick. */
function sounds(player, entries) {
  for (const [id, delay] of entries)
    sound(player, id, delay);
}
/** Her own hit sound, an area sound at her centre, once on every tick she takes a hit of any kind: on all 55 in rsprox
 * 226/01703 and all 34 in 229/911000 (normal worlds), rebounds (1703, 15848 and 15849) and the killing blow (16244)
 * included. Also on hits of 0 (3285, 3299). */
function bossHitSound(fight) {
  const now = api.core.World.getProcessCycle();
  if (fight.hitSoundTick === now)
    return;
  fight.hitSoundTick = now;
  const at = api.core.Projectile.centreOf(fight.boss), [id, range] = data.sounds.bossHitArea;
  fight.player.getPacketSender().sendAreaSound(id, at.getX(), at.getY(), at.getZ(), 1, 0, range);
}
function graphicAt(player, id, x, y, delay = 0) {
  const graphic = new api.core.Graphic(id);
  graphic.delay = delay;
  player.getPacketSender().sendGraphic(graphic, new api.core.Location(x, y, 0));
}
/** Recorded model slots: slot0 swaps for the boss, extra slots for Shadow Realm tentacles. */
function models(npc, ids) {
  npc?.setModelCustomisation?.(ids ? ids.map((modelId, slot) => ({ slot, modelId })) : null);
}
function messageBox(player, text) {
  player.getDialogueManager().startDialogues(new api.core.DialogueChainBuilder().add(new api.core.StatementDialogue(0, text)));
}
const FADE_OVERLAY_UID = (161 << 16) | 1, FADE_OVERLAY = 174, FADE_SCRIPT = 948, FADE_CYCLES = 50;
const BUSY_VARBIT = 12393, MINIMAP_STATE_VARBIT = 6719;
function fade(player, out) {
  player.getPacketSender().sendSubInterface(FADE_OVERLAY_UID, FADE_OVERLAY, 1, {
    postScripts: [{ scriptId: FADE_SCRIPT, args: out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES] }],
  });
}
/**
 * Into and out of the cathedral (rsprox 20261209T204010): the fade out with the minimap off a tick later, `move` at 2,
 * the fade back in at 4 and the overlay gone at 6, where `closed` runs.
 */
function travel(player, move, closed) {
  const sender = player.getPacketSender(), timing = data.site.fade;
  const movement = player.getMovementQueue?.();
  movement?.reset?.();
  movement?.setBlockMovement?.(true);
  const blockGen = movement?.getBlockMovementGeneration?.();
  sender.sendVarbit(BUSY_VARBIT, 1);
  fade(player, true);
  later(1, () => player.isRegistered() && sender.sendVarbit(MINIMAP_STATE_VARBIT, 2));
  later(timing.move, () => player.isRegistered() && move());
  later(timing.in, () => {
    if (!player.isRegistered())
      return;
    if (blockGen === undefined || movement?.getBlockMovementGeneration?.() === blockGen)
      movement?.setBlockMovement?.(false);
    sender.sendVarbit(MINIMAP_STATE_VARBIT, 0);
    sender.sendVarbit(BUSY_VARBIT, 0);
    fade(player, false);
  });
  later(timing.close, () => {
    if (!player.isRegistered())
      return;
    sender.closeSubInterface(FADE_OVERLAY_UID);
    closed?.();
  });
}
function objectBox(player, itemId, text) {
  player.getDialogueManager().startDialogues(new api.core.DialogueChainBuilder().add(new api.core.ItemStatementDialogue(0, itemId, text)));
}
module.exports = { data, init, get api() {
    return api;
  }, get core() {
    return api.core;
  }, later, awakenedStats, formsOf, location, random, protectedFrom, damage, meleeDamage, cancelDamage, remove, sync, fragment, sessions, sessionOf, inBounds, sound, sounds, graphicAt, bossHitSound, models, messageBox, objectBox, travel, INSIDE_ATTRIBUTE, KILLS_ATTRIBUTE, AWAKENED_KILLS_ATTRIBUTE, BEST_ATTRIBUTE, DEATHS_ATTRIBUTE, MONSTER };
