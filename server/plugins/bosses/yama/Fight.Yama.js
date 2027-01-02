/**
 * A fight with Yama (docs/yama.md), as captured from the Challenge:
 * - at once Yama snaps his fingers on his throne (12154, spot 3278) and flames close the arena's
 *   mouth; two ticks later he appears in the arena (12156, spot 3279), facing north; three ticks
 *   after that he can be attacked, the throne empties and the boss HUD comes up.
 * - Phases 1 and 2 (Attacks.Yama, Glyphs.Yama, Hazards.Yama, Flares.Yama) end at his next attack
 *   after 66.6% and 33.3% in the Judge of Yama (Judge.Yama); phase 3 is PhaseThree.Yama.
 * - His stance follows the challenger's last style on him (Wiki): after melee he chases and his
 *   magic defence is -30; after magic or ranged he stands his ground with +60. Phase 3 has its own
 *   bonuses and keeps him in the centre, until a Blue Moon spear's special attack frees him.
 * - A contract signed at the throne (Contracts.Yama) changes the numbers the fight runs on:
 *   `fight.rules`, the plain fight's from data with the contract's laid over them.
 * - The kill (captured): 12161 with spot 3284 and the flames give way; five ticks later the
 *   success count, the fight's time and Yama back on his throne; his line at nine; at eleven
 *   the loot in front of the throne.
 */
const Common = require("./Common.Yama");
const Hits = require("./Hits.Yama");
const Attacks = require("./Attacks.Yama");
const Glyphs = require("./Glyphs.Yama");
const Hazards = require("./Hazards.Yama");
const Flares = require("./Flares.Yama");
const Judge = require("./Judge.Yama");
const PhaseThree = require("./PhaseThree.Yama");
const Contracts = require("./Contracts.Yama");
const CombatAchievements = require("./CombatAchievements.Yama");
const Records = require("./Records.Yama");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { sendBossKillCount } = require("../../interface/BossKillCount.plugin");

const SUCCESS_VARP = 4701;
const BEST_TICKS_ATTRIBUTE = Common.BEST_TICKS_ATTRIBUTE;
const BOSS_NAME = "Yama";
const LOC_SHAPE = 10;
/** Read by demonbane weapons and spells (Wiki: Yama 120%). */
const DEMONBANE_VULNERABILITY_ATTRIBUTE = "combat:demonbane-vulnerability";
const LOW_HITPOINTS_SHARE = 0.25;
const STANDING_REACH = 10;

class Fight {
  constructor(session) {
    this.session = session;
    this.player = session.player;
    this.player.__yamaHurt = false;
    /** The contract signed for this fight ({ key, choice }), and the numbers it runs on. */
    this.contract = Contracts.take(session);
    this.rules = Common.rulesFor(this.contract?.key ?? null);
    Hits.bind(this.player, this);
    this.record = CombatAchievements.newRecord();
    this.yama = null;
    this.flames = [];
    this.tick = 0;
    this.events = [];
    this.startTick = Common.core.World.getProcessCycle();
    this.state = "summoning";
    this.phase = 1;
    this.stance = "melee";
    this.nextAttackTick = Infinity;
    this.nextSpecialTick = Infinity;
    /** The tick of the hazard before the next special: one per special, none before a phase's first. */
    this.hazardAt = Infinity;
    this.pendingTransition = false;
    /** Whether a Blue Moon spear's special attack freed him from the centre (phase 3). */
    this.released = false;
    this.immunity = { fire: 0, shadow: 0 };
    this.glyphs = [];
    this.flares = [];
    this.waves = [];
    this.streaks = [];
    this.hazardTurn = 0;
    /** Until this tick Yama stands still: his attack's hold (captured: 3 ticks after a standard attack, 4 after a special). */
    this.stillUntil = 0;
    this.rotation = null;
    this.judge = null;
    this.loot = null;
    this.shownHp = -1;
    this.hudShown = false;
    this.over = false;
    this.stopped = false;
    /** Counts the kill, from Yama's fall until it is counted. */
    this.countKill = null;
  }

