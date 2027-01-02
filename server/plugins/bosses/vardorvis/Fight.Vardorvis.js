/**
 * A fight with Vardorvis (docs/vardorvis.md), as captured (rsprox 3285, 3344, 1156, 1703):
 * - He rises on his spot facing north-west, with an axe prop (12229) nine tiles west of him, and
 *   the boss HUD comes up a tick later. The prop plays its anim eight ticks after he rises and
 *   goes two ticks after the first hit. He isn't
 *   aggressive; the first hit to land on him (a miss too) raises the barrier (Barrier.Vardorvis),
 *   starts the fight's clock and has him run at the player.
 * - He attacks every 5 ticks from the tick after that first hit: a slash (32-43 as his hitpoints
 *   fall, Wiki; a quarter through Protect from Melee) landing a tick later, healing him half of it.
 * - Axes come 14 ticks into the fight, then every 13 (8 once he's below a third, and always when
 *   awakened) (Axes.Vardorvis).
 * - The dash takes an attack's place 30 ticks into the fight and every 30 after (25 awakened), at
 *   any hitpoints (rsprox 1703 darts at 89%) (Dash.Vardorvis).
 * - Below 570 hitpoints (1,140 awakened) the other specials join in: the strangle takes an
 *   attack's place or an axe set's, and the axes follow 3 ticks after he lets go
 *   (Strangle.Vardorvis); his head's gaze may ride with a slash from 5 ticks after an axe set (2
 *   awakened or after a strangle) until the next set (Head.Vardorvis). Which comes when is fitted
 *   to rsprox 1156's 21 kills and 3285's 16 (docs/vardorvis.md).
 * - His Strength rises and his Defence falls in step with his hitpoints (Wiki).
 * - The kill: his death animation; four ticks on the kill count, the fight's time, the loot and
 *   the rocks open; a tick later the tendrils sink; the HUD goes at twelve; he rises again at
 *   nineteen.
 */
const Common = require("./Common.Vardorvis");
const Scoreboard = require("./Scoreboard.Vardorvis");
const Barrier = require("./Barrier.Vardorvis");
const Axes = require("./Axes.Vardorvis");
const Head = require("./Head.Vardorvis");
const Dash = require("./Dash.Vardorvis");
const Strangle = require("./Strangle.Vardorvis");
const CombatAchievements = require("./CombatAchievements.Vardorvis");
const { sendBossKillCount } = require("../../interface/BossKillCount.plugin");
const OrnamentKit = require("../ForgottenFour.OrnamentKit");

const BOSS_NAME = "Vardorvis";

class Fight {
  constructor(session, boss) {
    this.session = session;
    this.player = session.player;
    this.boss = boss;
    this.awakened = session.awakened;
    // Desert Treasure II's own kill (12224) runs this fight with the quest's levels.
    this.quest = !!session.quest;
    this.stats = Common.data.boss[this.quest ? "quest" : this.awakened ? "awakened" : "normal"];
    // Wiki: the awakened encounter is immune to stat drains.
    boss.setStatDrainImmune?.(this.awakened);
    this.tick = 0;
    this.events = [];
    this.engaged = false;
    this.startCycle = 0;
    this.nextAttack = Infinity;
    this.axesDue = Infinity;
    this.enraged = this.awakened;
    this.lastSpecial = null;
    this.strangles = 0;
    this.strangling = false;
    this.strangleQueued = false;
    this.headReadyAt = Infinity;
    this.afterStrangle = false;
    this.nextDash = Infinity;
    this.dashing = false;
    this.axes = [];
    this.shownHp = -1;
    this.hudShown = false;
    this.over = false;
    this.stopped = false;
    this.perfectKill = true;
    this.prop = null;
    this.axeEnrageTicks = 0;
    this.leftAxeCentre = false;
  }

  /** His hurt sound where he stands, once a tick he takes damage (live: on most such ticks). */
  hurt(hit) {
    if (this.hurtTick === this.tick || !(hit?.getTotalDamage?.() > 0)) return;
    this.hurtTick = this.tick;
    Common.areaSound(this.player, Common.data.boss.hurtSound, this.boss.getLocation(), 0, Common.data.boss.hurtSoundRange);
  }

