/**
 * A challenge (Wiki: TzHaar-Ket-Rak's_Challenges): a private copy of the Inferno arena with as many
 * JalTok-Jads as the challenge's number, fought alone.
 * - Challenges 1 and 2 are open to anyone; 3 and up need TzKal-Zuk beaten, and each needs the one
 *   before it completed.
 * - The entry is staged as recorded (rsprox, data/tzhaar-ket-rak.json): the screen fades as the
 *   challenge is picked, the player lands in the arena 3 ticks later, the screen clears at 6, the
 *   player is held through 13 and the Jads come at 18, each challenge's on its own tiles.
 * - The Jads fight as the Inferno's (Monsters.Inferno.js), each first attacking on its own recorded
 *   tick: clockwise round the arena from the northernmost, spread over the 8-tick attack cycle.
 *   Each brings five Yt-HurKot at half health: they walk to it and heal it until drawn off, do
 *   not come again, and go when it dies.
 * - The last Jad down completes it. The ending is staged as recorded (data `win`): the completion
 *   lines and the fade 5 ticks later, the player back by TzHaar-Ket-Rak in the dark at 8, the
 *   TokKul and his talk at 11 (Rewards.TzHaarKetRak.js). Dying, the cave
 *   exit or logging out first fails it, with TokKul for any Jads killed. It is a safe activity:
 *   nothing is lost on death.
 * - The Infinite Challenge (7; data `infinite`, rsprox 227/00227 and others) opens once the Sixth
 *   is completed: the Sixth's six Jads, each one killed replaced on its own tile 11 ticks after
 *   it falls, until the player dies (or leaves), which ends it as a failure does. In a league its
 *   Jads attack every 6 ticks instead of 8 (data `infinite.leagueAttackTicks`).
 * - The League-only Challenge (8; Wiki, rsprox 237/1001311): the Jads come with a wave of Inferno
 *   creatures and each of the first five to die brings another (data `special.waves`); the fifth
 *   death heals the last Jad fully and doubles its attack rate.
 */
const Common = require("./Common.TzHaarKetRak");
const Entering = require("../../combat/EnteringInCombat");

const CHALLENGE_ATTRIBUTE = "tzhaar-ket-rak:challenge";
const DEFEATED_MESSAGE = "You have been defeated!";

let ChallengeArea = null;
let hooks = { lastJadDown() {}, announce() {}, completeTasks() {}, completed() {}, failed() {}, owed: () => 0, refused() {} };

/**
 * The tile beside the Jad's footprint nearest `from`: on its west or east side when `from` is
 * further out that way, else south or north. A tile already beside it is its own answer.
 */
function besideJad(from, jad) {
  const at = jad.getLocation();
  const size = jad.getSize?.() ?? 5;
  const clamp = (value, low) => Math.max(low, Math.min(low + size - 1, value));
  const x = clamp(from.getX(), at.getX());
  const y = clamp(from.getY(), at.getY());
  const dx = from.getX() - x;
  const dy = from.getY() - y;
  if (Math.abs(dx) >= Math.abs(dy)) return [dx < 0 ? at.getX() - 1 : at.getX() + size, y];
  return [x, dy < 0 ? at.getY() - 1 : at.getY() + size];
}

/** The League-only Jad's combat numbers over the ordinary ones. */
function unbound(npc, attackSpeed) {
  const { stats, maxHit } = Common.data.special;
  return { stats: [...stats, ...npc.getDefinition().getStats().slice(stats.length)], maxHit, attackSpeed };
}

const WAVE_HOLD_TICKS = 20;

class Challenge {
  constructor(player, number) {
    this.player = player;
    this.number = number;
    this.area = new ChallengeArea(this);
    this.jads = [];
    this.spawned = [];
    /** The duration counts from the Jads' arrival, as the recorded durations do. */
    this.startTick = -1;
    this.kills = 0;
    /** The tick the last Jad died on, and the one the player is taken out on. */
    this.wonAt = -1;
    this.endAt = -1;
    /** Set at the last Jad's death; `told` with the completion lines, the reward follows outside. */
    this.result = null;
    this.told = false;
    /** The staged ending: the player held in the dark from the lines on. */
    this.ending = false;
    this.over = false;
    /** The staged entry: the player held, and the minimap dark with the screen. */
    this.staging = false;
    this.landed = false;
    this.minimapHidden = false;
    /** The entry's own songs play (Area mode only), and the arena's is still to come. */
    this.ownMusic = false;
    this.silent = false;
    /** For Combat Achievements: styles dealt, per Jad and overall, and the inventory kept empty. */
    this.styles = new Map();
    this.nonMelee = false;
    this.emptyInventory = true;
    this.infinite = number === Common.INFINITE;
    /** The Infinite Challenge's Jads to come: { at: cycle, index: tile in the layout }. */
    this.respawns = [];
    this.waves = [];
    /** Wave creatures standing still until their time: { at: cycle, npc }. */
    this.holding = [];
  }