  /** Runs `action` `ticks` ticks into the fight. */
  at(ticks, action) {
    this.events.push({ tick: this.tick + Math.max(1, ticks), action });
  }

  start() {
    const { fight } = Common.data;
    const throne = this.session.throne;
    throne?.performAnimation(new Common.core.Animation(fight.throneSummon.anim));
    throne?.performGraphic(Hits.graphic(fight.throneSummon.spot));
    this.placeFlames(fight.flames.id);
    Contracts.showOverlay(this);
    this.at(fight.summonTicks, () => this.summon());
  }

  summon() {
    const { fight, npcs } = Common.data;
    const yama = this.session.spawn(npcs.yama, fight.yamaTile, fight.yamaFace);
    if (!yama) return;
    this.yama = yama;
    // Routefinds (Combat.SMART_PATHING_FLAG): his recorded chase is the route finder's, step for step
    // (docs/smart-pathing.md, the public captures).
    yama.setFlag("combat:smart-pathing");
    yama.__yamaFight = this;
    yama.setAttribute(DEMONBANE_VULNERABILITY_ATTRIBUTE, fight.demonbaneVulnerability);
    Contracts.strengthen(this);
    yama.setUntargetable(true);
    yama.setHealthBar?.(fight.healthBar);
    yama.performAnimation(new Common.core.Animation(fight.yamaSummon.anim));
    yama.performGraphic(Hits.graphic(fight.yamaSummon.spot));
    yama.setPositionToFace(this.player.getLocation());
    // Captured: the throne empties the tick before the HUD comes up and he can be attacked.
    this.at(fight.throneEmptiesTicks, () => !this.stopped && this.player.getPacketSender().sendVarbit(Common.data.varbits.throneState, 1));
    this.at(fight.attackableTicks, () => this.engage());
  }

  engage() {
    if (this.stopped || !this.yama) return;
    this.startPhase(1);
  }

  /** A phase begins: Yama attackable, the HUD, the glyphs (phases 1 and 2), his first attack. */
  startPhase(phase) {
    const { fight } = Common.data;
    const { rules } = this;
    if (this.stopped || !this.yama?.isRegistered()) return;
    this.phase = phase;
    this.phaseStartTick = this.tick;
    this.state = "fighting";
    this.pendingTransition = false;
    this.speed = rules.speed[String(phase)];
    this.yama.setUntargetable(false);
    this.showHud();
    const firstAttack = fight.firstAttackTicks[String(phase)];
    if (phase < 3) {
      const firstSpecial = Attacks.startRotation(this);
      this.majorGlyph = firstSpecial;
      // Captured: the hazards alternate from the first one, a wave after a fire opening special and streaks after a
      // shadow one, whatever the flares do to the specials' elements after.
      this.hazardTurn = Attacks.firstHazardTurn(firstSpecial);
      this.hazardAt = Infinity;
      this.setStance("melee");
      // Captured: the glyphs of phase 1 light 2 ticks after the HUD, those of phase 2 with it.
      const lightAfter = fight.glyphsAfterTicks[String(phase)];
      if (lightAfter > 0) this.at(lightAfter, () => Glyphs.light(this, firstSpecial));
      else Glyphs.light(this, firstSpecial);
      this.nextSpecialTick = this.tick + firstAttack + this.speed;
    } else {
      // He stays in the centre, unless a contract has him pursue.
      if (!rules.pursues) this.yama.getMovementQueue().setBlockMovement(true).reset();
      else this.yama.getMovementQueue().setBlockMovement(false);
      this.yama.setDefenceBonusOverrides(rules.defence.phase3);
      PhaseThree.start(this, this.majorGlyph ?? "shadow");
    }
    this.nextAttackTick = this.tick + firstAttack;
    this.yama.getCombat().attack(this.player);
  }