  /** Only damage actually taken during this fight can spoil its loot bonus. */
  recordDamage(amount) {
    if (amount <= 0 || this.over || this.stopped || this.session.ended || this.session.fight !== this) return;
    if (!this.perfectKill) return;
    this.perfectKill = false;
    // rsprox 1156: "You have failed Perfect Vardorvis: You took damage from Vardorvis." once a kill.
    const { kill } = Common.data;
    Common.api.emitCustomEvent("combat-achievements:failed", { player: this.player, task: kill.perfectTask, reason: kill.perfectFailure });
  }

  /** Runs `action` `ticks` ticks into the fight. */
  at(ticks, action) {
    this.events.push({ tick: this.tick + Math.max(1, ticks), action });
  }

  alive() {
    return !this.stopped && !this.over && this.boss?.isRegistered?.() && this.boss.getHitpoints() > 0;
  }

  /** The share of his hitpoints he has lost, 0 to 1. */
  missing() {
    const max = this.boss.getMaxHitpoints();
    return max > 0 ? 1 - Math.max(0, this.boss.getHitpoints()) / max : 0;
  }

  specialsOpen() {
    const { clock } = Common.data;
    return Common.thresholdHp(this) < (this.awakened ? clock.awakenedSpecialsBelow : clock.specialsBelow);
  }

  /** The first hit on him: the barrier, the clock, and after the player. */
  engage() {
    if (this.engaged || !this.alive()) return;
    const { clock } = Common.data;
    this.engaged = true;
    this.startCycle = Common.core.World.getProcessCycle();
    Barrier.raise(this.session);
    // Live: "Blood Rush" from the first hit, "Strangled" again with the kill (rsprox 3285, 1156).
    Common.music(this.player, "fight");
    this.nextAttack = this.tick + clock.firstAttackTicks;
    this.nextDash = this.tick + this.dashEvery();
    this.axesDue = this.tick + (this.awakened ? clock.firstAttackTicks + clock.enragedAxeTicks : clock.firstAxesTicks);
    this.boss.getCombat().attack(this.player);
    const prop = this.prop;
    if (prop) this.at(Common.data.spawnProp.goneAfterHitTicks, () => this.removeProp(prop));
  }

  /** The dash's cadence: from 30 ticks in and every 30 after (25 awakened; rsprox 1703, 1156). */
  dashEvery() {
    return Common.data.dash.everyTicks[this.awakened ? "awakened" : "normal"];
  }

  removeProp(prop = this.prop) {
    if (prop?.isRegistered?.()) Common.api.removeNpc(prop);
    if (this.prop === prop) this.prop = null;
  }

  /** The strangle let go (escaped or tightened): the axes follow 3 ticks later (rsprox 1156). */
  released() {
    if (this.stopped || this.over) return;
    this.axesDue = this.tick + Common.data.clock.axesAfterReleaseTicks;
  }

  process() {
    if (this.stopped) return;
    this.tick++;
    // His attacks aren't the combat engine's, which would count him out of combat and regenerate him.
    if (this.boss?.isRegistered()) this.boss.getCombat().getLastAttack().reset();
    const due = this.events.filter((event) => event.tick <= this.tick);
    this.events = this.events.filter((event) => event.tick > this.tick);
    for (const event of due) if (!this.stopped) event.action();
    if (this.stopped) return;
    Axes.process(this);
    if (this.engaged && this.alive()) this.fightTick();
    CombatAchievements.tick(this);
    this.updateHud();
  }

  fightTick() {
    this.scaleStats();
    if (!this.enraged && this.boss.getHitpoints() <= this.boss.getMaxHitpoints() * Common.data.clock.enrageShare) this.enraged = true;
    // The engine drops an NPC's target on a tick it is being placed, as after every dash
    // (CombatFactory.validTarget); without this he stood where he landed until hit again.
    if (!this.strangling && !this.dashing) {
      const combat = this.boss.getCombat();
      if (combat.getTarget?.() !== this.player) combat.attack(this.player);
      if (this.boss.getInteractingMobile?.() !== this.player) this.boss.setMobileInteraction(this.player);
    }
    if (this.tick >= this.axesDue) this.axeTime();
    // An attack falling while he holds the player in the strangle is skipped; his clock keeps time.
    if (this.tick >= this.nextAttack && this.strangling) this.nextAttack += Common.data.clock.attackTicks;
    if (this.tick >= this.nextAttack && !this.dashing) this.attackSlot();
  }

