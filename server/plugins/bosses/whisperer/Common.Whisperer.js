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
function damage(fight, amount, sanity = 0, avoidable = true, cause = null) {
  if (!fight.alive())
    return;
  const { HitDamage, HitMask } = api.core;
  const hit = new HitDamage(amount, amount > 0 ? HitMask.RED : HitMask.BLUE);
  trackDamage(fight, hit, sanity, avoidable, cause);
  fight.player.getCombat().getHitQueue().addPendingDamage([hit]);
}
/** Cache hitsplats for sanity: 71 a loss, 72 a gain (3285 20989/20966, 3299 15712). */
const SANITY_LOSS_SPLAT = { mine: 71, others: 71 }, SANITY_GAIN_SPLAT = { mine: 72, others: 72 };
/** Shows a sanity splat without a health bar unless another hit this tick already brings one: live shows one on
 *  every sanity loss or gain it records (tentacle, failed/screech, failed seeds, perfect seeds, Sanitas), not on
 *  the periodic shadow drain or normal-realm trickle (3285 20989, 20966; 3281 2668; 3299 15712). */
function sanitySplat(fight, amount, splat) {
  const player = fight.player;
  player.showHitsplat?.(amount, splat, player.getTickHits?.().length ? undefined : false);
}
/** A sanity-only drain, a tick before any hitpoints it comes with (screech, 3285 20989: 39 sanity 70 to 31 at the
 *  blast's +1, hitpoints 39 at +2). */
function sanityLoss(fight, amount) {
  if (!fight.alive() || amount <= 0)
    return;
  fight.changeSanity(-amount);
  sanitySplat(fight, amount, SANITY_LOSS_SPLAT);
}
/** A sanity gain (perfect seeds 3281 2668, Sanitas 3299 15712), with its 72 splat. */
function sanityGain(fight, amount) {
  if (!fight.alive() || amount <= 0)
    return;
  fight.changeSanity(amount);
  sanitySplat(fight, amount, SANITY_GAIN_SPLAT);
}
/** The Perfect Whisperer failure, told once a fight. The screech and the tentacles name themselves on the tick of the
 *  hit; anything else is told a tick later (ordinary-world runs: 3949 and 4470; 190 -> 191, 756 -> 757). */
function failPerfect(fight, cause = null) {
  if (!fight.perfectKill)
    return;
  fight.perfectKill = false;
  if (fight.session.quest || fight.awakened)
    return;
  const reason = data.messages.perfectFailed[cause ?? 'other'];
  const tell = () => api.emitCustomEvent('combat-achievements:failed', { player: fight.player, task: 'Perfect Whisperer', reason });
  if (cause)
    tell();
  else
    module.exports.later(1, tell);
}
function trackDamage(fight, hit, sanity, avoidable, cause = null) {
  hit.setSource(fight.boss);
  fight.pendingDamage ??= new Set();
  fight.pendingDamage.add(hit);
  hit.onApplied(taken => {
    fight.pendingDamage.delete(hit);
    if (!fight.alive() || taken <= 0)
      return;
    if (avoidable)
      failPerfect(fight, cause);
    if (sanity) {
      fight.changeSanity(-sanity);
      // The 71 splat sits before the hitpoints one (3285 20966: 71 26 then 16 26).
      fight.player.showHitsplat?.(sanity, SANITY_LOSS_SPLAT);
    }
  });
}
/** Lands the damage queued from an area pass on this tick: the player's hit queue already ran before the area,
 *  so without this it would wait for the next tick (screech blasts, tentacle rays, dark seeds). */
