/**
 * A fight with the Nightmare (docs/nightmare.md), in a dream (Dream.Nightmare), as captured:
 * - She lies asleep while the countdown runs ("will awaken in 30 seconds!", 10 for Phosani's),
 *   wakes with the fight's barriers closing, shows the HUD six ticks later, takes her first form
 *   two ticks after that and attacks.
 * - Each phase: her shield first (Totems.Nightmare shows it in the HUD and on her bar); when it
 *   fails she weakens and the four totems wake. Charged, they blast her for a third of her
 *   hitpoints; she leaves, comes back charging a blast, sleepwalkers walk to her
 *   (Sleepwalkers.Nightmare) and she restores her shield in her next form.
 * - Her attacks (Attacks.Nightmare) and specials (Specials.Nightmare) run on her own timer.
 * - The last blast: The Nightmare dies; Phosani's survives it, lashes out for 150 more hitpoints,
 *   then dies. Either body stays until Disturb wakes her for the next fight in 10s.
 */
const Common = require("./Common.Nightmare");
const Scoreboard = require("./Scoreboard.Nightmare");
const Attacks = require("./Attacks.Nightmare");
const Specials = require("./Specials.Nightmare");
const Totems = require("./Totems.Nightmare");
const Sleepwalkers = require("./Sleepwalkers.Nightmare");
const Loot = require("./Loot.Nightmare");
const CombatAchievements = require("./CombatAchievements.Nightmare");
const { sendBossKillCount } = require("../../interface/BossKillCount.plugin");

/** Who she has in her sights: the highest of each player's five defence bonuses, then level (Wiki). */
function defenceScore(player) {
  const { Skill } = Common.core;
  const bonuses = player.getBonusManager?.().getDefenceBonus?.() ?? [];
  const best = bonuses.slice(0, 5).reduce((max, value) => Math.max(max, Number(value) || 0), 0);
  return best * 1000 + player.getSkillManager().getCurrentLevel(Skill.DEFENCE);
}

/** Her shield (Wiki): 2,000, and 200 more for each player past five, at most 19,600; Phosani's 400. */
function shieldFor(phosani, teamSize) {
  if (phosani) return Common.data.fight.phosani.shield;
  const { base, perPlayer, max, from } = Common.data.fight.shield;
  return Math.min(max, base + perPlayer * Math.max(0, teamSize - from));
}

class Fight {
  constructor(dream) {
    this.dream = dream;
    this.phosani = dream.phosani;
    this.state = "sleeping";
    this.tick = 0;
    this.events = [];
    this.boss = null;
    this.totems = [];
    this.phase = 0;
    this.phaseCount = this.phosani ? Common.data.fight.phosani.phases : 3;
    this.sets = [];
    this.hitpoints = this.maxHitpoints();
    this.shield = 0;
    this.shieldMax = 0;
    this.stage = "asleep";
    this.nextAttackTick = Infinity;
    this.startTick = 0;
    this.teamSize = 1;
    this.curse = new Map();
    this.drowsy = new Map();
    this.parasites = new Map();
    this.frozen = new Map();
    this.flowers = null;
    this.spores = null;
    this.walkers = [];
    this.minions = new Set();
    this.hudShown = new Set();
    this.stopped = false;
    this.barriers = [];
    this.placeBarriers(Common.data.awaken.barriers.open);
    this.spawnSleeping();
  }

  maxHitpoints() {
    return this.phosani ? 3200 : Common.data.fight.hitpoints;
  }

  players() {
    return this.dream.present();
  }

  npcIds() {
    return this.phosani ? Common.data.npcs.phosani : Common.data.npcs;
  }

  /** Runs `action` `ticks` ticks into the fight. */
  at(ticks, action) {
    this.events.push({ tick: this.tick + Math.max(1, ticks), action });
  }

  messageAll(text) {
    for (const player of this.players()) player.sendMessage(text);
  }

  // ------------------------------------------------------------------ asleep

