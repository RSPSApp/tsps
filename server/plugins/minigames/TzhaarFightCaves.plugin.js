// TzHaar Fight Cave: 63 single-player waves ending in TzTok-Jad.
// Rules: https://oldschool.runescape.wiki/w/TzHaar_Fight_Cave
// Lines: https://oldschool.runescape.wiki/w/Transcript:TzHaar-Mej-Jal
// Spawn, entry and healer tiles, the timings, sounds and jingles are live's: an RSProx recording of a full run
// (rev 243, 3,222 ticks), compared with the same run on this server.
let core;
let api;
let FightCaveArea = null;
const sessions = new WeakMap();
const CombatAchievements = require("./tzhaar/CombatAchievements.TzhaarFightCaves");
const Resurrection = require("./tzhaar/Resurrection.TzhaarFightCaves");
const Monsters = require("./tzhaar/Monsters.TzhaarFightCaves");
const Talks = require("./tzhaar/Talks.TzhaarFightCaves");
const { gone } = require("../world/ScopedTalks");
const Entering = require("../combat/EnteringInCombat");

const ATTR_WAVE = "tzhaar:fight-cave-wave";
const ATTR_ROTATION = "tzhaar:fight-cave-rotation";
// Set on Jad's killing hit until the run is paid: a save in between (a restart, a dropped connection) resumes the win
// at login instead of wave 63, so the kill is counted once and the cape not lost. JAD_FALLING until his death
// animation starts, JAD_CREDITED once his kill is counted and credited with it, until his death event has run (his
// drops and the pet roll), JAD_DEAD after. JAD_DYING is only in saves from before the early credit (#7517): the kill
// counted at the killing hit, the Slayer credit still to come at his death event.
const ATTR_WON = "tzhaar:fight-cave-won";
const JAD_FALLING = "falling";
const JAD_DYING = "dying";
const JAD_CREDITED = "credited";
const JAD_DEAD = "dead";
/** Saved with the win: Jad's kill was on a Slayer task, credited as he fell, for his pet roll at his death event. */
const ATTR_JAD_ON_TASK = "tzhaar:fight-cave-jad-on-task";
/** Wiki (TzTok-Jad): 25,250 Slayer experience on task, not his 250 hitpoints. */
const JAD_SLAYER_XP = 25250;
/** Recorded (rev 243, tick 3187), with the Slayer experience, before the kill count line. */
const JAD_SLAYER_XP_MESSAGE = "You are granted an extra reward of 25k Slayer XP for slaying TzTok-Jad.";
/** ::fightcavewave outside a run: the wave the next run starts at (not saved). */
const ATTR_START_WAVE = "tzhaar:fight-cave-start-wave";
const WAVE_MESSAGE_COLOUR = "ef1020";
const FINAL_WAVE = 63;
/** Recorded: Jad's first attack came 4 ticks after he spawned, the player already in his reach. */
const JAD_FIRST_ATTACK_TICKS = 4;
/** Recorded: the player is moved out 3 ticks after Jad's body is gone. */
const EXIT_DELAY_TICKS = 3;
/** Stationary recording: graphic 453 on his centre 3 ticks into his death animation (killing hit +4). */
const JAD_DEATH_GRAPHIC_TICKS = 3;
const JAD_DEATH_GRAPHIC = 453; // TZHAAR_INFERNO
/** Recorded: the player cheers as Jad's body goes. */
const CHEER = 862;
const JAD_KILL_BONUS = 4000;
// Recorded (rev 243, the ninth live run and the first): a healer that is not fighting the player still heals
// Jad, on its every-4-tick turn, 5 hitpoints at a time — but the client is shown only the heal animation and
// graphic 444 at height 256 on him: no hitsplat and no sound. His health bar is the witness: it runs 5 above
// what his hitsplats account for per attempt (the ninth run 30 above by tick 108, its 6 attempts; the first 40
// after 8), over the engine's 1-hitpoint regen, and the first run's attempts came with him above half health.
const HEALER_HEAL = 5;
const HEALER_ATTEMPT_TICKS = 4; // the healer's attack speed: a silent heal, like an attack, sets the delay back by it
// The healer's own tile against Jad's south-west tile: 6 or fewer heals (14 of the 76 recorded heals of Jad at
// exactly 6), 7 never.
const HEALER_HEAL_RANGE = 6;
// Wiki (TzTok-Jad, Yt-HurKot): the healers come once Jad is under 150 hitpoints. Recorded: they came with the first hit
// on him (a 0) after the one that took him there (his health bar at 17/30), the tick it landed: the hit that takes him
// under 150 does not call them, the next does, whatever it deals.
const HEALER_TRIGGER_HITPOINTS = 150;
const HEALER_HEAL_ANIM = 2639; // LIZARD_CLERIC_HEAL, on the healer, every recorded heal
/** Every wave after the first, and the win, start with this jingle ("arena wave complete"), as recorded. */
const WAVE_JINGLE = 76;
const WAVE_JINGLE_MS = 4974;
const FINAL_WAVE_MESSAGE = `<col=${WAVE_MESSAGE_COLOUR}>Final Challenge!</col>`;
/** Recorded: a Tz-Kek's split is heard as "pop1" from its tile, 5 tiles round. */
const SPLIT_SOUND = 2214;
const SPLIT_SOUND_RADIUS = 5;
/**
 * Live adds every monster of the cave to the player's view as it spawns, up to 45 tiles off in the recording,
 * where the world's 15 would leave a far spawn unseen until it walked closer. 64 covers the whole cave.
 */
const CAVE_NPC_VIEW_DISTANCE = 64;
// Capture 83: a healer that had been fighting went back to Jad with the player 10 and 12 tiles off, 9 and 10 ticks after
// it was last hit. Both numbers are ours, from those 2 cases.
const HEALER_LOSES_PLAYER_AT = 10;
const HEALER_LOSES_PLAYER_TICKS = 9;
const ATTR_HEALER_LAST_HIT = "tzhaar:healer-last-hit";
const HEAL_GRAPHIC = 444; // TZHAAR_HEAL
const HEAL_GRAPHIC_HEIGHT = 256; // as recorded on every heal
// Combat lets a target go at 40 tiles (CombatFactory.validTarget); a little inside it.
const TARGET_DROP_DISTANCE = 36;
const TZREK_JAD = /^TzRek-Jad$/;
// rsprox 236/03960.txt:6017, 227/02118.txt:4620 (the Inferno's identical request line).
const LOGOUT_PAUSED = "<col=ef1020>Your logout request has been received. The minigame will be paused at the end of this wave."
  + "<br><col=ef1020>If you try to log out before that, you will have to repeat this wave.";
