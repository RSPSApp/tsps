const Common = require("./Common.Leviathan");
const Model = require("./Model.Leviathan");
const { Hazards } = require("./Hazards.Leviathan");
const Achievements = require('./Achievements.Leviathan');
const CameraShake = require('../../interface/CameraShake.plugin');

class Fight {
  constructor(session) {
    this.session = session; this.player = session.player; this.awakened = session.awakened;
    this.quest = session.quest === true; // Desert Treasure II's boss (Quest.Leviathan)
    session.awakened = false; // one orb, one attempt (Wiki: Awakener's orb)
    this.stats = Common.data[this.quest ? "questFight" : this.awakened ? "awakened" : "normal"];
    this.tick = 0; this.events = []; this.pendingDamage = new Set(); this.tier = 0; this.shots = 0; this.stuns = 0; this.volleyEpoch = 0;
    this.bites = 0; this.volleyRoars = 0;
    this.volleyEndsAt = 0; // the last tick of the roar that ends a volley
    this.stunnedUntil = 0; this.special = null; this.nextSpecial = Common.pick(["lightning", "smoke"]);
    this.enraged = false; this.landing = []; this.perfect = true; this.over = false; this.stopped = false;
    this.rewarded = false; this.nextAttack = this.stats.firstAttackTicks ?? Common.data.inferred.firstAttackTicks;
    this.startCycle = Common.core.World.getProcessCycle();
    this.hazards = new Hazards(this);
    Achievements.begin(this);
  }
  at(ticks, action) { this.events.push({ at: this.tick + Math.max(1, ticks), action }); }
  alive() { return !this.over && !this.stopped && !this.session.ended && this.session.fight === this && this.boss?.isRegistered() && this.boss.getHitpoints() > 0 && this.player.getHitpoints() > 0; }
  volley() { return Model.volley(this.tier, this.awakened, this.quest); }
  start() {
    // The quest's boss has lain there since its lair loaded: it wakes without rising.
    const boss = this.session.restingBoss ?? this.session.spawn(Common.ids.npcs.boss, Common.data.arena.boss);
    if (!boss) { this.stopped = true; return; }
    this.boss = boss; boss.__leviathanFight = this; boss.__skipDefaultRespawn = true;
    boss.setFlag('combat:no-regen');
    boss.setMaxHitpoints(this.stats.hitpoints); boss.setHitpoints(this.stats.hitpoints);
    const stats = [...boss.getDefinition().getStats()];
    [stats[0], stats[1], stats[2], stats[3], stats[4]] = [this.stats.attack, this.stats.strength, this.stats.defence, this.stats.ranged, this.stats.magic];
    boss.setCombatOverride({ stats, maxHit: this.stats.orbMax.melee });
    boss.setStatDrainImmune(this.awakened);
    boss.setScriptedMovement(true); boss.getMovementQueue().setBlockMovement(true);
    boss.setPositionToFace(this.player.getLocation());
    if (this.quest) return;
    Common.animate(boss, "spawn");
    Common.sound(this.player, "spawn");
    Achievements.observe(this);
    Common.api.emitCustomEvent("boss-hud:show", { player: this.player, npcId: Common.ids.npcs.boss, current: this.stats.hitpoints, maximum: this.stats.hitpoints });
  }
  process() {
    if (this.stopped) return;
    this.tick++;
    const due = this.events.filter(e => e.at <= this.tick);
    this.events = this.events.filter(e => e.at > this.tick);
    for (const event of due) if (!this.stopped) event.action();
    if (!this.alive()) return;
    this.hazards.shove();
    Achievements.observe(this);
    if (this.enrageDue()) this.enterEnrage();
    this.hazards.process();
    if (this.enraged && this.tick >= this.nextEnrageDebris) {
      this.hazards.roar();
      this.nextEnrageDebris = this.tick + (this.stats.enrageDebrisTicks ?? 8);
    }
    Common.api.emitCustomEvent("boss-hud:update", { player: this.player, current: this.boss.getHitpoints() });
    if (this.stunnedUntil) {
      if (this.tick < this.stunnedUntil) return;
      this.stunnedUntil = 0;
      this.endStunPose();
      if (!this.awakened) this.boss.performAnimation(Common.core.Animation.DEFAULT_RESET_ANIMATION);
      // The quest's boss attacks on the tick its stun ends (rsprox 1703, at two-tick and one-tick volleys alike).
      this.nextAttack = this.tick + (this.quest ? 0 : this.volley().interval);
    }
    if (this.special || this.tick < this.nextAttack) return;
    this.boss.setPositionToFace(this.player.getLocation());
    // Ordinary GM footage explicitly limits the initial bite to one attempt,
    // lifting that limit after the third normal roar. The counter survives
    // stuns/tier resets; enrage and disabled awakened retain their prior path.
    const canBite = this.awakened || this.enraged || this.bites < Common.data.normalBite.earlyLimit ||
      this.volleyRoars >= Common.data.normalBite.unlockAfterRoars;
    if (canBite && this.hazards.nearPool()) {
      if (!this.awakened) this.bites++;
      Common.animate(this.boss, "bite");
      this.session.biteTails?.();
      const amount = Common.random(0, this.stats.orbMax.melee);
      if (this.awakened) this.settle(() => Common.damage(this, Common.protectedFrom(this.player, "melee") ? 0 : amount));
      else Common.biteDamage(this, amount, this.stats.biteDelay);
      this.nextAttack = this.tick + (this.enraged ? this.stats.enrageInterval : this.stats.biteTicks ?? this.volley().interval);
      return;
    }
    const pattern = this.enraged ? { interval: this.stats.enrageInterval, styles: ["magic", "ranged"], flight: 5 } : this.volley();
    this.orb(Common.pick(pattern.styles), pattern.flight);
    this.nextAttack = this.tick + pattern.interval;
    if (!this.enraged && ++this.shots >= pattern.shots) {
      this.shots = 0;
      const epoch = this.volleyEpoch;
      const current = () => this.alive() && this.volleyEpoch === epoch && !this.enraged && !this.stunnedUntil && !this.special;
      // On the tick the awakened boss enrages, its one set of rocks is the enrage's (rsprox 1751, tick 13093).
      const falls = () => current() && !(this.awakened && this.enrageDue());
      // rsprox 227 (00100, 01751, 01703): a looped one-tick volley ends with 10280 the tick after
      // its last orb and roars the tick after that; slower volleys roar one interval after the last.
      // The rocks, shake and rumble start with that 10280 and the damage comes with the roar (the quest's boss,
      // 1703 ticks 8515 and 8555; the awakened, 00100 and 01751, seven of seven; none seen of the ordinary).
      this.at(pattern.interval, () => { if (current()) this.volleyEndsAt = this.tick + (pattern.looped ? 1 : 0); });
      if (pattern.looped) this.at(pattern.interval, () => {
        if (!falls()) return;
        Common.animate(this.boss, "orbEnd");
        this.quake();
      });
      this.at(pattern.interval + (pattern.looped ? 1 : 0), () => {
        if (!(pattern.looped ? current() : falls())) return;
        this.roar(!pattern.looped); this.tier = Model.nextTier(this.tier, this.quest);
      });
      this.nextAttack += pattern.recoveryTicks;
    }
  }
  orb(style, flight) {
    if (!this.alive()) return;
    const interval = this.enraged ? this.stats.enrageInterval : this.volley().interval;
    // One-tick volleys loop from their second orb on; the quest's start afresh after a bite or a stun (rsprox 1703, 8528, 8549, 8554).
    const startup = interval > 1 || !this.shots || this.quest && this.tick - this.lastOrb > 1;
    this.lastOrb = this.tick;
    Common.animate(this.boss, startup ? "orbStart" : "orbLoop");
    Common.projectile(this, style, flight, startup);
    Common.sound(this.player, `${style}Launch`);
    const epoch = this.volleyEpoch;
    if (interval > 1) this.at(1, () => {
      if (this.alive() && this.volleyEpoch === epoch && !this.stunnedUntil && !this.special) Common.animate(this.boss, "orb");
    });
    this.at(flight, () => {
      if (!this.alive()) return;
      const pierces = this.enraged && this.hazards.pathReady() && !this.hazards.inAura();
      this.settle(() => {
        const blocked = !pierces && Common.protectedFrom(this.player, style);
        if (!blocked) {
          // Slot 2: the player's own shot of this tick keeps the first (rsprox 1703, 8526).
          this.player.performGraphicInSlot(2, Common.core.Graphic.atHeight(Common.ids.gfx[`${style}Impact`], Common.data.orbImpactHeight));
          Common.sound(this.player, `${style}Impact`);
        }
        Common.damage(this, blocked ? 0 : Common.random(0, this.stats.orbMax[style]));
      });
    });
  }
  /**
   * What lands on the player this tick waits for their turn, after their clicks: a prayer switched on as an
   * orb lands blocks it (rsprox 1703, 12 of 12). The fight's own tick runs before those clicks.
   */
  settle(action) { this.landing.push(action); landings.set(this.player, this); }
  land() {
    const due = this.landing;
    this.landing = [];
    for (const action of due) if (this.alive()) action();
    this.player.getCombat().getHitQueue().landDueNow(Common.core.World.getProcessCycle());
  }
  roar(quakes = true) {
    if (!this.alive()) return;
    this.volleyEpoch++;
    Common.animate(this.boss, "roar");
    // rsprox 227: every roar sends 7043 (delay 5), the 1678 rumble (five loops) and a three-axis shake.
    Common.sound(this.player, "roar", Common.data.sounds.roarDelay);
    if (quakes) this.quake();
  }
  /** What a roar shakes loose, after every volley (docs/leviathan-normal-evidence.md, Later roars); its damage follows a tick later. */
  quake() {
    if (!this.enraged) this.volleyRoars++;
    Common.sound(this.player, "roarRumble", 0, Common.data.sounds.roarRumbleLoops);
    const { slots, min, max } = Common.data.roar.cameraShake;
    for (const slot of slots) CameraShake.send(this.player.getPacketSender(), "combat", slot, Common.random(min, max), 0, 0);
    this.at(1, () => { if (this.alive()) Common.damage(this, Common.random(0, Common.data.damage.roar), false); });
    this.hazards.roar();
  }
  canStun() { return this.alive() && !this.enraged && !this.special && !(this.stunnedUntil > this.tick); }
  /**
   * A shadow spell's impact. rsprox 226/01703 (quest variant, normal world), every sample, with
   * 227/00100 (Leagues V awakened, corroboration only): the boss keeps attacking, "Your spell stuns
   * the Leviathan!" comes two ticks after the impact, and the next tick its animation is reset with
   * spotanim 2379; the stun's length counts from that reset.
   */
  queueStun() {
    if (this.stunQueued || !this.canStun()) return false;
    this.stunQueued = true;
    this.at(Common.data.normalStun.messageTicks, () => {
      this.stunQueued = false;
      if (this.stun()) Common.message(this.player, Common.data.normalStun.message);
    });
    return true;
  }
  stun() {
    if (!this.canStun()) return false;
    this.stuns++;
    this.volleyEpoch++;
    if (this.volleyEndsAt > this.tick) this.volleyEndsAt = 0; // its roar is off with the volley
    if (this.quest && this.volley().looped && this.shots) Common.animate(this.boss, "orbEnd"); // rsprox 1703, 8535
    this.stunFace = Model.facing(Common.data.arena.centre, this.hazards.playerTile());
    this.stunHealth = this.boss.getHitpoints();
    const { messageTicks, resetTicks } = Common.data.normalStun, reset = resetTicks - messageTicks;
    // Normal stunTicks 15 is the Wiki's. The quest's boss (226/01703, normal world) attacks again 13
    // ticks after the reset (ticks 8475->8488, 8536->8549); no recording of the post-quest boss's
    // stun exists. docs/leviathan-normal-evidence.md, Shadow stun row.
    this.stunnedUntil = this.tick + reset + this.stats.stunTicks;
    const epoch = this.volleyEpoch;
    this.at(reset, () => {
      if (!this.alive() || this.volleyEpoch !== epoch || !(this.stunnedUntil > this.tick) || this.special) return;
      // rsprox 226/01703 ticks 8475/8536 (227/00100 8243/8269/8295/8321, Leagues V, corroboration
      // only): sequence reset, 2379 at delay 30, and the ready animation set to the stun idle (10294)
      // until the boss attacks again.
      this.boss.performAnimation(Common.core.Animation.DEFAULT_RESET_ANIMATION);
      this.boss.performGraphic(Common.graphic("stunImpact", Common.data.normalStun.graphicDelay));
      this.boss.setBaseAnimations({ idle: Common.ids.seqs.stunIdle });
      this.stunPose = true;
    });
    this.player.getCombat().setAttackDelay(0);
    return true;
  }
  /** The stun idle is cleared when the stun ends, however it ends (rsprox 226/01703 ticks 8488/8549; 227/00100 tick 8251, Leagues V, corroboration only). */
  endStunPose() {
    if (!this.stunPose) return;
    this.stunPose = false;
    if (this.boss?.isRegistered()) this.boss.setBaseAnimations(null);
  }
  beginSpecial() {
    if (!this.alive() || this.enraged) return;
    this.special = this.nextSpecial;
    this.nextSpecial = this.special === "lightning" ? "smoke" : "lightning";
    this.hazards[this.special]();
  }
  endSpecial() {
    this.special = null;
    this.nextAttack = this.tick + (this.enraged ? this.stats.enrageInterval : this.volley().interval);
  }
  enrageDue() { return !this.enraged && this.boss.getHitpoints() <= this.stats.hitpoints * 0.2; }
  enterEnrage() {
    this.enraged = true; this.stunnedUntil = 0; this.shots = 0;
    this.endStunPose();
    this.volleyEpoch++;
    // Smoke already in progress must resolve. Other outstanding impacts remain in flight.
    if (this.special !== "smoke") this.special = null;
    // rsprox 227 (287/287 kills): the spawn corner's telegraph goes out with the enrage roar, and the
    // pathfinder and "focuses on you" message follow three ticks later (227/00100.txt:77699).
    this.hazards.telegraphPathfinder();
    this.at(Common.data.pathfinder.spawnDelayTicks, () => {
      if (!this.alive()) return;
      this.hazards.spawnPathfinder();
      Common.message(this.player, "@mes_hl_pnk@The Leviathan focuses on you intensely...</col>");
    });
    if (this.awakened) {
      // The awakened boss roars in the same order as at a volley's end: the hit's roar sound with the loop's end and
      // the rocks, the roar itself a tick later, the first orb six ticks after the rocks (5 of 5: rsprox 227/01751
      // ticks 12819 and 13093, 234/00788 23399 and 23663, 234/03285 17983).
      Common.sound(this.player, "roar", Common.data.sounds.roarDelay);
      Common.animate(this.boss, "orbEnd");
      this.quake();
      this.at(1, () => this.roar(false));
    } else {
      // The hit that brings it down to a fifth makes it roar as well, unless a volley is just ending: the sound comes
      // twice in the ordinary boss's and the quest's (rsprox 226/01703 tick 8569).
      if (this.tick > this.volleyEndsAt) Common.sound(this.player, "roar", Common.data.sounds.roarDelay);
      this.roar();
    }
    this.nextEnrageDebris = this.tick + 8;
    this.nextAttack = this.tick + (this.awakened ? 6 : 5);
  }
  afterDamage(taken, rear) {
    if (!this.alive() || !taken || !this.stunnedUntil) return;
    if (rear || this.stunHealth - this.boss.getHitpoints() >= this.stats.hitpoints * 0.25) {
      this.stunnedUntil = 0; this.tier = Model.resetTier(this.stuns, this.quest); this.shots = 0;
      this.endStunPose();
      this.beginSpecial();
    }
  }
  fell() {
    if (this.over || this.stopped) return;
    // Snapshot before Slayer's death hook can consume the last assignment.
    Achievements.observe(this);
    this.over = true;
    Achievements.end(this);
    // Rubble stays through the six-tick death animation; Rewards crumbles it after the kill.
    this.events = []; this.cancelDamage(); this.hazards.clearActors(); this.endStunPose();
    Common.areaSound(this.player, this.session.area, Common.data.arena.centre, "death");
    // The quest's empties with the death animation (rsprox 1703, 8600) and stays until after the kill (Quest.Leviathan).
    if (this.quest) Common.api.emitCustomEvent("boss-hud:update", { player: this.player, current: 0 });
    else Common.api.emitCustomEvent("boss-hud:hide", { player: this.player, fade: false, afterTicks: 0 });
  }
  stop() {
    if (this.stopped) return;
    this.stopped = true; this.events = []; this.cancelDamage(); this.hazards.clear(); this.endStunPose();
    Achievements.end(this);
    if (this.boss?.isRegistered() && !this.quest) { // the quest's own lair takes its boss with it
      if (this.boss.getPrivateArea() === this.session.area) this.session.area.remove(this.boss);
      Common.api.removeNpc(this.boss);
    }
    Common.api.emitCustomEvent("boss-hud:hide", { player: this.player, fade: false, afterTicks: 0 });
  }
  cancelDamage() {
    for (const hit of this.pendingDamage) hit.cancel();
    this.pendingDamage.clear();
  }
}
const own = npc => npc?.__leviathanFight ?? null;
function shadowSpell(spell) {
  return Common.shadowSpell(spell);
}
function magicHit({ attacker, target, spell }) {
  const fight = own(target);
  if (fight && attacker === fight.player && shadowSpell(spell)) fight.queueStun();
}
function hitRoll(event) {
  const fight = own(event.target);
  if (!fight?.alive() || event.attacker !== fight.player) return;
  const { CombatType } = Common.core;
  const spell = event.attacker.getCombat().getCastSpell() ?? event.attacker.getCombat().getSelectedSpell();
  if (!fight.enraged && !fight.special && event.combatType === CombatType.MAGIC && shadowSpell(spell)) event.forceAccurate = true;
  const rear = fight.stunnedUntil > fight.tick && Model.behind(Common.data.arena.centre, fight.stunFace, fight.hazards.playerTile());
  if (event.combatType === CombatType.RANGED && (rear || fight.enraged && fight.hazards.inAura())) event.forceAccurate = true;
}
function modifyHit({ npc, hit }) {
  const fight = own(npc);
  if (!fight?.alive() || hit.getAttacker() !== fight.player) return;
  const type = hit.getCombatType(), { CombatType, DamageFormulas } = Common.core;
  const stunned = fight.stunnedUntil > fight.tick;
  const rear = stunned && Model.behind(Common.data.arena.centre, fight.stunFace, fight.hazards.playerTile());
  const aura = fight.enraged && fight.hazards.inAura();
  const maximum = DamageFormulas.sourceMaxHit(fight.player, type);
  hit.changeRolls((rolled) => {
    let damage = rolled;
    if (type === CombatType.RANGED && (rear || aura)) damage = Math.max(damage, Math.floor(maximum * (rear ? 0.65 : 0.2)));
    if (type === CombatType.MAGIC && (rear || aura)) damage *= 2;
    if (stunned && !rear) damage = Math.min(10, damage);
    if (fight.special) damage = Math.floor(damage * 2 / 3);
    return damage;
  });
  for (const part of hit.getHits()) part.onApplied(taken => fight.afterDamage(taken, rear));
  // rsprox 227: the boss's own hit sound, an area sound at its centre, on every hit it takes.
  hit.getHits()[0]?.onApplied(() => {
    if (fight.alive() || fight.over) Common.areaSound(fight.player, fight.session.area, Common.data.arena.centre, "bossHit");
  });
  hit.updateTotalDamage();
}
function beforeDeath({ npc }) { own(npc)?.fell(); }
function canAttack(event) {
  const fight = own(event.target);
  if (!fight) return;
  if (event.attacker !== fight.player || !fight.alive()) { event.allow = false; return; }
  if (event.method?.type?.() === Common.core.CombatType.MELEE) {
    event.allow = false;
    event.message = "Your melee attacks can't reach the lure!";
  }
}
function eligibility(request) { if (own(request.npc)?.awakened) request.eligible = false; }
function combatClass() {
  const { CombatMethod, CombatType } = Common.core;
  return class LeviathanCombat extends CombatMethod {
    type() { return CombatType.MAGIC; }
    hits() { return []; }
    start() {}
  };
}
/** player -> the fight with something landing on them this tick. */
const landings = new WeakMap();
function land({ player }) {
  const fight = landings.get(player);
  if (!fight) return;
  landings.delete(player);
  fight.land();
}
function attach(api) {
  Achievements.attach(api);
  api.onPlayerProcess(land);
  const LeviathanCombat = combatClass();
  for (const id of [Common.ids.npcs.boss, Common.ids.npcs.questBoss]) api.registerNpcCombatMethodProvider(id, LeviathanCombat);
  api.onCombatHitRoll(hitRoll);
  api.onNpcHitModify(modifyHit);
  api.onNpcBeforeDeath(beforeDeath);
  api.onCanAttack(canAttack);
  api.onCustomEvent("magic:hit-effects", magicHit);
  api.onCustomEvent("slayer:target-eligible", eligibility);
}
module.exports = { Fight, attach, own };