  /** The axe set falls due: axes, or (below 570) a strangle at his next attack instead. */
  axeTime() {
    const { clock, strangle } = Common.data;
    if (this.strangleQueued || this.strangling) return;
    if (this.mayStrangle() && Math.random() < strangle.chance) {
      this.strangleQueued = true;
      this.axesDue = Infinity;
      return;
    }
    Axes.throwSet(this);
    this.axesDue = this.tick + (this.enraged ? clock.enragedAxeTicks : clock.axeTicks);
    // Captured (1156): a head may come from 5 ticks after the axes (2 awakened or after a
    // strangle) until the next set; a set it misses has no head.
    const { readyTicks } = Common.data.head;
    const ready = this.afterStrangle ? readyTicks.afterStrangle : readyTicks[this.awakened ? "awakened" : "normal"];
    this.headReadyAt = this.specialsOpen() ? this.tick + ready : Infinity;
    this.afterStrangle = false;
  }

  mayStrangle() {
    return this.specialsOpen() && this.lastSpecial !== "strangle";
  }

  inReach() {
    const { size } = Common.data.boss;
    const at = this.boss.getLocation();
    const p = this.player.getLocation();
    if (p.getZ() !== at.getZ()) return false;
    const dx = p.getX() < at.getX() ? at.getX() - p.getX() : Math.max(0, p.getX() - (at.getX() + size - 1));
    const dy = p.getY() < at.getY() ? at.getY() - p.getY() : Math.max(0, p.getY() - (at.getY() + size - 1));
    return dx + dy === 1;
  }

  /** More than a tile off the player, east-west or north-south. */
  farOff() {
    const { size } = Common.data.boss;
    const at = this.boss.getLocation();
    const p = this.player.getLocation();
    const gap = (tile, from) => Math.max(from - tile, 0, tile - (from + size - 1));
    return Math.max(gap(p.getX(), at.getX()), gap(p.getY(), at.getY())) >= 2;
  }

  /** His attack: a queued strangle, a strangle ahead of an axe set, the dash, or a slash. */
  attackSlot() {
    const { clock, strangle } = Common.data;
    if (this.strangleQueued || (this.mayStrangle() && this.axesDue - this.tick <= 3 && Math.random() < strangle.chance)) {
      this.strangleQueued = false;
      this.lastSpecial = "strangle";
      this.strangles++;
      this.afterStrangle = true;
      this.headReadyAt = Infinity;
      // The axes wait for him to let go (released()).
      this.axesDue = Infinity;
      this.nextAttack = this.tick + clock.attackTicks;
      Strangle.start(this);
      return;
    }
    // The special does not wait for him to reach the player (captured).
    if (this.tick >= this.nextDash) {
      this.lastSpecial = "dash";
      this.nextDash = this.tick + this.dashEvery();
      Dash.start(this);
      return;
    }
    if (!this.inReach()) {
      // Only as the attack falls due; else he runs on and slashes when he gets there.
      if (this.tick === this.nextAttack && this.farOff() && Math.random() < Common.data.dash.catchUpChance
        && Dash.catchUp(this)) this.nextAttack = this.tick + 1;
      return;
    }
    this.melee();
    if (this.specialsOpen() && this.tick >= this.headReadyAt && Math.random() < Common.data.head.chance) {
      this.headReadyAt = Infinity;
      this.lastSpecial = "head";
      Head.gaze(this);
    }
    this.nextAttack = this.tick + clock.attackTicks;
  }

  melee() {
    const { boss } = Common.data;
    const [low, high] = this.stats.maxHit;
    this.boss.performAnimation(new Common.core.Animation(boss.meleeAnim));
    this.boss.setPositionToFace(this.player.getLocation());
    // Protect from Melee is read in the player's turn on this tick (Common.strike), and the same
    // read decides the damage and whether it spoils a perfect kill (chip damage through it doesn't).
    const hit = Common.strike(this.boss, this.player, "melee", low + Math.round((high - low) * this.missing()), 1, {
      prayerShare: boss.prayerShare,
      onApplied: (amount, prayed) => { if (!prayed) this.recordDamage(amount); },
    });
    hit.__vardorvisLifesteal = true;
  }