const LOGOUT_VARBIT = 1548; // tzhaar_fightcave_logout: 1 once a logout is requested
// Recorded (rev 243, two live runs): a requested logout lets the wave end as usual, its jingle on the tick the next wave
// would have come, and pauses the cave with this line the tick after; the player logs out when they choose.
const PAUSED_MESSAGE = "<col=ef1020>The Fight Cave has been paused. You may now log out.";

const BOUNDS = { minX: 2368, maxX: 2431, minY: 5056, maxY: 5119 };
// Recorded: the cave entrance puts the player on 2411,5114 with TzHaar-Mej-Jal's "You're on your own now" line, and
// from the next tick runs them to 2399,5089. Wave 1 comes when that line is closed, by its continue or by any click
// that closes it (the recording's player clicked away 9 ticks in, before reaching the tile).
const ENTRY = { x: 2411, y: 5114 };
const WALK_IN = { x: 2399, y: 5089 };
const RESUME = { x: 2400, y: 5088 }; // "you will spawn in the middle of the room"
// TzHaar-Mej-Jal's chathead on 231:2 (RSProx 0a424708159e4db09f8971965a4b668a, ticks 0, 5817 and 6191).
const ENTRY_ANIMATION = 615;
const JAD_WARNING_ANIMATION = 614;
const CAPE_ANIMATION = 569;
// The consolation line in 86c02ac8957541919d5ae5831030ae45, tick 12296.
const CONSOLATION_ANIMATION = 610;
// Live's line breaks, as recorded (RSProx, rev 243).
const ENTRY_LINE = "You're on your own now JalYt, prepare to fight for<br>your life!";
// The run's first wave comes as the entry line closes, but never sooner than this after the player is put in (live):
// entering, closed 3 and 5 ticks in by a walk click, wave 1 came 6 ticks in, and closed 9, 11 and 24 ticks in, on the
// close; logged back in, closed 5 ticks in twice, the wave came 11 ticks in, and closed 15 ticks in, on the close.
const FIRST_WAVE_MIN_TICKS = 6;
const RESUMED_WAVE_MIN_TICKS = 11;
const CAPE_LINE = "You even defeated TzTok-Jad, I am most impressed!<br>Please accept this gift.<br>Give cape back to me if you not want it.";
const EXIT = { x: 2438, y: 5168 };

// Each spawn point: every monster of every wave in the recording appeared on one of these five tiles (its south-west
// corner), whatever its size.
const SPAWNS = {
  NW: { x: 2378, y: 5106 },
  C: { x: 2398, y: 5086 },
  SE: { x: 2418, y: 5081 },
  SW: { x: 2378, y: 5071 },
  S: { x: 2403, y: 5071 },
};
// The wiki's spawn cycle; each wave's highest-level monster takes the next point and the rest
// follow it in order, highest to lowest.
const SPAWN_CYCLE = ["SE", "SW", "C", "NW", "SW", "SE", "S", "NW", "C", "SE", "SW", "S", "NW", "C", "S"];
// The four healers' tiles as recorded, by spawn point (one recording, Jad on S).
const HEALER_SPAWNS = [{ x: 2417, y: 5080 }, { x: 2379, y: 5105 }, { x: 2379, y: 5071 }, { x: 2403, y: 5071 }];

function waveMonsters(wave) {
  // Waves count in a mixed radix: Tz-Kih is 1, Tz-Kek 3, Tok-Xil 7, Yt-MejKot 15, Ket-Zek 31,
  // so wave 6 is two Tz-Kek, wave 7 one Tok-Xil and wave 62 two Ket-Zek.
  const { NpcIdentifiers: Npcs } = core;
  const values = [[Npcs.KET_ZEK, 31], [Npcs.YT_MEJKOT, 15], [Npcs.TOK_XIL_4, 7], [Npcs.TZ_KEK_3, 3], [Npcs.TZ_KIH_3, 1]];
  const monsters = [];
  let points = wave;
  for (const [id, value] of values) {
    for (; points >= value; points -= value) monsters.push(id);
  }
  // The second of a kind is its cache twin: recorded on every wave with two (2, 6, 9, 14, 30, 62 in a full run), never
  // two of one id. Wave 62's second Ket-Zek, 3126, stands on Jad's spawn point: it marks where Jad appears next round
  // (RSProx 1151 rev 237.1 lines 81757; 551 and 83 rev 227.1).
  const second = new Map([
    [Npcs.TZ_KIH_3, Npcs.TZ_KIH_4], [Npcs.TZ_KEK_3, Npcs.TZ_KEK_4], [Npcs.TOK_XIL_4, Npcs.TOK_XIL_5],
    [Npcs.YT_MEJKOT, Npcs.YT_MEJKOT_2], [Npcs.KET_ZEK, Npcs.KET_ZEK_2],
  ]);
  const seen = new Set();
  return monsters.map((id) => (seen.has(id) ? second.get(id) : (seen.add(id), id)));
}

// Where each monster of a wave spawns: index i takes SPAWN_CYCLE[(rotation + wave + i) % 15].
function waveSpawns(wave, rotation) {
  return waveMonsters(wave).map((id, index) => ({ id, at: SPAWNS[SPAWN_CYCLE[(rotation + wave + index) % SPAWN_CYCLE.length]] }));
}

// The rotation goes by the real-life clock (Wiki: TzHaar Fight Cave/Rotations, and its rotation gadget): it changes
// on each UTC minute over a 16-minute cycle, the Wiki's rotation 4 lasting two of them. Minute m of the cycle starts
// SPAWN_CYCLE at (m + 11) % 15: minutes 0 and 15 give the Wiki's rotation 4 (11), minute 1 rotation 2 (12), minute 5
// rotation 1 (1). Live runs entered at 13:59 UTC (minute 7: rotation 15, 3), at 01:52 and 02:24 (minute 0:
// rotation 4, 11) and at 03:14 (minute 2: rotation 9, 13), and spawned so (RSProx, rev 243).
const ROTATION_MINUTES = 16;
function rotationAt(timeMs) {
  return (Math.floor(timeMs / 60_000) % ROTATION_MINUTES + 11) % SPAWN_CYCLE.length;
}

// Jad's point: SPAWN_CYCLE[(rotation + 63) % 15], the point wave 62's index 1 stands on.
function jadSpawn(rotation) {
  return SPAWNS[SPAWN_CYCLE[(rotation + FINAL_WAVE) % SPAWN_CYCLE.length]];
}

function inCave(player) {
  const location = player.getLocation();
  return location.getZ() === 0
    && location.getX() >= BOUNDS.minX && location.getX() <= BOUNDS.maxX
    && location.getY() >= BOUNDS.minY && location.getY() <= BOUNDS.maxY;
}