  /** The challenge's tiles: the Infinite Challenge uses the Sixth's. */
  layout() {
    return Common.data.arena.layouts[Math.min(this.number, Common.SIX) - 1];
  }

  spawnJads() {
    this.startTick = Common.cycle();
    const layout = this.layout();
    for (let index = 0; index < layout.length; index++) this.spawnJad(index, layout[index][3]);
    if (this.number === Common.SPECIAL && this.jads.length) this.spawnWave(0);
  }

  /** Fixed corner spawns from rsprox237/1161; these are not the Jad's healer tiles. */
  spawnWave(number) {
    const { api, data, ids } = Common;
    for (const [name, x, y, face] of data.special.waves[number] ?? []) {
      const npc = api.spawnNpc({ id: ids.npcs[name], x, y, z: 0, face, owner: this.player, wanderRadius: 0 });
      if (!npc) continue;
      npc.__skipDefaultRespawn = true;
      this.spawned.push(npc);
      this.area.add(npc);
      // rsprox 237/1001311: a wave stands about 20 ticks before it first attacks or walks.
      this.holding.push({ npc, at: Common.cycle() + WAVE_HOLD_TICKS });
    }
  }

  spawnJad(index, attackDelay) {
    const { api, ids } = Common;
    const [x, y, face] = this.layout()[index];
    const npc = api.spawnNpc({ id: ids.npcs.jad, x, y, z: 0, owner: this.player, wanderRadius: 0, face });
    if (!npc) return;
    npc.__skipDefaultRespawn = true;
    npc.__tkrChallenge = this;
    if (this.number === Common.SPECIAL) {
      const { hitpoints, name, combatLevel } = Common.data.special;
      npc.setTypeCustomisation({ name, combatLevel });
      npc.setCombatOverride(unbound(npc));
      npc.setMaxHitpoints(hitpoints);
      npc.setHitpoints(hitpoints);
    }
    if (this.infinite && Common.leagueOf(this.player)) npc.setCombatOverride({ attackSpeed: Common.data.infinite.leagueAttackTicks });
    this.spawned.push(npc);
    this.area.add(npc);
    npc.getCombat().setAttackDelay(attackDelay);
    npc.getCombat().attack(this.player);
    this.jads.push({ npc, index, healers: [], called: false });
  }

  /** Open tiles round the Jad, `spawnDistance` tiles out from its footprint. */
  healerTiles(jad) {
    const { core, data } = Common;
    const at = jad.getLocation();
    const size = jad.getSize?.() ?? 5;
    const [near, far] = data.healers.spawnDistance;
    const tiles = [];
    for (let dx = -far; dx < size + far; dx++) {
      for (let dy = -far; dy < size + far; dy++) {
        const out = Math.max(-dx, dx - size + 1, -dy, dy - size + 1);
        if (out < near || out > far) continue;
        const tile = at.transform(dx, dy);
        if (!core.RegionManager.blocked(tile, this.area)) tiles.push(tile);
      }
    }
    return tiles;
  }

  spawnHealers(entry) {
    const { api, data, ids } = Common;
    const tiles = this.healerTiles(entry.npc);
    for (let index = 0; index < data.healers.perJad && tiles.length > 0; index++) {
      const [tile] = tiles.splice(Common.randomInt(0, tiles.length - 1), 1);
      const healer = api.spawnNpc({ id: ids.npcs.healer, x: tile.getX(), y: tile.getY(), z: 0, owner: this.player, wanderRadius: 0 });
      if (!healer) continue;
      healer.__skipDefaultRespawn = true;
      healer.__tkrChallenge = this;
      this.spawned.push(healer);
      this.area.add(healer);
      entry.healers.push(healer);
    }
  }

