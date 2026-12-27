/**
 * Another Slice of H.A.M.: the tunnel under the Lumbridge Swamp Caves (rsprox recording AnotherSliceOfHAM.bin, rev 243.1,
 * private: docs/quests/another-slice-of-ham/README.md; bracketed ticks are its). Every way in is a fresh copy, with the same guards from the start [2268, 2363, 3577].
 *
 * rsprox.com 70d75f90624e4db28046ffbd5c264556 t1767-1944 and f46dc50168b44648b4c41aea7090c7d0 t1806-2008 play it twice more, with the
 * same ticks from the guard's run on; a "t" tick is of the first of those two.
 *
 * - Coming down [2271-2286]: the guard sees the goblins and runs for the others.
 * - He (A) calls them at his post, and leads B back west, B two ticks behind. At the corridor's end they look up the
 *   passage: a sergeant left there is attacked, otherwise they search to the top and walk back.
 * - Walking on past the side room brings guard D out from the far end, who does the same.
 * - Guard C watches the ladder. A sergeant coming along with the player keeps him busy.
 * - The side room and the crates hide the player. A guard who sees them comes over and throws them out; the one at
 *   the end sees the whole stretch to the corner.
 * - The fights are for show: the sergeants are never hurt and the guards never fall.
 *
 * Ours: how long returning guards rest before their next round, and a sergeant's steps between the captured ones.
 */
const GUARD_ID = 5141;
const MOSSFISTS_ID = 5161;
const SLIMETOES_ID = 5162;
const SERGEANT_IDS = [MOSSFISTS_ID, SLIMETOES_ID];
const SERGEANT_NAMES = { [MOSSFISTS_ID]: "Sergeant Mossfists", [SLIMETOES_ID]: "Sergeant Slimetoes" };

const COPY = { source: [2384 >> 3, 5520 >> 3], size: [5, 6] };
const BOUNDS = [[2384, 2423, 5520, 5567, 0]];
const CAVE_TILE = [3171, 9569, 0];
/** Where a caught player lands: beside the hole in the swamp. */
const THROWN_OUT_TILE = [3170, 3173, 0];
const START_TILE = [2397, 5556, 0];
const MUSIC = 276; // H.A.M. and Seek

const INTRO_VARIANT = "the-under-underground";
const BOTH_VARIANT = "the-under-underground-coordinating-with-the-sergeants-with-both-sergeants";
const ONE_VARIANT = "the-under-underground-coordinating-with-the-sergeants-with-one-sergeant";
const BUSY_VARIANT = "the-distraction-talking-to-either-of-the-sergeants-while-they-are-fighting-the-guards";

const VARBIT_MIDDLE_GUARD = 3559; // slice_added_middle_corridor_guard

const DOOR_TILE = [2399, 5542];
const DOOR_OUTSIDE = [2398, 5542];
const CLOSED_DOOR_LOC = 23378;
const OPEN_DOOR_LOC = 23379;
/** It stands open for the player alone (t1847-1849), or for a sergeant behind them too (t1801-1805). */
const DOOR_OPEN_TICKS = 2;
const DOOR_FOLLOWED_TICKS = 4;

const CLIMB_ANIM = 828;
const LADDER_TICKS = 3;
const THROWN_ANIM = 4191; // the fall the player gets up from in the swamp
const THROW_MOVE_TICKS = 3;
const CAUGHT_MESSAGE = "You are caught and thrown out of the tunnel.";

/** A's run from the passage to his place, twenty ticks (t1778-1797); he calls there, and leaves six ticks later, B eight. */
const A_RUN = [[2398, 5545], [2398, 5538], [2399, 5537], [2400, 5536]];
const A_POST = [2410, 5536];
const B_POST = [2411, 5536];
const C_POST = [2413, 5527];
const D_START = [2412, 5527];
const A_LEAVES = 6;
const B_LEAVES = 8;
/** The player this far along the corridor brings D out: his varbit a tick later, he himself two after that (t1853-1857). */
const MIDDLE_GUARD_X = 2400;
const MIDDLE_GUARD_TICKS = 2;
const CORRIDOR_WEST_END = [2398, 5537];
/** Past the corner of the wall from there: they go north first. */
const BEHIND_CORNER = [2397, 5538];
const PASSAGE_TOP = [2397, 5551];
const PATROL_WEST = { a: [[2409, 5537], CORRIDOR_WEST_END], b: [[2410, 5537], CORRIDOR_WEST_END],
  d: [[2412, 5529], [2411, 5530], [2411, 5536], [2410, 5537], CORRIDOR_WEST_END] };
