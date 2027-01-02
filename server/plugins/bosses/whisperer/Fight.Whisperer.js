const Common = require('./Common.Whisperer');
const Specials = require('./Specials.Whisperer');
const Rewards = require('./Rewards.Whisperer');
const { sendBossKillCount } = require('../../interface/BossKillCount.plugin');
const OrnamentKit = require('../ForgottenFour.OrnamentKit');
const BOSS_NAME = 'Whisperer';
class Fight {
  constructor(session, boss) {
    this.session = session;
    this.player = session.player;
    this.boss = boss;
    this.tick = 0;
    this.sanity = 100;
    this.shadow = false;
    this.perfectKill = true;
    this.enraged = false;
    this.over = false;
    this.stopped = false;
    this.completed = 0;
    this.startedSpecials = 0;
    this.special = null;
    this.attacks = 0;
    this.nextAttack = 3;
    this.events = [];
    this.tentacles = [];
    this.awakened = session.awakened ? Common.data.awakened : null;
    this.quest = session.quest ? Common.data.questFight : null;
    /** The numbers the awakened or the quest's fight has instead of the post-quest one's. */
    this.variant = this.awakened ?? this.quest;
    this.npcs = Common.formsOf(session);
    this.thresholds = this.variant?.thresholds ?? Common.data.thresholds;
    this.rotation = this.awakened ? this.awakened.rotations[Common.random(0, 1)]
      : Common.random(0, 1) ? ['screech', 'souls', 'seeds'] : ['seeds', 'screech', 'souls'];
    this.startCycle = Common.core.World.getProcessCycle();
    this.boundUntil = 0;
    this.bindingFormUntil = 0;
    this.pursuitCancelled = false;
    this.wakeMovementTask = null;
    this.deathRecorded = false;
    // Where the player stood at the end of this tick's movement and of the last one, which the tentacles aim at.
    this.standing = null;
    this.stoodBefore = null;
    boss.setHealthBar(Common.data.healthBar);
    Rewards.begin(this);
  }
  wake() {
    this.waking = true;
    this.entrance(Common.data.objects.escape);
    this.nextAttack = this.tick + 8;
    this.boss.setNpcTransformationId(Common.data.npcs.figure);
    // She stops watching the player and can't be attacked until she has woken (enabled ops 0, then Attack at +4).
    this.boss.setMobileInteraction(null);
    this.boss.setEnabledOps(0);
    this.boss.performAnimation(new Common.core.Animation(Common.data.animations.spawn));
    const from = this.player.getLocation(), origin = this.boss.getLocation(), size = this.boss.getSize();
    const geometry = Common.data.wakeKnockback;
    const dy = from.getY() === origin.getY() + size ? geometry.tiles : from.getY() === origin.getY() - 1 ? -geometry.tiles : 0;
    // The captured north approach and ordinary south approach corroborate
    // these faces only. Do not infer diagonal or east/west destinations.
    if (dy && from.getX() >= origin.getX() && from.getX() < origin.getX() + size) {
      const { ForceMovement, ForceMovementTask, Location, TaskManager } = Common.core;
      const fight = this;
      const movement = new ForceMovement(from.clone(), new Location(0, dy), 0, geometry.cycles, dy > 0 ? 2 : 0, Common.data.animations.wakeKnockback);
      this.wakeMovementTask = new (class extends ForceMovementTask {
        execute() {
          if (!fight.alive()) {
            this.stop();
            return;
          }
          super.execute();
        }
      })(this.player, geometry.ticks, movement);
      TaskManager.submit(this.wakeMovementTask);
    }
    // The wake comes before this tick's area pass, which counts as the first tick: +4 is the 5th.
    this.at(5, () => {
      this.waking = false;
      this.boss.setNpcTransformationId(this.npcs.boss);
      this.boss.setEnabledOps(1 << (Common.data.attackOp - 1));
      Common.faceAt(this.boss, this.player.getLocation());
      this.boss.performAnimation(Common.core.Animation.DEFAULT_RESET_ANIMATION);
    });
  }
  /** The nine entrance tentacles (2652-2660, 6384): 47584 from the wake, 47585 in the
   * Shadow Realm and 47586 again on the kill (capture 3281, 2611/2734/2761). */
  entrance(id, rotation = null) {
    this.session.setEntrance(id, this.shadow, rotation);
  }
  alive() {
    return !this.over && !this.stopped && !this.session.ended && this.session.fight === this;
  }
  pattern(base = 'ranged') {
    // Awakened enrage: magic first, switching every attack (Wiki).
    if (this.enraged && this.awakened)
      return [this.attacks % 2 ? 'ranged' : 'magic'];
    if (this.enraged)
      return [Math.floor(this.attacks / 2) % 2 ? 'magic' : 'ranged'];
    const other = base === 'magic' ? 'ranged' : 'magic';
    // Awakened: five shots, 3+2, after two specials 1+2+2, after the seventh alternating (Wiki).
    if (this.awakened) {
      if (this.completed >= 7) return [base, other, base, other, base];
      return this.completed >= 2 ? [base, other, other, base, base] : [base, base, base, other, other];
    }
    return this.completed >= 3 ? [base, other, base] : this.completed > 0 ? [base, base, other] : [base, base, base];
  }
  at(delay, action, launched = false, binding = false) {
    this.events.push({ due: this.tick + delay, action, launched, binding });
  }
  /** Sanity changes: 15069 records the map_clock tick of every loss (never a gain or reset), and the first
   *  crossing to zero shows the darkness line on that tick and starts the ramp (ordinary-world run 326-335). */
  changeSanity(amount) {
    const old = this.sanity, next = Math.max(0, Math.min(100, old + amount));
    this.sanity = next;
    if (next < old) {
      const now = Common.core.World.getProcessCycle();
      this.sanityLossTick = now;
      this.player.getPacketSender().sendVarbit(Common.data.sanity.lastLossVarbit, now);
    }
    if (next === 0 && old > 0)
      this.startInsanity();
    Common.sync(this);
  }
  /** Zero sanity: the line on the tick sanity reaches zero, then a hit at +3 and every 2 ticks after, each
   *  ceil(k * max hitpoints / 10) (ordinary-world run 329 10, 331 20, 333 30, 335 40 capped at 26 with 99 HP),
   *  until sanity recovers or the fight ends. Not one of `events`: a melee and the enrage drop those, and the
   *  darkness goes on through both. Reaching zero again starts the one ramp over. */
  startInsanity() {
    this.player.sendMessage(Common.data.messages.insanity);
    this.insanityHits = 0;
    this.insanityAt = this.tick + Common.data.sanity.zeroDelayTicks;
  }
  insanityHit() {
    this.insanityAt = null;
    if (!this.alive() || this.sanity > 0 || this.player.getHitpoints() <= 0)
      return;
    const step = this.insanityHits = (this.insanityHits ?? 0) + 1;
    const max = this.player.getSkillManager().getMaxLevel(Common.core.Skill.HITPOINTS);
    Common.damage(this, Math.min(99, Math.ceil(step * max / 10)));
    Common.landNow(this);
    this.insanityAt = this.tick + Common.data.sanity.zeroIntervalTicks;
  }
  sanityTick() {
    const sanity = Common.data.sanity, now = Common.core.World.getProcessCycle();
    const anchor = this.session.startedAt ?? this.startCycle;
    if (((now - anchor) % sanity.gridTicks + sanity.gridTicks) % sanity.gridTicks !== 0)
      return;
    if (this.shadow) {
      const drain = this.awakened?.shadowDrain ?? 3;
      this.changeSanity(-drain);
      const { Skill } = Common.core;
      const skills = this.player.getSkillManager();
      skills.setCurrentLevel(Skill.PRAYER, Math.max(0, skills.getCurrentLevel(Skill.PRAYER) - drain), true);
    }
    else if (!this.awakened && this.sanity < 100 && (this.sanityLossTick == null || now - this.sanityLossTick >= sanity.regenDelayTicks))
      this.changeSanity(1);
  }
  /** Whether the player stands in the fight's cathedral, in the realm it is in now. */
  playerInRealm() {
    const { arena: [minX, maxX, ...rest], realmOffset } = Common.data.site, offset = this.shadow ? realmOffset : 0;
    return Common.inBounds([minX - offset, maxX - offset, ...rest], this.player.getLocation());
  }
  /** Fade out at a realm jump (3281 2638/2669, 3285 21506). Entering the Shadow Realm also sets the visited
   *  varbit; a manual switch back leaves it set until the special's exit (ordinary-world run 1008/1033, 1096/1103). */
  beginRealmFade(shadow) {
    if (this.shadow === shadow || !this.playerInRealm())
      return false;
    if (shadow)
      Common.setVisited(this, true);
    Common.realmFadeOut(this);
    return true;
  }
  /** The teleport tick of a realm jump: move the world and fade back in (3281 2639, 2670). */
  finishRealmFade(shadow) {
    if (this.shadow === shadow || !this.playerInRealm())
      return false;
    this.setShadow(shadow);
    Common.realmFadeIn(this);
    return true;
  }
  /** A fragment click: fade out now, jump on the next tick (3281 2638 -> 2639). */
  switchRealm(shadow) {
    if (this.realmSwitch || !this.beginRealmFade(shadow))
      return false;
    this.realmSwitch = shadow;
    Common.later(1, () => {
      if (this.realmSwitch !== shadow)
        return;
      this.realmSwitch = null;
      if (!this.alive() || this.player.isRegistered?.() === false)
        return;
      this.finishRealmFade(shadow);
    });
    return true;
  }
  setShadow(shadow) {
    // A player already moved elsewhere stays there; the session ends as they are processed.
    if (this.shadow === shadow || !this.playerInRealm())
      return;
    const offset = Common.data.site.realmOffset * (shadow ? -1 : 1);
    const move = (entity, inView = false) => {
      const p = entity.getLocation();
      const to = new Common.core.Location(p.getX() + offset, p.getY(), p.getZ());
      if (inView) entity.telejump(to);
      else entity.moveTo(to);
    };
    move(this.player);
    // Capture 3285: the boss telejumps between the realms and stays in view (a plain moveTo
    // hides it for a tick); the tentacles are removed and added again, as a moveTo does.
    // Beaten, she stays in the Shadow Realm: out of view once the player is back (3281, 5850).
    if (!this.over)
      move(this.boss, true);
    for (const tentacle of this.tentacles) {
      move(tentacle.npc);
      tentacle.x += offset;
      tentacle.targetX += offset;
    }
    this.shadow = shadow;
    for (const tile of [this.standing, this.stoodBefore])
      tile?.setX(tile.getX() + offset);
    // Capture 3281: the boss swaps slot 0 to 49220 in the Shadow Realm, tentacles add two slots.
    if (!this.over)
      Common.models(this.boss, shadow ? [Common.data.models.bossShadowSlot0] : null);
    for (const tentacle of this.tentacles)
      Common.models(tentacle.npc, shadow ? Common.data.models.tentacleShadow : null);
    this.entrance(shadow ? Common.data.objects.entranceShadow : Common.data.objects.escape);
    Specials.render(this);
    Common.sync(this);
  }
  process() {
    if (!this.alive() || this.player.getHitpoints() <= 0)
      return;
    Rewards.process(this);
    this.tick++;
    this.stoodBefore = this.standing;
    this.standing = this.player.getLocation().clone();
    this.sanityTick();
    const hp = this.boss.getHitpoints();
    if (this.shownHp !== hp) {
      this.shownHp = hp;
      Common.api.emitCustomEvent('boss-hud:update', { player: this.player, current: hp, maximum: this.boss.getMaxHitpoints() });
    }
    const due = this.events.filter(e => e.due <= this.tick);
    this.events = this.events.filter(e => e.due > this.tick);
    for (const event of due)
      if (this.alive())
        event.action();
    if (this.insanityAt != null && this.tick >= this.insanityAt)
      this.insanityHit();
    this.processTentacles();
    if (this.waking || this.transitionUntil > this.tick)
      return;
    if (this.special) {
      Specials.process(this);
      return;
    }
    if (!this.enraged && this.startedSpecials < this.thresholds.length && this.tick >= (this.specialAt ?? this.nextAttack) && this.boss.getHitpoints() <= this.thresholds[this.startedSpecials]) {
      this.clearTentacles();
      Specials.start(this, this.rotation[this.startedSpecials++]);
      return;
    }
    if (this.boundUntil > this.tick) {
      this.pursueBound();
      if (!this.pursuitCancelled)
        return;
    }
    if (this.boss.getNpcTransformationId() === this.npcs.melee && this.tick >= this.bindingFormUntil)
      this.boss.setNpcTransformationId(this.npcs.boss);
    if (this.inMelee()) {
      if (this.tick >= this.nextAttack && this.tick >= (this.meleeReadyAt ?? 0))
        this.melee();
      return;
    }
    if (this.boss.getLocation().getDistance(this.player.getLocation()) > 10) {
      const p = this.player.getLocation();
      this.boss.getMovementQueue().reset();
      this.boss.getMovementQueue().addStep(p.getX(), p.getY());
      return;
    }
    // The step after a chase melee has to survive until she moves.
    if (this.steppedAt !== this.tick)
      this.boss.getMovementQueue().reset();
    if (this.tick >= this.nextAttack)
      this.volley();
  }
  inMelee() {
    const a = this.boss.getLocation(), b = this.player.getLocation(), size = 3;
    const dx = Math.max(a.getX() - b.getX(), b.getX() - (a.getX() + size - 1), 0);
    const dy = Math.max(a.getY() - b.getY(), b.getY() - (a.getY() + size - 1), 0);
    return dx + dy <= 1;
  }
  volley() {
    if (this.boss.getNpcTransformationId() === this.npcs.melee)
      this.boss.setNpcTransformationId(this.npcs.boss);
    const base = Common.random(0, 1) ? 'magic' : 'ranged';
    const pattern = this.pattern(base);
    const hand = this.enraged ? this.attacks % 2 : 0;
    this.attacks++;
    this.specialAt = null;
    pattern.forEach((style, index) => this.at(index + 1, () => {
      if (this.inMelee()) {
        this.melee();
        return;
      }
      const { Projectile, Animation } = Common.core, geometry = Common.data.volley;
      this.boss.performAnimation(new Animation(Common.data.animations[style + ((hand + index) % 2 ? 'Alt' : '')]));
      // This owner-only instance uses the captured fixed-lifetime tile projectile.
      this.player.getPacketSender().sendProjectile(Projectile.centreOf(this.boss), this.player.getLocation(), 0, geometry.arrivalCycles, Common.data.projectiles[style], geometry.startHeight, geometry.endHeight, this.player, geometry.launchDelay, geometry.angle, geometry.progress);
      this.at(geometry.impactTicks, () => this.impact(style), true);
      // Once the last shot is out the tentacles come, even if she reaches 0 in between.
      if (!this.enraged && index === pattern.length - 1)
        this.events.push({ due: this.tick + 2, action: () => this.spawnTentacles(false), fired: true });
      // Awakened sends its two or three every other attack (Wiki).
      if (this.enraged && (!this.awakened || this.attacks % 2))
        this.spawnTentacles();
    }));
    const volleys = Common.data.volleys;
    const lateAfter = this.awakened?.lateVolleysAfter ?? (this.quest ? Infinity : volleys.lateAfter);
    const cycle = this.completed >= lateAfter ? volleys.lateTicks : volleys.ticks;
    this.nextAttack = this.tick + (this.enraged ? this.quest?.enragedAttackTicks ?? 2 : cycle);
  }
  impact(style) {
    if (!this.alive())
      return;
    // Roll at impact: the Whisperer's overheads are checked when projectiles land.
    const { CombatMethod, CombatType, PendingHit, CombatFactory } = Common.core;
    const method = new (class extends CombatMethod {
      type() {
        return style === 'magic' ? CombatType.MAGIC : CombatType.RANGED;
      }
      hits() {
        return [];
      }
    })();
    // Start with zero damage so the explicit style roll applies armour
    // reactions once; the constructor still performs the accuracy roll.
    Common.sound(this.player, Common.data.sounds[style === 'magic' ? 'magicImpact' : 'rangedImpact']);
    const hit = new PendingHit(this.boss, this.player, method, { delay: 0, damage: 0 });
    // That sound replaces the player's block sound and hurt voice (rsprox 229/911000 tick 76, 226/01703 tick 15883).
    hit.silentImpact = true;
    CombatFactory.applyStyleDamage(hit, (this.variant ?? Common.data).maxHit[style]);
    if (Common.protectedFrom(this.player, style)) {
      for (const part of hit.getHits())
        part.setDamage(0);
      hit.updateTotalDamage();
    }
    this.pendingDamage ??= new Set();
    for (const part of hit.getHits()) {
      this.pendingDamage.add(part);
      part.onApplied(taken => {
        this.pendingDamage.delete(part);
        if (taken > 0 && this.alive())
          Common.failPerfect(this);
      });
    }
    // Already at the scheduled projectile impact. Resolve now rather than adding
    // another tick before impact; AreaManager.process runs after HitQueue.process,
    // so drain the newly queued splat on this same tick to stay in sync with the projectile.
    if (style === 'magic')
      this.player.performGraphic(new Common.core.Graphic(Common.data.graphics.magicImpact, Common.core.GraphicHeight.HIGH));
    CombatFactory.executeHit(hit);
    this.player.getCombat()?.getHitQueue?.()?.landDueNow?.(Common.core.World.getProcessCycle());
  }
  melee() {
    const chasing = !this.enraged && this.boss.getNpcTransformationId() === this.npcs.melee;
    // Movement/attack recovery must not discard a bind that is already in flight.
    this.events = this.events.filter(event => event.launched);
    // Melees are five ticks apart, but the first shot after one is at its +5 (ordinary-world run 3972 -> 3977),
    // so the next volley is scheduled a tick earlier. Enraged, the shot is at +3 (3281 2736, ordinary 4587).
    this.meleeReadyAt = this.tick + (this.enraged ? 3 : 5);
    this.nextAttack = this.tick + (this.enraged ? 2 : 4);
    if (chasing)
      this.endChase();
    this.boss.performAnimation(new Common.core.Animation(Common.data.animations.melee));
    Common.sounds(this.player, Common.data.sounds.meleeHit);
    // Provisional lower bound: the Wiki establishes max42, not this28 minimum.
    const protectedMelee = Common.protectedFrom(this.player, 'melee');
    const damage = this.awakened
      ? Common.random(...(protectedMelee ? this.awakened.protectedMelee : this.awakened.melee))
      : Common.random(...(this.quest?.melee ?? [28, 42]));
    // Tentacular describes roughly one-third mitigation. Exact rounding and
    // the ordinary roll distribution remain unmeasured.
    const amount = protectedMelee && !this.awakened ? Math.floor(damage * 2 / 3) : damage;
    Common.meleeDamage(this, amount, !protectedMelee);
    this.at(1, () => Common.meleeDamage(this, amount, !protectedMelee));
  }
  /** A chase melee lets the player go. While the hold still ran she changes back three ticks later, steps after
   *  them once and a due special follows then; after it, at once, with the special a tick on (3285 21413, 21938,
   *  22119, 22561, 22787, 23316, ordinary-world run 3972; 3281 2857). */
  endChase() {
    const holding = !this.landed || this.tick < this.holdUntil;
    this.releaseHold();
    this.boundUntil = 0;
    // What is left of the chase's route would carry her on.
    this.boss.getMovementQueue().reset();
    this.bindingFormUntil = this.tick + (holding ? 3 : 0);
    this.specialAt = this.tick + (holding ? 3 : 1);
    if (holding)
      this.at(1, () => this.stepAfter());
    else
      this.boss.setNpcTransformationId(this.npcs.boss);
  }
  stepAfter() {
    if (this.enraged || this.special || this.inMelee())
      return;
    const from = this.boss.getLocation(), to = this.player.getLocation();
    const toward = (low, target) => target < low ? low - 1 : target > low + 2 ? low + 1 : low;
    this.steppedAt = this.tick;
    this.boss.getMovementQueue().reset();
    this.boss.getMovementQueue().addStep(toward(from.getX(), to.getX()), toward(from.getY(), to.getY()));
  }
  /** Ends the bind's hold on the player, or keeps a bind still in flight from holding. */
  releaseHold() {
    this.released = true;
    if (this.holdUntil > this.tick)
      this.player.getTimers().cancel(Common.core.TimerKey.FREEZE);
    this.holdUntil = 0;
  }
  /**
   * A freeze on her while she chases. Live's bind lands whatever is cast during its flight: a freeze cast in the
   * first three ticks does nothing, a later one takes hold four ticks after its cast. Returns true when the fight
   * handles the freeze itself. Casts come before this tick's area pass, so they read one tick ahead of `tick`.
   */
  freezeBoss(source) {
    if (this.countering || source && source !== this.player || this.enraged || this.special || this.boundUntil <= this.tick)
      return false;
    // A grasp's bind names no caster and is applied as its hit lands, so its travel is over already.
    if (!source) {
      this.at(1, () => this.counter(4), true);
      return true;
    }
    const geometry = Common.data.binding;
    if (this.tick + 1 - this.boundAt < geometry.counterTicks || this.counterPending)
      return true;
    this.counterPending = true;
    const spell = source.getCombat().getCastSpell(), { CombatSpells } = Common.core;
    const ticks = Object.entries({ BIND: 8, SNARE: 16, ENTANGLE: 24, ICE_RUSH: 8, ICE_BURST: 16, ICE_BLITZ: 24 })
      .find(([name]) => spell && CombatSpells[name] === spell)?.[1] ?? 32;
    this.at(geometry.counterTicks + 1, () => this.counter(ticks), true);
    return true;
  }
  counter(ticks) {
    this.counterPending = false;
    if (this.enraged)
      return;
    // The freeze itself holds even if her chase ended while the spell was on its way.
    this.countering = true;
    Common.core.CombatFactory.freezeTicks(this.boss, ticks, null, this.player, 'ice');
    this.countering = false;
    if (this.boundUntil <= this.tick || this.special)
      return;
    this.releaseHold();
    this.boundUntil = 0;
    this.boss.getMovementQueue().reset();
    this.boss.setNpcTransformationId(this.npcs.boss);
    // Live shoots again two ticks after the revert (ordinary-world run 257 -> 267, 956/965 -> 967).
    this.nextAttack = this.tick + 1;
  }
  bind() {
    this.pursuitCancelled = false;
    this.counterPending = this.released = this.landed = false;
    this.holdUntil = 0;
    this.specialAt = null;
    this.boundAt = this.tick;
    // A freeze left from before does not stop the chase (all 49 recorded binds landed and were chased).
    const { TimerKey } = Common.core;
    this.boss.getTimers().cancel(TimerKey.FREEZE);
    this.boss.getTimers().cancel(TimerKey.FREEZE_IMMUNITY);
    this.boundUntil = this.tick + 14;
    // A melee attack clears pursuit early; keep its visual form until a
    // real phase change or the existing provisional phase deadline.
    this.bindingFormUntil = this.boundUntil;
    const geometry = Common.data.binding;
    this.pursuitAt = this.tick + (this.awakened ? geometry.awakenedPursuitTicks : geometry.pursuitTicks);
    this.boss.getMovementQueue().reset();
    this.boss.setNpcTransformationId(this.npcs.melee);
    this.boss.performAnimation(new Common.core.Animation(Common.data.animations.binding));
    this.boss.performGraphic(new Common.core.Graphic(Common.data.graphics.bindingCast, 0, 120));
    Common.sound(this.player, Common.data.sounds.bindCast);
    const start = Common.core.Projectile.centreOf(this.boss).clone(), target = this.player.getLocation().clone();
    const distance = Math.max(Math.abs(start.getX() - target.getX()), Math.abs(start.getY() - target.getY()));
    // Every recorded cast matches these distance choices and their ceil(cycles/30) impacts (normal casts:
    // 2 -> 220, 3 -> 200, 4 -> 180, 5+ -> 170; awakened: 140 at every recorded distance, 5/5).
    const arrival = this.awakened ? geometry.awakenedArrivalCycles
      : geometry.nearArrivalCycles[distance] ?? geometry.arrivalCycles;
    this.player.getPacketSender().sendProjectile(start, target, 0, arrival, Common.data.projectiles.bind, geometry.startHeight, geometry.endHeight, this.player, geometry.launchDelay, geometry.angle, geometry.progress);
    this.at(Math.ceil(arrival / 30), () => {
      this.landed = true;
      this.player.sendMessage(Common.data.messages.bind);
      this.player.performGraphic(Common.core.Graphic.atHeight(Common.data.graphics.bindingImpact, Common.data.graphics.bindingImpactHeight));
      Common.sound(this.player, Common.data.sounds.bindImpact);
      if (this.released)
        return;
      // The player walks again on the seventh tick (3281 2897, 3285 22603).
      this.holdUntil = this.tick + geometry.holdTicks;
      Common.core.CombatFactory.freezeTicks(this.player, geometry.holdTicks, null);
    }, true, true);
  }
  pursueBound() {
    if (this.pursuitCancelled)
      return;
    if (this.completed >= 3 && this.boss.getHitpoints() < 100) {
      this.boss.getMovementQueue().reset();
      this.pursuitCancelled = true;
      this.boss.setNpcTransformationId(this.npcs.boss);
      // Independently normal captures restore form at cancellation and
      // launch the first auto two ticks later (volley schedules at +1).
      this.nextAttack = this.tick + 1;
      return;
    }
    // NPCs move before the owner's player-area pass. Prepare a distant
    // route one pass before the recorded first step, without advancing melee.
    if (this.tick + 1 < this.pursuitAt)
      return;
    if (this.inMelee()) {
      if (this.tick < this.pursuitAt)
        return;
      this.boundUntil = 0;
      this.melee();
      return;
    }
    const p = this.player.getLocation();
    this.boss.getMovementQueue().addStep(p.getX(), p.getY());
  }
  spawnTentacles(single = this.enraged) {
    if (!this.alive())
      return;
    // The tile of the tick before (ordinary-world runs: every wave fits it, the current tile only a third of the
    // enraged ones).
    const p = this.stoodBefore ?? this.player.getLocation();
    const x = p.getX(), y = p.getY();
    const plus = this.completed >= (this.awakened ? 4 : 2) && Common.random(0, 1);
    const directions = [[-4, -4], [0, -4], [4, -4], [4, 0], [4, 4], [0, 4], [-4, 4], [-4, 0]];
    const enragedCount = this.awakened ? Common.random(2, 3) : 1, enragedFrom = single ? Common.random(0, 7) : 0;
    const wave = { hit: false };
    let offsets;
    if (single) {
      // Every enraged shot brings its tentacles (137/137): a blocked direction passes to the next one.
      offsets = [];
      for (let i = 0; i < enragedCount; i++)
        for (let turn = 0; turn < 8; turn++) {
          const offset = directions[(enragedFrom + i * 3 + turn) % 8];
          if (!offsets.includes(offset) && this.validTentacleTile(x + offset[0], y + offset[1])) {
            offsets.push(offset);
            break;
          }
        }
    }
    else if (this.awakened && plus)
      // Two rows of three, north and south (3299 15959).
      offsets = [-4, 4].flatMap(dy => [-1, 0, 1].map(dx => [dx, dy]));
    else if (this.awakened) {
      // Seven of the eight, whichever is left out (3299 15556, 15566, 15669; 3285 23252).
      offsets = directions.filter(([dx, dy]) => this.validTentacleTile(x + dx, y + dy));
      if (offsets.length === directions.length)
        offsets.splice(Common.random(0, 7), 1);
    }
    else
      offsets = plus ? [[0, -4], [4, 0], [0, 4], [-4, 0]] : [[-4, -4], [4, -4], [4, 4], [-4, 4]];
    for (const [dx, dy] of offsets) {
      const sx = x + dx, sy = y + dy;
      if (!this.validTentacleTile(sx, sy))
        continue;
      const npc = this.session.spawn(Common.data.npcs.tentacle, sx - 1, sy - 1);
      if (!npc)
        continue;
      npc.performAnimation(new Common.core.Animation(Common.data.animations.tentacleSpawn));
      npc.performGraphic(new Common.core.Graphic(2452));
      if (this.shadow)
        Common.models(npc, Common.data.models.tentacleShadow);
      const targetX = this.awakened && plus && !single ? sx : x;
      // Live turns each to the tile it strikes toward, as it appears (782/782).
      npc.faceTile(new Common.core.Location(targetX, y, 0));
      this.tentacles.push({ npc, x: sx, y: sy, targetX, targetY: y, spawned: this.tick, wave });
    }
    // One spawn sound per wave (41 waves, 108 tentacles in capture 3281).
    if (this.tentacles.some(t => t.wave === wave))
      Common.sound(this.player, Common.data.sounds.tentacleSpawn);
  }
  validTentacleTile(x, y) {
    const shift = this.shadow ? Common.data.site.realmOffset : 0, b = this.boss.getLocation();
    const [minX, maxX, minY, maxY] = Common.data.site.tentacleBounds;
    return x >= minX - shift && x <= maxX - shift && y >= minY && y <= maxY &&
      !(x >= b.getX() && x < b.getX() + 3 && y >= b.getY() && y < b.getY() + 3) &&
      !Common.core.RegionManager.blocked(new Common.core.Location(x, y, 0), this.session.area);
  }
  processTentacles() {
    for (const t of [...this.tentacles]) {
      const age = this.tick - t.spawned;
      if (age === 1 && !t.attacked) {
        t.attacked = true;
        t.npc.performAnimation(new Common.core.Animation(Common.data.animations.tentacleAttack));
        t.npc.performGraphic(new Common.core.Graphic(2454));
        if (!t.wave.attackSound) {
          t.wave.attackSound = true;
          Common.sounds(this.player, Common.data.sounds.tentacleAttack);
        }
      }
      const dx = Math.sign(t.targetX - t.x), dy = Math.sign(t.targetY - t.y);
      if (age === 2 && !t.rendered) {
        t.rendered = true;
        const [area, areaDelay, radius] = Common.data.sounds.tentaclePath;
        this.player.getPacketSender().sendAreaSound(area, t.x, t.y, 0, 1, areaDelay, radius);
        for (let step = 1; step <= 4; step++)
          this.player.getPacketSender().sendGraphic(Common.core.Graphic.delayed(2446 + step, step * 5), new Common.core.Location(t.x + dx * step, t.y + dy * step, 0));
      }
      if (age === 3 && !t.wave.hit) {
        const p = this.player.getLocation();
        for (let step = 1; step <= 4; step++) {
          if (p.getX() === t.x + dx * step && p.getY() === t.y + dy * step) {
            t.wave.hit = true;
            // Capture 1703 15857: the tentacle's hit and its 71 sanity splat land at spawn +3, with the wave.
            Common.damage(this, this.variant?.tentacleDamage ?? 20, this.variant?.tentacleDamage ?? 20, true, 'tentacles');
            Common.landNow(this);
            Common.sound(this.player, Common.data.sounds.tentacleHit);
            break;
          }
        }
      }
      if (age >= 4) {
        Common.remove(t.npc);
        this.tentacles.splice(this.tentacles.indexOf(t), 1);
      }
    }
  }
  clearTentacles() {
    for (const t of this.tentacles)
      Common.remove(t.npc);
    this.tentacles = [];
  }
  finish() {
    Rewards.observe(this);
    // Fallback for callers without a death animation; the real kill freezes both at the animation tick
    // (onDeathAnimation), as live does (ordinary-world run 830/1182; 3281 2755; 1703 16245).
    this.elapsedTicks = Common.core.World.getProcessCycle() - this.startCycle;
    this.over = true;
    this.events = [];
    Common.cancelDamage(this);
    this.clearTentacles();
    Specials.clear(this);
  }
  fadeOutOfShadow() {
    if (this.session.ended || !this.player.isRegistered())
      return;
    const fade = Common.data.killFade, sender = this.player.getPacketSender();
    sender.sendClientScript(fade.script, 0, 255, 0, 0, fade.cycles);
    Common.sound(this.player, fade.sound);
    Common.later(1, () => {
      if (!this.player.isRegistered())
        return;
      if (this.shadow && !this.session.ended)
        this.setShadow(false);
      sender.sendClientScript(fade.script, 0, 0, 0, 255, fade.cycles);
    });
  }
  stop() {
    this.stopped = true;
    this.wakeMovementTask?.stop();
    this.wakeMovementTask = null;
    this.events = [];
    Common.cancelDamage(this);
    this.clearTentacles();
    Specials.clear(this);
  }
}
function fightOf(npc) {
  return npc?.__whispererFight;
}
/** The cathedral's freeze rule: false when the fight times a freeze on her itself. */
function canFreeze(character, source) {
  const fight = fightOf(character);
  return !(fight?.boss === character && fight.freezeBoss(source));
}
function beforeDeath(event) {
  const fight = fightOf(event.npc);
  if (!fight || !fight.alive())
    return;
  if (event.npc !== fight.boss) {
    Specials.soulDied(fight, event.npc);
    return;
  }
  if (!fight.enraged) {
    event.preventDeath = true;
    fight.enraged = true;
    fight.events = fight.events.filter(event => event.launched || event.fired);
    fight.boundUntil = 0;
    fight.specialAt = null;
    // She is fought where she was beaten down: a move out of the Shadow Realm still on its way is dropped, and a
    // screen already faded out for it, or for a special's exit, fades back in.
    const leaving = fight.realmSwitch === false;
    if (leaving)
      fight.realmSwitch = null;
    if (leaving || fight.exitFade) {
      fight.exitFade = false;
      Common.realmFadeIn(fight);
    }
    if (fight.boss.getNpcTransformationId() === fight.npcs.melee)
      fight.boss.setNpcTransformationId(fight.npcs.boss);
    fight.boss.getMovementQueue().reset();
    // Tentacles already up live out their four ticks (3281 2729, 2947; 3285 21502).
    Specials.clear(fight);
    const restored = fight.variant?.enrageHitpoints ?? 140;
    // Her maximum stays: the HUD reads 140/900 (ordinary-world runs).
    fight.boss.setHitpoints(restored);
    // She can't be attacked from here until the pull (ordinary-world runs: enabled ops 0, then Attack at +4).
    fight.boss.setEnabledOps(0);
    fight.boss.setUntargetable(true);
    Common.stance(fight, null);
    Common.sound(fight.player, Common.data.sounds.enrageHeal);
    // Capture 3281 (2729): the restoration shows as a 140 heal splat.
    fight.boss.showHitsplat?.(restored, { mine: Common.data.healSplat, others: Common.data.healSplat });
    fight.boss.setCombatOverride(fight.awakened ? { stats: Common.awakenedStats(fight.awakened) } : null);
    for (const skill of [Common.core.Skill.ATTACK, Common.core.Skill.STRENGTH, Common.core.Skill.DEFENCE, Common.core.Skill.MAGIC, Common.core.Skill.RANGED])
      fight.boss.setCurrentLevels(skill, fight.boss.getMaxLevel(skill));
    fight.attacks = 0;
    // Normal capture (3281 2729 -> 2733/2734/2736; 3285 21502 -> 21506/21507/21509): HP restore K, appearance
    // and the pull message/fade at K+4, the teleport and fade in at K+5, first shot at K+7. The lethal hit lands
    // in the player's hit-queue pass, before this tick's area pass advances `tick`, so offsets are one higher.
    fight.transitionUntil = fight.tick + 7;
    fight.nextAttack = fight.transitionUntil;
    const pulled = !fight.shadow;
    fight.at(5, () => {
      fight.boss.setUntargetable(false);
      fight.boss.setEnabledOps(1 << (Common.data.attackOp - 1));
    });
    if (pulled) {
      fight.at(5, () => {
        fight.boss.performAnimation(new Common.core.Animation(Common.data.animations.appear));
        fight.player.sendMessage(Common.data.messages.enrage);
        fight.beginRealmFade(true);
      });
      fight.at(6, () => fight.finishRealmFade(true));
    }
  }
  else
    fight.finish();
}
function modifyHit({ npc, hit }) {
  const fight = fightOf(npc);
  if (!fight || !hit)
    return;
  if (npc !== fight.boss) {
    if (npc.__whispererSoul != null && !fight.shadow)
      for (const part of hit.getHits())
        part.setDamage(0);
  }
  else if (fight.special)
    hit.multiplyRolls(fight.shadow ? .4 : .3);
  hit.updateTotalDamage();
}
/** "combat:damage-apply": everything she takes as it lands, so what is no attack (a rebound, a thrall, poison) too. */
function damageLands({ target }) {
  const fight = fightOf(target);
  if (fight?.alive() && target === fight.boss)
    Common.bossHitSound(fight);
}
function dropContext({ player, npc, context }) {
  const fight = fightOf(npc);
  if (context && fight && fight.over && npc === fight.boss && player === fight.player)
    context.perfectKill = fight.perfectKill;
}
function bindingCounter(event) {
  const fight = fightOf(event.target);
  if (!fight || event.target !== fight.boss || !fight.alive() || fight.boundUntil <= fight.tick || event.attacker !== fight.player)
    return;
  const spell = event.attacker.getCombat().getCastSpell();
  const { CombatSpells } = Common.core;
  if (['BIND', 'SNARE', 'ENTANGLE', 'ICE_RUSH', 'ICE_BURST', 'ICE_BLITZ', 'ICE_BARRAGE'].some(name => CombatSpells[name] === spell))
    event.forceAccurate = true;
}
/**
 * The death animation tick freezes the fight duration and resets sanity to 100, as live does (ordinary-world run
 * 830/1182; 3281 2755; 1703 16245). A kill in the Shadow Realm also sends the player back to the cathedral the tick
 * before the kill count and the loot (3281, 5845-5851: death animation, +4 fade out, +5 back as it fades in, +6 the
 * count). Desert Treasure II's kill fades with the count instead (1703, 16245-16252), from onDeath.
 */