  spawnSleeping() {
    const { arena, npcs } = Common.data;
    const ids = this.npcIds();
    this.boss = this.dream.spawn(ids.initial, arena.centre);
    if (this.boss) {
      this.boss.__nightmareFight = this;
      // Wiki (The Nightmare, Fight overview): her Defence can be lowered only to 120, and drained
      // stats restore at 20 a minute (1 level every 5 ticks: 100 ticks a minute). Set once on the sleeping body; every form
      // is a transformation of this NPC, so the floor and restore ride through the fight.
      const defence = Common.core.Skill?.DEFENCE;
      if (defence !== undefined) this.boss.setStatMinimumLevel?.(defence, Common.data.fight.defenceFloor);
      this.boss.setStatRestoreTicks?.(Common.data.fight.statRestoreTicks);
      this.boss.setHitpointsLocked?.(true);
      this.boss.setUntargetable?.(true);
      this.boss.getMovementQueue().setBlockMovement(true).reset();
    }
    this.totems = npcs.totems.map((spec, index) => {
      const npc = this.dream.spawn(spec.dormant, spec.tile);
      if (npc) {
        npc.__nightmareFight = this;
        npc.__nightmareTotem = index;
        npc.setHitpointsLocked?.(true);
        npc.getMovementQueue().setBlockMovement(true).reset();
      }
      return { spec, npc, charge: 0, charged: false };
    });
  }

  /** The first player in starts the countdown; Phosani's dream starts at once. */
  playerArrived(player) {
    if (this.state === "sleeping") this.beginCountdown(this.phosani ? Common.data.countdown.phosani : Common.data.countdown.normal, false, Common.data.countdown.lead);
    if (this.state !== "sleeping" && this.state !== "waiting") this.showHud(player);
  }

  /** Her countdown: the first message `lead` ticks from now, each `left` ticks before she wakes. */
  beginCountdown(steps, reawaken = false, lead = 0) {
    const { countdown } = Common.data;
    this.state = "waiting";
    const total = steps[0][0];
    for (const [left, seconds] of steps) {
      this.at(lead + total - left, () => this.messageAll((reawaken ? countdown.reawaken : countdown.message).replace("[n]", seconds)));
    }
    this.at(lead + total, () => this.awaken(reawaken));
  }

  awaken(reawaken) {
    if (this.stopped || !this.boss?.isRegistered()) return;
    const { awaken, countdown } = Common.data;
    this.state = "fighting";
    if (reawaken) this.boss.moveTo(this.dream.tile(Common.data.arena.centre));
    this.teamSize = Math.max(1, this.dream.team().length);
    this.phase = 0;
    this.hitpoints = this.maxHitpoints();
    if (this.phosani) this.sets = Specials.phosaniSets();
    this.boss.setNpcTransformationId(this.npcIds().initial);
    this.boss.performAnimation(Common.animation(awaken.anim));
    this.placeBarriers(awaken.barriers.fight);
    for (const player of this.players()) {
      player.sendMessage(reawaken ? countdown.reawoken : countdown.awoken);
      Common.sounds(player, awaken.sounds);
    }
    this.at(awaken.hudTicks, () => {
      this.shieldMax = this.shieldFor(1);
      this.shield = this.shieldMax;
      for (const player of this.players()) this.showHud(player);
    });
    this.at(awaken.phaseTicks, () => this.startPhase(1));
  }

  shieldFor() {
    return shieldFor(this.phosani, this.teamSize);
  }

  /** A phase begins in its form, with its shield up and her attacks on her own timer. */
  startPhase(phase) {
    if (this.stopped || !this.boss?.isRegistered()) return;
    this.phase = phase;
    // The kill's duration runs from her first form to her death animation (rsprox 3350: form 48,
    // death 253, "2:03"; every fight 17-19 ticks short of wake to kill message).
    if (phase === 1) this.startTick = this.tick;
    this.stage = "shield";
    this.shieldMax = this.shieldFor(phase);
    this.shield = this.shieldMax;
    this.boss.setNpcTransformationId(this.formId(phase));
    this.boss.setUntargetable?.(false);
    this.boss.getMovementQueue().setBlockMovement(false);
    Specials.startPhase(this);
    this.updateHud({ force: true });
    this.nextAttackTick = this.tick + Common.data.awaken.firstAttackTicks;
    const target = this.target();
    if (target) this.boss.getCombat().attack(target);
  }

  formId(phase) {
    if (!this.phosani) return Common.data.npcs.phases[phase - 1];
    return Common.data.npcs.phosani.sets[String(this.sets[phase - 1])];
  }

