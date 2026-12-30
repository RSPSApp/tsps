"use strict";

/**
 * One player's run of the Colosseum: the arena, Minimus between waves, the intermission
 * screen, the waves and how a run ends.
 *
 * Capture (lobby to the start of wave 1):
 * - Arriving: the player lands at (1824, 3094) and walks north to (1824, 3101), five tiles short
 *   of Minimus, who (12808) appears at (1824, 3106) with anim 10862 and says "A [rank]
 *   approaches!", then "Let me know when you want to begin." three ticks later. The seated
 *   Sol Heredit (12827) waits at (1823, 3123) on a blocking loc, and the arena is multi-way.
 * - Start-wave opens interface 865 (script 4931: the waves done and the three modifier keys
 *   offered); its buttons 15-17 pick one (varbit 9788) and 41 confirms. Confirming sets varp 4135
 *   to the modifier's Glory, the modifier's tier varbit, and the wave starts five ticks later:
 *   the highest-wave varbit, the start time (varp 4133) and the "Wave: 1" message, with the trio
 *   and the shaman playing anim 10861 as they appear.
 * RSProx 237/01150 t12186-12203 and 234/03285 t10555-10558: Minimus and the modifier
 * screen return together three ticks after the wave, with prayers turned off.
 */

const Shared = require("./Shared.Colosseum");
const Waves = require("./Waves.Colosseum");
const Enemies = require("./Enemies.Colosseum");
const Effects = require("./ModifierEffects.Colosseum");
const Hazards = require("./Hazards.Colosseum");
const Sol = require("./SolHeredit.Colosseum");
const Rewards = require("./Rewards.Colosseum");
const EchoSol = require("./Echo.Colosseum");
const { ModifierSet, byKey } = require("./Modifiers.Colosseum");
const CombatAchievements = require("./CombatAchievements.Colosseum");
const Scoreboard = require("./Scoreboard.Colosseum");
const { sendBossKillCount } = require("../../interface/BossKillCount.plugin");
const { blockNow } = require("../../combat/effects/DinhsBulwark.EquipmentEffects");

const ATTR_RUN = "colosseum:run";
const WAVE_START_DELAY = 5;
const WAVE_RETURN_TICKS = 3;
const ALL_PRAYERS_ACTIVE = 4101;
/** RSProx 237/01150 t25440-25449 and t14991-15002: Minimus comes out a tick before the chest. */
const SOL_REWARD_TICKS = 8;
const SOL_VOLATILITY_REWARD_TICKS = 10;
/**
 * Capture: the seated Sol Heredit is 27 tiles from the player at the far end of the arena and never
 * leaves the client, so the arena needs a view distance of at least that (the client's own is 15).
 */
const NPC_VIEW_DISTANCE = 32;
/** The client's normal health overlay, which live does not show for the Colosseum's enemies. */
const STANDARD_HUD_DISABLED_VARBIT = 12390;
const SECOND_GREETING_DELAY = 3;
const MINIMUS_SPAWN_ANIM = 10862;
const HUMAN_SPAWN_ANIM = 10861;
/** Capture: the reinforcements and the Manticore appear with their own spawn animation. */
const JAGUAR_SPAWN_ANIM = 10862;
const MINOTAUR_SPAWN_ANIM = 10845;
const MANTICORE_SPAWN_ANIM = 10871;
/** The intermission screen's three offer slots: varps if4, if5 and if6 (capture). */
const OFFER_VARPS = [264, 265, 266];
const OP1 = 1 << 1;
/** The lobby's own track (capture: 811, civitas_illa_fortis_2, on the way out). */
const LOBBY_TRACK = 811;
/** Interface 865's clickable lists (capture: if_setevents on open). */
const INTERMISSION_EVENTS = [[8, 0, 3], [39, 0, 3], [34, 0, 26], [37, 0, 30]];
/** Live's plain game message when Minimus is clicked with a between-wave choice still pending. */
const CHOICE_WARNING = "You must make a choice before continuing!";

/** The arena's map region: x 1806-1842 and y 3088-3128 -> (28 << 8) | 48. */
const ARENA_REGION = (28 << 8) | 48;

const runs = new Map();
let ArenaClass = null;

