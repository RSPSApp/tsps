"use strict";
const Common = require('./Common.DukeSucellus');
const Model = require('./Model.DukeSucellus');
const Records = require('./Records.DukeSucellus');
const Hazards = require('./Hazards.DukeSucellus');
const Preparation = require('./Preparation.DukeSucellus');
const OrnamentKit = require('../ForgottenFour.OrnamentKit');

/** A spam line (filterable), as these are in the recordings. */
function spam(player, text) {
  player.getPacketSender().sendTypedMessage(Common.core.ChatType.SPAM, text);
}
const { sendBossKillCount } = require('../../interface/BossKillCount.plugin');
class Fight {
  constructor(session, boss) {
    this.session = session;
    this.player = session.player;
    this.boss = boss;
    this.active = false;
    this.wokeAt = Infinity;
    this.over = false;
    this.stopped = false;
    this.perfect = true;
    this.events = [];
    this.pending = new Set();
    this.stats = session.stats;
    this.clock = new Model.AttackClock(this.stats);
    this.bileUntil = 0;
    this.pools = new Map();
    this.nextOrb = 0;
    this.orb = null;
    this.nextAttack = Infinity;
    this.started = 0;
    this.respawnAt = Infinity;
    this.wonAlready = false;
    this.baselineKills = Common.kills(this.player);
    this.completedOnSlayerTask = false;
    this.sleepEyes();
    this.lastAttackCycle = -1;
    this.mirror = true;
    this.coldFeetEligible = false;
  }
  valid() {
    return !this.over && !this.stopped && !this.session.ended && this.session.fight === this && this.player.getHitpoints() > 0;
  }
  at(delay, action) {
    this.events.push({ due: this.session.tick + delay, action });
  }
  wake() {
    if (this.active || !this.valid())
      return;
    this.active = true;
    this.wokeAt = this.session.tick;
    this.started = Common.core.World.getProcessCycle();
    this.events = [];
    Hazards.clear(this);
    Common.animateEyes(this.session, Common.data.animations.eyeWake);
    // 1751/3285: the wake animation plays on the sleeping locs, which become
    // their awake variants (id + 3) on the next tick.
    this.at(1, () => this.placeEyes(Common.data.objects.eyeAwakeOffset));
    Preparation.refresh(this.session);
    this.boss.setNpcTransformationId(Common.data.npcs.awake);
    this.boss.setCombatOverride({ stats: this.stats.stats });
    this.boss.setStatDrainImmune(!!this.stats.awakened);
    this.boss.setMaxHitpoints(this.stats.hitpoints);
    this.boss.setHitpoints(this.stats.hitpoints);
    this.boss.setDisplayedHealth(null);
    this.boss.removeHeadbar(Common.data.meters.poison.id);
    this.boss.performAnimation(new Common.core.Animation(Common.data.animations.wake));
    this.boss.setAttribute(Common.DEMONBANE, .7);
    this.observeSlayerTask();
    this.nextAttack = this.session.tick + Common.data.timing.wake;
    this.session.setExit(true);
    Common.api.emitCustomEvent('boss-hud:show', { player: this.player, npcId: Common.data.npcs.awake, current: this.stats.hitpoints, maximum: this.stats.hitpoints });
  }
  process() {
    if (this.over) {
      if (this.stopped || this.session.ended)
        return;
      if (this.session.tick >= this.respawnAt) {
        this.session.reset(true);
        return;
      }
      // Only the kill's own follow-ups (the extremities closing) are scheduled by now.
      const due = this.events.filter(e => e.due <= this.session.tick);
      this.events = this.events.filter(e => e.due > this.session.tick);
      for (const e of due)
        e.action();
      return;
    }
    if (!this.valid())
      return;
    const due = this.events.filter(e => e.due <= this.session.tick);
    this.events = this.events.filter(e => e.due > this.session.tick);
    for (const e of due) {
      if (!this.valid())
        break;
      e.action();
    }
    if (!this.valid())
      return;
    if (!this.active) {
      this.preparationHazards();
      return;
    }
    this.observeSlayerTask();
    if (this.session.tick > this.wokeAt)
      this.idleEyes();
    Common.api.emitCustomEvent('boss-hud:update', { player: this.player, current: this.boss.getHitpoints() });
    if (this.stats.awakened)
      Hazards.awakened(this);
    if (!this.valid() || this.session.tick < this.nextAttack)
      return;
    const action = this.clock.next(this.boss.getHitpoints());
    const attackTicks = Model.attackTicks(this.boss.getHitpoints(), this.stats);
    if (action === 'gaze')
      this.gaze();
    else if (action === 'gas')
      this.gas();
    else
      this.auto();
    const delay = action === 'gaze' ? Common.data.timing.gaze : action === 'gas' ? (Model.gasCount(this.boss.getHitpoints(), this.stats) - 1) * Common.data.timing.gasSpitInterval + attackTicks - 1 : attackTicks;
    this.nextAttack = this.session.tick + delay;
  }
  auto() {
    this.lastAttackCycle = Common.core.World.getProcessCycle();
    const { timing, graphics, animations, magic } = Common.data;
    const normal = this.stats;
    const target = Common.source(this.session, this.player.getLocation());
    this.boss.setPositionToFace(this.player.getLocation());
    if (Model.melee(target)) {
      this.boss.performAnimation(new Common.core.Animation(animations.melee));
      this.boss.performGraphic(new Common.core.Graphic(graphics.meleeNpc));
      const [rowX, rowY] = Common.data.site.boss;
      // 1751/1827/1703: the slam sound is on the boss row (3039, 6452), one row north of the slam spotanims.
      Common.areaSound(this.session, Common.data.sounds.melee, [rowX + 3, rowY]);
      // Normal-world recording 1703: the whole visual row is sent with the attack.
      // It does not establish a seven-tile damaging slam; the current Wiki describes
      // a 3x3 chip followed by an aimed 1x1 main hit.
      const [bossX, bossY] = Common.data.site.boss;
      graphics.meleeRow.forEach((id, offset) => {
        Common.graphic(this.session, id, [bossX + offset, bossY - 1]);
      });
      const chip = () => {
        if (!Model.near(Common.source(this.session, this.player.getLocation()), target))
          return;
        const maximum = Common.protectedFrom(this.player, "PROTECT_FROM_MELEE")
          ? normal.protectedChip : normal.chip;
        Common.strike(this, "melee", maximum, { accurate: false, avoidable: false });
      };
      if (timing.chip === 0)
        chip();
      else
        this.at(timing.chip, chip);
      this.at(timing.slam, () => {
        if (!Model.near(Common.source(this.session, this.player.getLocation()), target, 0) ||
          Model.hidden(target))
          return;
        const maximum = Common.protectedFrom(this.player, "PROTECT_FROM_MELEE")
          ? normal.protectedSlam : normal.slam;
        Common.strike(this, "melee", maximum);
      });
      return;
    }
    this.boss.performAnimation(new Common.core.Animation(animations.magic));
    const destination = this.player.getLocation().clone();
    this.player.getPacketSender().sendProjectile(this.session.tile(Common.data.site.mouth), destination, 0, magic.endCycle, graphics.magicProjectile, magic.startHeight, magic.endHeight, this.player, magic.startCycle, magic.slope, magic.distanceOffset, null);
    this.player.performGraphicInSlot(magic.impactSlot, Common.core.Graphic.delayed(graphics.magicImpact, magic.endCycle));
    Common.sound(this.player, Common.data.sounds.magic.id, Common.data.sounds.magic.delay);
    this.at(timing.magic, () => {
      const maximum = Common.protectedFrom(this.player, "PROTECT_FROM_MAGIC")
        ? normal.protectedMagic : normal.magic;
      Common.strike(this, "magic", maximum, { evenZero: true });
    });
  }
  gaze() {
    this.lastAttackCycle = Common.core.World.getProcessCycle();
    const overlay = Common.data.gazeOverlay;
    this.player.getPacketSender().sendSubInterface((overlay.targetGroup << 16) | overlay.targetComponent, overlay.group, 1);
    this.gazeVisible = true;
    const gazeId = this.gazeId = (this.gazeId ?? 0) + 1;
    this.boss.performAnimation(new Common.core.Animation(Common.data.animations.gaze));
    const { messages, sounds, timing } = Common.data;
    this.player.sendMessage(messages.gaze);
    Common.sound(this.player, sounds.gazeStart);
    // The overlay closes six ticks after it opens (1751 7962/7968, 9803/9809; 91, 555, 3285 agree).
    this.at(timing.gaze, () => {
      if (this.gazeId === gazeId)
        this.hideGaze();
    });
    // The outcome is four ticks after the gaze starts in every recording (91, 555, 1703, 1751, 3285).
    this.at(timing.gazeWarning, () => {
      Common.sound(this.player, sounds.gazeResolved);
      if (Model.hidden(Common.source(this.session, this.player.getLocation()))) {
        // Spam, as recorded (226/01703.txt:232438).
        spam(this.player, messages.gazeAvoided);
      }
      else {
        // Normal kills in 1751 (ticks 9807/9808, 11055/11056): the failure line and spotanim 369,
        // then the freeze line and the damage a tick later.
        spam(this.player, messages.gazeFailed);
        this.player.performGraphicInSlot(Common.data.preparation.eyeFreezeSlot, new Common.core.Graphic(Common.data.graphics.gazeFail));
        this.at(1, () => {
          this.player.getTimers().registers(Common.core.TimerKey.FREEZE, timing.gazeFreeze);
          this.player.sendMessage(messages.gazeFrozen);
          Common.hurt(this, this.stats.gaze);
        });
      }
    });
  }
  hideGaze() {
    if (!this.gazeVisible)
      return;
    this.gazeVisible = false;
    const overlay = Common.data.gazeOverlay, sender = this.player.getPacketSender();
    if (sender.isSubInterfaceOpen(overlay.group) === true)
      sender.closeSubInterface((overlay.targetGroup << 16) | overlay.targetComponent);
  }
  ignite(tile) {
    Hazards.gas(this, tile, false);
  }
  gas() {
    const amount = Model.gasCount(this.boss.getHitpoints(), this.stats);
    // Awakened, below 65%: bile after the flares, not every time (Wiki strategy).
    if (this.stats.awakened && this.boss.getHitpoints() < this.stats.hitpoints * 0.65 && Common.random(1) === 0)
      this.at(amount * Common.data.timing.gasSpitInterval, () => Hazards.bile(this));
    const spit = () => {
      this.lastAttackCycle = Common.core.World.getProcessCycle();
      this.boss.performAnimation(new Common.core.Animation(Common.data.animations.gas));
      Common.sound(this.player, Common.data.sounds.gasSpit);
      const here = Common.source(this.session, this.player.getLocation());
      const vents = [...Common.data.vents].sort((a, b) => Math.hypot(a[0] - here[0], a[1] - here[1]) - Math.hypot(b[0] - here[0], b[1] - here[1]));
      this.player.getPacketSender().sendProjectile(this.session.tile(Common.data.site.mouth), this.session.tile(vents[0]), 0, 90, Common.data.graphics.gasProjectile, 87.5, 0, null, 20, 5, 32, null);
      this.ignite(vents[0]);
    };
    spit();
    for (let i = 1; i < amount; i++)
      this.at(i * Common.data.timing.gasSpitInterval, spit);
  }
  /** 555/1703/1751/3285: the awake idle loop goes to all six extremities on every tick from the one after waking until the death. */
  idleEyes() {
    Common.animateEyes(this.session, Common.data.animations.eyeAwake);
  }
  sleepEyes() {
    Common.animateEyes(this.session, Common.data.animations.eyeSleep);
  }
  /** Swap every extremity to its sleeping (offset 0), awake (3) or dead (6) loc. */
  placeEyes(offset) {
    Common.placeEyes(this.session, offset);
  }
  /**
   * A preparation freeze, `by` 'eye' or 'ice'. Both stun (1575 in slot 4); an extremity's beam adds the ice barrage
   * impact (369 in slot 2) and its two sounds (7200 red beam detection, 171), the icefall only the stun sound 2727
   * (1703, 1751, 1827, 555, 3285: 5 of 5 eye catches and 8 of 8 icefall hits).
   */
  freeze(ticks, by) {
    const { graphics, preparation, sounds } = Common.data;
    this.player.getTimers().registers(Common.core.TimerKey.FREEZE, ticks);
    this.player.sendMessage(Common.data.messages.frozen);
    this.player.performGraphicInSlot(preparation.freezeSlot, new Common.core.Graphic(graphics.freeze, 0, preparation.freezeHeight));
    if (by === 'eye') {
      this.player.performGraphicInSlot(preparation.eyeFreezeSlot, new Common.core.Graphic(graphics.eyeFreeze));
      for (const id of sounds.eyeFreeze)
        Common.sound(this.player, id);
    }
    else
      Common.sound(this.player, sounds.iceFreeze);
  }
  preparationHazards() {
    Hazards.preparation(this);
  }
  observeSlayerTask() {
    if (this.completedOnSlayerTask)
      return;
    const task = { player: this.player, npc: this.boss, onTask: false };
    Common.api.emitCustomEvent('slayer:on-task', task);
    if (task.onTask)
      this.completedOnSlayerTask = true;
  }
  /** His last hitpoint. A player who died just before him, and is still in the asylum, has the kill too (docs/npc-drops.md, "A kill as its player dies"). */
  fell() {
    if (this.over || this.session.ended || !this.active)
      return;
    Hazards.clearAwakened(this);
    // Slayer's death handler may complete the assignment before won() runs.
    this.observeSlayerTask();
    this.over = true;
    this.events = [];
    Common.cancelPending(this);
    this.hideGaze();
    Hazards.clear(this);
    this.coldFeetEligible = this.perfect && !this.session.ranSinceKill;
    this.session.ranSinceKill = false;
    // He falls asleep again (10182) 23 ticks after his death animation, which plays the tick after this hook (67 of 67
    // respawns in 91, 1751 and 1827).
    this.respawnAt = this.session.tick + Common.data.timing.deathAnimation + Common.data.timing.respawn;
    // 91/555/1751/1827/3285: the extremities close (10190) on the tick of his death animation and the next, and become
    // their dead locs two ticks after it (72 of 72 kills). The killing hit's tick still has the idle loop. His death
    // animation plays on the tick after this hook, when the engine's death task starts.
    const { deathAnimation, eyeDeadSwap } = Common.data.timing;
    const close = () => Common.animateEyes(this.session, Common.data.animations.eyeDeath);
    this.at(deathAnimation, close);
    this.at(deathAnimation + 1, close);
    this.at(deathAnimation + eyeDeadSwap, () => this.placeEyes(Common.data.objects.eyeDeadOffset));
    this.session.setExit(false);
    Common.api.emitCustomEvent('boss-hud:update', { player: this.player, current: 0 });
  }
  won(killer) {
    if (!this.over || this.wonAlready || killer !== this.player || this.session.fight !== this)
      return;
    this.wonAlready = true;
    // The timer runs from waking to the kill count message (3285: ticks 20197 to 20267 show 0:42;
    // since 25 June 2025 it no longer includes preparation).
    this.finishedTicks = Math.max(1, Common.core.World.getProcessCycle() - this.started);
    if (this.stats.awakened)
      return this.wonAwakened();
    const ticks = this.finishedTicks;
    // Counted by event, not by the NPC's death: an awakened kill is not one of these.
    const own = Math.max(this.baselineKills, Common.kills(this.player)) + 1;
    let announced = false;
    const announce = kills => { announced = true; sendBossKillCount(this.player, `Your Duke Sucellus kill count is: <col=ff0000>${kills}</col>.`); };
    const request = { player: this.player, monster: "Duke Sucellus", count: own, announce };
    Common.api.emitCustomEvent('combat-achievements:kill', request);
    const count = Number.isInteger(request.total) ? request.total : own;
    if (!announced) announce(count);
    this.player.setAttribute(Common.KILLS, count);
    this.player.getPacketSender().sendConfig(Common.data.killCountVarp, count);
    this.duration(Common.BEST, ticks);
    Records.kill(ticks);
    this.showLoot();
    if (this.perfect)
      this.session.perfectKills++;
    if (this.coldFeetEligible)
      Common.api.emitCustomEvent('combat-achievements:complete', { player: this.player, task: 'Cold Feet' });
    if (this.mirror)
      Common.api.emitCustomEvent('combat-achievements:complete', { player: this.player, task: 'Mirror Image' });
    if (this.session.perfectKills >= 5)
      Common.api.emitCustomEvent('combat-achievements:complete', { player: this.player, task: 'Perfect Duke Sucellus' });
    if (!this.completedOnSlayerTask)
      for (const [rank, seconds] of [['Trialist', 60], ['Chaser', 50], ['Runner', 40]]) {
        if (ticks * .6 < seconds)
          Common.api.emitCustomEvent('combat-achievements:complete', { player: this.player, task: `Duke Sucellus Speed-${rank}` });
      }
    Common.api.emitCustomEvent('boss-hud:hide', { player: this.player, fade: false, afterTicks: 0 });
  }
  duration(key, ticks) {
    const previous = Common.count(this.player, key);
    if (!previous || ticks < previous)
      this.player.setAttribute(key, ticks);
    this.player.sendMessage(!previous || ticks < previous
      ? `Fight duration: <col=ff0000>${Common.formatTicks(ticks)}</col> (new personal best)`
      : `Fight duration: <col=ff0000>${Common.formatTicks(ticks)}</col>. Personal best: ${Common.formatTicks(previous)}`);
  }
  /** Its own kill count, best time and Combat Achievement; the normal count and records stay put (rsprox 1751, 1000277). */
  wonAwakened() {
    const count = Common.count(this.player, Common.AWAKENED_KILLS) + 1;
    this.player.setAttribute(Common.AWAKENED_KILLS, count);
    sendBossKillCount(this.player, `Your Duke Sucellus (Awakened) kill count is: <col=ff0000>${count}</col>.`);
    this.player.getPacketSender().sendConfig(Common.data.awakenedKillCountVarp, count);
    this.duration(Common.AWAKENED_BEST, this.finishedTicks);
    Common.api.emitCustomEvent('combat-achievements:complete', { player: this.player, task: 'Duke Sucellus Sleeper' });
    this.showLoot();
    Common.api.emitCustomEvent('boss-hud:hide', { player: this.player, fade: false, afterTicks: 0 });
  }
  /** Spotanim 85 on the loot tile and Prison Break with the kill count (91, 1751, 1827, 3285), for a player still there. */
  showLoot() {
    if (this.session.ended)
      return;
    const loot = Common.data.graphics.loot;
    Common.graphic(this.session, loot.id, Common.data.site.loot, 0, loot.height);
    this.player.getPacketSender().sendSong(Common.data.music.kill);
  }
  stop() {
    Hazards.clearAwakened(this);
    for (const npc of [...this.session.passive])
      if (npc.getId() !== Common.data.npcs.vatTimer)
        this.session.removePassive(npc);
    this.stopped = true;
    this.events = [];
    Common.cancelPending(this);
    this.hideGaze();
  }
}
const fightOf = npc => npc?.__dukeSucellusFight;
function beforeDeath({ npc }) {
  fightOf(npc)?.fell();
}
function death(event) {
  const f = fightOf(event.npc);
  f?.won(event.killer);
  if (f?.wonAlready && f.player === event.killer && !f.stopped && !f.session.ended)
    event.remains = { ticks: Math.max(1, f.respawnAt - f.session.tick), respawnTicks: 0 };
}
/** The player's hits on him play his positioned hit sound, once a tick (Common.hitSound). */
function hitSound({ attacker, target, hit }) {
  const f = fightOf(target);
  if (f && f.boss === target && attacker === f.player && !f.stopped && !f.session.ended && f.session.fight === f)
    Common.hitSound(f.session, hit);
}
function playerAttack({ attacker, target }) {
  const f = fightOf(target);
  if (f && f.boss === target && attacker === f.player && f.active && !f.over && !f.stopped && !f.session.ended && f.session.fight === f && f.lastAttackCycle !== Common.core.World.getProcessCycle())
    f.mirror = false;
}
function context({ player, npc, context }) {
  const f = fightOf(npc);
  if (f?.over && f.boss === npc && f.player === player && f.session.fight === f && npc.getHitpoints() <= 0)
    context.perfectKill = f.perfect;
}
/**
 * He turns into his dead form (12192) on the tick of his death animation, not with the kill count (91, 555, 1703, 1751,
 * 1827, 3285: 73 of 73 kills, e.g. 1751 tick 4175). The death task then reads its delay from that form (deathTicks 4).
 */