function onDeathAnimation({ npc }) {
  const fight = fightOf(npc);
  if (!fight || npc !== fight.boss || !fight.over)
    return;
  fight.elapsedTicks = Common.core.World.getProcessCycle() - fight.startCycle;
  fight.sanity = 100;
  fight.player.getPacketSender().sendVarbit(Common.data.sanity.varbit, 100);
  if (fight.session.quest || !fight.shadow)
    return;
  Common.later(npc.getCurrentDefinition().getDeathTicks() - Common.data.killFade.beforeCount, () => fight.fadeOutOfShadow());
}
/**
 * She falls in the Shadow Realm, but her loot lies on the same tile of the cathedral, where the player goes. A player
 * who has left by the kill count finds it in the open cathedral during the quest, and outside the doorway after it,
 * which leads into a new copy.
 */
function lootLocation(event) {
  const fight = fightOf(event.npc);
  if (fight?.boss !== event.npc)
    return;
  event.location = materialTwin(event.location);
  // The puff the loot lands in, on its tile with the kill count (7/7).
  const { id, height } = Common.data.graphics.lootLanding;
  if (!fight.session.ended)
    fight.player.getPacketSender().sendGraphic(Common.core.Graphic.atHeight(id, height), event.location);
  const outside = fight.session.quest ? event.location : Common.location(Common.data.site.outside);
  if (!fight.session.ended) {
    event.exit = outside;
    return;
  }
  event.location = outside;
  event.area = null;
}
function materialTwin(at) {
  const { arena, realmOffset } = Common.data.site;
  return at.getX() < arena[0] ? new Common.core.Location(at.getX() + realmOffset, at.getY(), at.getZ()) : at;
}
function onDeath({ npc }) {
  const fight = fightOf(npc);
  if (!fight)
    return;
  if (npc !== fight.boss) {
    Specials.soulDied(fight, npc);
    return;
  }
  // Beaten is beaten: a player who has left since her last hitpoint still has the kill, with its loot.
  if (!fight.over || fight.wonAlready)
    return;
  fight.wonAlready = true;
  // Still there only in the quest's kill, whose fade comes with the kill count (1703, 16251).
  if (fight.shadow)
    fight.fadeOutOfShadow();
  const player = fight.player;
  const ticks = fight.elapsedTicks;
  // The boss's track stops with the kill count (ordinary-world runs; 1703 16251).
  if (!fight.session.ended)
    player.getPacketSender().sendSong(Common.data.entrySong, { fadeOutDelay: 0, fadeOutSpeed: 50, fadeInDelay: 0, fadeInSpeed: 0 });
  if (fight.awakened)
    return wonAwakened(fight);
  // Counted by event, not by the NPC's death: an awakened kill is not one of these.
  const known = { player, monster: Common.MONSTER, total: 0 };
  Common.api.emitCustomEvent('combat-achievements:count', known);
  const own = Math.max(Number(player.getAttribute(Common.KILLS_ATTRIBUTE)) || 0, Number(known.total) || 0) + 1;
  let announced = false;
  const announce = kills => { announced = true; sendBossKillCount(player, `Your Whisperer kill count is: <col=ff0000>${kills}</col>.`); };
  const request = { player, monster: Common.MONSTER, count: own, announce, quest: fight.session.quest === true };
  Common.api.emitCustomEvent('combat-achievements:kill', request);
  const count = Number.isInteger(request.total) ? request.total : own;
  if (!announced) announce(count);
  player.setAttribute(Common.KILLS_ATTRIBUTE, count);
  player.getPacketSender().sendConfig(Common.data.killCountVarp, count);
  if (fight.session.quest)
    return wonQuest(fight);
  const best = Number(player.getAttribute(Common.BEST_ATTRIBUTE)) || 0;
  if (!best || ticks < best)
    player.setAttribute(Common.BEST_ATTRIBUTE, ticks);
  if (!best || ticks < best)
    Common.api.emitCustomEvent('boss:personal-best', { player, boss: BOSS_NAME, ticks });
  require('./Records.Whisperer').won(fight);
  const duration = value => `${Math.floor(value * .6 / 60)}:${String(Math.floor(value * .6) % 60).padStart(2, '0')}`;
  player.sendMessage(`Fight duration: <col=ff0000>${duration(ticks)}</col>${!best || ticks < best ? ' (new personal best)' : `. Personal best: ${duration(best)}`}`);
  Rewards.complete(fight);
  leaveArenaOpen(fight);
}
/**
 * Desert Treasure II's kill (rsprox 1703, 16251): the kill count and the drop, then the chapter's entrails at the
 * boss's material death tile. No duration or personal best, and the Odd Figure does not come back: a tick later
 * the player is out of the fight where they stand.
 */