function arenaClass() {
  if (ArenaClass) return ArenaClass;
  const { PrivateArea, Boundary } = Shared.core();
  ArenaClass = class ColosseumArena extends PrivateArea {
    constructor() {
      const { minX, maxX, minY, maxY } = Shared.ARENA;
      super([new Boundary(minX, maxX, minY, maxY, 0)]);
      this.run = null;
    }

    getName() {
      return "Fortis Colosseum";
    }

    /**
     * The run's NPCs fight only the player whose run it is, and the seated Sol Heredit, his gib
     * and Minimus are scenery. null: no opinion, the usual rules decide.
     */
    canAttack(attacker, target) {
      const run = this.run;
      const npc = attacker.__colosseumRun ? attacker : target;
      if (!run || npc.__colosseumRun !== run) return null;
      const other = npc === attacker ? target : attacker;
      if (other.isPlayer?.() && other !== run.player) return false;
      return npc === run.sol || npc === run.minimus || npc === run.solGib ? false : null;
    }

    isMulti() {
      return true;
    }

    /**
     * Live sends the arena as a REBUILD_REGION scene whose 192 chunks (region 7216, planes 0-2) map
     * to themselves (R1 t15), so the client is in an instanced region. The Fortis Colosseum
     * RuneLite plugin's `inColosseum` is `client.isInInstancedRegion() && region == 7216`: a plain
     * cache-map scene reads as outside.
     */
    identityInstanceRegions() {
      return [ARENA_REGION];
    }

    /**
     * Capture (R1 t12-45): the arena plays no track of its own - the entry click leaves silence,
     * and nothing sounds until the run's first wave sends the Colosseum track. The generated
     * music-areas map the building to that track, so without this the client anchors its playback
     * at the arena entry: a player who waits before wave 1 then hears the track run out around
     * wave 4-5, because the run's own 552-tick refresh is anchored on wave 1. Silence here keeps the client and the refresh chain on the same anchor.
     */
    getMusicTrack() {
      return Shared.MUSIC.SILENCE;
    }

    allowSummonPet() {
      return false;
    }

    /**
     * Leaving the arena any way but through Minimus (a teleport, a logout) ends the run. A dying player moved out by
     * another death hook (Death's Office on a first death) has died.
     */
    postLeave(mobile, logout) {
      const run = this.run;
      if (mobile.isPlayer?.() && run?.player === mobile.getAsPlayer()) {
        run.end(run.dying ? "death" : logout ? "logout" : "teleported", { fromArea: true });
      } else if (run && mobile.isNpc?.() && run.npcs.has(mobile)) {
        // Capture: the wave-completed message lands on the tick of the last enemy's del, which
        // this hook sees synchronously (the death task leaves the area as it removes the NPC).
        // Under Volatility the explosion is that same del tick (R2), so it goes here too -
        // Run.tick's unregistered fallback never sees a del: this hook has already taken the
        // NPC out of run.npcs before any later tick could observe it.
        run.npcs.delete(mobile);
        const kind = Enemies.kindOf(mobile.getId());
        if (kind !== "sol") Hazards.enemyLeft(run, mobile, kind);
        if (run.stage === "wave" && run.npcs.size === 0) run.completeWave();
      }
      super.postLeave(mobile, logout);
    }

    /**
     * Runs after the player's input, like any area's process: the triple's prayer reads have to see
     * the clicks of their own tick, and tasks run before the players do.
     */
    process(mobile) {
      super.process(mobile);
      if (this.run && mobile === this.run.player) Shared.flushAfterInput(this.run);
    }
  };
  return ArenaClass;
}

function cycle() {
  return Shared.core().World.getProcessCycle();
}

/** A tick count as the game prints it: 0.6s a tick, m:ss.hh. */
function timeOf(ticks) {
  const seconds = ticks * 0.6;
  const minutes = Math.floor(seconds / 60);
  const rest = (seconds % 60).toFixed(2).padStart(5, "0");
  return `${minutes}:${rest}`;
}

/**
 * The wave-completed line, word for word as the public captures have it
 * (rsprox.net 1239 t93: "Wave 1 completed! Wave duration: <col=ff3045>0:12.60</col>").
 */
function completedLine(wave, ticks) {
  return `Wave ${wave} completed! Wave duration: @mes_hl_red@${timeOf(ticks)}</col>`;
}

/**
 * Wave 12's second line: the run's total against the player's best, which is the same number as
 * the wave line's and the one the scoreboard keeps (`Scoreboard.ATTR.BEST`). Live's wording, with
 * the best in plain text: "... </col>. Personal best: 4:54.00" or "... </col> (new personal best)".
 */
function runDurationLine(ticks, best) {
  if (!best || ticks < best) return `Colosseum duration: @mes_hl_red@${timeOf(ticks)}</col> (new personal best)`;
  return `Colosseum duration: @mes_hl_red@${timeOf(ticks)}</col>. Personal best: ${timeOf(best)}`;
}

function savePlayer(player) {
  try {
    Shared.core().GameConstants.PLAYER_PERSISTENCE?.save(player, "colosseum");
  } catch (error) {
    console.warn("[colosseum] save failed", error);
  }
}

function freeTile(area, x, y) {
  const { RegionManager } = Shared.core();
  return (RegionManager.getClipping(x, y, 0, area) & RegionManager.BLOCKED_MASK) === 0;
}

class ColosseumRun {
  constructor(player, { random = Math.random, echoToken = null } = {}) {
    this.player = player;
    /** Raging Echoes' Echo Sol Heredit: the echo-boss session's token (Echo.Colosseum), or null for the normal run. */
    this.echoToken = echoToken;
    this.random = random;
    this.area = new (arenaClass())();
    this.area.run = this;
    this.modifiers = new ModifierSet();
    /** Waves cleared so far; the next wave is this + 1. */
    this.wave = 0;
    this.stage = "intermission";
    this.offered = [];
    this.offerWave = null;
    this.intermissionBusyTask = null;
    this.npcs = new Set();
    this.waveStart = 0;
    this.waveTicks = 0;
    /** Every wave's time added up, the run's total (the speed tasks'). */
    this.totalTicks = 0;
    this.reinforced = false;
    this.minimus = null;
    this.sol = null;
    this.timer = null;
    /** The modifiers' swarms, orb and totems: never counted towards clearing a wave. */
    this.hazards = new Set();
    this.bees = [];
    this.solarflare = null;
    this.totems = new Map();
    this.sand = new Map();
    this.doomStacks = 0;
    /** The reset line is owed on the next wave's start tick (capture). */
    this.doomResetPending = false;
    this.waveDamage = 0;
    /** Wave 12: Sol Heredit's fight, and the gladiators' barricade. */
    this.solFight = null;
    this.solGib = null;
    this.barricade = [];
    /** The loot so far and this run's Glory. */
    this.loot = null;
    this.glory = 0;
    /** The view distance and the client's normal-health-overlay setting, put back when the run ends. */
    this.previousNpcViewDistance = null;
    this.previousStandardHud = 0;
    /** Whether the Colosseum track has been started this run (wave 1 sends it without fades). */
    this.trackPlayed = false;
    /** Ticks until the track's periodic silence-and-restart (Shared.MUSIC_REFRESH_TICKS). */
    this.refreshIn = 0;
    this.chest = null;
    /** A death has the player (Arena's player:death-held). */
    this.dying = false;
    /** The Sol landing cutscene has faded the screen out (cleared by the landing, or by end()). */
    this.faded = false;
    /** The first visit's establishing shot holds the camera (Sol.shot; released by the jump or end()). */
    this.solShot = false;
    runs.set(player, this);
  }