function tile({ x, y }) {
  return new core.Location(x, y, 0);
}

// owner: a token the dialogue manager holds while this line is open (getOwner), to tell when it is closed.
function say(player, text, animation, owner) {
  const { DialogueChainBuilder, EndDialogue, NpcDialogue, NpcIdentifiers } = core;
  const line = new NpcDialogue(0, NpcIdentifiers.TZHAAR_MEJ_JAL, text, undefined, animation);
  const send = line.send.bind(line);
  line.send = recipient => {
    send(recipient);
    Talks.rememberLine(recipient);
  };
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(line, new EndDialogue(1)), owner);
}

function give(player, itemId, amount) {
  if (amount <= 0) return;
  const inventory = player.getInventory();
  const fits = inventory.getAddableAmount(new core.Item(itemId, amount));
  if (fits > 0) inventory.adds(itemId, fits);
  if (fits < amount) {
    core.ItemOnGroundManager.registerLocation(player, new core.Item(itemId, amount - fits),
      player.getLocation().clone(), null, { goesGlobal: false });
  }
}

// Each run is its own private copy of the cave, built on first use once api.core exists.
function createArea() {
  FightCaveArea ??= class extends core.PrivateArea {
    /** Whatever opened it (a chat option runs as no plugin): the Hardcore and Ring of Life lists match it. */
    pluginName = "TzhaarFightCaves";

    constructor() {
      super([new core.Boundary(BOUNDS.minX, BOUNDS.maxX, BOUNDS.minY, BOUNDS.maxY, 0)]);
    }

    process(mobile) {
      if (sessions.get(mobile)?.area === this) processRun(mobile);
    }

    // Both glory teleports in wave one leave without a payout. Once Jad falls,
    // keep the player here for his death event and the already-earned reward.
    canTeleport(player) {
      const session = sessions.get(player);
      if (!session || (!session.jadFallsAgain && !jadDown(session))) return null;
      player.sendMessage("You can't teleport out of the Fight Cave.");
      return false;
    }

    // The PvP presets took "no teleport" for "no re-gearing"; teleports are allowed now, a preset in a run still isn't.
    canLoadPreset(player) {
      return sessions.has(player) ? false : null;
    }

    // Any way out but a logout (a teleport, a command) ends the run, so login won't resume it.
    // finishRun drops the session before leaving, so the exit and death skip this.
    postLeave(mobile, logout) {
      // A teleport under way as Jad fell: the win is paid where they land.
      const leaving = sessions.get(mobile);
      if (!logout && leaving?.area === this && jadDown(leaving)) {
        finishRun(mobile, FINAL_WAVE, true, FINAL_WAVE, mobile.getLocation().clone());
        return;
      }
      // Gone on the killing tick, before processRun marked it: the save has the win all the same.
      if (logout && leaving?.area === this && jadDown(leaving) && !mobile.getAttribute(ATTR_WON)) {
        mobile.setAttribute(ATTR_WON, JAD_FALLING);
      }
      super.postLeave(mobile, logout);
      if (mobile.isPlayer?.()) mobile.setNpcViewDistance?.(null);
      const session = sessions.get(mobile);
      if (session?.area !== this) return;
      sessions.delete(mobile);
      if (logout) return;
      if (session.logoutRequested) mobile.getPacketSender().sendVarbit(LOGOUT_VARBIT, 0);
      mobile.setAttribute(ATTR_JAD_ON_TASK, false);
      mobile.setAttribute(ATTR_WAVE, null);
      mobile.setAttribute(ATTR_ROTATION, null);
      mobile.setAttribute(ATTR_WON, false);
      // A run left this way is lost, so its TzTok-Jad task goes as the exit's and a death's do (finishRun).
      leaveTaskArea(mobile);
    }
  };
  return new FightCaveArea();
}

function startRun(player, wave, rotation, at) {
  const area = createArea();
  area.enter(player);
  player.moveTo(tile(at));
  player.setNpcViewDistance?.(CAVE_NPC_VIEW_DISTANCE);
  player.setAttribute(ATTR_WAVE, wave);
  player.setAttribute(ATTR_ROTATION, rotation);
  sessions.set(player, {
    area,
    wave,
    rotation,
    npcs: new Set(),
    nextWaveAt: -1,
    walkInAt: -1,
    // The first wave's earliest tick (FIRST_WAVE_MIN_TICKS, RESUMED_WAVE_MIN_TICKS).
    earliestWaveAt: core.World.getProcessCycle() + (at === RESUME ? RESUMED_WAVE_MIN_TICKS : FIRST_WAVE_MIN_TICKS),
    // Set while the entry line is open: the run's first wave waits for it to close.
    intro: null,
    // Set once a requested logout has paused the cave between waves: no wave comes until the player logs out.
    paused: false,
    pausedAt: -1,
    exitAt: -1,
    jad: null,
    jadDownAt: -1,
    jadAnimationAt: -1,
    jadCredited: false,
    healers: [],
    healerWaves: 0,
    jadHealedToFull: false,
    wavesStarted: 0,
  });
  // A run resumed after a logout is not watched from its start.
  if (wave === 1) CombatAchievements.start(player);
  return sessions.get(player);
}

function spawn(session, player, id, at, attack = true) {
  const npc = api.spawnNpc({ id, x: at.x, y: at.y, z: 0, owner: player });
  if (!npc) return null;
  npc.__skipDefaultRespawn = true;
  // The run it belongs to, for a TzTok-Jad Slayer task (onTaskMatch): read even once its body is gone.
  npc.__fightCaveRun = session;
  session.area.add(npc);
  session.npcs.add(npc);
  if (attack) {
    // Capture 551: unclicked monsters stand still for up to 41 ticks, then walk on; the Tz-Kih traced at 2384,5095 stood
    // 20 ticks out of reach without clearing its face. Healers aren't flagged: the Wiki has them lose interest.
    npc.setFlag("combat:keep-target");
    npc.getCombat().attack(player);
  }
  return npc;
}

// Area music goes silent under the wave jingle (world 405, ticks 24, 5817 and 6191).
// PlayerSession keeps manual and shuffle playback under the listener's control.
function waveJingle(player) {
  player.getPacketSender().sendJingle(WAVE_JINGLE, WAVE_JINGLE_MS, { silenceFirst: true });
}