  /**
   * Yt-HurKot: at half health, once. Each walks to the nearest tile beside the Jad (a side, not a
   * corner) and heals as it gets there, then every 4 ticks on its own count - full or not, as
   * recorded. Once the player's hit on it lands it goes for the player, stays on them however its
   * own combat lapses, and never heals again.
   */
  tendHealers(entry) {
    const { core, data } = Common;
    const { npc: jad } = entry;
    entry.healers = entry.healers.filter((healer) => healer.getHitpoints() > 0 && healer.isRegistered());
    const max = jad.getMaxHitpoints?.() ?? jad.getDefinition().getHitpoints();
    if (!entry.called && jad.getHitpoints() <= max / 2) {
      entry.called = true;
      this.spawnHealers(entry);
    }
    const now = Common.cycle();
    for (const healer of entry.healers) {
      if (healer.getCombat().getTarget() != null || now >= (healer.__tkrDrawnAt ?? Infinity)) healer.__tkrDrawn = true;
      if (healer.__tkrDrawn) {
        // Drawn off for good: back onto the player whenever its own combat lets go.
        if (healer.getCombat().getTarget() !== this.player) healer.getCombat().attack(this.player);
        continue;
      }
      const [x, y] = besideJad(healer.getLocation(), jad);
      if (healer.getLocation().getX() !== x || healer.getLocation().getY() !== y) {
        core.PathFinder.calculateWalkRoute(healer, x, y);
        continue;
      }
      if (healer.__tkrNextHeal === undefined) healer.getMovementQueue?.().reset();
      if (now < (healer.__tkrNextHeal ?? now)) continue;
      healer.__tkrNextHeal = now + data.healers.healTicks;
      healer.setMobileInteraction(jad);
      healer.performAnimation(new core.Animation(data.healers.healAnim));
      jad.performGraphic(core.Graphic.atHeight(data.healers.healGraphic, data.healers.healGraphicHeight));
      const missing = max - jad.getHitpoints();
      if (missing > 0) jad.heal(Math.min(missing, Common.randomInt(data.healers.healMin, data.healers.healMax)));
    }
  }

  tick() {
    if (this.over || this.startTick === -1) return;
    const player = this.player;
    if (!inventoryEmpty(player)) this.emptyInventory = false;
    for (const entry of [...this.jads]) {
      if (entry.npc.getHitpoints() <= 0 || !entry.npc.isRegistered()) {
        entry.healers.forEach((healer) => removeNpc(healer));
        this.jads = this.jads.filter((other) => other !== entry);
        this.kills++;
        if (this.number === Common.SPECIAL) this.unboundDeath();
        if (this.infinite) this.respawns.push({ at: Common.cycle() + Common.data.infinite.respawnTicks, index: entry.index });
        continue;
      }
      if (entry.npc.getCombat().getTarget() !== player) entry.npc.getCombat().attack(player);
      // The engine refills an NPC not hit for 20 seconds by a tenth a tick, fighting or not: a Jad
      // left alone while the others (or its healers) were fought was back to full in a few ticks.
      entry.npc.getCombat().getLastAttack().reset();
      this.tendHealers(entry);
    }
    const engage = this.holding.filter((held) => Common.cycle() >= held.at);
    this.holding = this.holding.filter((held) => Common.cycle() < held.at);
    for (const { npc } of engage) if (npc.isRegistered() && npc.getHitpoints() > 0) npc.getCombat().attack(player);
    const dueWaves = this.waves.filter((wave) => Common.cycle() >= wave.at);
    this.waves = this.waves.filter((wave) => Common.cycle() < wave.at);
    for (const wave of dueWaves) this.spawnWave(wave.number);
    if (this.infinite) {
      const now = Common.cycle();
      const due = this.respawns.filter((respawn) => now >= respawn.at);
      this.respawns = this.respawns.filter((respawn) => now < respawn.at);
      for (const respawn of due) this.spawnJad(respawn.index, Common.data.infinite.respawnAttackTicks);
      return;
    }
    if (this.jads.length === 0 && this.endAt === -1) {
      this.wonAt = Common.cycle();
      this.endAt = this.wonAt + Common.data.win.outsideTicks;
      hooks.lastJadDown(player, this);
    }
    // A player going down to a last hit in flight is left to the death path, which counts the win.
    if (dying(player)) return;
    if (this.wonAt === -1) return;
    const since = Common.cycle() - this.wonAt;
    if (since >= Common.data.win.linesTicks) darken(player, this);
    if (since >= Common.data.win.minimapOffTicks) setMinimap(player, this, false);
    if (Common.cycle() >= this.endAt) complete(player);
  }