  /**
   * The Blue Moon spear's special attack takes the hold of phase 3 off him, and he chases the challenger (Wiki:
   * Yama/Strategies). For the rest of the phase, as he does under a contract that has him pursue (ours: no recording).
   */
  release() {
    if (this.stopped || this.over || this.phase !== 3) return;
    this.released = true;
    this.yama.getMovementQueue().setBlockMovement(false);
  }

  /** After the Judge: the next phase, from in front of the throne. */
  nextPhase() {
    if (this.stopped) return;
    this.at(Common.data.fight.phaseStartTicks.ticks, () => this.startPhase(this.phase + 1));
  }

  /** The challenger's last style on him sets his stance (phases 1 and 2). */
  setStance(stance) {
    if (!this.yama || this.phase === 3) return;
    this.stance = stance;
    this.yama.setDefenceBonusOverrides(this.rules.defence[stance]);
    const movement = this.yama.getMovementQueue();
    const stands = (stance !== "melee" && !this.rules.pursues) || this.tick < this.stillUntil;
    movement.setBlockMovement(stands);
    if (stands) movement.reset();
  }

  /** Every tick: due events, the attack timer, the glyphs, hazards, the Judge, the HUD. */
  process() {
    if (this.stopped) return;
    this.tick++;
    CombatAchievements.settle(this);
    // His attacks aren't the combat engine's: refresh the combat stopwatch so he counts as
    // fighting.
    if (this.yama?.isRegistered()) this.yama.getCombat().getLastAttack().reset();
    // A glyph absorbs before anything of this tick lands, so a special that lands on the tick the
    // player is absorbing is blocked (captured).
    if (this.phase < 3 && this.state === "fighting") Glyphs.process(this);
    const due = this.events.filter((event) => event.tick <= this.tick);
    this.events = this.events.filter((event) => event.tick > this.tick);
    for (const event of due) if (!this.stopped) event.action();
    if (this.stopped) return;
    if (this.state === "fighting") this.fightTick();
    Hazards.process(this);
    Judge.process(this);
    Contracts.process(this);
    this.updateHud();
  }

  fightTick() {
    const yama = this.yama;
    if (!yama?.isRegistered() || yama.getHitpoints() <= 0) return;
    // He keeps facing the challenger (as captured), whichever way the combat engine left him.
    if (yama.getInteractingMobile?.() !== this.player) yama.setMobileInteraction(this.player);
    const { thresholds } = this.rules;
    if (this.stillUntil && this.tick >= this.stillUntil) {
      this.stillUntil = 0;
      this.setStance(this.stance);
    }
    Flares.process(this);
    if (this.phase < 3 && !this.pendingTransition && yama.getHitpoints() <= thresholds[this.phase - 1]) {
      this.pendingTransition = true;
    }
    if (this.phase < 3 && this.tick === this.hazardAt) {
      this.hazardAt = Infinity;
      this.hazard();
    }
    if (this.tick < this.nextAttackTick) return;
    this.nextAttackTick = this.tick + this.speed;
    if (this.pendingTransition) {
      Judge.begin(this);
      return;
    }
    if (this.phase === 3) {
      PhaseThree.beat(this);
      return;
    }
    const specialsBefore = this.rotation.specials;
    const kind = Attacks.attack(this);
    this.holdStill(kind === "special" ? Common.data.fight.stillTicks.special : Common.data.fight.stillTicks.standard);
    if (this.rotation.specials > specialsBefore) {
      this.nextSpecialTick = this.tick + this.speed * (this.rules.standardsPerSpecial + 1);
      // One hazard before it, the wave or the streaks in turn (captured), never both.
      this.hazardAt = this.nextSpecialTick - this.hazardLead();
    }
  }