function spawnWave(player, session) {
  const { NpcIdentifiers: Npcs } = core;
  session.nextWaveAt = -1;
  player.sendMessage(`<col=${WAVE_MESSAGE_COLOUR}>Wave: ${session.wave}</col>`);
  api.emitCustomEvent("fight-caves:wave-started", { player, wave: session.wave });
  if (session.wavesStarted++ > 0) waveJingle(player);
  if (session.wave === FINAL_WAVE) {
    player.sendMessage(FINAL_WAVE_MESSAGE);
    say(player, "Look out, here comes TzTok-Jad!", JAD_WARNING_ANIMATION);
    session.jad = spawn(session, player, Npcs.TZTOK_JAD, jadSpawn(session.rotation));
    session.jad?.getCombat().setAttackDelay(JAD_FIRST_ATTACK_TICKS);
    return;
  }
  for (const { id, at } of waveSpawns(session.wave, session.rotation)) spawn(session, player, id, at);
}

// Yt-HurKot come with a hit on Jad while he is under 150 hitpoints. If they heal him back to full, a fresh set comes
// with the next such hit; healers that were drawn off and killed before then do not.
function callHealers(player, session) {
  const jad = session.jad;
  if (!jad || jad.getHitpoints() <= 0 || session.jadDownAt !== -1) return;
  session.healers = session.healers.filter((healer) => healer.getHitpoints() > 0);
  if (jad.getHitpoints() >= HEALER_TRIGGER_HITPOINTS || session.healers.length > 0) return;
  if (session.healerWaves > 0 && !session.jadHealedToFull) return;
  session.healerWaves++;
  session.jadHealedToFull = false;
  session.healers = HEALER_SPAWNS
    .map((at) => spawn(session, player, core.NpcIdentifiers.YT_HURKOT, at, false))
    .filter(Boolean);
}

// A healer not fighting the player makes for Jad and, its own tile within HEALER_HEAL_RANGE of his south-west tile,
// spends its attack turn on a silent heal in place of an attack: the heal animation and graphic 444 at height 256
// on Jad are sent, the hitsplat and the sound are not, but he gains the 5 hitpoints all the same. As an attack,
// the heal waits for the turn (its attack delay) and sets it back by the healer's attack speed, so the cadence is
// every HEALER_ATTEMPT_TICKS ticks (rev 243, the ninth live run and the first: 16 attempts, some while still
// walking in, two with him above half health).
// A healer in combat heals him on its own attack turn instead, with the hitsplat and the sound (Monsters'
// hurKotHeal).
function tendJad(player, session) {
  const { PathFinder, Graphic } = core;
  const jad = session.jad;
  if (!jad || jad.getHitpoints() <= 0 || session.jadDownAt !== -1) return;
  const maxHp = jad.getDefinition().getHitpoints();
  session.healers = session.healers.filter((healer) => healer.getHitpoints() > 0);
  if (session.healers.length > 0 && jad.getHitpoints() >= maxHp) session.jadHealedToFull = true;
  const cycle = core.World.getProcessCycle();
  const to = jad.getLocation();
  for (const healer of session.healers) {
    const fighting = healer.getCombat().getTarget() != null;
    if (fighting) {
      // Captures 83 and 551 (the HEALER_LOSES_PLAYER_* rule above); a healer in combat heals in place of an attack on
      // the player, its combat method's (Monsters' hurKotHeal), so only with them in its reach.
      if (healer.calculateDistance(player) >= HEALER_LOSES_PLAYER_AT
          && cycle - Number(healer.getAttribute(ATTR_HEALER_LAST_HIT) ?? 0) >= HEALER_LOSES_PLAYER_TICKS) {
        healer.getCombat().reset();
      }
      continue;
    }
    const from = healer.getLocation();
    if (Math.max(Math.abs(from.getX() - to.getX()), Math.abs(from.getY() - to.getY())) > HEALER_HEAL_RANGE) {
      PathFinder.calculateWalkRoute(healer, to.getX(), to.getY());
    } else if (healer.getCombat().getAttackDelay() <= 0 && jad.getHitpoints() < maxHp) {
      // Its attack turn, spent on the heal: the delay below is what keeps the cadence (an attack's own speed).
      healer.getCombat().setAttackDelay(HEALER_ATTEMPT_TICKS);
      healer.setMobileInteraction?.(jad);
      healer.performAnimation(new core.Animation(HEALER_HEAL_ANIM));
      jad.performGraphic(Graphic.atHeight(HEAL_GRAPHIC, HEAL_GRAPHIC_HEIGHT));
      // The heal lands all the same, but silently: no hitsplat and no sound is sent.
      jad.heal(Math.min(HEALER_HEAL, maxHp - jad.getHitpoints()));
      CombatAchievements.jadHealed(player);
    }
  }
}

/**
 * The cave is 64 tiles across, and combat drops a target 40 or more tiles off, so a monster that
 * spawns at the far end from the player (the south spawn is 50 tiles from the entrance) let go
 * at once and stood there, holding up the wave. Wave monsters never lose the player: one without
 * a target walks towards them until it is close enough to take them on again. Healers have their
 * own rules (tendJad).
 */
function keepAfterPlayer(player, npc) {
  if (npc.getId() === core.NpcIdentifiers.YT_HURKOT || !npc.hasFlag("combat:keep-target")) return;
  const combat = npc.getCombat();
  if (combat.getTarget() != null) {
    // The engine refills an NPC not hit for 20 seconds by a tenth a tick, fighting or not: Jad,
    // left alone while his healers were dealt with, was back to full in a few ticks. One still
    // after the player is in combat.
    combat.getLastAttack().reset();
    return;
  }
  const at = player.getLocation();
  if (npc.getLocation().getDistance(at) < TARGET_DROP_DISTANCE) {
    combat.attack(player);
  } else if (npc.getMovementQueue().size() === 0) {
    core.PathFinder.calculateWalkRoute(npc, at.getX(), at.getY());
  }
}

// The hit is only queued here: Jad's hitpoints are still those before it, as the recorded trigger needs.
function hitResolved({ attacker, target }) {
  if (!target?.isNpc?.()) return;
  if (target.getId() === core.NpcIdentifiers.YT_HURKOT) {
    target.setAttribute(ATTR_HEALER_LAST_HIT, core.World.getProcessCycle());
    return;
  }
  const session = attacker?.isPlayer?.() ? sessions.get(attacker) : null;
  if (session && target === session.jad) callHealers(attacker, session);
}

/** A spell that splashes draws a healer as it is cast (docs/single-combat.md), ticks before it arrives: a hit from then on. */
function hitQueued({ target }) {
  if (target?.getId?.() === core.NpcIdentifiers.YT_HURKOT) target.setAttribute(ATTR_HEALER_LAST_HIT, core.World.getProcessCycle());
}