function landNow(fight) {
  fight.player.getCombat()?.getHitQueue?.()?.landDueNow?.(api.core.World.getProcessCycle());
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
/** Registers a private-area centrepiece loc (shape 10) so clipping and scene rebuilds keep it: ObjectManager
 *  re-sends registered locs after the rebuild packet a realm jump sends, whereas a loc sent before it is dropped. */
function registerObject(area, id, x, y, face = 0) {
  const object = new api.core.GameObject(id, new api.core.Location(x, y, 0), 10, face, area);
  api.core.ObjectManager.register(object, true);
  return object;
}
function deregisterObject(object) {
  if (object)
    api.core.ObjectManager.deregister(object, true);
}
/** Live doesn't delete a seed or a cover: it puts an invisible loc in its place (29733, and 32545 while a column lies
 *  fallen), which also stays registered for the scene rebuilds. */
function leaveLoc(session, id, at) {
  const object = registerObject(session.area, id, at.getX(), at.getY());
  (session.leftLocs ??= new Map()).set(`${at.getX()},${at.getY()}`, object);
  return object;
}
function clearLeftLocs(session) {
  // One a later seed replaced is gone already; deregistering it would take the seed with it.
  for (const object of session.leftLocs?.values() ?? [])
    if (api.core.ObjectManager.objectsAt(object.getLocation()).includes(object))
      deregisterObject(object);
  session.leftLocs?.clear();
}
/** Snaps an NPC round to a tile, as live's instant tile facing: an angle held for the one update that carries it. */
function faceAt(npc, tile) {
  const at = api.core.Projectile.centreOf(npc);
  const dx = tile.getX() - at.getX(), dy = tile.getY() - at.getY();
  if (!dx && !dy)
    return;
  // 0 south, 512 west, 1024 north, 1536 east.
  npc.setFaceAngle(Math.round(Math.atan2(-dx, -dy) * 1024 / Math.PI) & 2047);
  module.exports.later(1, () => npc.setFaceAngle(null));
}
function sync(fight) {
  const { player } = fight;
  const sender = player.getPacketSender();
  sender.sendVarbit(data.sanity.varbit, fight.sanity);
  sender.sendVarbit(data.sanity.switchVarbit, fight.special?.switchAllowed ? 1 : 0);
}
/** Varbit 15065 (whisperer_shadow_realm_visited), as live sends it (ordinary-world run 127/156, 692/698,
 *  835/925, 1008/1033; 3281 2680/2708): set on entering the Shadow Realm, cleared at a special's exit and at the
 *  next special's start after a kill, not by a manual switch back or the kill's fade. */
function setVisited(fight, value) {
  const session = fight.session, current = session.visited === true;
  if (current === !!value)
    return;
  session.visited = !!value;
  fight.player.getPacketSender().sendVarbit(data.sanity.visitedVarbit, value ? 1 : 0);
}
/** Varbit 15066 (whisperer_seed_perfect): 1 from the leeches' appearance until the special is spoiled by a dark
 *  seed or a hatch (ordinary-world runs 169/190, 527). */
function setSeedPerfect(fight, value) {
  const session = fight.session;
  if ((session.seedPerfect === true) === !!value)
    return;
  session.seedPerfect = !!value;
  fight.player.getPacketSender().sendVarbit(data.sanity.seedPerfectVarbit, value ? 1 : 0);
}
/** Her idle and walk animation while a special lasts (10251 screech and seeds, 10257 souls); null gives hers back. */
function stance(fight, sequence) {
  if (!sequence && !fight.stance)
    return;
  fight.stance = sequence;
  fight.boss.setBaseAnimations(sequence ? { idle: sequence, walk: sequence } : null);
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
/** Realm-change fade: script 1833 out, the teleport and fade back in a tick later, and script 1834 three ticks
 *  after that (3281 2638-2642, 2669-2673; 3285 21506-21510). The kill's own fade is Fight.fadeOutOfShadow. */
function realmFadeOut(fight) {
  const fade = data.realmFade;
  fight.player.getPacketSender().sendClientScript(fade.script, 0, 255, 0, 0, fade.cycles);
  sound(fight.player, fade.sound);
}
function realmFadeIn(fight) {
  const fade = data.realmFade, player = fight.player;
  player.getPacketSender().sendClientScript(fade.script, 0, 0, 0, 255, fade.cycles);
  module.exports.later(3, () => {
    if (player.isRegistered?.() !== false)
      player.getPacketSender().sendClientScript(fade.disableScript);
  });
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
  }, later, awakenedStats, formsOf, location, random, protectedFrom, damage, landNow, sanityLoss, sanityGain, meleeDamage, cancelDamage, remove, sync, setVisited, setSeedPerfect, stance, failPerfect, fragment, sessions, sessionOf, inBounds, sound, sounds, registerObject, deregisterObject, leaveLoc, clearLeftLocs, faceAt, graphicAt, bossHitSound, realmFadeOut, realmFadeIn, models, messageBox, objectBox, travel, INSIDE_ATTRIBUTE, KILLS_ATTRIBUTE, AWAKENED_KILLS_ATTRIBUTE, BEST_ATTRIBUTE, DEATHS_ATTRIBUTE, MONSTER };