  /** Yama stands where he is for `ticks` ticks from his attack, then goes after the challenger again (captured). */
  holdStill(ticks) {
    this.stillUntil = this.tick + ticks;
    this.yama.getMovementQueue().setBlockMovement(true).reset();
  }

  /** The hazard before a special (none before the phase's first): a wave, then streaks, in turn. */
  hazardLead() {
    if (!this.rotation || this.rotation.specials === 0) return Infinity;
    const { wave, streak } = Common.data.hazards;
    return this.hazardTurn % 2 === 0 ? wave.leadTicks : streak.leadTicks;
  }

  /**
   * The hazard before a special: a wave from a random corner, then streaks, in turn. Phase 2 (or a contract's
   * phase 1) adds a second wave from the other corner 4 ticks later, and a second set of streaks 6 ticks
   * after the first (captured).
   */
  hazard() {
    const { wave, streak } = Common.data.hazards;
    // A contract can give phase 1 the hazards of phase 2.
    const phase = this.rules.hazardPhase[String(this.phase)];
    const still = () => this.state === "fighting" && !this.stopped;
    if (this.hazardTurn++ % 2 === 0) {
      const first = Math.random() < 0.5 ? "southEast" : "southWest";
      Hazards.wave(this, first);
      if (wave.count[String(phase)] > 1) this.at(wave.secondAfterTicks, () => still() && Hazards.wave(this, first === "southEast" ? "southWest" : "southEast"));
    } else {
      Hazards.streaks(this);
      for (let set = 1; set < streak.sets[String(phase)]; set++) this.at(streak.setGapTicks * set, () => still() && Hazards.streaks(this));
    }
  }

  showHud() {
    this.hudShown = true;
    this.shownHp = this.yama.getHitpoints();
    Common.api.emitCustomEvent("boss-hud:show", {
      player: this.player, npcId: Common.data.npcs.yama, current: this.shownHp, maximum: this.rules.hp,
    });
  }

  updateHud() {
    if (!this.hudShown || !this.yama) return;
    const hp = Math.max(0, this.yama.getHitpoints());
    if (hp === this.shownHp) return;
    this.shownHp = hp;
    Common.api.emitCustomEvent("boss-hud:update", { player: this.player, current: hp });
  }

  hideHud(fade = true) {
    if (!this.hudShown) return;
    this.hudShown = false;
    Common.api.emitCustomEvent("boss-hud:hide", fade ? { player: this.player } : { player: this.player, fade: false, afterTicks: 0 });
  }

  placeFlames(id) {
    const { GameObject, ObjectManager } = Common.core;
    for (const object of this.flames) ObjectManager.deregister(object, false);
    this.flames = Common.data.fight.flames.tiles.map(([x, y, z, rotation]) => {
      const object = new GameObject(id, this.session.tile([x, y, z]), LOC_SHAPE, rotation, this.session.area);
      ObjectManager.register(object, true);
      return object;
    });
  }

  // ------------------------------------------------------------------ the kill

  /** Yama falls (his death starting): the kill's captured timeline. */
  won() {
    if (this.over) return;
    CombatAchievements.settle(this);
    this.over = true;
    this.state = "over";
    const { kill, varbits } = Common.data;
    const { player } = this;
    const sender = player.getPacketSender();
    this.yama.performGraphic(Hits.graphic(kill.spot));
    Flares.clear(this);
    Hazards.clear(this);
    Hits.holdRun(this.player, false, Common.data.specials.meteor.noRun.varp);
    this.placeFlames(Common.data.fight.flames.open);
    const ticks = Common.core.World.getProcessCycle() - this.startTick;
    this.countKill = () => {
      this.countKill = null;
      Contracts.fulfil(this);
      this.count(ticks);
      CombatAchievements.award(this, ticks);
    };
    this.at(kill.throneTicks, () => {
      sender.sendVarbit(varbits.throneState, 0);
      this.countKill?.();
      const throne = this.session.throne;
      throne?.performAnimation(new Common.core.Animation(kill.throneAnim));
      throne?.performGraphic(Hits.graphic(kill.throneSpot));
    });
    this.at(kill.lineTicks, () => {
      const low = player.getHitpoints() <= player.getSkillManager().getMaxLevel(Common.core.Skill.HITPOINTS) * LOW_HITPOINTS_SHARE;
      const moment = !player.__yamaHurt ? "defeatPerfect" : low ? "defeatLow" : "defeat";
      const lines = Common.data.overheads[moment];
      this.session.throne?.forceChat(lines[Math.floor(Math.random() * lines.length)]);
    });
    this.at(kill.lootTicks, () => {
      this.dropLoot();
      this.hideHud();
      Hits.bind(this.player, null);
      this.stopped = true;
      this.session.fight = null;
    });
  }