  /** Strength up, Defence down, in step with his hitpoints (Wiki). */
  scaleStats() {
    const hp = this.boss.getHitpoints();
    if (hp === this.scaledAt) return;
    this.scaledAt = hp;
    const missing = this.missing();
    const lerp = ([from, to]) => Math.round(from + (to - from) * missing);
    const base = [...this.boss.getDefinition().getStats()];
    base[0] = this.stats.attack;
    base[1] = lerp(this.stats.strength);
    base[2] = lerp(this.stats.defence);
    this.boss.setCombatOverride({ stats: base });
  }

  showHud() {
    this.hudShown = true;
    this.shownHp = this.boss.getHitpoints();
    Common.api.emitCustomEvent("boss-hud:show", {
      player: this.player, npcId: Common.data.npcs[this.quest ? "questBoss" : "boss"], current: this.shownHp, maximum: this.boss.getMaxHitpoints(),
    });
  }

  updateHud() {
    if (!this.hudShown || !this.boss) return;
    const hp = Math.max(0, this.boss.getHitpoints());
    if (hp === this.shownHp) return;
    this.shownHp = hp;
    Common.api.emitCustomEvent("boss-hud:update", { player: this.player, current: hp });
  }

  /** His hitpoints reached 0: the specials and the player's bleed stop with him. */
  fell() {
    if (this.over) return;
    this.over = true;
    this.beaten = !this.stopped && !this.session.ended;
    CombatAchievements.fell(this);
    this.updateHud();
    Axes.clear(this);
    Head.clear(this);
    Strangle.clear(this);
    // rsprox 3285 and 1156 (seasonal worlds): no bleed hit lands after he reaches 0 in any of 14 kills, while
    // other sources' bleeds outlive their attacker.
    Common.api.emitCustomEvent("combat:clear-bleed", { target: this.player });
  }

  /** The kill, four ticks into his death: the count, the time, the rocks open, the respawn. */
  won() {
    const { kill, boss } = Common.data;
    const { player, session } = this;
    const ticks = Common.core.World.getProcessCycle() - this.startCycle;
    const awakened = this.awakened;
    // Before the kill's messages, so a task's jingle resumes it. The quest plays its own.
    if (!this.quest && !session.ended) Common.music(player, "site");
    if (this.quest) {
      // rsprox 1703 [3759]: the quest kill counts, with no fight duration; the quest takes it from here.
      const own = Common.count(player, Common.KILLS_ATTRIBUTE) + 1;
      const total = CombatAchievements.killed(player, own, (kills) => sendBossKillCount(player, kill.message.replace("%d", kills)), true);
      player.setAttribute(Common.KILLS_ATTRIBUTE, Math.max(own, total ?? 0));
      if (total == null) player.getPacketSender().sendConfig(kill.killCountVarp, own);
      if (!session.ended) session.setExit(false);
      Common.later(Common.data.barrier.fallTicks, () => Barrier.fall(session));
      Common.later(boss.hudHideTicks - boss.killTicks, () => {
        if (session.fight === this && !session.ended) this.hideHud();
      });
      Common.api.emitCustomEvent("vardorvis:quest-killed", { player, npc: this.boss, session });
      return;
    }
    if (awakened) {
      const kills = Common.count(player, Common.AWAKENED_KILLS_ATTRIBUTE) + 1;
      player.setAttribute(Common.AWAKENED_KILLS_ATTRIBUTE, kills);
      player.getPacketSender().sendConfig(kill.awakenedKillCountVarp, kills);
      sendBossKillCount(player, kill.awakenedMessage.replace("%d", kills));
    } else {
      const own = Common.count(player, Common.KILLS_ATTRIBUTE) + 1;
      const total = CombatAchievements.killed(player, own, (kills) => sendBossKillCount(player, kill.message.replace("%d", kills)));
      player.setAttribute(Common.KILLS_ATTRIBUTE, Math.max(own, total ?? 0));
      if (total == null) player.getPacketSender().sendConfig(kill.killCountVarp, own);
    }
    const bestKey = awakened ? Common.AWAKENED_BEST_TICKS_ATTRIBUTE : Common.BEST_TICKS_ATTRIBUTE;
    const best = Common.count(player, bestKey);
    const precise = Common.preciseTiming(player);
    if (!best || ticks < best) {
      player.setAttribute(bestKey, ticks);
      Common.api.emitCustomEvent("boss:personal-best", { player, boss: `${awakened ? "Awakened " : ""}${BOSS_NAME}`, ticks });
      player.sendMessage(`Fight duration: <col=ff0000>${Common.formatTicks(ticks, precise)}</col> (new personal best)`);
    } else {
      player.sendMessage(`Fight duration: <col=ff0000>${Common.formatTicks(ticks, precise)}</col>. Personal best: ${Common.formatTicks(best, precise)}`);
    }
    Scoreboard.won(ticks, awakened);
    CombatAchievements.judge(this, ticks);
    session.awakened = false;
    if (session.ended) return;
    session.setExit(false);
    Common.later(Common.data.barrier.fallTicks, () => Barrier.fall(session));
    Common.later(boss.hudHideTicks - boss.killTicks, () => {
      if (session.fight === this && !session.ended) this.hideHud();
    });
    Common.later(boss.respawnTicks - boss.killTicks, () => {
      if (session.ended || session.fight !== this) return;
      this.stop();
      spawnBoss(session);
    });
  }