  unboundDeath() {
    if (this.kills <= 5) this.waves.push({ number: this.kills, at: Common.cycle() + Common.data.special.waveDelayTicks });
    // A survivor dying on the same tick is not revived.
    const alive = this.jads.filter(({ npc }) => npc.getHitpoints() > 0 && npc.isRegistered());
    if (this.kills !== 5 || alive.length !== 1) return;
    const [{ npc }] = alive;
    npc.setHitpoints(Common.data.special.hitpoints);
    npc.setCombatOverride(unbound(npc, Common.data.special.lastAttackSpeed));
  }

  /** Ticks from the Jads' arrival to the last one's death (or to now). */
  elapsedTicks() {
    if (this.startTick === -1) return 0;
    return (this.wonAt === -1 ? Common.cycle() : this.wonAt) - this.startTick;
  }

  dealt(target, style, delay = 0) {
    if (style !== "MELEE") this.nonMelee = true;
    // A healer the player hits (or splashes) is drawn off once the hit lands (rsprox: it heals
    // until then), whatever its own combat makes of it.
    if (target?.__tkrChallenge === this && target.getId?.() === Common.ids.npcs.healer) {
      // As CombatFactory.addPendingHit: NPCs process before players, so a hit on an NPC lands
      // one tick after its delay (hitProcessingDelay).
      const lands = Common.cycle() + delay + 1;
      target.__tkrDrawnAt = Math.min(target.__tkrDrawnAt ?? lands, lands);
    }
    if (!target?.__tkrChallenge || target.getId?.() !== Common.ids.npcs.jad) return;
    if (!this.styles.has(target)) this.styles.set(target, new Set());
    this.styles.get(target).add(style);
  }

  /** Every Jad and healer it spawned, its hits still in flight cancelled with it. */
  destroy() {
    this.waves = [];
    this.over = true;
    const { TaskManager } = Common.core;
    for (const npc of this.spawned) TaskManager.cancelTasks(npc);
    for (const entry of this.jads) entry.healers.forEach((healer) => removeNpc(healer));
    this.area.destroy();
  }

  /** The arena copy without the Inferno's rocky supports (none in the challenges). */
  clearSupports() {
    const { GameObject, ObjectManager } = Common.core;
    for (const [id, x, y] of Common.data.arena.supports) {
      ObjectManager.deregister(new GameObject(id, Common.toLocation([x, y]), 10, 0, this.area), true);
    }
  }
}

function dying(player) {
  return player.isDyingReturn?.() === true || player.getHitpoints?.() <= 0;
}

function inventoryEmpty(player) {
  const items = player.getInventory?.()?.getItems?.() ?? [];
  return items.every((item) => !item || (item.getId?.() ?? -1) < 0 || (item.getAmount?.() ?? 0) <= 0);
}

function removeNpc(npc) {
  if (npc?.isRegistered?.()) Common.api.removeNpc(npc);
}

function defineArea() {
  const { PrivateArea, Boundary } = Common.core;
  const [minX, maxX, minY, maxY] = Common.data.arena.bounds;
  ChallengeArea = class TzHaarKetRakChallenge extends PrivateArea {
    constructor(challenge) {
      super([new Boundary(minX, maxX, minY, maxY, 0)]);
      this.challenge = challenge;
    }

    getName() {
      return "TzHaar-Ket-Rak's Challenge";
    }

    destroy() {
      if (this.isDestroyed?.() === true) return;
      const { World } = Common.core;
      const addQueue = World.getAddNPCQueue();
      const removeQueue = World.getRemoveNPCQueue();
      for (const entity of this.entities ?? []) {
        if (!entity?.isNpc?.()) continue;
        const npc = entity.getAsNpc();
        for (let i = addQueue.indexOf(npc); i !== -1; i = addQueue.indexOf(npc)) addQueue.splice(i, 1);
        if (npc.isRegistered?.() && !removeQueue.includes(npc)) removeQueue.push(npc);
      }
      super.destroy();
    }

    /** The challenge runs on the player's tick. */
    process(mobile) {
      if (mobile === this.challenge.player) this.challenge.tick();
    }

    postLeave(mobile, logout) {
      if (mobile?.isPlayer?.() && mobile === this.challenge.player && !this.challenge.over) {
        fail(mobile, { logout });
      }
      super.postLeave(mobile, logout);
    }

    /** A wave stands still until its hold ends: engine aggression must not pull it in early. */
    npcAggression(player, npc) {
      return this.challenge.holding.some((held) => held.npc === npc) ? false : null;
    }

    canTeleport() {
      return null;
    }

    isMulti() {
      return true;
    }
  };
}