  count(ticks) {
    const { player } = this;
    Records.completed(ticks);
    const successes = Common.count(player, Common.SUCCESS_COUNT_ATTRIBUTE) + 1;
    player.setAttribute(Common.SUCCESS_COUNT_ATTRIBUTE, successes);
    player.setAttribute(Common.LAST_RESULT_ATTRIBUTE, "victorious");
    player.getPacketSender().sendConfig(SUCCESS_VARP, successes);
    sendBossKillCount(player, `Your Yama success count is: <col=ff0000>${successes}</col>.`);
    const best = Common.count(player, BEST_TICKS_ATTRIBUTE);
    if (!best || ticks < best) {
      player.setAttribute(BEST_TICKS_ATTRIBUTE, ticks);
      Common.api.emitCustomEvent("boss:personal-best", { player, boss: BOSS_NAME, ticks });
      player.sendMessage(`Fight duration: <col=ff0000>${formatTicks(ticks)}</col> (new personal best)`);
    } else {
      player.sendMessage(`Fight duration: <col=ff0000>${formatTicks(ticks)}</col>. Personal best: ${formatTicks(best)}`);
    }
  }

  /** The kill's loot, rolled by NpcDrops on his death and held for this moment (as captured). */
  dropLoot() {
    const drops = Contracts.loot(this, this.loot ?? []);
    this.loot = null;
    if (drops.length === 0) return;
    const { Item, ItemDefinition } = Common.core;
    const { kill } = Common.data;
    const manager = Common.api.getItemOnGroundManager();
    const where = this.session.tile(kill.lootTile);
    // A unique has its sound, the armour and the horn a deeper one (captured; a pile of runes or certificates is silent).
    Hits.sound(this.player, kill.lootSounds.find(({ items }) => drops.some((drop) => items.includes(drop.itemId))));
    for (const drop of drops) {
      if (!Number.isInteger(drop.itemId) || drop.amount <= 0) continue;
      const noteId = ItemDefinition.forId(drop.itemId).getNoteId();
      const itemId = drop.noted && noteId >= 0 && ItemDefinition.forId(noteId).isNoted() ? noteId : drop.itemId;
      if (ItemDefinition.forId(itemId).isStackable()) {
        manager.registerLocation(this.player, new Item(itemId, drop.amount), where, this.session.area, lootOptions(this.player, itemId, this.session.area));
      } else {
        for (let i = 0; i < drop.amount; i++) manager.registerLocation(this.player, new Item(itemId, 1), where, this.session.area, lootOptions(this.player, itemId, this.session.area));
      }
    }
  }

  /** Yama's damage on the challenger, as it lands (Hits.Yama); `source` when they could have kept it off. */
  hurt(amount, source) {
    Contracts.hurt(this, amount);
    CombatAchievements.hurt(this, amount, source);
  }

  /** The player flees through the flames: an escape, and Yama back on his throne. */
  flee() {
    if (this.stopped || this.over) return;
    this.player.setAttribute(Common.LAST_RESULT_ATTRIBUTE, "escaped");
    this.player.getPacketSender().sendVarbit(Common.data.varbits.throneState, 0);
    this.placeFlames(Common.data.fight.flames.open);
    Glyphs.clear(this);
    this.stop();
    this.session.fight = null;
  }

