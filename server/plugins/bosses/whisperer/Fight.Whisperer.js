const Common = require('./Common.Whisperer');
const Specials = require('./Specials.Whisperer');
const Rewards = require('./Rewards.Whisperer');
const { sendBossKillCount } = require('../../interface/BossKillCount.plugin');
const BOSS_NAME = 'Whisperer';
class Fight {
  constructor(session, boss) {
    this.session = session;
    this.player = session.player;
    this.boss = boss;
    this.tick = 0;
    this.sanityClock = 0;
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
    Rewards.begin(this);
  }
  wake() {
    this.waking = true;
    this.entrance(Common.data.objects.escape);
    this.nextAttack = this.tick + 7;
    this.boss.setNpcTransformationId(Common.data.npcs.figure);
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
    this.at(4, () => {
      this.waking = false;
      this.boss.setNpcTransformationId(this.npcs.boss);
      this.boss.performAnimation(Common.core.Animation.DEFAULT_RESET_ANIMATION);
    });
  }
  /** The nine entrance tentacles (2652-2660, 6384): 47584 from the wake, 47585 in the
   * Shadow Realm and 47586 again on the kill (capture 3281, 2611/2734/2761). */
  entrance(id, rotation = null) {
    const offset = this.shadow ? Common.data.site.realmOffset : 0;
    for (const [x, y, stored] of Common.data.objects.entrance)
      this.player.getPacketSender().sendObject(new Common.core.GameObject(id, new Common.core.Location(x - offset, y, 0), 10, rotation ?? stored, this.session.area));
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
  changeSanity(amount) {
    this.sanity = Math.max(0, Math.min(100, this.sanity + amount));
    Common.sync(this);
  }
  sanityTick() {
    if (this.sanity <= 0) {
      if (!this.insanity)
        this.player.sendMessage(Common.data.messages.insanity);
      // Provisional: captures establish the warning, not this damage ramp.
      this.insanity = (this.insanity ?? 0) + 1;
      Common.damage(this, Math.min(99, 5 * this.insanity));
      return;
    }
    if (++this.sanityClock % 4 !== 0)
      return;
    if (this.shadow) {
      this.changeSanity(-(this.awakened?.shadowDrain ?? 3));
      const { Skill } = Common.core;
      const skills = this.player.getSkillManager();
      skills.setCurrentLevel(Skill.PRAYER, Math.max(0, skills.getCurrentLevel(Skill.PRAYER) - 3), true);
    }
    else if (!this.awakened)
      this.changeSanity(1);
  }
  /** Whether the player stands in the fight's cathedral, in the realm it is in now. */
  playerInRealm() {
    const { arena: [minX, maxX, ...rest], realmOffset } = Common.data.site, offset = this.shadow ? realmOffset : 0;
    return Common.inBounds([minX - offset, maxX - offset, ...rest], this.player.getLocation());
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
    // Capture 3281: the boss swaps slot 0 to 49220 in the Shadow Realm, tentacles add two slots.
    if (!this.over)
      Common.models(this.boss, shadow ? [Common.data.models.bossShadowSlot0] : null);
    for (const tentacle of this.tentacles)
      Common.models(tentacle.npc, shadow ? Common.data.models.tentacleShadow : null);
    this.entrance(shadow ? Common.data.objects.entranceShadow : Common.data.objects.escape);
    if (shadow)
      this.player.getPacketSender().sendVarbit(Common.data.sanity.visitedVarbit, 1);
    Specials.render(this);
    Common.sync(this);
  }
  process() {
    if (!this.alive() || this.player.getHitpoints() <= 0)
      return;
    Rewards.process(this);
    this.tick++;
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
    this.processTentacles();
    if (this.waking || this.transitionUntil > this.tick)
      return;
    if (this.special) {
      Specials.process(this);
      return;
    }
    if (!this.enraged && this.startedSpecials < this.thresholds.length && this.tick >= this.nextAttack && this.boss.getHitpoints() <= this.thresholds[this.startedSpecials]) {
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
      if (this.tick >= this.nextAttack)
        this.melee();
      return;
    }
    if (this.boss.getLocation().getDistance(this.player.getLocation()) > 10) {
      const p = this.player.getLocation();
      this.boss.getMovementQueue().reset();
      this.boss.getMovementQueue().addStep(p.getX(), p.getY());
      return;
    }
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
      // Awakened sends its two or three every other attack (Wiki).
      if (this.enraged && (!this.awakened || this.attacks % 2))
        this.spawnTentacles();
    }));
    if (!this.enraged)
      this.at(pattern.length + 2, () => this.spawnTentacles());
    this.nextAttack = this.tick + (this.enraged ? this.quest?.enragedAttackTicks ?? 2 : 10);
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
          this.perfectKill = false;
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
    // Movement/attack recovery must not discard a bind that is already in
    // flight. Its original deadline and a real counter still guard impact.
    this.events = this.events.filter(event => event.launched);
    this.nextAttack = this.tick + 5;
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
  bind() {
    this.pursuitCancelled = false;
    this.boundUntil = this.tick + 14;
    // A melee attack clears pursuit early; keep its visual form until a
    // real phase change or the existing provisional phase deadline.
    this.bindingFormUntil = this.boundUntil;
    const geometry = Common.data.binding;
    this.pursuitAt = this.tick + geometry.pursuitTicks;
    this.boss.getMovementQueue().reset();
    this.boss.setNpcTransformationId(this.npcs.melee);
    this.boss.performAnimation(new Common.core.Animation(Common.data.animations.binding));
    this.boss.performGraphic(new Common.core.Graphic(Common.data.graphics.bindingCast, 0, 120));
    Common.sound(this.player, Common.data.sounds.bindCast);
    const start = Common.core.Projectile.centreOf(this.boss).clone(), target = this.player.getLocation().clone();
    const distance = Math.max(Math.abs(start.getX() - target.getX()), Math.abs(start.getY() - target.getY()));
    // All 22 independently normal casts match these distance choices and
    // their ceil(cycles/30) impacts. Distances below three remain unmeasured.
    const arrival = geometry.nearArrivalCycles[distance] ?? geometry.arrivalCycles;
    this.player.getPacketSender().sendProjectile(start, target, 0, arrival, Common.data.projectiles.bind, geometry.startHeight, geometry.endHeight, this.player, geometry.launchDelay, geometry.angle, geometry.progress);
    this.at(Math.ceil(arrival / 30), () => {
      if (this.boundUntil > this.tick) {
        this.player.sendMessage(Common.data.messages.bind);
        this.player.performGraphic(new Common.core.Graphic(Common.data.graphics.bindingImpact));
        Common.sound(this.player, Common.data.sounds.bindImpact);
        // Ordinary footage rules out twelve ticks. Eight remains
        // provisional: attacks/clicks obscure the precise expiry tick.
        Common.core.CombatFactory.freezeTicks(this.player, 8);
      }
    }, true, true);
  }
  pursueBound() {
    const { TimerKey } = Common.core;
    if (this.boss.getTimers().has(TimerKey.FREEZE)) {
      this.player.getTimers().cancel(TimerKey.FREEZE);
      this.boundUntil = 0;
      this.boss.setNpcTransformationId(this.npcs.boss);
      return;
    }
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
  spawnTentacles() {
    if (!this.alive())
      return;
    const p = this.player.getLocation();
    const x = p.getX(), y = p.getY();
    const plus = this.completed >= (this.awakened ? 4 : 2) && Common.random(0, 1);
    const directions = [[-4, -4], [0, -4], [4, -4], [4, 0], [4, 4], [0, 4], [-4, 4], [-4, 0]];
    const enragedCount = this.awakened ? Common.random(2, 3) : 1, enragedFrom = this.enraged ? Common.random(0, 7) : 0;
    const offsets = this.enraged ? Array.from({ length: enragedCount }, (_, i) => directions[(enragedFrom + i * 3) % 8]) : plus ? [[0, -4], [4, 0], [0, 4], [-4, 0]] : [[-4, -4], [4, -4], [4, 4], [-4, 4]];
    const wave = { hit: false };
    // Awakened: the X is seven tentacles around the player, the + six side by side (Wiki).
    const waveOffsets = !this.awakened || this.enraged ? offsets : plus ? [-3, -2, -1, 0, 1, 2].map(dx => [dx, -4]) : directions.slice(0, 7);
    for (const [dx, dy] of waveOffsets) {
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
      this.tentacles.push({ npc, x: sx, y: sy, targetX: this.awakened && plus && !this.enraged ? sx : x, targetY: y, spawned: this.tick, wave });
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
            Common.damage(this, this.variant?.tentacleDamage ?? 20, this.variant?.tentacleDamage ?? 20);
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
    this.elapsedTicks = Common.core.World.getProcessCycle() - this.startCycle;
    this.over = true;
    this.events = [];
    Common.cancelDamage(this);
    this.clearTentacles();
    Specials.clear(this);
    this.sanity = 100;
    Common.sync(this);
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
    fight.events = fight.events.filter(event => event.launched);
    fight.boundUntil = 0;
    if (fight.boss.getNpcTransformationId() === fight.npcs.melee)
      fight.boss.setNpcTransformationId(fight.npcs.boss);
    fight.boss.getMovementQueue().reset();
    fight.clearTentacles();
    Specials.clear(fight);
    const restored = fight.variant?.enrageHitpoints ?? 140;
    // The enrage's hitpoints are a phase, not her own pool, so she keeps the combat XP bonus of her
    // full hitpoints (docs/combat-xp-bonus.md).
    fight.boss.setCombatXpMultiplier(fight.boss.getCombatXpMultiplier());
    fight.boss.setMaxHitpoints(restored);
    fight.boss.setHitpoints(restored);
    // Capture 3281 (2729): the restoration shows as a 140 heal splat.
    fight.boss.showHitsplat?.(restored, { mine: Common.data.healSplat, others: Common.data.healSplat });
    fight.boss.setCombatOverride(fight.awakened ? { stats: Common.awakenedStats(fight.awakened) } : null);
    for (const skill of [Common.core.Skill.ATTACK, Common.core.Skill.STRENGTH, Common.core.Skill.DEFENCE, Common.core.Skill.MAGIC, Common.core.Skill.RANGED])
      fight.boss.setCurrentLevels(skill, fight.boss.getMaxLevel(skill));
    fight.attacks = 0;
    // Normal capture: HP restore, appearance +4, realm +5, first shot +7.
    fight.transitionUntil = fight.tick + 6;
    fight.nextAttack = fight.transitionUntil;
    if (!fight.shadow) {
      fight.at(4, () => fight.boss.performAnimation(new Common.core.Animation(Common.data.animations.appear)));
      fight.at(5, () => {
        fight.setShadow(true);
        fight.player.sendMessage(Common.data.messages.enrage);
      });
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
 * A kill in the Shadow Realm: the player is back in the cathedral the tick before the kill count and the loot
 * (3281, 5845-5851: death animation, +4 fade out, +5 back as it fades in, +6 the count). Desert Treasure II's kill
 * fades with the count instead (1703, 16245-16252), from onDeath.
 */
function onDeathAnimation({ npc }) {
  const fight = fightOf(npc);
  if (!fight || npc !== fight.boss || !fight.over || fight.session.quest || !fight.shadow)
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
  // Wiki: 30 ticks. Recorded kills (3281, 3299) show the Odd Figure again after 15; the Wiki wins.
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
/** Wiki: no Slayer task bonuses (or credit) in the awakened fight. */
function slayerEligible(request) {
  if (fightOf(request?.npc)?.awakened) request.eligible = false;
}
function attach(api) {
  api.onCustomEvent('npc-drops:chance', dropChance);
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
module.exports = { Fight, beforeDeath, onDeathAnimation, onDeath, modifyHit, dropContext, bindingCounter, attach };