function wonQuest(fight) {
  const { player, boss } = fight;
  const at = materialTwin(boss.getLocation());
  Common.api.emitCustomEvent('whisperer:quest-kill', { player, x: at.getX(), y: at.getY(), z: 0 });
  Common.later(1, () => {
    if (fight.session.ended)
      return;
    keepFloor(player, fight.session.area);
    fight.session.area.leave(player, false);
  });
}
/**
 * The quest's player stays standing in the cathedral, so what lies in her arena (the loot) outlasts the fight's
 * instance. Outside it lie the instance's copies of the quest's own keys and schematics, which end with it. So does the
 * loot of a player whose death began in there (docs/npc-drops.md).
 */
function keepFloor(player, area) {
  const { ItemOnGroundManager } = Common.core;
  const query = { player, area, died: false };
  Common.api.emitCustomEvent('npc-drops:died-with', query);
  for (const item of ItemOnGroundManager.ownedBy(player.getUsername()))
    if (item.getPrivateArea() === area && !(query.died && item.loot) && Common.inBounds(Common.data.site.arena, item.getPosition()))
      ItemOnGroundManager.relocate(item, item.getPosition(), null);
}
/** Its own kill count and Combat Achievement; the normal count and records stay put. */
function wonAwakened(fight) {
  const { player } = fight;
  const count = (Number(player.getAttribute(Common.AWAKENED_KILLS_ATTRIBUTE)) || 0) + 1;
  player.setAttribute(Common.AWAKENED_KILLS_ATTRIBUTE, count);
  player.getPacketSender().sendConfig(Common.data.awakenedKillCountVarp, count);
  sendBossKillCount(player, `Your Whisperer (Awakened) kill count is: <col=ff0000>${count}</col>.`);
  Common.api.emitCustomEvent('combat-achievements:complete', { player, task: 'Whispered' });
  leaveArenaOpen(fight);
}
function leaveArenaOpen(fight) {
  if (fight.session.ended)
    return;
  fight.entrance(Common.data.objects.exit, 0);
  // The sanity HUD goes away for a moment after the kill count (7/7; live reopens it at +2 to +5).
  const { helper, interface: hud, afterKill } = Common.data.sanity;
  const still = () => !fight.session.ended && fight.session.fight === fight;
  // The fades use the same slot: the exit tentacle's, clicked just after the kill, is left to play.
  const free = () => {
    const mounted = fight.player.getPacketSender().getSubInterfaceAt?.(helper)?.groupId;
    return still() && (mounted === undefined || mounted === hud);
  };
  Common.later(afterKill.close, () => free() && fight.player.getPacketSender().closeSubInterface(helper));
  Common.later(afterKill.reopen, () => free() && fight.player.getPacketSender().sendSubInterface(helper, hud, 1));
  // Recorded kills show her again 15 ticks after the kill count (3281, 3299, ordinary-world run 836 -> 851);
  // the Wiki's 30 loses to the recordings.
  Common.later(Common.data.respawnTicks, () => {
    if (!fight.session.ended && fight.session.fight === fight)
      fight.session.respawn();
  });
}
function combatClass() {
  return class extends Common.core.CombatMethod {
    hits() {
      return [];
    }
    attackSpeed() {
      return 1;
    }
    attackDistance() {
      return 10;
    }
    type() {
      return Common.core.CombatType.MAGIC;
    }
  };
}
/** Wiki: the awakened kill rolls the tradeable unique table at 3/64. */
function dropChance({ npc, rules }) {
  if (!fightOf(npc)?.awakened || !Array.isArray(rules)) return;
  rules.push({ pattern: /^tradeable_uniques$/, multiplier: 3 });
}
/** Wiki: the Ancient blood ornament kit from the last of the four awakened bosses. */
function questItemDrop(request) {
  const fight = fightOf(request?.npc);
  if (!fight) return;
  OrnamentKit.answer(request, 'whisperer', !!fight.awakened);
}

/** Wiki: no Slayer task bonuses (or credit) in the awakened fight. */
function slayerEligible(request) {
  if (fightOf(request?.npc)?.awakened) request.eligible = false;
}
function attach(api) {
  OrnamentKit.attach(api);
  api.onCustomEvent('npc-drops:chance', dropChance);
  api.onCustomEvent('npc-drops:quest-item', questItemDrop);
  api.onCustomEvent('slayer:target-eligible', slayerEligible);
  api.registerNpcCombatMethodProvider([Common.data.npcs.boss, Common.data.questFight.npcs.boss], combatClass());
  api.onNpcBeforeDeath(beforeDeath);
  api.onNpcDeathAnimation(onDeathAnimation);
  api.onNpcDeath(onDeath);
  api.onNpcHitModify(modifyHit);
  api.onCustomEvent('combat:damage-apply', damageLands);
  api.onCombatHitRoll(Rewards.attack);
  api.onCombatHitRoll(bindingCounter);
  api.onCustomEvent('npc-drops:context', dropContext);
  api.onCustomEvent('npc-drops:location', lootLocation);
}
module.exports = { Fight, canFreeze, beforeDeath, onDeathAnimation, onDeath, modifyHit, dropContext, bindingCounter, questItemDrop, attach };