const PATROL_BACK = { a: [CORRIDOR_WEST_END, [2409, 5537], A_POST], b: [CORRIDOR_WEST_END, [2410, 5537], B_POST],
  d: [CORRIDOR_WEST_END, [2410, 5537], [2411, 5535]] };
/** At the end of the corridor before the guard acts on what is up the passage (t1814-1817, t1817-1819, t1879-1881). */
const LOOK_TICKS = { a: 2, b: 1, d: 1 };
const REST_TICKS = 20;
const CORRIDOR_SIGHT = 3;
const PASSAGE_SIGHT = 10;
const CATCH_LIMIT_TICKS = 12;
/** C sees the player from the corner on (t1932, f46dc501 t1990). */
const CORNER = { minX: 2411, maxY: 5537 };
const SERGEANT_REACH = 3;
const ENGAGE_RANGE = 2;
const C_FIGHT_TILE = [2412, 5531];
const C_SERGEANT_TILE = [2412, 5532];

/** The guards swing every five ticks, a sergeant every six, and each blow lands on the next tick (rsprox.com f46dc501 t1875-1972). */
const SWING_TICKS = 5;
const SERGEANT_SWING_TICKS = 6;
const GUARD_SWING_ANIM = 390;
const GUARD_BLOCK_ANIM = 388;
const SERGEANT_SWING_ANIM = 6154;
const SERGEANT_BLOCK_ANIM = 6155;
const GUARD_MAX_LOSS = 7;
const GUARD_MIN_HITPOINTS = 8;
const GUARD_SWING_SOUND = 2516;
/** Each of the sergeant's blows as it lands, for a player who can see it. */
const FIGHT_SOUND = 1980;
const FIGHT_SOUND_RANGE = 14;
/** Said by a guard who comes to a sergeant already fighting, on the other guard's swing: five of eight, and none of the eight who began a fight (70d75f90 t1895, f46dc501 t1876, feb24aa0 t6456, t6597, t6802). */
const GUARD_WAR_CRY = "Die goblin!";
const GUARD_WAR_CRY_CHANCE = 5 / 8;
const FIGHT_SHOUTS = ["Quick! Me keep human busy!", "Ha ha ha!", "Take that!"];

/** The floor the guards and sergeants use: the passage, the corridor, the side room, the last stretch. */
function isFloor([x, y]) {
  if (isRoom([x, y])) return x <= 2401 && y >= 5540 && y <= 5545;
  if (x >= 2395 && x <= 2398 && y >= 5538) return (x >= 2396 || y >= 5548) && y <= 5558;
  if (y === 5536 || y === 5537) return x >= 2398 && x <= 2412;
  if (x >= 2410 && x <= 2412) return y >= 5527 && y < 5536;
  return x === 2413 && y >= 5527 && y <= 5530;
}

function isRoom([x, y]) {
  return x >= 2399 && y >= 5539;
}

/** In a gap between the pillars, out of the corridor's line. */
function isNook([x, y]) {
  return x >= 2399 && x <= 2409 && (y === 5535 || y === 5538);
}