  // ---------------------------------------------------------------- arrival

  /** Into the arena: Sol on his seat, Minimus to greet, and the run's vars cleared. */
  enter() {
    const player = this.player;
    savePlayer(player);
    player.setAttribute(ATTR_RUN, true);
    this.previousNpcViewDistance = player.getNpcViewDistance?.() ?? null;
    player.setNpcViewDistance?.(Math.max(this.previousNpcViewDistance ?? 0, NPC_VIEW_DISTANCE));
    // Live shows no normal health overlay for the arena's enemies: only Sol Heredit gets the boss bar.
    // Ours is a client setting, so the run's value is put back when it ends.
    this.previousStandardHud = player.getPacketSender().getVarbit(STANDARD_HUD_DISABLED_VARBIT) ?? 0;
    player.getPacketSender().sendVarbit(STANDARD_HUD_DISABLED_VARBIT, 1);
    this.resetVars();
    if (this.echoToken) Rewards.startEcho(this);
    else Rewards.start(this);
    this.area.enter(player);
    player.moveTo(Shared.loc(Shared.ARENA_START));
    Shared.api().emitCustomEvent("surge-potion:reset", { player });
    // Capture (R1 t15-22): the teleport faces up the column at Minimus, then a forced walk -
    // one tile a tick at walk speed, clicks locked out by the busy modal from the entrance click -
    // ends at (1824, 3101) on the same tick his second greeting clears the lock.
    player.setPositionToFace?.(Shared.loc(Shared.ARRIVAL_FACE));
    Shared.later(this, 1, () => {
      if (this.stage === "intermission" && this.wave === 0) {
        player.getMovementQueue().setClickRunOverride(false);
        Shared.core().PathFinder.calculateWalkRoute(player, Shared.ARRIVAL_WALK.x, Shared.ARRIVAL_WALK.y);
      }
    });
    this.seatSol();
    // Minimus joins mid-walk, at +4 (capture: add, spawn anim and greeting on the same tick);
    // his second greeting clears the arrival's busy lock at +7, as the walk ends (capture t22).
    Shared.later(this, 4, () => {
      if (this.stage !== "intermission" || this.wave !== 0) return;
      this.spawnMinimus(Shared.MINIMUS_START);
      const rank = Shared.rankOf(player);
      const greeting = `A ${rank} approaches!`;
      this.minimus?.forceChat(greeting);
      Shared.npcSay(player, "Minimus", greeting);
    });
    Shared.later(this, 4 + SECOND_GREETING_DELAY, () => {
      // The lock the entrance click set is cleared here even if the player confirmed early and
      // Minimus has already gone (confirm removes him a tick before this).
      if (this.stage !== "intermission" && this.stage !== "starting") return;
      if (this.minimus) {
        this.minimus.forceChat("Let me know when you want to begin.");
        Shared.npcSay(player, "Minimus", "Let me know when you want to begin.");
      }
      player.getPacketSender().setBusyModal(false);
    });
    this.timer = Shared.repeat(this, 1, () => this.tick());
    // An Echo run skips the waves and the modifiers: the fight begins as the arrival ends, as a confirmed wave does.
    if (this.echoToken) {
      this.wave = Shared.FINAL_WAVE - 1;
      this.stage = "starting";
      Shared.later(this, WAVE_START_DELAY, () => this.startWave());
    }
  }

  resetVars() {
    const sender = this.player.getPacketSender();
    sender.sendConfig(Shared.VARP.WAVE_START_TIME, 0)
      .sendConfig(Shared.VARP.WAVE_DAMAGE_TAKEN, 0)
      .sendConfig(Shared.VARP.LAST_MODIFIER_GLORY, 0)
      .sendConfig(Shared.VARP.LAST_WAVE_DURATION, 0)
      .sendConfig(Shared.VARP.TOTAL_DURATION, 0)
      .sendVarbit(Shared.VARBIT.SELECTED_MODIFIER, 0);
    this.modifiers.sync(this.player);
    this.syncStats();
  }

  /**
   * The account's lifetime Colosseum numbers, for the client's own copy of them. Live sends them in
   * the login varp dump - the first send of each recorded session reads the account's running total
   * (`old=527`, `old=774`, `old=192` in three captures) - which a transcript cannot show, so this
   * goes out on the arena's own tick instead. None of them is reset when a run ends, unlike the
   * wave's numbers above; the best Glory (4130) is the run's, sent when it is kept.
   */
  syncStats() {
    const player = this.player;
    const sender = player.getPacketSender();
    const count = (attribute) => Number(player.getAttribute(attribute)) || 0;
    sender.sendConfig(Shared.VARP.TOTAL_WAVES_COMPLETED, count(Scoreboard.ATTR.WAVES))
      .sendConfig(Shared.VARP.TOTAL_SOL_KILLS, count(Sol.ATTR.KILLS))
      .sendVarbit(Shared.VARBIT.KILLTIME_LATEST, count(Shared.ATTR.LAST_KILL))
      .sendVarbit(Shared.VARBIT.KILLTIME_BEST, count(Scoreboard.ATTR.BEST));
    Shared.syncGlory(player);
  }

  spawnNpc(id, { x, y }, options = {}) {
    const npc = Shared.api().spawnNpc({ id, x, y, z: 0, wanderRadius: 0, ...options });
    if (!npc) return null;
    npc.__skipDefaultRespawn = true;
    npc.__colosseumRun = this;
    this.area.add(npc);
    return npc;
  }