  hideHud() {
    if (!this.hudShown) return;
    this.hudShown = false;
    Common.api.emitCustomEvent("boss-hud:hide", { player: this.player, fade: false, afterTicks: 0 });
  }

  /** The fight ends without a kill (the player left, died, logged out). */
  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.events = [];
    this.removeProp();
    Axes.clear(this);
    Head.clear(this);
    Strangle.clear(this);
    if (this.boss?.isRegistered?.() && this.boss.getHitpoints() > 0) Common.api.removeNpc(this.boss);
  }
}

/** Vardorvis rises on his spot; the fight runs on its own tick task. */
function spawnBoss(session) {
  if (session.ended) return;
  const { npcs, boss } = Common.data;
  const npc = session.spawn(session.quest ? npcs.questBoss : npcs.boss, boss.tile, boss.face);
  if (!npc) return;
  const stats = boss[session.quest ? "quest" : session.awakened ? "awakened" : "normal"];
  if (!session.quest && session.awakened && Number.isInteger(stats.combatLevel)) {
    npc.setTypeCustomisation({ combatLevel: stats.combatLevel });
  }
  npc.setMaxHitpoints(stats.hitpoints);
  npc.setHitpoints(stats.hitpoints);
  npc.setMovementSteps(2);
  // His own axes, tendrils and heads never hold him up.
  npc.setFlag(Common.core.NPC.WALK_THROUGH_ENTITIES_FLAG, true);
  // Wiki, Vardorvis/Strategies: "he is able to chase after players with routefinding"
  // (Combat.SMART_PATHING_FLAG).
  npc.setFlag("combat:smart-pathing");
  const fight = new Fight(session, npc);
  npc.__vardorvisFight = fight;
  session.fight = fight;
  fight.scaleStats();
  // His Strength and Defence move with his hitpoints, so he keeps the combat XP bonus of the levels
  // this first scaling gives him at full hitpoints, his listed ones (docs/combat-xp-bonus.md).
  npc.setCombatXpMultiplier?.(npc.getCombatXpMultiplier());
  fight.at(1, () => fight.showHud());
  // Every capture's spawn: an axe prop (12229) rises with him, plays 10335 eight ticks later and
  // goes two ticks after the first hit.
  const { spawnProp } = Common.data;
  const prop = session.spawn(spawnProp.npc, spawnProp.tile, spawnProp.face);
  if (prop) {
    fight.prop = prop;
    fight.at(spawnProp.animTicks, () => prop.isRegistered?.() && prop.performAnimation(new Common.core.Animation(spawnProp.anim)));
  }
  const { Task, TaskManager } = Common.core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1, null, false);
    }
    execute() {
      if (fight.stopped || session.ended) {
        this.stop();
        return;
      }
      fight.process();
    }
  })());
}

// ------------------------------------------------------------------ hooks

/** His combat: the fight times his attacks; the engine only runs him at the player. */
function combatClass() {
  const { CombatMethod, CombatType } = Common.core;
  return class VardorvisCombat extends CombatMethod {
    start() {}

    hits() {
      return [];
    }

    attackSpeed() {
      return 1;
    }

    attackDistance() {
      return 1;
    }

    type() {
      return CombatType.MELEE;
    }
  };
}

const fightOf = (npc) => npc?.__vardorvisFight ?? null;