/** `hooks`: descend(player), down the far ladder to the railway, and talks. */
module.exports = function createSliceTunnel(api, stage, hooks) {
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  const near = (a, b, range) => stage.distance(a, b) <= range;

  function enter(player) {
    const state = stage.open(player, {
      kind: "tunnel", ...COPY, bounds: BOUNDS, at: START_TILE, exit: CAVE_TILE, music: MUSIC, dark: true, onTick, onEnd,
    });
    player.getPacketSender().sendVarbit(VARBIT_MIDDLE_GUARD, 0);
    state.guards = [];
    state.sergeants = [
      { name: "mossfists", id: MOSSFISTS_ID, mode: "follow" },
      { name: "slimetoes", id: SLIMETOES_ID, mode: "follow" },
    ];
    state.phase = "intro";
    stage.cutscene(state, true);
    stage.actor(state, "mossfists", MOSSFISTS_ID, [2396, 5556, 0], [2397, 5556]);
    stage.actor(state, "slimetoes", SLIMETOES_ID, [2398, 5556, 0], [2397, 5556]);
    stage.actor(state, "lookout", GUARD_ID, [2397, 5546, 0], [2397, 5556]);
    const ready = hooks.talks.waitingForMap(player);
    stage.later(state, stage.MAP_TICKS, () => {
      stage.fade(state, false);
      if (!ready()) return introDone(state);
      stage.play(state, {
        npcId: GUARD_ID, variant: INTRO_VARIANT,
        heads: { Guard: GUARD_ID, "Sergeant Mossfists": MOSSFISTS_ID, "Sergeant Slimetoes": SLIMETOES_ID }, cast: {},
        cues: [
          { text: "Oh no! Goblins!", move: [2397, 5543, 350], look: [2397, 5556, 100], hold: 3, run: () => stage.later(state, 4, () => lookoutRuns(state)) },
          { text: "He's probably just gone", after: introDone },
        ],
        lost: introDone,
      });
    });
    return state;
  }

  function lookoutRuns(state) {
    const npc = state.actors.lookout;
    if (npc) state.guards.push({ key: "a", npc, mode: "run", path: [...A_RUN, A_POST], wait: A_LEAVES });
  }

  function introDone(state) {
    if (state.phase !== "intro") return;
    stage.endTalk(state);
    stage.cutscene(state, false);
    state.phase = "sneak";
    // Cut short before he ran.
    if (!state.guards.length) lookoutRuns(state);
    addGuard(state, "b", B_POST, "called", [2411, 5530]);
    addGuard(state, "c", C_POST, "watch", [2413, 5528]);
  }

  function addGuard(state, key, tile, mode, face) {
    const npc = stage.actor(state, `guard-${key}`, GUARD_ID, [...tile, 0], face);
    if (!npc) return null;
    npc.getMovementQueue().setBlockMovement(false);
    const guard = { key, npc, mode, path: [], wait: 0 };
    state.guards.push(guard);
    return guard;
  }

  // ---- each tick -------------------------------------------------------------------------------------------

  function onTick(state) {
    if (state.phase === "intro") {
      const runner = state.guards[0];
      if (runner?.mode === "run") run(state, runner);
      return;
    }
    if (state.phase !== "sneak") return;
    const here = stage.at(state.player);
    hideInRoom(state, here);
    if (!state.middle && here[0] >= MIDDLE_GUARD_X && !isRoom(here)) addMiddleGuard(state);
    for (const sergeant of state.sergeants) sergeantTick(state, sergeant, here);
    for (const guard of state.guards) {
      guardTick(state, guard, here);
      if (state.phase !== "sneak") return;
    }
  }

  /** The lookout, back to his post and calling the others. */
  function run(state, guard) {
    const at = stage.at(guard.npc);
    const arrives = guard.path.length === 1 && near(at, guard.path[0], 1);
    if (along(guard, at) && !arrives) return;
    guard.npc.forceChat("Goblins!");
    guard.mode = "wait";
    const other = state.guards.find(({ key }) => key === "b");
    if (other) call(other);
    state.called = state.tick;
  }

  function call(guard) {
    guard.mode = "wait";
    guard.wait = B_LEAVES + 1; // counted from this same tick
  }

  function addMiddleGuard(state) {
    state.middle = true;
    state.player.getPacketSender().sendVarbit(VARBIT_MIDDLE_GUARD, 1);
    stage.later(state, MIDDLE_GUARD_TICKS, () => {
      if (state.phase !== "sneak") return;
      const guard = addGuard(state, "d", D_START, "wait", [2412, 5520]);
      if (guard) guard.wait = 2; // this tick too
    });
  }

  /** The side room hides the player as the crates do (slice_hiding follows both). */
  function hideInRoom(state, here) {
    const inside = isRoom(here);
    if (inside === !!state.inRoom) return;
    state.inRoom = inside;
    if (!state.hidden) stage.setHiding(state.player, inside);
  }

  // ---- guards ----------------------------------------------------------------------------------------------

  function guardTick(state, guard, here) {
    const at = stage.at(guard.npc);
    switch (guard.mode) {
      case "run":
        return run(state, guard);
      case "called":
        // His fellow called while the player was still listening.
        if (state.called !== undefined) call(guard);
        return;
      case "wait":
        if (--guard.wait > 0) return;
        guard.mode = "west";
        guard.path = PATROL_WEST[guard.key].slice();
        return along(guard, at);
      case "west":
        if (notices(state, guard, at, here)) return;
        if (along(guard, at)) return;
        guard.mode = "look";
        guard.wait = LOOK_TICKS[guard.key];
        return;
      case "look":
        if (seesPlayer(state, guard, at, here, PASSAGE_SIGHT) || --guard.wait > 0) return;
        if (seesSergeant(state, guard, at)) return;
        guard.mode = "north";
        guard.path = [PASSAGE_TOP];
        return;
      case "north":
        if (notices(state, guard, at, here, PASSAGE_SIGHT) || along(guard, at)) return;
        guard.mode = "back";
        guard.path = PATROL_BACK[guard.key].slice();
        return;
      case "back":
        if (notices(state, guard, at, here) || along(guard, at)) return;
        guard.mode = "wait";
        guard.wait = REST_TICKS;
        return;
      case "watch":
        return watch(state, guard, here);
      case "chase":
        return chase(state, guard, at, here);
      case "engage":
        return engage(state, guard, at);
      case "fight":
        return fight(state, guard, at);
      default:
    }
  }

  /** One step along the guard's path; false when it is walked. */
  function along(guard, at) {
    while (guard.path.length && same(at, guard.path[0])) guard.path.shift();
    if (!guard.path.length) return false;
    step(guard.npc, at, guard.path[0]);
    return true;
  }

  /** A patrolling guard's eyes: the player first, then a sergeant to fight. */
  function notices(state, guard, at, here, range = at[1] >= 5538 ? PASSAGE_SIGHT : CORRIDOR_SIGHT) {
    return seesPlayer(state, guard, at, here, range) || seesSergeant(state, guard, at);
  }

  function seesPlayer(state, guard, at, here, range) {
    if (hiddenFrom(state, at, here) || !near(at, here, range) || !inLine(at, here)) return false;
    guard.npc.forceChat("You there!");
    spotted(state, guard);
    return true;
  }

  /** He calls and sets off at once. */
  function seesSergeant(state, guard, at) {
    const sergeant = state.sergeants.find((other) => {
      const tile = stage.at(state.actors[other.name]);
      return !isRoom(tile) && near(at, tile, at[1] >= 5538 || guard.mode === "look" ? PASSAGE_SIGHT * 2 : 1) && inLine(at, tile);
    });
    if (!sergeant) return false;
    const first = !state.guards.some((other) => other.sergeant === sergeant);
    guard.npc.forceChat(first || guard.key === "d" ? "Goblin!" : "Kill it!");
    guard.sergeant = sergeant;
    guard.mode = "engage";
    if (sergeant.mode === "follow") sergeant.mode = "wait";
    engage(state, guard, at);
    return true;
  }

  function hiddenFrom(state, at, here) {
    if (state.hidden || isRoom(here)) return true;
    return isNook(here) && !near(at, here, 1);
  }

  /** The passage and the corridor each see along themselves; round their corner only what is close. */
  function inLine(at, tile) {
    const passage = ([x, y]) => x <= 2398 && y >= 5537;
    const corridor = ([, y]) => y <= 5538;
    return (passage(at) && passage(tile)) || (corridor(at) && corridor(tile)) || near(at, tile, 2);
  }

  function spotted(state, guard) {
    guard.mode = "chase";
    guard.wait = CATCH_LIMIT_TICKS;
  }

  function chase(state, guard, at, here) {
    if (near(at, here, 1) || --guard.wait <= 0) return caught(state);
    step(guard.npc, at, here);
  }

  /** C: the player round the corner, alone or with a sergeant to occupy him. */
  function watch(state, guard, here) {
    if (here[0] < CORNER.minX || here[1] > CORNER.maxY) return;
    const sergeant = state.sergeants.find((other) => other.mode === "follow"
      && near(stage.at(state.actors[other.name]), here, SERGEANT_REACH) && !isRoom(stage.at(state.actors[other.name])));
    if (!sergeant) {
      guard.npc.forceChat("Intruder!");
      return spotted(state, guard);
    }
    state.actors[sergeant.name].forceChat("Die pink human!");
    guard.npc.forceChat("Goblin!");
    guard.sergeant = sergeant;
    guard.mode = "engage";
    guard.post = C_FIGHT_TILE;
    sergeant.mode = "charge";
    sergeant.post = C_SERGEANT_TILE;
  }

  /**
   * Two tiles from him the sergeant strikes, stepping in; his first guard swings a tick after that (t1834-1836), C at the
   * ladder two (t1937-1939).
   */
  function engage(state, guard, at) {
    const { sergeant } = guard, npc = state.actors[sergeant.name], tile = stage.at(npc);
    if ((guard.post && !same(at, guard.post)) || !near(at, tile, ENGAGE_RANGE)) return step(guard.npc, at, guard.post ?? tile);
    guard.mode = "fight";
    guard.npc.setPositionToFace(npc.getLocation());
    guard.swing = state.tick + (guard.post ? 2 : 1);
    sergeant.mode = "fight";
    if (sergeant.swing !== undefined) return;
    sergeant.swing = state.tick;
    if (!near(at, tile, 1)) step(npc, tile, sergeant.post ?? at);
    sergeantFights(state, sergeant, npc);
  }

  /** A guard's side of the show fight: his swings, which the sergeant blocks for nothing. */
  function fight(state, guard) {
    const sergeant = state.actors[guard.sergeant.name];
    if (state.tick < guard.swing) return;
    const beat = (state.tick - guard.swing) % SWING_TICKS;
    if (beat === 0) {
      // The joining guard may still be several steps away (feb24 t6456, t6597).
      for (const other of state.guards) {
        if (other.sergeant !== guard.sergeant || other.rolledCry || other === guard) continue;
        if (other.mode !== "engage" && !(other.mode === "fight" && other.swing > state.tick)) continue;
        other.rolledCry = true;
        if (Math.random() < GUARD_WAR_CRY_CHANCE) other.npc.forceChat(GUARD_WAR_CRY);
      }
      stage.anim(guard.npc, GUARD_SWING_ANIM);
      stage.soundAt(guard.npc, GUARD_SWING_SOUND);
      if (!swings(state, guard.sergeant)) stage.anim(sergeant, SERGEANT_BLOCK_ANIM);
    } else if (beat === 1) {
      stage.hit(sergeant, 0);
    }
  }

  /** The guard a sergeant hits: the first who took him on. */
  function opponent(state, sergeant) {
    return state.guards.find((guard) => guard.mode === "fight" && guard.sergeant === sergeant);
  }

  const swings = (state, sergeant) => state.tick >= sergeant.swing && (state.tick - sergeant.swing) % SERGEANT_SWING_TICKS === 0;

  /** The sergeant's side: his guard blocks, and loses a little a tick later. */
  function sergeantFights(state, sergeant, npc) {
    const guard = opponent(state, sergeant);
    if (!guard) return;
    if (swings(state, sergeant)) {
      stage.anim(npc, SERGEANT_SWING_ANIM);
      stage.anim(guard.npc, GUARD_BLOCK_ANIM);
      npc.setPositionToFace(guard.npc.getLocation());
    } else if (state.tick > sergeant.swing && (state.tick - sergeant.swing) % SERGEANT_SWING_TICKS === 1) {
      const spare = guard.npc.getHitpoints() - GUARD_MIN_HITPOINTS;
      stage.hit(guard.npc, Math.max(0, Math.min(spare, Math.floor(Math.random() * (GUARD_MAX_LOSS + 1)))));
      if (near(stage.at(guard.npc), stage.at(state.player), FIGHT_SOUND_RANGE)) stage.sound(state, FIGHT_SOUND);
    }
    if (Math.random() < 0.3) npc.forceChat(FIGHT_SHOUTS[Math.floor(Math.random() * FIGHT_SHOUTS.length)]);
  }

  function caught(state) {
    if (state.phase === "caught") return;
    const { player } = state;
    state.phase = "caught";
    if (state.hidden) stage.stand(state, false);
    stage.endTalk(state);
    hooks.talks.end(player);
    player.getMovementQueue().reset().setBlockMovement(true);
    player.sendMessage(CAUGHT_MESSAGE);
    stage.fade(state, true);
    stage.later(state, THROW_MOVE_TICKS, () => stage.leaveFaded(state, THROWN_OUT_TILE, () => stage.anim(player, THROWN_ANIM)));
  }

  // ---- sergeants -------------------------------------------------------------------------------------------

  /** A tile towards `target` over the tunnel's floor, going through the side room's door when it is between. */
  function step(npc, at, target) {
    if (isRoom(at) !== isRoom(target)) {
      const door = isRoom(at) ? DOOR_TILE : DOOR_OUTSIDE;
      if (same(at, door)) {
        npc.moveTo(stage.Scenes.tileFor(npc, [...(isRoom(at) ? DOOR_OUTSIDE : DOOR_TILE), 0]));
        return;
      }
      target = door;
    }
    const dx = Math.sign(target[0] - at[0]), dy = Math.sign(target[1] - at[1]);
    const next = [[dx, dy], [dx, 0], [0, dy]]
      .filter(([x, y]) => x || y)
      .map(([x, y]) => [at[0] + x, at[1] + y])
      .find((tile) => isFloor(tile) && isRoom(tile) === isRoom(at) && !(same(at, CORRIDOR_WEST_END) && same(tile, BEHIND_CORNER)));
    if (next) stage.walk(npc, next);
  }

  function sergeantTick(state, sergeant, here) {
    const npc = state.actors[sergeant.name];
    if (!npc) return;
    const at = stage.at(npc);
    if (sergeant.mode === "charge") {
      if (!same(at, sergeant.post)) step(npc, at, sergeant.post);
      return;
    }
    if (sergeant.mode === "fight") return sergeantFights(state, sergeant, npc);
    if (sergeant.mode !== "follow") return;
    if (isRoom(at) !== isRoom(here)) return throughDoor(npc, at);
    if (!near(at, here, 1)) return step(npc, at, here);
    if (same(at, here)) standAside(npc, at);
  }

  /** The player has gone through the side room's door: he is at it a tick later and through it the next (t1801-1803, t1909-1911). */
  function throughDoor(npc, at) {
    const [near, far] = isRoom(at) ? [DOOR_TILE, DOOR_OUTSIDE] : [DOOR_OUTSIDE, DOOR_TILE];
    npc.moveTo(stage.Scenes.tileFor(npc, [...(same(at, near) ? far : near), 0]));
  }

  /** Off the player's tile, to a free one beside it. The two sergeants do stand on one tile (t1784). */
  function standAside(npc, at) {
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const tile = [at[0] + dx, at[1] + dy];
      if (isFloor(tile) && isRoom(tile) === isRoom(at)) return stage.walk(npc, tile);
    }
  }

  function talkToSergeant(player, npc) {
    const state = stage.stateOf(player);
    if (state?.phase !== "sneak") return false;
    const sergeant = state.sergeants.find(({ name }) => state.actors[name] === npc);
    if (!sergeant) return false;
    const other = state.sergeants.find((candidate) => candidate !== sergeant);
    const busy = sergeant.mode === "fight" || sergeant.mode === "charge";
    const speaker = { speakerId: sergeant.id, speakerName: SERGEANT_NAMES[sergeant.id] };
    state.speaking = { sergeant, other, ...speaker };
    const variant = busy ? BUSY_VARIANT : sergeant.mode === "follow" && other.mode === "follow" ? BOTH_VARIANT : ONE_VARIANT;
    npc.setPositionToFace(player.getLocation());
    return hooks.talks.play(player, sergeant.id, variant, { npc });
  }

  /** Whoever the player talks to is the one who answers. */
  function handleLine(event) {
    const state = stage.stateOf(event.player);
    const variant = event.playing?.variant;
    if (!state?.speaking || ![BOTH_VARIANT, ONE_VARIANT, BUSY_VARIANT].includes(variant)) return;
    if (typeof event.step.player === "string") return;
    event.speakerId = state.speaking.speakerId;
    event.speakerName = state.speaking.speakerName;
  }

  function handleChoice({ player, npcId, option }) {
    const state = stage.stateOf(player);
    if (!SERGEANT_IDS.includes(npcId) || state?.phase !== "sneak" || !state.speaking) return;
    const { sergeant, other } = state.speaking;
    const free = (one, mode) => { if (one.mode === "follow" || one.mode === "wait") one.mode = mode; };
    if (option === "Both of you follow me") [sergeant, other].forEach((one) => free(one, "follow"));
    // The one spoken to comes along, the other stays where he is [3596-3600].
    else if (option === "One of you wait here") { free(sergeant, "follow"); free(other, "wait"); }
    else if (option === "Both of you wait here") [sergeant, other].forEach((one) => free(one, "wait"));
    else if (option === "Wait here") free(sergeant, "wait");
    else if (option === "Follow me") free(sergeant, "follow");
  }

  // ---- the door, the crates, the ladders -------------------------------------------------------------------

  /** The side room's door lets the player through and swings shut behind them. */
  function useDoor(player) {
    const state = stage.stateOf(player);
    if (state?.phase !== "sneak" || state.throughDoor) return false;
    const inside = isRoom(stage.at(player));
    const path = inside ? [DOOR_OUTSIDE, [2397, 5542]] : [DOOR_TILE, [2400, 5542]];
    state.throughDoor = true;
    const token = state.doorToken = {};
    stage.loc(state, OPEN_DOOR_LOC, ...DOOR_TILE, { type: 0, rotation: 1 });
    stage.walkPlayer(state, same(stage.at(player), inside ? DOOR_TILE : DOOR_OUTSIDE) ? path : [inside ? DOOR_TILE : DOOR_OUTSIDE, ...path],
      () => { state.throughDoor = false; });
    const followed = state.sergeants.some(({ name, mode }) => mode === "follow" && isRoom(stage.at(state.actors[name])) === inside);
    stage.later(state, followed ? DOOR_FOLLOWED_TICKS : DOOR_OPEN_TICKS, () => {
      if (state.doorToken === token) stage.loc(state, CLOSED_DOOR_LOC, ...DOOR_TILE, { type: 0, rotation: 0 });
    });
    return true;
  }

  /** The tile west of the crate, facing it [3650-3684]. */
  function hideBehind(player, location) {
    const state = stage.stateOf(player);
    if (state?.phase !== "sneak") return false;
    const crate = stage.Scenes.toSource(player, location);
    stage.hide(state, [crate.getX() - 1, crate.getY()], [crate.getX(), crate.getY()]);
    return true;
  }

  /** Up to the swamp caves: the view stays, and the player is there a tick later (rsprox.com feb24aa0 t6464, t6604, t6741). */
  function climbOut(player) {
    const state = stage.stateOf(player);
    if (state?.kind !== "tunnel") return false;
    if (state.phase !== "sneak") return true;
    state.phase = "ladder";
    hooks.talks.end(player);
    player.getMovementQueue().reset();
    stage.anim(player, CLIMB_ANIM);
    stage.later(state, 1, () => stage.leave(state, CAVE_TILE));
    return true;
  }

  function climbDown(player) {
    const state = stage.stateOf(player);
    if (state?.kind !== "tunnel") return false;
    if (state.phase === "sneak") climb(state, () => {
      stage.leaveDark(state, CAVE_TILE);
      hooks.descend(player);
    });
    return true;
  }

  function climb(state, arrive) {
    state.phase = "ladder";
    state.player.getMovementQueue().reset().setBlockMovement(true);
    stage.anim(state.player, CLIMB_ANIM);
    stage.fade(state, true);
    stage.later(state, LADDER_TICKS, arrive);
  }

  function onEnd(state, logout) {
    if (logout) return;
    state.player.getPacketSender().sendVarbit(VARBIT_MIDDLE_GUARD, 0);
    if (state.inRoom) stage.setHiding(state.player, false);
  }

  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);

  return { enter, talkToSergeant, useDoor, hideBehind, climbOut, climbDown, SERGEANT_IDS };
};