  seatSol() {
    const { GameObject, ObjectManager } = Shared.core();
    this.sol = this.spawnNpc(Shared.NPC.SOL_SEATED, Shared.SOL_SEAT);
    this.sol?.setFlag?.("combat:no-retaliate");
    ObjectManager.register(new GameObject(Shared.OBJECT.SOL_SEAT_BLOCKER, Shared.loc(Shared.SOL_SEAT), 10, 0, this.area), true);
  }

  spawnMinimus(tile, options) {
    const { Animation } = Shared.core();
    this.removeMinimus();
    this.minimus = this.spawnNpc(Shared.NPC.MINIMUS_ARENA, tile, options);
    this.minimus?.performAnimation(new Animation(MINIMUS_SPAWN_ANIM));
  }

  removeMinimus() {
    if (!this.minimus) return;
    // The player is facing Minimus from the Start-wave click, and Confirm removes him five ticks before the
    // wave. The facing the gateway sends names no fallback angle (south), so the client turned the
    // player south the moment Minimus left; live's carries the player's own angle and the facing
    // is reset at the wave's first step. Letting go of the facing in the tick he leaves (the reset
    // is read before the del) keeps the way the player stands.
    const player = this.player;
    if (player.getInteractingMobile?.() === this.minimus) player.setMobileInteraction?.(null);
    this.area.detach(this.minimus);
    Shared.api().removeNpc(this.minimus);
    this.minimus = null;
  }