  weakFormId(phase) {
    if (!this.phosani) return Common.data.npcs.weak[phase - 1];
    return Common.data.npcs.phosani.weakSets[String(this.sets[phase - 1])];
  }

  // ------------------------------------------------------------------ each tick

  process() {
    if (this.stopped) return;
    this.tick++;
    if (this.boss?.isRegistered()) this.boss.getCombat().getLastAttack().reset();
    const due = this.events.filter((event) => event.tick <= this.tick);
    this.events = this.events.filter((event) => event.tick > this.tick);
    for (const event of due) if (!this.stopped) event.action();
    if (this.stopped) return;
    Specials.process(this);
    Sleepwalkers.process(this);
    if ((this.stage === "shield" || this.stage === "totems" || this.stage === "desperate") && this.tick >= this.nextAttackTick) {
      this.nextAttackTick = this.tick + Common.data.fight.attackSpeed;
      this.act();
    }
  }

  /** Her turn: a special when one is due, otherwise one of her standard attacks. */
  act() {
    const target = this.target();
    if (!target || !this.boss?.isRegistered()) return;
    if (this.boss.getInteractingMobile?.() !== target) this.boss.getCombat().attack(target);
    const hold = Specials.maybeSpecial(this, target);
    if (hold != null) {
      this.nextAttackTick = this.tick + hold;
      Specials.actionTaken(this);
      return;
    }
    if (this.stage === "desperate") return;
    Attacks.attack(this, target);
    Specials.actionTaken(this);
  }

  /** Per player in the dream, each tick (the area's process). */
  processPlayer(player) {
    Specials.processPlayer(this, player);
  }

  target() {
    const players = this.players().filter((player) => player.getHitpoints() > 0);
    if (players.length === 0) return null;
    return players.reduce((best, player) => (defenceScore(player) > defenceScore(best) ? player : best));
  }

  // ------------------------------------------------------------------ shield and totems

  /** Her shield breaks: she weakens and the totems wake. */
  shieldBroken() {
    if (this.stage !== "shield") return;
    this.stage = "totems";
    this.boss.setNpcTransformationId(this.weakFormId(this.phase));
    Totems.wake(this);
    this.updateHud({ force: true });
    this.messageAll(Common.data.fight.messages.shieldFails);
    for (const player of this.players()) Common.sounds(player, [Common.data.fight.shieldSound]);
  }

  /** All four charged: their blast, then the next phase or her end. */
  totemsCharged() {
    if (this.stage !== "totems") return;
    this.stage = "blast";
    const { totems, fight } = Common.data;
    Specials.curseEndsAtBlast(this);
    Specials.interrupt(this, { keepSpores: true, keepCurse: true });
    Totems.fire(this);
    this.at(totems.hitTicks, () => {
      const last = this.phase >= this.phaseCount;
      const blast = this.phosani ? Math.floor(this.maxHitpoints() / 3) : fight.blastDamage;
      const amount = last && this.phosani ? this.hitpoints - 1 : Math.min(this.hitpoints, blast);
      this.hitpoints = Math.max(this.phosani ? 1 : 0, this.hitpoints - amount);
      this.boss.showHitsplat(amount, Common.data.hud.blastSplat, this.healthBar());
      Totems.sleep(this);
      this.updateHud();
      if (last && !this.phosani) {
        this.dying({ keepSpores: true });
        this.at(totems.lastSporeBlastTicks - totems.hitTicks, () => Specials.blastSpores(this));
        return;
      }
      if (last) this.messageAll(fight.messages.survives);
      this.at(totems.leaveTicks - totems.hitTicks, () => this.boss.performAnimation(Common.animation(Common.data.flowers.leaveAnim)));
      this.at(totems.blastFormTicks - totems.hitTicks, () => this.blastForm(last));
    });
  }