function challengeOf(player) {
  const challenge = player?.getAttribute?.(CHALLENGE_ATTRIBUTE);
  return challenge instanceof Challenge && !challenge.over ? challenge : null;
}

/** Out by TzHaar-Ket-Rak, the copy gone. */
function end(player) {
  const challenge = player.getAttribute?.(CHALLENGE_ATTRIBUTE);
  player.setAttribute?.(CHALLENGE_ATTRIBUTE, null);
  if (!(challenge instanceof Challenge)) return null;
  challenge.over = true;
  if (player.getArea?.() === challenge.area) {
    challenge.area.leave(player, false);
    if (player.getArea?.() === challenge.area) player.setArea(null);
  }
  challenge.destroy();
  release(player, challenge);
  if (challenge.landed) Common.sendVarbit(player, "inInferno", 0);
  // A won one's screen stays dark, and the player held, until `lighten` and the reward.
  if (!challenge.ending) Common.closeFade(player);
  endMusic(player, challenge);
  player.getCombat?.().reset?.();
  player.moveTo(Common.toLocation(Common.data.outside));
  return challenge;
}

/** The completion's lines and jingle, once. */
function tellWin(player, challenge) {
  if (challenge.told) return;
  challenge.told = true;
  hooks.announce(player, challenge);
  winMusic(player, challenge);
}

/**
 * The lines come with the fade to black (rsprox 237/01151 t451, 237/01141, 237/01161, 227/00091 and others, all 51
 * recorded endings): the player held, out of prayer, cured of disease, and every level, Hitpoints and Prayer back to where it rests.
 */
function darken(player, challenge) {
  if (challenge.ending) return;
  challenge.ending = true;
  if (challenge.landed) Common.sendVarbit(player, "inInferno", 0);
  challenge.landed = false;
  player.getMovementQueue?.()?.setBlockMovement(true).reset();
  tellWin(player, challenge);
  Common.fade(player, true);
  Common.restoreLevels(player);
}

/** The screen and the minimap back, the tick after the move. */
function lighten(player, challenge) {
  if (player.isRegistered?.() === false) return;
  setMinimap(player, challenge, true);
  Common.fade(player, false);
}

/** The staged ending's way out: outside in the dark, then the light, then the reward and his talk. */
function complete(player) {
  const challenge = end(player);
  if (!challenge) return;
  Common.later(1, () => lighten(player, challenge));
  hooks.completed(player, challenge, { dark: true });
}

/** Out early - unless the last Jad was already down, which still counts as the win. */
function fail(player, { logout = false, died = false } = {}) {
  const staged = player.getAttribute?.(CHALLENGE_ATTRIBUTE);
  if (staged instanceof Challenge && staged.ending) {
    // Out of the staged ending before its time (a logout, a death): nothing of it is left on the player.
    staged.ending = false;
    setMinimap(player, staged, true);
    player.getMovementQueue?.()?.setBlockMovement(false);
  }
  if (staged instanceof Challenge && staged.result) tellWin(player, staged);
  const challenge = end(player);
  if (!challenge) return;
  if (challenge.result) {
    hooks.completed(player, challenge, { logout });
  } else {
    if (!logout) Common.refreshInterface(player);
    hooks.failed(player, challenge, { logout, died });
  }
}

/**
 * Why the player can't take on challenge n (the Infinite Challenge, 7, needs the Sixth), or null. In a league the third
 * challenge and beyond need no Inferno (Wiki, TzHaar-Ket-Rak's Challenges: "In the Trailblazer Reloaded League, Raging
 * Echoes League, and Demonic Pacts League ... completion of the Inferno was not required to access the third challenge
 * and beyond"), so the Sixth, and with it the League-only Challenge, can be reached.
 */