function deathAnimation({ npc }) {
  const f = fightOf(npc);
  if (f && f.boss === npc && f.over && !f.stopped && !f.session.ended && f.session.fight === f)
    npc.setNpcTransformationId(Common.data.npcs.dead);
}
/**
 * "slayer:task-kill": his Slayer experience is his own (Wiki: 305 post-quest). Slayer would pay the hitpoints of the
 * form he died as, and he is his dead form (12192) by the kill. Awakened kills never reach here (slayerEligible).
 */
function slayerXp(kill) {
  const f = fightOf(kill?.npc);
  if (f && f.boss === kill.npc)
    kill.xp = f.stats.slayerXp;
}
/** His loot tile; the asylum is gone once its player has left, so the loot then lies outside the gate. */
function lootLocation(event) {
  const f = fightOf(event.npc);
  if (!f || f.boss !== event.npc || f.session.fight !== f || event.player !== f.player)
    return;
  const outside = new Common.core.Location(...Common.data.site.outside);
  if (f.session.ended) {
    event.location = outside;
    event.area = null;
  }
  else {
    event.location = f.session.tile(Common.data.site.loot);
    event.exit = outside;
  }
}
function noDefaultCombat() {
  const { CombatMethod, CombatType } = Common.core;
  return class extends CombatMethod {
    hits() {
      return [];
    }
    type() {
      return CombatType.MELEE;
    }
    attackSpeed() {
      return 1;
    }
    attackDistance() {
      return 1;
    }
  };
}
/** Wiki: the Ancient blood ornament kit from the last of the four awakened bosses. */
function questItemDrop(request) {
  const fight = fightOf(request?.npc);
  if (!fight) return;
  OrnamentKit.answer(request, "duke", !!fight.stats.awakened);
}