  /** Back as her blast form at the centre, charging while the sleepwalkers come. */
  blastForm(last) {
    if (this.stopped) return;
    const { totems, npcs } = Common.data;
    this.stage = "sleepwalkers";
    this.boss.moveTo(this.dream.tile(Common.data.arena.centre));
    this.boss.setNpcTransformationId(this.phosani ? npcs.phosani.blast : npcs.blast);
    Specials.blastSpores(this);
    this.boss.performAnimation(Common.animation(totems.blastFormAnim));
    this.boss.getMovementQueue().setBlockMovement(true).reset();
    this.boss.getCombat().reset?.();
    Totems.closeOverlay(this);
    this.updateHud({ force: true });
    for (const player of this.players()) Common.sounds(player, [totems.blastFormSound]);
    Sleepwalkers.summon(this, () => (last ? this.desperation() : this.startPhase(this.phase + 1)));
  }

  /** Phosani's last stand: 150 hitpoints, her claws over and over, a sleepwalker at a time. */
  desperation() {
    if (this.stopped) return;
    const { fight, npcs } = Common.data;
    this.stage = "desperate";
    this.hitpoints = fight.phosani.desperationHitpoints;
    this.boss.setNpcTransformationId(npcs.phosani.desperation);
    this.boss.setUntargetable?.(false);
    this.messageAll(fight.messages.lashes);
    this.updateHud({ force: true });
    Specials.desperation(this);
    Sleepwalkers.desperation(this);
    this.nextAttackTick = this.tick + 1;
  }

  /** A hit on her, by stage: her shield, nothing at all, or (desperate) her hitpoints. Only an attack is told it has no effect. */
  hitBoss(hit, attack = true) {
    const total = hit.getTotalDamage();
    const attacker = hit.getAttacker?.();
    const player = attacker?.isPlayer?.() ? attacker.getAsPlayer() : null;
    if (this.stage === "shield") {
      if (player && Specials.heldFlowers(this, player, hit)) return;
      let left = this.shield;
      for (const part of hit.getHits()) {
        const amount = Math.min(left, part.getDamage());
        part.setDamage(amount);
        left -= amount;
        if (amount > 0) part.setSplatTypes(Common.data.hud.shieldSplat.mine, Common.data.hud.shieldSplat.others);
      }
      hit.updateTotalDamage();
      Loot.credit(this, player, "shield", this.shield - left);
      this.shield = left;
      this.boss.setDisplayedHealth({ current: this.shield, max: this.shieldMax, bar: Common.data.hud.shieldBar });
      this.updateHud();
      if (this.shield <= 0) this.shieldBroken();
      return;
    }
    if (this.stage === "desperate") {
      let left = this.hitpoints;
      for (const part of hit.getHits()) {
        const amount = Math.min(left, part.getDamage());
        part.setDamage(amount);
        left -= amount;
      }
      hit.updateTotalDamage();
      this.hitpoints = left;
      this.boss.setDisplayedHealth(this.healthBar());
      this.updateHud();
      if (this.hitpoints <= 0) this.dying();
      return;
    }
    for (const part of hit.getHits()) part.setDamage(0);
    hit.updateTotalDamage();
    if (attack && player && total >= 0) player.sendMessage(Common.data.fight.messages.noEffect);
  }

  healthBar() {
    const max = this.stage === "desperate" ? Common.data.fight.phosani.desperationHitpoints : this.maxHitpoints();
    return { current: this.hitpoints, max, bar: Common.data.hud.healthBar };
  }

  /** Healing (flowers on the wrong side, parasites): her shield, up to its full. Returns what it restored. */
  healShield(amount) {
    if (this.stage !== "shield" || amount <= 0) return 0;
    const before = this.shield;
    this.shield = Math.min(this.shieldMax, this.shield + amount);
    this.updateHud();
    return this.shield - before;
  }

  // ------------------------------------------------------------------ the HUD

  hudValues() {
    const { hud } = Common.data;
    const npcId = this.boss?.getNpcTransformationId?.() > 0 ? this.boss.getNpcTransformationId() : this.npcIds().initial;
    if (this.stage === "shield" || this.stage === "asleep") {
      return { npcId, current: this.shield, maximum: this.shieldMax, colours: hud.shieldColours };
    }
    const max = this.stage === "desperate" ? Common.data.fight.phosani.desperationHitpoints : this.maxHitpoints();
    return { npcId, current: this.hitpoints, maximum: max, colours: hud.healthColours };
  }

  showHud(player) {
    if (this.state !== "fighting") return;
    this.hudShown.add(player);
    Common.api.emitCustomEvent("boss-hud:show", { player, ...this.hudValues() });
    if (this.stage === "totems") Totems.openOverlay(this, player);
  }