  /** Minimus reappears on the tile directly north of the player (capture, 11 of 11 intermissions),
   *  and only steps aside to another side tile when the arena blocks that one. */
  minimusTileNearPlayer() {
    const at = this.player.getLocation();
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const x = at.getX() + dx;
      const y = at.getY() + dy;
      if (freeTile(this.area, x, y)) return { x, y };
    }
    return { x: at.getX(), y: at.getY() + 1 };
  }

  // ---------------------------------------------------------------- intermission

  /** Opens the same offer on the wave return and any subsequent Start-wave clicks. */
  openIntermission({ automatic = false, choiceWarning = false } = {}) {
    const player = this.player;
    if (this.stage !== "intermission" || this.dying) return;
    /**
     * Capture (R1 t1068, t3332, t3528; R2 t602; R6 t1131, t1591; R7 t1270,
     * 7 of 7 clicks on Minimus with a between-wave choice pending): the click is answered, on its
     * own tick and before the screen comes back, with the plain game message "You must make a
     * choice before continuing!" - six of the seven follow an inventory drink that closed the
     * screen, and the click is a `opnpc1` on him. The pre-wave-1 screen re-opens silently
     * (R1 t32, R7 t111), which is why the warning is between waves only.
     */
    if (choiceWarning && this.wave >= 1) player.sendMessage(CHOICE_WARNING);
    // The automatic return never re-sends an open screen; a Start-wave click does: the client may
    // have closed its copy (the X) before the server heard, and a click on Minimus must always
    // put the screen back.
    if (automatic && player.getInterfaceId() === Shared.INTERFACE.INTERMISSION) return;
    const sender = player.getPacketSender();
    const nextWave = this.wave + 1;
    if (this.offerWave !== nextWave) {
      this.offered = this.modifiers.offer(nextWave, this.random);
      this.offerWave = nextWave;
    }
    this.modifiers.sync(player);
    sender.sendVarbit(Shared.VARBIT.SELECTED_MODIFIER, 0);
    // Capture: the three offered modifiers are written to varps if4/if5/if6 as well as passed to the
    // interface's init script, which is how the client's own button scripts read the offer.
    OFFER_VARPS.forEach((varp, index) => sender.sendConfig(varp, this.offered[index] ?? 0));
    const values = Rewards.intermission(this);
    sender.sendInterface(Shared.INTERFACE.INTERMISSION);
    // Waves done, offer, loot values, and the bitmask of modifiers already taken.
    sender.sendClientScript(Shared.SCRIPT.INTERMISSION_INIT, this.wave, ...this.offered, ...values, this.modifiers.activeMask());
    for (const [component, from, to] of INTERMISSION_EVENTS) {
      sender.sendInterfaceFlagsRange((Shared.INTERFACE.INTERMISSION << 16) | component, from, to, OP1);
    }
    // Capture (all three live captures): not one player move inside an intermission window - a
    // route in flight when the screen opens stops ON the open tick. Live's client
    // cancels its route at the modal; the server must cancel the queue itself, because the busy
    // lock only refuses NEW clicks. Before wave 1 there is no lock at all (below), so the queue
    // must keep running too.
    if (this.wave >= 1) player.getMovementQueue()?.reset();
    // The lock is only between waves: a player can walk away from the pre-wave-1 screen on
    // live, so before the first wave the screen behaves like any interruptible modal - no busy,
    // and a world click closes it and walks. Live's wire shows the first window with busy set
    // (R1 t33), but every live first window confirmed within 8 ticks, so live never sampled a
    // click through it either way; leaving it unlocked is a choice.
    if (this.wave < 1) return;
    // RSProx 237/01150 t12189: the automatic return sets busy on the tick the screen opens.
    // t12401-12402: a Start-wave click sets it a tick later.
    this.intermissionBusyTask?.stop();
    this.intermissionBusyTask = null;
    if (automatic) {
      sender.setBusyModal(true);
      return;
    }
    this.intermissionBusyTask = Shared.later(this, 1, () => {
      this.intermissionBusyTask = null;
      if (this.stage === "intermission" && !this.dying && player.getInterfaceId() === Shared.INTERFACE.INTERMISSION) {
        sender.setBusyModal(true);
      }
    });
  }

  closeIntermission() {
    this.intermissionBusyTask?.stop();
    this.intermissionBusyTask = null;
    if (this.player.getInterfaceId() === Shared.INTERFACE.INTERMISSION) {
      this.player.getPacketSender().sendInterfaceRemoval();
    }
  }

  /**
   * A modifier button: the selection (varbit 9788), then the screen's own redraws - 4934 for
   * the three buttons' highlight and 4932 for Continue - as its click script 4938 runs them.
   */
  selectModifier(choice) {
    if (this.stage !== "intermission" || this.player.getInterfaceId() !== Shared.INTERFACE.INTERMISSION
      || choice < 1 || choice > this.offered.length) return;
    this.player.getPacketSender()
      .sendVarbit(Shared.VARBIT.SELECTED_MODIFIER, choice)
      .sendClientScript(Shared.SCRIPT.INTERMISSION_BUTTONS, ...this.offered, this.wave)
      .sendClientScript(Shared.SCRIPT.INTERMISSION_CONTINUE, this.wave);
  }

  /** Continue: the picked modifier is taken and the next wave starts five ticks later. */
  confirm() {
    if (this.stage !== "intermission" || this.dying || this.player.getInterfaceId() !== Shared.INTERFACE.INTERMISSION) return false;
    const sender = this.player.getPacketSender();
    const choice = sender.getVarbit(Shared.VARBIT.SELECTED_MODIFIER);
    const key = this.offered[choice - 1];
    if (key == null) return false;
    this.modifiers.add(key);
    this.offered = [];
    this.offerWave = null;
    this.modifiers.sync(this.player);
    Effects.picked(this);
    // Capture: the screen's continue sound on the confirm tick.
    Shared.sound(this.player, Shared.SOUND.MODIFIER_CONTINUE);
    sender.sendConfig(Shared.VARP.LAST_MODIFIER_GLORY, byKey(key)?.glory ?? 0)
      .sendVarbit(Shared.VARBIT.SELECTED_MODIFIER, 0);
    this.closeIntermission();
    this.removeMinimus();
    this.stage = "starting";
    // Capture (RSProx 237/01150 t12158-t12167): Confirm clears the busy lock and the player can
    // run during the five-tick gap - live's player ran seven tiles between the click and the
    // wave, so no lock comes back. The spawn points are drawn - the exclusion around the player
    // included - on the wave's own tick, from where the player stood at its start (the end of the
    // tick before): a player confirming on 1815,3108 who walks off has the first step land on the
    // wave tick, and the spawns still avoid 1815,3108. Every non-trio spawn of the 28 live waves with a
    // spawn is 5 or more tiles from that tile; read at the click, R3 w7 breaks the rule (3).
    Shared.later(this, WAVE_START_DELAY, () => this.startWave());
    return true;
  }

  // ---------------------------------------------------------------- waves

  startWave() {
    if (this.stage !== "starting") return;
    const player = this.player;
    const wave = this.wave + 1;
    this.stage = "wave";
    this.waveStart = cycle();
    this.waveTicks = 0;
    this.reinforced = false;
    this.waveDamage = 0;
    const sender = player.getPacketSender();
    if (wave > sender.getVarbit(Shared.VARBIT.HIGHEST_WAVE)) sender.sendVarbit(Shared.VARBIT.HIGHEST_WAVE, wave);
    sender.setBusyModal(false);
    sender.sendConfig(Shared.VARP.WAVE_START_TIME, this.waveStart).sendConfig(Shared.VARP.WAVE_DAMAGE_TAKEN, 0);
    // Capture: the track is re-sent at every wave start (wave 1 without fades, the rest fading out
    // and in), and wave 12 is announced by its own line instead of "Wave: 12". playSong keeps the
    // session's resumed-track bookkeeping in step, so a popup jingle resumes this track, not a stale one.
    if (!this.trackPlayed) {
      Shared.playSong(player, Shared.MUSIC.COLOSSEUM, Shared.MUSIC_NO_FADES);
      this.trackPlayed = true;
      // The song's length and a tick (rsprox 237/01194 ticks 275 and 825); from then on silence to silence.
      this.refreshIn = Shared.MUSIC_REFRESH_TICKS - 2;
    } else {
      Shared.playSong(player, Shared.MUSIC.COLOSSEUM, Shared.MUSIC_WAVE_FADES);
    }
    // Capture: Doom's reset line precedes the wave line on the start tick.
    Effects.doomReset(this);
    if (wave !== Shared.FINAL_WAVE) player.sendMessage(`@mes_hl_red@Wave: ${wave}</col>`);
    if (wave === Shared.FINAL_WAVE) {
      Sol.begin(this);
      return;
    }
    const npcs = Waves.startingNpcs(wave, this.modifiers, this.random);
    for (const spawn of Waves.placeWave(npcs, player, this.random, this.area)) this.spawnEnemy(spawn);
    Hazards.waveStarted(this);
  }

  spawnEnemy({ id, x, y, offset }) {
    const { Animation } = Shared.core();
    const npc = this.spawnNpc(id, { x, y });
    if (!npc) return null;
    if (offset) npc.__colosseumOffset = offset;
    const ids = Waves.ids();
    const spawn = Waves.isFremennik(id) || id === ids.shaman ? HUMAN_SPAWN_ANIM
      : id === ids.jaguar ? JAGUAR_SPAWN_ANIM
        : id === ids.minotaur || id === ids.minotaurRouting ? MINOTAUR_SPAWN_ANIM
          : id === ids.manticore ? MANTICORE_SPAWN_ANIM : null;
    if (spawn != null) npc.performAnimation(new Animation(spawn));
    this.npcs.add(npc);
    Enemies.onSpawn(npc);
    npc.getCombat().attack(this.player);
    // Capture: a spawned enemy's first packet shows it on its spawn tile; the chase only starts
    // moving it on the next tick. This must come after attack(): engaging a fresh target resets
    // the preserve (Combat.attack clears manualMovementUntilCycle on a target change), and every
    // spawn changes target from none to the player.
    npc.getCombat().preserveMovementForTicks(1);
    return npc;
  }

  tick() {
    if (this.stage === "ended") return false;
    // Capture (R1: the refresh pairs at 595/597, 1147/1149 ... 5011/5013, every 552 ticks from
    // the first play): the track itself only lasts so long, and a re-send of the same track does
    // not restart one the client has finished, so the run clears it to silence and starts it again.
    // The victory replaces the track with silence for good: live sends nothing after the jingle
    // until the exit, so the refresh stops once the run is won or the chest is out.
    if (this.refreshIn > 0 && this.stage !== "won" && this.stage !== "claimed" && this.stage !== "finished" && --this.refreshIn === 0) {
      Shared.playSong(this.player, Shared.MUSIC.SILENCE, Shared.MUSIC_REFRESH_SILENCE_FADES);
      const run = this;
      Shared.later(run, 2, () => {
        if (run.stage !== "ended" && run.stage !== "won" && run.stage !== "claimed" && run.stage !== "finished") {
          Shared.playSong(run.player, Shared.MUSIC.COLOSSEUM, Shared.MUSIC_NO_FADES);
        }
      });
      this.refreshIn = Shared.MUSIC_REFRESH_TICKS;
    }
    // Volatility keeps the Solarflare orbs past Sol's kill, and live they keep walking until the
    // chest tick (231/911282 t11392-t11398, removed with the chest at t11399): the wave's clock runs
    // on for them alone - the wave's and run's durations were already counted on the kill tick.
    if (this.stage === "won" && this.solarflare) {
      this.waveTicks++;
      Hazards.tendKeptSolarflare(this);
    }
    if (this.stage !== "wave") return true;
    this.waveTicks++;
    for (const npc of [...this.npcs]) {
      // The run's own death hook runs once, on the tick the enemy's hitpoints reach zero; a wave
      // counts as cleared on the tick its last enemy leaves the world (capture: the wave-completed
      // message lands on the same tick as the last del, three to four ticks after the death
      // animation, never on the death tick itself).
      // Sol Heredit is the exception: capture keys his death, his lines, the boss bar and the rewards
      // on the killing hit (t5357), ten ticks before his del, so wave 12 closes on the death tick.
      if (npc.getHitpoints() <= 0) {
        const kind = Enemies.kindOf(npc.getId());
        if (!npc.__colosseumDied) {
          npc.__colosseumDied = true;
          Hazards.enemyDied(this, npc, kind);
          CombatAchievements.enemyDied(this, npc);
        }
        if (!npc.isRegistered()) {
          this.npcs.delete(npc);
        } else if (kind === "sol") this.npcs.delete(npc);
        continue;
      }
      if (!npc.isRegistered()) {
        this.npcs.delete(npc);
        continue;
      }
      const target = npc.getCombat().getTarget();
      if (!target || !target.isRegistered?.()) npc.getCombat().attack(this.player);
    }
    Enemies.tendWarband(this);
    Enemies.tendManticores(this);
    if (Enemies.tendMinotaurs(this, this.waveTicks) > 0) CombatAchievements.minotaurHealed(this);
    Effects.tick(this);
    Hazards.tick(this);
    Sol.tick(this);
    CombatAchievements.solTick(this);
    // Wiki: a wave cleared inside 40 seconds ends there; otherwise reinforcements arrive.
    if (this.npcs.size === 0) {
      this.completeWave();
      return true;
    }
    if (!this.reinforced && this.waveTicks >= Waves.REINFORCEMENT_TICKS) {
      this.reinforced = true;
      const npcs = Waves.reinforcements(this.wave + 1, this.modifiers);
      for (const spawn of Waves.placeReinforcements(npcs, this.player, this.random)) this.spawnEnemy(spawn);
    }
    return true;
  }

  /**
   * Damage dealt by the run rather than through a combat blow: sky javelins, swarms, sand,
   * explosions, and Sol Heredit's attacks. `fromEnemy` costs the wave's no-damage Glory. All of it is
   * a monster's hit (HitDamage.markMonsterHit) but the swarms' poison.
   */
  hurt(amount, mask = "RED", fromEnemy = false) {
    const { HitDamage, HitMask } = Shared.core();
    // A dying player takes nothing more: a hit queued during the death animation landed after the respawn, in the lobby.
    if (amount <= 0 || this.stage === "ended" || this.dying) return;
    const hit = new HitDamage(amount, HitMask[mask]);
    if (mask !== "GREEN") hit.markMonsterHit();
    this.player.getCombat().getHitQueue().addPendingDamage([hit]);
    Effects.damageTaken(this, blockNow(this.player, hit).getDamage(), fromEnemy);
  }

  completeWave() {
    if (this.echoToken) { this.completeEcho(); return; }
    this.wave++;
    this.totalTicks += this.waveTicks;
    // The scoreboard counts the wave first: the lifetime counter below is its new value.
    Scoreboard.waveCompleted(this);
    // Live's order on the completion tick (rsprox.net 1239 t93): the lifetime wave count, then the
    // wave's duration and the run's, then the Glory, then the line. The two durations are what the
    // intermission's summary tab recomputes the wave's Glory from - script 4943 reads 4136 for the
    // wave's duration and its speed bonus, 4137 for the total time, 4134 for the damage line and
    // 4132 for the total. Wave 12's count goes out on the kill tick instead, after 4187 and 9812
    // (1150 t14991), so it is skipped here.
    const sender = this.player.getPacketSender();
    if (this.wave < Shared.FINAL_WAVE) {
      sender.sendConfig(Shared.VARP.TOTAL_WAVES_COMPLETED, Number(this.player.getAttribute(Scoreboard.ATTR.WAVES)) || 0);
    }
    sender.sendConfig(Shared.VARP.LAST_WAVE_DURATION, this.waveTicks)
      .sendConfig(Shared.VARP.TOTAL_DURATION, this.totalTicks);
    CombatAchievements.waveCompleted(this, this.wave);
    this.stage = "intermission";
    Rewards.waveCompleted(this);
    Hazards.waveEnded(this, { keepSolarflare: this.wave === Shared.FINAL_WAVE && this.modifiers.has("volatility") });
    Effects.waveCompleted(this);
    // `colosseum:wave-completed` { player, wave }: the wave just cleared (a league's "Complete Wave 1 / 12").
    Shared.api().emitCustomEvent("colosseum:wave-completed", { player: this.player, wave: this.wave });
    if (this.wave >= Shared.FINAL_WAVE) {
      this.defeatedSol();
      return;
    }
    this.player.sendMessage(completedLine(this.wave, this.waveTicks));
    Shared.later(this, WAVE_RETURN_TICKS, () => {
      if (this.stage !== "intermission" || this.dying) return;
      Shared.core().PrayerHandler.deactivatePrayers(this.player, false);
      // RSProx 237/01150 t12189: busy precedes the automatic return.
      this.player.getPacketSender().sendVarbit(ALL_PRAYERS_ACTIVE, 0).setBusyModal(true);
      if (!this.minimus) this.spawnMinimus(this.minimusTileNearPlayer());
      this.openIntermission({ automatic: true });
    });
  }

  /**
   * Sol (Echo) is down: the session credits the kill and hands over the Echo equipment, which joins wave 12's loot in the
   * chest. No wave, Glory, scoreboard or combat-achievement credit (ours: the Wiki says the Echo skips the waves), and the
   * normal Sol's kill count is not touched.
   */
  completeEcho() {
    this.wave = Shared.FINAL_WAVE;
    this.totalTicks += this.waveTicks;
    this.stage = "won";
    Hazards.waveEnded(this, {});
    const done = EchoSol.complete(this);
    Rewards.echoCompleted(this, done.items);
    Sol.defeated(this);
    EchoSol.release(this);
    this.player.sendMessage(completedLine(Shared.FINAL_WAVE, this.totalTicks));
    Shared.later(this, SOL_REWARD_TICKS, () => {
      if (this.stage === "won" && !this.dying) Rewards.announceVictory(this);
    });
    Shared.later(this, SOL_REWARD_TICKS + 1, () => this.finish());
  }

  /** Record the kill on this tick and schedule the rewards. */
  defeatedSol() {
    // Capture (rsprox.net 4143 t785, 1239 t884 - six captures, 33 kills): the kill tick sends the
    // kill count, then the wave's completion line and the run's, in that order and no other line.
    // The wave-12 line's duration is the run's **total** (4137), not Sol's fight, and the two times
    // are the game's red (`<col=ff3045>` on rev 237/238). Our own capture redacts all of this
    // (PRIVACY_BOSS_PROGRESS), which is why the wording was an estimate until these captures.
    Sol.defeated(this);
    const player = this.player;
    const sender = player.getPacketSender();
    const kills = Number(player.getAttribute(Sol.ATTR.KILLS)) || 0;
    const best = Number(player.getAttribute(Scoreboard.ATTR.BEST)) || 0;
    const waves = Number(player.getAttribute(Scoreboard.ATTR.WAVES)) || 0;
    const ticks = this.totalTicks;
    sendBossKillCount(player, `Your Sol Heredit kill count is: <col=ff0000>${kills}</col>.`);
    // Live, in this order (1150 t14991): the lifetime kill count, the run time as the latest kill's
    // and, when it beats the previous one, as the best, then the lifetime wave count (wave 12's, the
    // one completeWave leaves out), and only then the lines.
    sender.sendConfig(Shared.VARP.TOTAL_SOL_KILLS, kills)
      .sendVarbit(Shared.VARBIT.KILLTIME_LATEST, ticks);
    sender.sendConfig(Shared.VARP.TOTAL_WAVES_COMPLETED, waves);
    if (!best || ticks < best) sender.sendVarbit(Shared.VARBIT.KILLTIME_BEST, ticks);
    player.sendMessage(completedLine(Shared.FINAL_WAVE, ticks));
    player.sendMessage(runDurationLine(ticks, best));
    CombatAchievements.solDefeated(this);
    Scoreboard.solDefeated(this);
    this.stage = "won";
    // The collection log waits for the chest: live counts the win's loot when the player opens
    // it, not on this kill tick (Rewards.countChest; 237/1150 t14991 kill -> t15013 log).
    const rewardTicks = this.modifiers.has("volatility") ? SOL_VOLATILITY_REWARD_TICKS : SOL_REWARD_TICKS;
    Shared.later(this, rewardTicks, () => {
      if (this.stage === "won" && !this.dying) Rewards.announceVictory(this);
    });
    Shared.later(this, rewardTicks + 1, () => this.finish());
  }

  /** Open the reward area after victory or an early forfeit. */
  finish() {
    if (this.dying || (this.stage !== "won" && this.stage !== "intermission" && this.stage !== "claimed")) return;
    // A win and a claim have pointed the chest out already; Minimus's Leave has not.
    const announced = this.stage !== "intermission";
    this.stage = "finished";
    Rewards.keepGlory(this);
    Hazards.cleared(this);
    Rewards.bringOutChest(this);
    if (!announced) Rewards.bringOutMinimus(this);
  }

  /**
   * The intermission screen's Claim, once its popup is confirmed: the same early forfeit as
   * Minimus's Leave, with the loot earned so far. No loot before wave 1, so nothing to claim.
   */
  claim() {
    if (this.stage !== "intermission" || this.dying || this.wave === 0
      || this.player.getInterfaceId() !== Shared.INTERFACE.INTERMISSION) return false;
    this.closeIntermission();
    // Capture: Minimus, the silence and the line come on the click's tick and the chest on the next.
    this.stage = "claimed";
    Rewards.announceClaim(this);
    Shared.later(this, 1, () => this.finish());
    return true;
  }

  // ---------------------------------------------------------------- leaving

  /**
   * Minimus's Leave: straight out before wave 1 or once the chest is out; between waves a
   * warning, as the transcript has it, and then the chest.
   */
  askToLeave() {
    if (this.stage !== "intermission" && this.stage !== "finished") return;
    this.closeIntermission();
    const player = this.player;
    if (this.stage === "finished" || (this.stage === "intermission" && this.wave === 0)) {
      Shared.options(player, "Are you sure you wish to leave?", "Yes.", () => this.end("left"), "No.", () => {});
      return;
    }
    const { DialogueChainBuilder, NpcDialogue, ActionDialogue } = Shared.core();
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new NpcDialogue(0, Shared.NPC.MINIMUS_ARENA, "Leaving now will forfeit your run, with you only being rewarded the items you have earned so far."),
      new ActionDialogue(1, {
        execute: () => Shared.options(player, "Are you sure you wish to leave early?", "Yes.", () => this.finish(), "No.", () => {}),
      }),
    ));
  }

  /**
   * Ends the run. `left` (through Minimus) walks out to the lobby with stats restored; a death,
   * teleport or logout has already moved the player (or will on login) and loses the loot.
   * Dying keeps the run's Glory; teleporting or logging out doesn't (Wiki).
   */
  end(reason, { fromArea = false } = {}) {
    if (this.stage === "ended") return;
    this.stage = "ended";
    this.closeIntermission();
    this.timer?.stop?.();
    runs.delete(this.player);
    EchoSol.release(this);
    const player = this.player;
    player.setAttribute(ATTR_RUN, null);
    Shared.api().emitCustomEvent("surge-potion:reset", { player });
    if (reason === "death") {
      Sol.playerDied(this);
      Scoreboard.died(this);
      Rewards.keepGlory(this);
    }
    if (reason !== "left") Rewards.lost(this);
    Rewards.removeChest(this);
    for (const npc of [...this.npcs]) Shared.api().removeNpc(npc);
    this.npcs.clear();
    Hazards.cleared(this);
    Hazards.removeSolGib(this);
    Sol.cleared(this);
    // Every recorded way out hides the boss bar's hp and empties its container (2249) on the exit
    // tick, with or without a bar up: deaths at 231/911282 t3791 and t7285 (the teleport tick), the
    // leave at 243/930008 t5403 (the confirm) and t5405 (the teleport).
    Shared.api().emitCustomEvent("boss-hud:reset", { player });
    Effects.ended(this);
    this.removeMinimus();
    if (this.sol) Shared.api().removeNpc(this.sol);
    player.setNpcViewDistance?.(this.previousNpcViewDistance);
    const sender = player.getPacketSender();
    sender.sendVarbit(STANDARD_HUD_DISABLED_VARBIT, this.previousStandardHud ?? 0);
    // A run can end while it holds the player: the entrance walk's busy lock, or the Sol landing's
    // busy lock and black fade. They are released here so a teleport out cannot leave the player
    // unable to walk (the busy modal gates walk clicks) or looking at a black screen.
    sender.setBusyModal(false);
    if (this.faded) {
      Shared.fade(player, false);
      this.faded = false;
    }
    // The cutscene can end mid-flight (a death, a logout): the minimap comes back with the run.
    sender.sendVarbit(Shared.MINIMAP_STATE_VARBIT, 0);
    sender.sendVarbit(Shared.VARBIT.SELECTED_MODIFIER, 0);
    // Capture (rsprox.net 1239 t189, 1150 t22307): the run's numbers go back to zero as it ends.
    sender.sendConfig(Shared.VARP.WAVE_DAMAGE_TAKEN, 0)
      .sendConfig(Shared.VARP.LAST_WAVE_DURATION, 0)
      .sendConfig(Shared.VARP.TOTAL_DURATION, 0)
      .sendConfig(Rewards.VARP_CURRENT_GLORY, 0);
    if (!fromArea && player.getArea?.() === this.area) this.area.leave(player, reason === "logout");
    if (!this.area.isDestroyed()) this.area.destroy();
    if (reason === "left") {
      // Capture: the way out does not replay the arena's track while the fade runs. With the
      // instance left, the music area re-resolves to the building's own track (782); marking it
      // as playing keeps the engine quiet until the teleport.
      if (!Shared.ownSong(player)) player.getSession?.()?.setCurrentMusicTrack?.(Shared.MUSIC.COLOSSEUM);
      Shared.fadeMove(player, () => {
        player.moveTo(Shared.loc(Shared.LOBBY_RESPAWN));
        Shared.api().emitCustomEvent("boss-hud:reset", { player });
        Shared.sound(player, Shared.SOUND.MODIFIER_GLORY);
        // Capture (R1 5407): civitas_illa_fortis_2 (811) three times on the way out - once
        // without fades, then twice fading out and in - and nothing else (no 782, no 787).
        Shared.playSong(player, LOBBY_TRACK, Shared.MUSIC_NO_FADES);
        Shared.playSong(player, LOBBY_TRACK, Shared.MUSIC_WAVE_FADES);
        Shared.playSong(player, LOBBY_TRACK, Shared.MUSIC_WAVE_FADES);
        restoreStats(player);
      });
    }
  }
}

/** Leaving through Minimus restores every stat to its level, boosts included (Wiki). */
function restoreStats(player) {
  const { Skill } = Shared.core();
  const skills = player.getSkillManager();
  for (const skill of Skill.values()) skills.setCurrentLevel(skill, skills.getMaxLevel(skill), true);
}

function runOf(player) {
  return runs.get(player) ?? null;
}

function start(player, options) {
  if (runOf(player)) return runOf(player);
  const run = new ColosseumRun(player, options);
  run.enter();
  return run;
}

module.exports = { ATTR_RUN, OFFER_VARPS, ColosseumRun, runOf, start };