function processRun(player) {
  const session = sessions.get(player);
  if (!session) return;
  if (session.area.isDestroyed()) {
    sessions.delete(player);
    return;
  }
  const cycle = core.World.getProcessCycle();
  if (session.jadFallsAgain) {
    jadFallsAgain(player, session, cycle);
    return;
  }
  if (session.exitAt !== -1) {
    if (cycle >= session.exitAt) {
      const logout = session.logoutRequested;
      finishRun(player, FINAL_WAVE, true);
      if (logout) player.getSession().logout();
    }
    return;
  }
  if (session.walkInAt !== -1 && cycle >= session.walkInAt) {
    session.walkInAt = -1;
    if (session.canWalkIn()) core.PathFinder.calculateWalkRoute(player, WALK_IN.x, WALK_IN.y);
    session.canWalkIn = null;
  }
  if (session.paused) {
    if (cycle === session.pausedAt + 1) player.sendMessage(PAUSED_MESSAGE);
    return;
  }
  if (session.intro) {
    if (player.getDialogueManager().getOwner() === session.intro) return;
    session.intro = null;
    session.nextWaveAt = Math.max(cycle, session.earliestWaveAt);
  }
  tendJad(player, session);
  CombatAchievements.tick(player);
  // A monster counts until its body is gone, as on live: the next wave, and a Tz-Kek's two halves, come on the tick
  // its death animation ends, not when its hitpoints run out.
  for (const npc of session.npcs) {
    if (npc.isRegistered()) {
      if (npc.getHitpoints() <= 0) continue;
      keepAfterPlayer(player, npc);
      continue;
    }
    session.npcs.delete(npc);
    splitTzKek(player, session, npc);
  }
  if (session.wave === FINAL_WAVE && session.jad && session.jad.getHitpoints() <= 0) {
    jadFalls(player, session, cycle);
    return;
  }
  if (session.nextWaveAt === -1 && session.npcs.size === 0 && session.wave < FINAL_WAVE) {
    session.wave = session.nextWave ?? session.wave + 1;
    session.nextWave = null;
    player.setAttribute(ATTR_WAVE, session.wave);
    if (session.logoutRequested) {
      session.paused = true;
      session.pausedAt = cycle;
      waveJingle(player);
      return;
    }
    session.nextWaveAt = cycle;
  }
  if (session.nextWaveAt !== -1 && cycle >= session.nextWaveAt) spawnWave(player, session);
}

/**
 * Jad's fall ends the run: his kill count as his death animation starts, his death graphic, the player's cheer as his
 * body goes, then the exit, which removes the healers still alive with it: recorded (rev 243, both runs) on the
 * same tick the player leaves his arena, 3 ticks after his body.
 */
function jadFalls(player, session, cycle) {
  const jad = session.jad;
  if (session.jadDownAt === -1) {
    session.jadDownAt = cycle;
    player.setAttribute(ATTR_WON, JAD_FALLING);
  }
  // Like NPCDeathTask, measure the movement wait on the tick after the killing hit.
  if (session.jadAnimationAt === -1 && cycle > session.jadDownAt) {
    session.jadAnimationAt = cycle + core.NPCDeathTask.ticksUntilAnimation(jad);
  }
  // Recorded (rev 243, tick 3187, and 13 kills in other recordings): the kill count line comes with his death
  // animation, a tick after the killing hit when he stood still, later when he had just stepped.
  if (cycle === session.jadAnimationAt) {
    const won = player.getAttribute(ATTR_WON);
    if (won === JAD_FALLING || won === JAD_DYING) player.setAttribute(ATTR_WON, JAD_CREDITED);
    creditJad(player, session);
    CombatAchievements.jadKilled(player);
  }
  if (session.jadAnimationAt !== -1 && cycle === session.jadAnimationAt + JAD_DEATH_GRAPHIC_TICKS) {
    const centre = core.Projectile.centreOf(jad);
    player.getPacketSender().sendGlobalGraphic(new core.Graphic(JAD_DEATH_GRAPHIC), centre.clone());
  }
  if (session.exitAt === -1 && !jad.isRegistered()) {
    player.performAnimation(new core.Animation(CHEER));
    session.exitAt = cycle + EXIT_DELAY_TICKS;
  }
}

/**
 * A win saved before Jad's death was over: his death event (the Slayer credit, the pet roll) never came, so he falls
 * again once he is in the world, killed by the player, his kill counted once (with this animation if the first one
 * never started). The win then goes on as usual.
 */
function jadFallsAgain(player, session, cycle) {
  const jad = session.jad;
  if (!jad) {
    session.jadFallsAgain = false;
    finishRun(player, FINAL_WAVE, true);
    return;
  }
  if (!jad.isRegistered()) return;
  session.jadFallsAgain = false;
  session.jadDownAt = cycle;
  jad.getCombat().addDamage(player, Math.max(1, jad.getHitpoints()));
  jad.setHitpoints(0);
}

/**
 * Jad's death event: from here a save pays the win alone. One that comes after the run was paid (the player died to a
 * healer in his death animation) still gives its Slayer credit, the player as killer.
 */
function jadDied({ npc, killer }) {
  const session = killer ? sessions.get(killer) : null;
  if (session && npc === session.jad) killer.setAttribute(ATTR_WON, JAD_DEAD);
}

/** Jads killed on a Slayer task, for the pet roll at their death event (the task may be done by then). */
const onTaskJads = new WeakSet();

/**
 * Jad's Slayer credit (recorded, rev 243, tick 3187: the task's count, the 25k line and the experience come with his
 * kill count line, as his death animation starts, not when it ends). Given once per run, here or at the pay-out
 * when the player died first; his death event then leaves it.
 */
function creditJad(player, session) {
  const jad = session?.jad;
  if (!jad || session.jadCredited) return;
  session.jadCredited = true;
  const request = { player, npc: jad, onTask: false };
  api.emitCustomEvent("slayer:on-task", request);
  if (request.onTask) {
    onTaskJads.add(jad);
    player.setAttribute(ATTR_JAD_ON_TASK, true);
  }
  api.emitCustomEvent("slayer:credit-kill", { player, npc: jad });
}

// Leaving a run without the win clears a TzTok-Jad Slayer task (Wiki: TzHaar Fight Cave, 13 August 2015). A win
// keeps it: Jad's death event credits his kill, and the rest of a task of 2 or 3 is still to do (Wiki: TzTok-Jad,
// Slayer: 2 or 3 Jads with the Master and Grandmaster Combat Achievements).
function leaveTaskArea(player) {
  const npcId = core.NpcIdentifiers.TZTOK_JAD;
  api.emitCustomEvent("slayer:leave-task-area", { player, npcId, message: "the fight cave" });
}

/** The TzTok-Jad Slayer task (slayer_task 97). */
const TZTOK_JAD_TASK_ID = 97;