  updateHud({ force = false } = {}) {
    const values = this.hudValues();
    for (const player of this.players()) {
      if (!this.hudShown.has(player)) {
        this.showHud(player);
        continue;
      }
      Common.api.emitCustomEvent("boss-hud:update", { player, ...values, force });
    }
  }

  hideHud(player, fade = true) {
    if (!this.hudShown.delete(player)) return;
    Common.api.emitCustomEvent("boss-hud:hide", fade ? { player } : { player, fade: false, afterTicks: 0 });
  }

  // ------------------------------------------------------------------ her end

  dying({ keepSpores = false } = {}) {
    if (this.stage === "dead") return;
    const { kill, npcs } = Common.data;
    this.stage = "dead";
    this.owed = this.takeOwed();
    if (this.phosani && [...this.minions].some((npc) => npc.isRegistered?.() && npc.getHitpoints() > 0 &&
        (npc.__nightmareHusk || npc.__nightmareParasite))) {
      CombatAchievements.crushHourFailed(this);
    }
    Specials.interrupt(this, { keepSpores });
    Sleepwalkers.clear(this, true);
    this.boss.getCombat().reset?.();
    this.boss.setUntargetable?.(true);
    this.boss.getMovementQueue().setBlockMovement(true).reset();
    const deathAt = this.phosani ? 1 : kill.deathTicks - Common.data.totems.hitTicks;
    this.at(deathAt, () => {
      this.deathTick = this.tick;
      this.boss.performAnimation(Common.animation(kill.deathAnim));
      this.boss.setNpcTransformationId(this.phosani ? npcs.phosani.dying : npcs.dying);
      Totems.closeOverlay(this);
      for (const player of this.players()) Common.sounds(player, kill.sounds);
    });
    this.at(deathAt + kill.lootTicks - kill.deathTicks, () => this.won());
  }

  /**
   * The kill is owed to everyone in the dream as she dies, with what each had done (Wiki, The Nightmare, 14 April 2021:
   * drops "factor in the total contribution that is present when the boss dies"), and to no one else.
   */
  takeOwed() {
    const players = this.players().map((player) => ({ player }));
    return { players, contribution: new Map(this.contribution ?? []) };
  }

  /** Whether `player` is still owed this kill: she is dying and they were there. */
  owes(player) {
    return Boolean(this.owed?.players.some((entry) => entry.player === player));
  }

  /**
   * The kill's rewards as her death ends, to everyone present when she died (takeOwed): a player who has gone
   * since is paid all the same, once, their loot where they can reach it (Common.lootSpot). A logout waits for this (owes); one who
   * has left the world even so has their kill count and best time written to their save (countAway).
   */
  won() {
    const { npcs, varbits } = Common.data;
    const owed = this.owed ?? this.takeOwed();
    this.owed = null;
    this.state = "over";
    const ticks = (this.deathTick ?? this.tick) - this.startTick;
    const paid = owed.players.map(({ player }) => ({ key: player, player: Common.payee(player) }));
    const contribution = new Map(owed.contribution);
    for (const { key, player } of paid) {
      if (player === key || !contribution.has(key)) continue;
      contribution.set(player, contribution.get(key));
      contribution.delete(key);
    }
    this.contribution = contribution;
    const players = paid.map((entry) => entry.player);
    const inDream = (player) => this.dream.present().includes(player);
    this.boss.setNpcTransformationId(this.phosani ? npcs.phosani.dead : npcs.dead);
    this.placeBarriers(Common.data.awaken.barriers.open);
    Scoreboard.won(this.phosani, ticks, players.length);
    for (const { key, player } of paid) {
      this.hideHud(key, false);
      if (Common.away(player)) {
        this.countAway(player, ticks);
        continue;
      }
      this.count(player, ticks, players.length);
      if (inDream(player)) player.getPacketSender().sendVarbit(varbits.present, 1);
    }
    // After the count, the duration and the tasks (rsprox 227/910643 tick 838, 910632 tick 9940).
    Loot.reward(this, players, (player) => Common.lootSpot(player, this.dream.area,
      { inside: inDream(player), here: player.getLocation().clone(), logoutTile: this.dream.exitTile() }));
    this.state = "slain";
  }