  /**
   * The fight ends (death, escape, the domain closing). A Yama who has already fallen is a kill, also for a player who
   * dies with him: it counts here if it has not yet (docs/npc-drops.md, "A kill as its player dies").
   */
  stop() {
    if (this.stopped) return;
    if (this.player.isRegistered?.()) this.countKill?.();
    this.stopped = true;
    this.events = [];
    // The hold of a landing or a fall goes with the events that would lift it.
    if (this.freeAt > this.tick) this.player.getMovementQueue?.().setBlockMovement(false);
    if (this.freeAt > this.tick || this.state === "transition" || this.state === "returning") this.player.getPacketSender?.().sendVarbit(Common.data.varbits.busy, 0);
    Contracts.closeOverlay(this);
    Hits.bind(this.player, null);
    Flares.clear(this);
    Hazards.clear(this);
    Hits.holdRun(this.player, false, Common.data.specials.meteor.noRun.varp);
    if (this.judge?.npc?.isRegistered?.()) Common.api.removeNpc(this.judge.npc);
    for (const surge of this.judge?.surges ?? []) if (surge.npc.isRegistered()) Common.api.removeNpc(surge.npc);
    if (this.player.isRegistered?.()) this.hideHud(false);
    if (this.yama && this.yama.isRegistered?.()) Common.api.removeNpc(this.yama);
    this.yama = null;
  }
}

/** The ground options NpcDrops gives a kill's loot ("npc-drops:ground-options": the 200-tick monster-drop lifetime). */
function lootOptions(player, itemId, area) {
  const request = { player, itemId, area, options: {} };
  Common.api.emitCustomEvent("npc-drops:ground-options", request);
  return request.options;
}