/**
 * `slayer:on-task-match` (Tasks.Slayer.js): on a TzTok-Jad task, every monster of the player's run counts as
 * the task's, Jad's healers too: for the on-task bonuses that ask `slayer:on-task` (the Slayer helmet's for the
 * whole run, as the Wiki has it for TzKal-Zuk's) and for their Slayer XP, which the Wiki adds up for a task's
 * run (Slayer task/TzHaar: 11,760 from the waves and healers) and rsprox 83 shows for each of them. Only the
 * player's own run: asked by id, inside one.
 */
function onTaskMatch(request) {
  if (!request || request.task?.taskId !== TZTOK_JAD_TASK_ID || !request.player) return;
  const session = sessions.get(request.player);
  if (!session) return;
  if (request.npc) {
    if (request.npc.__fightCaveRun === session) request.onTask = true;
    return;
  }
  request.onTask = true;
}

/** "slayer:task-kill": Jad's Slayer experience is his own, told as recorded. */
function jadSlayerXp(kill) {
  if (kill?.npcId !== core.NpcIdentifiers.TZTOK_JAD) return;
  kill.xp = JAD_SLAYER_XP;
  kill.player?.sendMessage?.(JAD_SLAYER_XP_MESSAGE);
}

/** Jad is down: his killing hit has landed (processRun marks it after the player's own turn, a click included). */
function jadDown(session) {
  return session.jadDownAt !== -1 || (session.wave === FINAL_WAVE && !!session.jad && session.jad.getHitpoints() <= 0);
}

// The Elite Karamja Diary doubles it (Wiki: Karamja Diary).
function tokkulFor(player, amount) {
  const request = { player, amount };
  api.emitCustomEvent("diary:tokkul", request);
  return request.amount;
}

// Ends the run outside the cave: at the exit, or where a teleport has already `landed` them. Tokkul is N(N+1) for N
// waves cleared (paidWaves), plus 4,000 for Jad.
function finishRun(player, wavesCleared, wonJad, paidWaves = wavesCleared, landed = null) {
  const { ItemIdentifiers: Items } = core;
  const session = sessions.get(player);
  // A death before his death animation: the credit comes with the pay-out.
  if (wonJad) creditJad(player, session);
  sessions.delete(player);
  player.setAttribute(ATTR_WAVE, null);
  player.setAttribute(ATTR_ROTATION, null);
  player.setAttribute(ATTR_WON, false);
  player.setAttribute(ATTR_JAD_ON_TASK, false);
  if (session) {
    // A pending logout request ends with the run (death, the exit, Jad's win), so its varbit goes too.
    if (session.logoutRequested) {
      session.logoutRequested = false;
      player.getPacketSender().sendVarbit(LOGOUT_VARBIT, 0);
    }
    session.healers.forEach((healer) => api.removeNpc(healer));
    rescueGroundItems(session.area, landed ?? tile(EXIT));
    session.area.leave(player, false);
    if (player.getArea() === session.area) player.setArea(null);
    session.area.destroy();
  }
  player.getCombat().reset();
  if (!landed) player.moveTo(tile(EXIT));
  if (!wonJad) leaveTaskArea(player);
  CombatAchievements.finish(player, wonJad);
  give(player, Items.TOKKUL, tokkulFor(player, paidWaves * (paidWaves + 1) + (wonJad ? JAD_KILL_BONUS : 0)));
  if (wonJad) {
    waveJingle(player);
    give(player, Items.FIRE_CAPE, 1);
    api.emitCustomEvent("collection-log:obtain", { player, itemId: Items.FIRE_CAPE, amount: 1 });
    say(player, CAPE_LINE, CAPE_ANIMATION);
  } else if (wavesCleared === 0) {
    say(player, "Well I suppose you tried... better luck next time.", CONSOLATION_ANIMATION);
  } else {
    say(player, "Well done in the cave, here take TokKul as reward.");
  }
}

// Drops (a Jad pet roll included) would vanish with the instance; hand them over at the exit.
function rescueGroundItems(area, to) {
  const { ItemOnGroundManager, World } = core;
  for (const item of [...World.getItems()]) {
    // A stack picked up this tick is only marked pending until the next ground-item pass: it is in the inventory
    // already, and moving it to the exit as well gave it twice (Gallery.ChampionsChallenge skips these too).
    if (item.isPendingRemoval?.() || item.getPrivateArea() !== area) continue;
    // Moved as the same stack: its despawn timer carries on rather than restarting at the exit.
    ItemOnGroundManager.relocate(item, to.clone(), null);
  }
}

/**
 * ::fightcavewave <n> (developer): the next wave to spawn is n. In a run, a wave under way is
 * finished first; outside, the next run starts at it. As ::infernowave does for the Inferno.
 */
function setNextWave({ player, parts }) {
  const wave = Number(parts?.[1]);
  if (!Number.isInteger(wave) || wave < 1 || wave > FINAL_WAVE) {
    player.sendMessage(`Usage: ::fightcavewave <1-${FINAL_WAVE}>`);
    return;
  }
  const session = sessions.get(player);
  if (!session) {
    player.setAttribute(ATTR_START_WAVE, wave);
    player.sendMessage(`Your next Fight Cave run starts at wave ${wave}.`);
    return;
  }
  if (session.nextWaveAt !== -1 || session.intro || session.paused) {
    session.wave = wave;
    player.setAttribute(ATTR_WAVE, wave);
    player.sendMessage(`The next wave is wave ${wave}.`);
    return;
  }
  session.nextWave = wave;
  player.sendMessage(`Once this wave is cleared, the next is wave ${wave}.`);
}

// The automatic step into the arena must not replace a new walk, teleport or movement hold.
let shutdowns = 0;

function shutdown() {
  shutdowns++;
}

function unavailable(player) {
  return gone(player) || player.isLeavingWorld?.() || player.isLoggingOut?.()
    || core.Server?.isShuttingDown?.() || player.getMovementQueue?.().isMovementBlocked?.();
}

function walkInCheck(player) {
  const queue = player.getMovementQueue?.();
  const force = player.getForceMovementGeneration?.(), block = queue?.getBlockMovementGeneration?.();
  const serial = player.getTeleportSerial?.();
  const starts = player.getTeleportStarts?.(), stop = shutdowns;
  return () => stop === shutdowns && !unavailable(player) && !queue?.size?.()
    && player.getLocation().equals(tile(ENTRY)) && player.getTeleportSerial?.() === serial
    && player.getTeleportStarts?.() === starts
    && player.getForceMovementGeneration?.() === force && queue?.getBlockMovementGeneration?.() === block;
}