  /** The kill count and best time of a payee who has left the world, in their save. */
  countAway(player, ticks) {
    const key = this.phosani ? Common.PHOSANI_KILLS_ATTRIBUTE : Common.KILLS_ATTRIBUTE;
    const bestKey = this.phosani ? Common.PHOSANI_BEST_ATTRIBUTE : Common.BEST_ATTRIBUTE;
    Common.updateAway(player, (attributes) => {
      attributes[key] = Math.max(0, Math.trunc(Number(attributes[key]) || 0)) + 1;
      const best = Math.trunc(Number(attributes[bestKey]) || 0);
      if (!best || ticks < best) attributes[bestKey] = ticks;
      return attributes;
    }, "nightmare-kill");
  }

  count(player, ticks, team) {
    const { kill, varps } = Common.data;
    const key = this.phosani ? Common.PHOSANI_KILLS_ATTRIBUTE : Common.KILLS_ATTRIBUTE;
    const bestKey = this.phosani ? Common.PHOSANI_BEST_ATTRIBUTE : Common.BEST_ATTRIBUTE;
    const kills = Common.count(player, key) + 1;
    player.setAttribute(key, kills);
    player.getPacketSender().sendConfig(this.phosani ? varps.phosaniKills : varps.kills, kills);
    sendBossKillCount(player, (this.phosani ? kill.phosaniCount : kill.count).replace("[n]", kills));
    const best = Common.count(player, bestKey);
    // Enable precise timing prints both times as m:ss.cc (rsprox_transcripts/235/03389.txt: "1:14" before the
    // player turns it on, "1:31.20" and "Personal best: 1:31.20" after).
    const precise = Scoreboard.preciseTiming(player);
    const time = (value) => Scoreboard.formatTicks(value, precise);
    // "Team size: 2 players" (rsprox 1875 15070; "3 players", "4 players" too).
    const duration = kill.duration.replace("[team]", team === 1 ? "Solo" : `${team} players`).replace("[time]", time(ticks));
    if (!best || ticks < best) {
      player.setAttribute(bestKey, ticks);
      Common.api.emitCustomEvent("boss:personal-best", { player, boss: this.phosani ? "Phosani's Nightmare" : "The Nightmare", ticks });
      player.sendMessage(duration + kill.best);
    } else {
      player.sendMessage(duration + kill.personalBest.replace("[time]", time(best)));
    }
    const monster = this.phosani ? "Phosani's Nightmare" : "The Nightmare";
    // A league's timed kill ("in 3:00 or less with 5 players or less"): the duration in ticks and the team size.
    Common.api.emitCustomEvent("nightmare:killed", { player, phosani: this.phosani === true, ticks, team });
    CombatAchievements.soloKill(this, player);
    Common.api.emitCustomEvent("combat-achievements:kill", { player, monster, count: kills });
    CombatAchievements.judge(this, player, ticks);
    Common.api.emitCustomEvent("collection-log:count", { player, category: "The Nightmare" });
  }

  /**
   * Disturb on her body after a kill, in either fight (rsprox 3346 714-733, 1875 15098, 3350
   * 307-326, 3389 2243): the player's animation, "begins to wake..." a tick later, then the 10s
   * count; her body keeps its dead form where it lies until she reawakens.
   */
  disturbAgain(player) {
    if (this.state !== "slain") return;
    const { countdown } = Common.data;
    this.state = "waking";
    player?.performAnimation(Common.animation(countdown.disturbAnim, countdown.disturbAnimDelay));
    this.resetForNext();
    this.at(1, () => {
      this.messageAll(countdown.begins);
      this.beginCountdown(countdown.phosani, true, 1);
    });
  }

  resetForNext() {
    this.phase = 0;
    this.stage = "asleep";
    this.hitpoints = this.maxHitpoints();
    this.shield = 0;
    this.deathTick = null;
    for (const totem of this.totems) totem.charge = 0;
    CombatAchievements.reset(this);
  }

  // ------------------------------------------------------------------ the dream's doors