function refusal(player, number) {
  const previous = number === Common.SPECIAL ? Common.SIX : number - 1;
  if (number > 1 && Common.completions(player, previous) === 0) return "needPrevious";
  if (number >= Common.data.infernoChallenge && !Common.defeatedZuk(player) && !Common.inLeague(player)) return "needZuk";
  return null;
}

function start(player, number) {
  if (challengeOf(player)) return null;
  if (player.getMovementQueue?.()?.isMovementBlocked?.()) return null;
  const reason = refusal(player, number);
  if (reason) {
    hooks.refused(player, number, reason);
    return null;
  }
  if (Entering.refused(player)) return null;
  const { data } = Common;
  const challenge = new Challenge(player, number);
  player.setAttribute(CHALLENGE_ATTRIBUTE, challenge);
  player.sendMessage(Common.message("enter", { ordinal: Common.ordinal(number) }));
  Common.fade(player, true);
  // Held still, and busy until `readyTicks`; clicks made on that tick are still dropped.
  player.getMovementQueue?.()?.setBlockMovement(true).reset();
  Common.setBusy(player, true);
  challenge.staging = true;
  startMusic(player, challenge);
  const live = () => challengeOf(player) === challenge;
  Common.later(data.arena.minimapOffTicks, () => {
    if (live()) setMinimap(player, challenge, false);
  });
  Common.later(data.arena.landTicks, () => {
    if (live()) land(player, challenge);
  });
  Common.later(data.arena.fadeInTicks, () => {
    if (!live()) return;
    setMinimap(player, challenge, true);
    Common.fade(player, false);
  });
  Common.later(data.arena.readyTicks, () => {
    if (!live()) return;
    Common.setBusy(player, false);
    Common.closeFade(player);
  });
  Common.later(data.arena.releaseTicks, () => {
    if (live()) release(player, challenge);
  });
  Common.later(data.music.arenaTicks, () => {
    if (live()) arenaMusic(player, challenge);
  });
  Common.later(data.arena.jadTicks, () => {
    if (live()) challenge.spawnJads();
  });
  return challenge;
}

/**
 * Silent from the pick, in Area mode (rsprox 237/01151 ticks 164-181). Until the 11 February 2026 update (in revision 236) varp 18 (musicplay) said 1 for Area
 * mode, so the older recordings are in Area mode too.
 */
function startMusic(player, challenge) {
  if (Common.ownSong(player)) return;
  challenge.ownMusic = true;
  challenge.silent = true;
  Common.holdMusic(player, true);
  Common.silence(player);
}

function arenaMusic(player, challenge) {
  if (!challenge.silent) return;
  challenge.silent = false;
  Common.holdMusic(player, false);
  // Switched to another mode meanwhile: that mode picks the music up again by itself.
  if (!Common.ownSong(player)) Common.playSong(player, Common.data.music.arena, Common.data.music.arenaFades);
}

/**
 * With the completion lines: silence and the victory jingle, and no other song until the player is outside (rsprox 227/00228
 * tick 79, 237/01151 tick 451, both in Area mode). On Single or Shuffle the jingle alone, and the player's song after it.
 */
function winMusic(player, challenge) {
  if (!Common.ownSong(player)) {
    challenge.ownMusic = true;
    Common.holdMusic(player, true);
    Common.silence(player, Common.data.music.arenaFades);
  }
  player.getPacketSender().sendJingle(Common.data.music.victoryJingle);
}

/** Outside again: the city's track, in place of the arena's or the silence. */
function endMusic(player, challenge) {
  if (!challenge.ownMusic) return;
  challenge.silent = false;
  Common.holdMusic(player, false);
  if (!Common.ownSong(player)) Common.playSong(player, Common.data.music.outside);
}

/** The minimap goes dark while the screen fades. */
function setMinimap(player, challenge, shown) {
  if (challenge.minimapHidden === !shown) return;
  challenge.minimapHidden = !shown;
  Common.sendVarbit(player, "minimap", shown ? 0 : Common.data.arena.minimapOff);
}