/** The ordered reward chain's unique stage: 1/136 normally, 3/136 awakened (Wiki, Vardorvis). */
const UNIQUE_STAGE = "tradeable_uniques";
const AWAKENED_UNIQUE_MULTIPLIER = 3;

/** npc-drops:chance: an awakened kill rolls the tradeable unique table three times as often. */
function dropChance({ npc, rules }) {
  const fight = fightOf(npc);
  if (!fight?.awakened || !Array.isArray(rules)) return;
  rules.push({ pattern: new RegExp(`^${UNIQUE_STAGE}$`), multiplier: AWAKENED_UNIQUE_MULTIPLIER });
}

/** npc-drops:quest-item: the Ancient blood ornament kit from the last of the four awakened bosses (Wiki). */
function questItemDrop(request) {
  const fight = fightOf(request?.npc);
  if (!fight) return;
  OrnamentKit.answer(request, "vardorvis", fight.awakened);
}

/** slayer:target-eligible: Wiki, "Slayer tasks no longer apply to the Awakened version". */
function slayerEligible(request) {
  if (fightOf(request?.npc)?.awakened) request.eligible = false;
}

/** The first hit to land on him starts the fight; his slashes heal him half of what they take. */
function hitResolved({ attacker, target, hit }) {
  const fight = fightOf(target);
  if (fight && attacker === fight.player) fight.engage();
  if (fight) fight.hurt(hit);
  const own = fightOf(attacker);
  if (own && hit?.__vardorvisLifesteal && target === own.player) Common.lifesteal(attacker, hit.getTotalDamage());
}

function beforeDeath(event) {
  fightOf(event.npc)?.fell();
}

/** Beaten is beaten: a player who has left since his last hitpoint still has the kill, with its loot. */
const finished = (fight) => !!fight?.beaten && fight.session.fight === fight;

function onDeath(event) {
  const fight = fightOf(event.npc);
  if (finished(fight)) fight.won();
}

/** npc-drops:location: the site is gone once its player has left, so the loot lies outside the rocks. */
function lootLocation(event) {
  const fight = fightOf(event.npc);
  if (!finished(fight)) return;
  const outside = Common.toWorld(Common.data.site.outside);
  if (!fight.session.ended) {
    event.exit = outside;
    return;
  }
  event.location = outside;
  event.area = null;
}

/** The grade is frozen at lethal damage, before the delayed death/loot event. */
function dropContext({ player, npc, context }) {
  const fight = fightOf(npc);
  if (!context || !finished(fight) || fight.boss !== npc || fight.player !== player || npc.getHitpoints() > 0) return;
  context.perfectKill = fight.perfectKill;
}

function attachFight(api) {
  OrnamentKit.attach(api);
  api.persistAttribute(Common.KILLS_ATTRIBUTE, 0);
  api.persistAttribute(Common.AWAKENED_KILLS_ATTRIBUTE, 0);
  api.persistAttribute(Common.BEST_TICKS_ATTRIBUTE, 0);
  api.persistAttribute(Common.AWAKENED_BEST_TICKS_ATTRIBUTE, 0);
  api.registerNpcCombatMethodProvider(Common.data.npcs.boss, combatClass());
  api.registerNpcCombatMethodProvider(Common.data.npcs.questBoss, combatClass());
  api.onCombatHitResolved(hitResolved);
  api.onNpcBeforeDeath(beforeDeath);
  api.onNpcDeath(onDeath);
  api.onCustomEvent("npc-drops:context", dropContext);
  api.onCustomEvent("npc-drops:location", lootLocation);
  api.onCustomEvent("npc-drops:chance", dropChance);
  api.onCustomEvent("npc-drops:quest-item", questItemDrop);
  api.onCustomEvent("slayer:target-eligible", slayerEligible);
  api.onPlayerLogin(sendAwakenedKillCount);
}

function sendAwakenedKillCount({ player }) {
  const kills = Common.count(player, Common.AWAKENED_KILLS_ATTRIBUTE);
  if (kills > 0) player.getPacketSender().sendConfig(Common.data.kill.awakenedKillCountVarp, kills);
}

module.exports = { attachFight, spawnBoss, Fight, dropChance, questItemDrop, slayerEligible, UNIQUE_STAGE, AWAKENED_UNIQUE_MULTIPLIER };