  placeBarriers(id) {
    const { GameObject, ObjectManager } = Common.core;
    for (const object of this.barriers) ObjectManager.deregister(object, false);
    this.barriers = Common.data.awaken.barriers.tiles.map(([x, y, z, rotation]) => {
      const object = new GameObject(id, this.dream.tile([x, y, z]), 10, rotation, this.dream.area);
      ObjectManager.register(object, true);
      return object;
    });
  }

  playerLeft(player) {
    this.hideHud(player, false);
    Specials.playerLeft(this, player);
    if (this.state === "fighting" && this.players().length === 0) this.stop();
  }

  stop() {
    if (this.stopped) return;
    // Everyone left while she was dying: what she owes is paid now, before the dream goes.
    if (this.owed) this.won();
    this.stopped = true;
    this.events = [];
    Specials.interrupt(this);
    Sleepwalkers.clear(this);
  }
}

// ------------------------------------------------------------------ hooks

/** Opens a dream's fight and drives it from a tick task of its own. */
function open(dream) {
  const fight = new Fight(dream);
  dream.fight = fight;
  const { Task, TaskManager } = Common.core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1, null, false);
    }
    execute() {
      if (fight.stopped || dream.ended) {
        this.stop();
        return;
      }
      fight.process();
    }

    /** A player owed her kill waits for it before leaving the world, where the engine asks (Task.owes). */
    owes(player) {
      return fight.owes(player);
    }
  })());
  return fight;
}

const fightOf = (npc) => npc?.__nightmareFight ?? null;