function enterCave({ player }) {
  if (sessions.has(player) || pendingWins.has(player) || unavailable(player)) return true;
  if (Entering.refused(player)) return true;
  const wave = Number(player.getAttribute(ATTR_START_WAVE) ?? 1);
  player.setAttribute(ATTR_START_WAVE, null);
  const session = startRun(player, wave, rotationAt(Date.now()), ENTRY);
  session.walkInAt = core.World.getProcessCycle() + 1;
  openIntro(player, session);
  session.canWalkIn = walkInCheck(player);
  return true;
}

// The entry line, which holds the run's next wave until it is closed (by its continue or any click that closes it).
function openIntro(player, session) {
  session.intro = {};
  say(player, ENTRY_LINE, ENTRY_ANIMATION, session.intro);
}

/**
 * "player:bootstrap-complete": a resumed run's entry line, once the login's game frame is up; or a win saved before
 * its pay-out is paid now (cape, TokKul and TzHaar-Mej-Jal's line at the exit), its kill already counted.
 */
function resumeIntro({ player }) {
  if (pendingWins.delete(player)) {
    if (!hasSavedWin(player) || player.getAttribute(ATTR_WON) !== JAD_DEAD) return;
    CombatAchievements.killCounted(player);
    finishRun(player, FINAL_WAVE, true);
    return;
  }
  const session = sessions.get(player);
  if (session?.intro && player.getDialogueManager().getOwner() !== session.intro) openIntro(player, session);
}

/** "welcome-screen:skip": live logs a player back into a run without the welcome screen. */
function skipWelcomeScreen(event) {
  if (hasSavedRun(event.player) || hasSavedWin(event.player)) event.skip = true;
}

// Recorded (rev 243): leaving by the exit while paused before wave 3 paid 24 Tokkul with the Elite Karamja Diary,
// 2 x 3 x 4: the wave the run is on counts, as on a death, not the 2 cleared. Once Jad is down the exit is the win,
// but only after his death event (the Slayer credit, the pet roll): until then the click does nothing, and the usual
// pay-out comes on its own.
function leaveCave({ player }) {
  const session = sessions.get(player);
  // A teleport under way is the way out already. A held or dying player may still leave.
  if (!session || player.getArea() !== session.area || player.isTeleportingReturn?.()) return true;
  if (jadDown(session)) {
    if (player.getAttribute(ATTR_WON) === JAD_DEAD) finishRun(player, FINAL_WAVE, true);
    return true;
  }
  const wave = session.wave;
  finishRun(player, Math.max(wave - 1, 0), false, wave > 1 ? wave : 0);
  return true;
}

// Recorded (rev 243): dying in wave 31 paid 1,984 Tokkul with the Elite Karamja Diary, 2 x 31 x 32: the wave died in
// counts, not the 30 cleared. A death before any wave is cleared pays nothing (ours; not recorded). The death itself is
// the usual one, "Oh dear, you are dead!" with its jingle (older captures, rsprox 227/00075 and 234/03276, had "You have
// been defeated!").
function caveDeath(event) {
  const session = sessions.get(event.player);
  if (!session) return;
  event.handled = true;
  // Falling to a healer after Jad is already down still counts as the win.
  if (jadDown(session)) finishRun(event.player, FINAL_WAVE, true);
  else finishRun(event.player, session.wave - 1, false, session.wave > 1 ? session.wave : 0);
}

// The TzRek-Jad pet is 1/100 from a Jad killed on a Slayer task, 1/200 otherwise (Wiki: TzTok-Jad).
function jadPetChance({ player, npc, rules }) {
  if (npc?.getId?.() !== core.NpcIdentifiers.TZTOK_JAD || !Array.isArray(rules)) return;
  const request = { player, npc, onTask: onTaskJads.has(npc) };
  if (!request.onTask) api.emitCustomEvent("slayer:on-task", request);
  if (request.onTask) rules.push({ pattern: TZREK_JAD, multiplier: 2 });
}

function inRun(player) {
  return sessions.has(player);
}

function keepItemsInCave(event) {
  if (sessions.has(event.player)) event.shouldDrop = false;
}

/**
 * "ring-of-life:can-escape", for a Defence or max cape too. Wiki, Ring of life: since 29 May 2007 it doesn't take anyone
 * out of the cave, and since 2 March 2022 it does for a Hardcore Group Ironman. A teleport the player chooses is allowed.
 */
function limitRingOfLife(request) {
  if (sessions.has(request.player)) request.hardcoreGroupOnly = true;
}

/**
 * "escape-crystal:escape": its own triggers (Auto-afk, ring of life) stay silent, as the cave isn't among the places the
 * Wiki lists for it (Escape crystal). On a Hardcore World it works wherever teleports do; there its Teleport option is a
 * teleport the player chooses.
 */
function silenceEscapeCrystal(request) {
  if (request.cause !== "teleport" && sessions.has(request.player)) request.handled = true;
}

// The logout button mid-wave (or with Jad down) waits for the wave to end, which pauses the cave
// with the next wave saved; paused or between waves it goes straight through. A second click in the same wave
// logs out at once (Wiki: "clicking the logout button twice during the same wave"; rsprox
// 236/03959.txt:5305-5348 logs out the tick after it), and like a dropped connection it restarts
// the wave it happened in. Once Jad is down there is no wave left to repeat: every click waits
// for the exit, which pays the run and then logs out.
function holdLogout(event) {
  const session = sessions.get(event.player);
  if (!session) return;
  const won = jadDown(session);
  if ((session.nextWaveAt !== -1 || session.intro || session.paused) && !won) return;
  if (session.logoutRequested && !won) return;
  session.logoutRequested = true;
  event.player.getPacketSender().sendVarbit(LOGOUT_VARBIT, 1);
  event.allow = false;
  event.reason = LOGOUT_PAUSED;
}

/** Players saved between Jad's death event and the pay-out, paid once the login's game frame is up. */
const pendingWins = new WeakSet();

function hasSavedWin(player) {
  const won = player.getAttribute(ATTR_WON);
  return (won === JAD_FALLING || won === JAD_DYING || won === JAD_CREDITED || won === JAD_DEAD) && inCave(player);
}

function hasSavedRun(player) {
  const wave = Number(player.getAttribute(ATTR_WAVE) ?? 0);
  return wave >= 1 && wave <= FINAL_WAVE && inCave(player);
}