/** The end of the staged entry, or of a challenge left during it. */
function release(player, challenge) {
  if (!challenge.staging) return;
  challenge.staging = false;
  setMinimap(player, challenge, true);
  Common.setBusy(player, false);
  player.getMovementQueue?.()?.setBlockMovement(false);
}

/** Into the arena copy, facing south with the landing animation, as recorded. */
function land(player, challenge) {
  const { core, data } = Common;
  const [x, y] = data.arena.player;
  player.moveTo(new core.Location(x, y, 0));
  const current = player.getArea?.();
  if (current && current !== challenge.area) current.leave(player, false);
  challenge.area.enter(player);
  challenge.clearSupports();
  challenge.landed = true;
  Common.sendVarbit(player, "inInferno", 1);
  // The held area music would have unlocked its track here.
  if (challenge.silent) Common.api.emitCustomEvent("music:unlock-track", { player, trackId: data.music.arena });
  player.setPositionToFace?.(new core.Location(x, y - 1, 0));
  player.performAnimation?.(new core.Animation(data.arena.landSeq));
}

// --- Hooks ---------------------------------------------------------------------------------------

/**
 * A death in here prints "You have been defeated!" instead of "Oh dear, you are dead!", with the
 * usual jingle (rsprox_transcripts/227/00091.txt, 227/04308.txt, 237/01141.txt).
 */
function defeatedLine(event) {
  if (challengeOf(event.player)) event.message = DEFEATED_MESSAGE;
}

/**
 * Death: nothing lost, back outside with the failure line - unless every Jad was already down,
 * which still counts as the win (as the Inferno counts falling after TzKal-Zuk).
 */
function onDeath(event) {
  const challenge = challengeOf(event.player);
  if (!challenge) return;
  event.handled = true;
  fail(event.player, { died: true });
}

function keepItems(event) {
  if (challengeOf(event.player)) event.shouldDrop = false;
}

function noTeleport(event) {
  if (!challengeOf(event.player)) return;
  event.player.sendMessage(Common.data.messages.noTeleport);
  event.allow = false;
}

/** The arena's cave exit (the Inferno's own handler steps aside outside an Inferno run). */
function exitCave({ player }) {
  if (!challengeOf(player)) return false;
  fail(player);
  return true;
}

function leaveWorld({ player }) {
  if (challengeOf(player)) fail(player, { logout: true });
}

/** A server stop saves without a logout: a win whose lines are still to come has its tasks in that save. Called off, the lines follow. */
function serverStops() {
  for (const player of Common.core.World.getPlayers()) {
    const challenge = challengeOf(player);
    if (challenge?.result) hooks.completeTasks(player, challenge);
  }
}

/** "persistence:window-items": a save has the TokKul that leaving now would pay, a server stop's too (no logout runs then). */
function savedTokkul({ player, items }) {
  const challenge = challengeOf(player);
  const tokkul = challenge ? hooks.owed(player, challenge) : 0;
  if (tokkul > 0) items.push(new Common.core.Item(Common.ids.objs.tokkul, tokkul));
}

function dealt({ player, target, hit }) {
  const challenge = challengeOf(player);
  // CombatType is a numeric enum: its reverse mapping gives the name.
  if (challenge) challenge.dealt(target, String(Common.core.CombatType[hit?.getCombatType?.()] ?? ""), hit?.getDelay?.() ?? 0);
}

function attach(api, handlers) {
  hooks = { ...hooks, ...handlers };
  defineArea();
  api.onPlayerBeforeDeath(defeatedLine);
  api.onPlayerDeath(onDeath);
  api.onShouldDropItemsOnDeath(keepItems);
  api.onCanTeleport(noTeleport);
  api.onObjectFirstClick(Common.ids.locs.exit, exitCave);
  api.onObjectSecondClick(Common.ids.locs.exit, exitCave);
  api.onPlayerLogout(leaveWorld);
  api.onPlayerDisconnect(leaveWorld);
  api.onServerShutdown(serverStops);
  api.onCustomEvent("persistence:window-items", savedTokkul);
  api.onPlayerDealtDamage(dealt);
}

module.exports = {
  attach, start, refusal, challengeOf, complete, fail, end, Challenge, inventoryEmpty, CHALLENGE_ATTRIBUTE,
  defeatedLine, onDeath, keepItems, noTeleport, exitCave, leaveWorld, dealt,
  _defineArea: defineArea,
};