/** Her combat: the fight times her attacks; the engine only walks her after her target. */
function combatClass() {
  const { CombatMethod, CombatType } = Common.core;
  return class NightmareCombat extends CombatMethod {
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

/** Husks, parasites and sleepwalkers fight on the fight's timers, never the engine's. */
function minionClass() {
  const { CombatMethod, CombatType } = Common.core;
  return class NightmareMinionCombat extends CombatMethod {
    start() {}

    hits() {
      return [];
    }

    attackSpeed() {
      return 100;
    }

    attackDistance() {
      return 64;
    }

    canAttack() {
      return false;
    }

    type() {
      return CombatType.MAGIC;
    }
  };
}

const CRUSH = 2;

/** Phosani's husks and weakened parasites always take a crush weapon's max hit (Wiki). */
function crushOnMinions(event) {
  const { attacker, target } = event;
  const fight = fightOf(target);
  if (!fight?.phosani || !attacker?.isPlayer?.()) return;
  const weakParasite = target.__nightmareParasite?.weak === true;
  if (!target.__nightmareHusk && !weakParasite) return;
  if (attacker.getAsPlayer().getFightType?.()?.getBonusType?.() !== CRUSH) return;
  event.forceAccurate = true;
  event.forceMaxHit = true;
}

/** A hit that leaves one of Phosani's husks or parasites alive loses Crush Hour. */
function crushHour(fight, npc, damage) {
  if (!fight.phosani || !(npc.__nightmareHusk || npc.__nightmareParasite) || damage >= npc.getHitpoints()) return;
  CombatAchievements.crushHourFailed(fight, npc.__nightmareHusk ? "Husk" : "Parasite");
}

/** "combat:damage-apply": a thrall's hit passes no hit hook, and loses Crush Hour like its owner's (Wiki, Crush Hour). */
function thrallHit({ target, hit }) {
  if (hit.getOrigin() !== "thrall" || hit.getDamage() <= 0) return;
  const fight = fightOf(target);
  if (fight) crushHour(fight, target, hit.getDamage());
}

function modifyHit({ npc, hit }) {
  const fight = fightOf(npc);
  if (!fight) return;
  if (hit.isAccurate?.()) crushHour(fight, npc, hit.getTotalDamage());
  if (npc === fight.boss) fight.hitBoss(hit);
  else if (Number.isInteger(npc.__nightmareTotem)) Totems.hit(fight, npc, hit);
}

/**
 * "combat:locked-damage": damage a player deals her outside an attack of their own passes no hit hook, so it is counted
 * here: what counts as theirs (a Flask of Fervour's explosion: 237/01156 ticks 29567 and 29569, 9 off her last hitpoints
 * each) and the attacks of a thrall, a Leagues Guardian or a Minion, which have a style. Those come off her shield (227/00555
 * ticks 417-419, 618-619; Wiki, her page: immunethrall = No; Minion: "will deal damage to targets which are immune to
 * thralls") and charge the totems, magic such as a ghostly thrall's twice as fast (Wiki, The Nightmare/Strategies;
 * 227/00555 ticks 448-462, by 4 and 6). She is immune to recoil and Vengeance (docs/vengeance.md).
 */
function directDamage({ target, hit }) {
  const fight = fightOf(target);
  const style = hit.getAttackStyle();
  const attack = style !== undefined;
  if (!fight || hit.isReflected() || !(attack || hit.creditsItsSource())) return;
  const pending = {
    getAttacker: () => hit.getSource(),
    getHits: () => [hit],
    getTotalDamage: () => hit.getDamage(),
    getCombatType: () => style,
    updateTotalDamage() {},
  };
  if (target === fight.boss) fight.hitBoss(pending, false);
  else if (attack && Number.isInteger(target.__nightmareTotem)) Totems.hit(fight, target, pending);
}

/** Phosani's perfection task allows damage from husks and weakened parasites. */
function hitResolved({ attacker, target, hit }) {
  const fight = fightOf(attacker);
  if (!fight?.phosani || !target?.isPlayer?.()) return;
  const allowed = Boolean(attacker.__nightmareHusk || attacker.__nightmareParasite?.weak === true);
  if (!allowed) CombatAchievements.damageTaken(fight, target.getAsPlayer(), hit?.getTotalDamage?.() ?? 0);
}

/** Totems are charged only while they're ready; the blast form can't be touched. */
function canAttack(event) {
  const { attacker, target } = event;
  const fight = fightOf(target);
  if (!fight || !attacker?.isPlayer?.()) return;
  if (Number.isInteger(target.__nightmareTotem)) {
    const totem = fight.totems[target.__nightmareTotem];
    if (fight.stage !== "totems" || totem.charged) {
      event.allow = false;
      if (totem.charged) event.message = Common.data.fight.messages.totemCharged;
    }
  }
}

function disturbBody({ player, npc }) {
  const fight = fightOf(npc);
  if (!fight) return false;
  if (require("./Dream.Nightmare").dreamOf(player) !== fight.dream) return true;
  fight.disturbAgain(player);
  return true;
}

function attachFight(api) {
  api.persistAttribute(Common.KILLS_ATTRIBUTE);
  api.persistAttribute(Common.PHOSANI_KILLS_ATTRIBUTE);
  api.persistAttribute(Common.BEST_ATTRIBUTE);
  api.persistAttribute(Common.PHOSANI_BEST_ATTRIBUTE);
  const { npcs } = Common.data;
  const forms = [
    npcs.initial, ...npcs.phases, ...npcs.weak, npcs.blast, npcs.dying, npcs.dead,
    npcs.phosani.initial, ...Object.values(npcs.phosani.sets), ...Object.values(npcs.phosani.weakSets),
    npcs.phosani.desperation, npcs.phosani.blast, npcs.phosani.dying, npcs.phosani.dead,
  ];
  const method = combatClass();
  for (const id of forms) api.registerNpcCombatMethodProvider(id, method);
  const minion = minionClass();
  const minions = [
    npcs.husks.magic, npcs.husks.ranged, npcs.parasite, npcs.parasiteWeak, ...npcs.sleepwalkers,
    npcs.phosani.husks.magic, npcs.phosani.husks.ranged, npcs.phosani.parasite, npcs.phosani.parasiteWeak, npcs.phosani.sleepwalker,
  ];
  for (const id of minions) api.registerNpcCombatMethodProvider(id, minion);
  api.registerNpcCombatOption("Charge", npcs.totems.flatMap(({ ready, charged }) => [ready, charged]));
  api.onNpcHitModify(modifyHit);
  api.onCustomEvent("combat:locked-damage", directDamage);
  api.onCustomEvent("combat:damage-apply", thrallHit);
  api.onCombatHitResolved(hitResolved);
  api.onCombatHitRoll(crushOnMinions);
  api.onCanAttack(canAttack);
  api.onNpcInteraction("Phosani's Nightmare", { Disturb: disturbBody });
}

module.exports = { attachFight, open, fightOf, disturbBody, shieldFor, hitResolved, Fight };