/** A fight's length as Yama's messages print it: m:ss. */
function formatTicks(ticks) {
  const seconds = Math.round(ticks * 0.6);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Starts the session's fight and runs it on its own tick task. */
function challenge(session) {
  if (session.fight || session.ended) return;
  const fight = new Fight(session);
  session.fight = fight;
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
  fight.start();
}

// ------------------------------------------------------------------ hooks

/** Yama's combat: the fight times his attacks; the engine only walks him after a melee user. */
function combatClass() {
  const { CombatMethod, CombatType } = Common.core;
  return class YamaCombat extends CombatMethod {
    start() {}

    hits() {
      return [];
    }

    attackSpeed() {
      return 1;
    }

    attackDistance(npc) {
      const fight = npc?.__yamaFight;
      if (!fight) return STANDING_REACH;
      return fight.rules.pursues || fight.released || (fight.phase < 3 && fight.stance === "melee") ? 1 : STANDING_REACH;
    }

    type() {
      return CombatType.MELEE;
    }
  };
}

function onYamaDeathStart(event) {
  const fight = event.npc?.__yamaFight;
  if (!fight || fight.stopped || fight.over) return;
  fight.won();
}

/**
 * The challenger's last hit on Yama sets his stance (Wiki: "if his target last hit him with melee..."). Only hits on
 * Yama himself: the void flares are other NPCs, and magic on them leaves him following a melee challenger (captured: 82
 * of 135 free ticks out of reach walked after magic on the flares, 0 of 591 after magic on him). A splash or a missed
 * swing is no hit.
 */
/** Wiki: after a phase threshold is crossed and before the Judge's teleport, Yama gains 50% damage resistance to any attacks. */
function halveInThresholdWindow(fight, hit) {
  if (!fight?.pendingTransition || fight.state !== "fighting") return;
  const parts = hit.getHits?.();
  if (parts?.length) {
    for (const part of parts) part.setDamage(Math.floor(part.getDamage() / 2));
  } else if (hit.getDamage && hit.setDamage) {
    hit.setDamage(Math.floor(hit.getDamage() / 2));
  }
  hit.updateTotalDamage?.();
}

function onYamaHit({ npc, hit }) {
  const fight = npc?.__yamaFight;
  if (!fight || fight.phase === 3 || !hit?.getAttacker?.()?.isPlayer?.()) return;
  // Before the accurate check: a missed Hammer Blow still lands its guaranteed damage, and it is halved too.
  halveInThresholdWindow(fight, hit);
  if (hit.isAccurate?.() === false) return;
  const stance = hit.getCombatType?.() === Common.core.CombatType.MELEE ? "melee" : "magic";
  if (stance !== fight.stance) fight.setStance(stance);
}

/**
 * `combat:damage-apply`: a thrall's hit is queued straight to its target and never
 * reaches onNpcHitModify, so the threshold halving applies as it lands (Wiki: "any attacks").
 */
function onYamaThrallHit({ target, hit }) {
  if (hit?.getOrigin?.() !== "thrall") return;
  halveInThresholdWindow(target?.__yamaFight, hit);
}

/** Wiki (Blue Moon spear): Yama counts as "indefinitely bound in his final phase" for the spear's special attack, also once freed. */
function boundForGood(request) {
  const fight = request.target?.__yamaFight;
  if (fight?.phase !== 3) return;
  request.bound = true;
  request.release = () => fight.release();
}

/** Holds the kill's loot for the moment it lands in front of the throne. */
function holdLoot(event) {
  const fight = event.npc?.__yamaFight;
  if (event.npcId !== Common.data.npcs.yama || !fight) return;
  fight.loot = [...(event.drops ?? [])];
  event.handled = true;
}

/** The flames during a fight: through them to the south side, fleeing it. */
function passFlames({ player, object, objectId }, ask) {
  const fight = require("./Domain.Yama").sessionOf(player)?.fight;
  if (objectId !== Common.data.fight.flames.id || !fight || fight.stopped || fight.over) return false;
  const { flee } = Common.data.fight.flames;
  const go = () => {
    const at = object.getLocation();
    const [x, y] = fight.session.worldTile(at);
    const through = [fight.session.tile([x, y, 0]), fight.session.tile([x, y - 1, 0])].map((t) => [t.getX(), t.getY()]);
    fight.flee();
    ObstacleRunner.run({ player }, [{ walk: through }]);
  };
  if (!ask) {
    go();
    return true;
  }
  Common.api.sendMultiChatboxPrompt(player, flee.question, flee.yes, () => {
    player.getPacketSender().sendInterfaceRemoval();
    go();
  }, flee.no, () => player.getPacketSender().sendInterfaceRemoval());
  return true;
}

const pass = (event) => passFlames(event, true);
const quickPass = (event) => passFlames(event, false);

function sendSuccessCount({ player }) {
  const successes = Common.count(player, Common.SUCCESS_COUNT_ATTRIBUTE);
  if (successes > 0) player.getPacketSender().sendConfig(SUCCESS_VARP, successes);
}

function attachFight(api) {
  api.persistAttribute(Common.SUCCESS_COUNT_ATTRIBUTE);
  api.persistAttribute(BEST_TICKS_ATTRIBUTE);
  api.registerNpcCombatMethodProvider(Common.data.npcs.yama, combatClass());
  api.onNpcBeforeDeath(onYamaDeathStart);
  api.onNpcHitModify(onYamaHit);
  api.onCustomEvent("combat:damage-apply", onYamaThrallHit);
  api.onCustomEvent("npc-drops:generated", holdLoot);
  api.onCustomEvent("combat:bound-for-good", boundForGood);
  api.onPlayerLogin(sendSuccessCount);
  api.onObjectInteraction("Flames", { Pass: pass, "Quick Pass": quickPass });
}

module.exports = { attachFight, challenge, formatTicks, Fight };