/** Wiki, Duke Sucellus: the awakened kill rolls the tradeable unique table at 1/30, not 1/90. */
function dropChance({ npc, rules }) {
  if (!fightOf(npc)?.stats.awakened || !Array.isArray(rules)) return;
  rules.push({ pattern: /^tradeable_uniques$/, multiplier: 3 });
}
/** Wiki: Slayer tasks (and so the helmet's boost) no longer apply to the awakened version. */
function slayerEligible(request) {
  if (fightOf(request?.npc)?.stats.awakened) request.eligible = false;
}
function attach(api) {
  OrnamentKit.attach(api);
  api.onCustomEvent('npc-drops:chance', dropChance);
  api.onCustomEvent('npc-drops:quest-item', questItemDrop);
  api.onCustomEvent('slayer:target-eligible', slayerEligible);
  api.registerNpcCombatMethodProvider(Common.data.npcs.awake, noDefaultCombat());
  api.onNpcBeforeDeath(beforeDeath);
  api.onNpcDeath(death);
  api.onNpcDeathAnimation(deathAnimation);
  api.onCombatHitRoll(playerAttack);
  api.onCombatHitResolved(hitSound);
  api.onCustomEvent('npc-drops:context', context);
  api.onCustomEvent('npc-drops:location', lootLocation);
  api.onCustomEvent('slayer:task-kill', slayerXp);
}
module.exports = { Fight, attach, context, beforeDeath, death, questItemDrop };