// Back in after a logout: the saved wave (the next one after a pause, else the one logged out in), from the middle of
// the room, with the same rotation, behind the entry line again (recorded, rev 243: the line came with the login, no
// welcome screen, and the wave as its continue was clicked). The line waits for the login's game frame, which would
// otherwise close it on the client. Anyone left inside without a run (an old save) is put back outside, and a run
// saved by someone who had already left the cave is dropped. A win saved after Jad's death event is paid at login
// (resumeIntro); one saved before it is back in the cave for his death to run again (jadFallsAgain).
function resumeRun({ player }) {
  pendingWins.delete(player);
  const wave = Number(player.getAttribute(ATTR_WAVE) ?? 0);
  if (hasSavedWin(player) && player.getAttribute(ATTR_WON) === JAD_DEAD) {
    pendingWins.add(player);
  } else if (hasSavedWin(player)) {
    const session = startRun(player, FINAL_WAVE, Number(player.getAttribute(ATTR_ROTATION) ?? 0), RESUME);
    session.jad = spawn(session, player, core.NpcIdentifiers.TZTOK_JAD, jadSpawn(session.rotation), false);
    session.jadFallsAgain = true;
    // Saved before his death animation, the kill is counted and credited when he falls again; after it, both were
    // saved, so his death event this time gives no second Slayer credit. An older save in his death animation
    // (JAD_DYING) has the kill counted but not yet credited: the credit comes as he falls again.
    const won = player.getAttribute(ATTR_WON);
    if (won === JAD_DYING) CombatAchievements.killCounted(player);
    if (won === JAD_CREDITED) {
      CombatAchievements.killCounted(player);
      session.jadCredited = true;
      if (player.getAttribute(ATTR_JAD_ON_TASK) === true) onTaskJads.add(session.jad);
      api.emitCustomEvent("slayer:credit-kill", { player, npc: session.jad, credited: true });
    }
  } else if (hasSavedRun(player)) {
    startRun(player, wave, Number(player.getAttribute(ATTR_ROTATION) ?? 0), RESUME).intro = {};
  } else if (inCave(player)) {
    player.moveTo(tile(EXIT));
  } else {
    player.setAttribute(ATTR_WAVE, null);
    player.setAttribute(ATTR_ROTATION, null);
    player.setAttribute(ATTR_WON, false);
    player.setAttribute(ATTR_JAD_ON_TASK, false);
  }
}

// A level-45 Tz-Kek splits into two level-22s once its body is gone (the tick its death animation ends), as all 40
// recorded splits did. Each half lands on a tile of its footprint or the ring round it, the two sometimes together;
// "pop1" is heard from its tile.
function splitTzKek(player, session, npc) {
  const { NpcIdentifiers: Npcs, Misc, RegionManager } = core;
  if (npc.getId() !== Npcs.TZ_KEK_3 && npc.getId() !== Npcs.TZ_KEK_4) return;
  const x = npc.getLocation().getX();
  const y = npc.getLocation().getY();
  const size = Math.max(1, npc.getSize?.() ?? 2);
  player.getPacketSender().sendAreaSound(SPLIT_SOUND, x, y, 0, 1, 0, SPLIT_SOUND_RADIUS);
  const landing = () => {
    for (let tries = 0; tries < 8; tries++) {
      const at = { x: x + Misc.randomInclusive(-1, size), y: y + Misc.randomInclusive(-1, size) };
      if (!RegionManager.blocked(tile(at), session.area)) return at;
    }
    return { x, y };
  };
  spawn(session, player, Npcs.TZ_KEK_5, landing());
  spawn(session, player, Npcs.TZ_KEK_5, landing());
}

/** Wiki (Dynamite(p)): refused from the inventory and on a monster; one lit on the ground still works. */
function refuseDynamite(request) {
  if (request.way === "ground" || !inCave(request.player)) return;
  request.allowed = false;
  request.message = "It's probably dangerous to set dynamite in so much heat and fire.";
}

/** Playable encounter IDs, read without starting a run or rolling rewards. */
function describeEncounters({ npcIds }) {
  for (let wave = 1; wave < FINAL_WAVE; wave++) for (const id of waveMonsters(wave)) npcIds.add(id);
  const N = core.NpcIdentifiers;
  for (const id of [N.TZTOK_JAD, N.YT_HURKOT, N.TZ_KEK_5]) npcIds.add(id);
}

module.exports = {
  bossFight: (coreApi) => require("./tzhaar/Facts.TzhaarFightCaves").factsOf({ core: coreApi, bounds: BOUNDS, exit: EXIT, entrance: coreApi.ObjectIdentifiers.CAVE_ENTRANCE_44, wait: RESUME }),
  name: "TzhaarFightCaves",
  description: "Adds the TzHaar Fight Cave: 63 waves ending with TzTok-Jad, healers, wave resume on logout and the cave's entry and exit.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    Monsters(pluginApi);
    CombatAchievements(pluginApi);
    Resurrection(pluginApi, { inRun });
    require("./tzhaar/FireCapeExchange.TzhaarFightCaves")(pluginApi);
    pluginApi.persistAttribute(ATTR_WAVE, null);
    pluginApi.persistAttribute(ATTR_ROTATION, null);
    pluginApi.persistAttribute(ATTR_WON, false);
    pluginApi.persistAttribute(ATTR_JAD_ON_TASK, false);
    pluginApi.onObjectFirstClick(core.ObjectIdentifiers.CAVE_ENTRANCE_44, enterCave);
    pluginApi.onObjectFirstClick(core.ObjectIdentifiers.CAVE_ENTRANCE_45, leaveCave);
    pluginApi.onObjectSecondClick(core.ObjectIdentifiers.CAVE_ENTRANCE_45, leaveCave);
    pluginApi.onServerShutdown(shutdown);
    pluginApi.onPlayerLogin(resumeRun);
    pluginApi.onCombatHitResolved(hitResolved);
    pluginApi.onCustomEvent("combat:hit-queued", hitQueued);
    pluginApi.onPlayerDeath(caveDeath);
    pluginApi.onShouldDropItemsOnDeath(keepItemsInCave);
    pluginApi.onCanLogout(holdLogout);
    pluginApi.onCustomEvent("ring-of-life:can-escape", limitRingOfLife);
    pluginApi.onCustomEvent("escape-crystal:escape", silenceEscapeCrystal);
    pluginApi.onCustomEvent("npc-drops:tertiary-chance", jadPetChance);
    pluginApi.onNpcDeath(jadDied);
    pluginApi.onCustomEvent("slayer:task-kill", jadSlayerXp);
    pluginApi.onCustomEvent("slayer:on-task-match", onTaskMatch);
    pluginApi.onCustomEvent("player:bootstrap-complete", resumeIntro);
    pluginApi.onCustomEvent("firemaking:dynamite", refuseDynamite);
    pluginApi.onCustomEvent("welcome-screen:skip", skipWelcomeScreen);
    pluginApi.onCustomEvent("bestiary:encounters", describeEncounters);
    pluginApi.registerCommand("fightcavewave", setNextWave, core.PlayerRights.DEVELOPER, "Set the next Fight Cave wave");
  },
  waveMonsters,
  waveSpawns,
  jadSpawn,
  rotationAt,
  setNextWave,
  onTaskMatch,
};
