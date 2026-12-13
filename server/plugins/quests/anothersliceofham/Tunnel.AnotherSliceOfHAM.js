/**
 * Another Slice of H.A.M.: the tunnel under the Lumbridge Swamp Caves (rsprox recording AnotherSliceOfHAM.bin, rev 243.1,
 * private: docs/quests/another-slice-of-ham/README.md; bracketed ticks are its). Every way in is a fresh copy, with the same guards from the start [2268, 2363, 3577].
 *
 * - Coming down [2271-2286]: the guard sees the goblins and runs for the others.
 * - Guards A and B walk the corridor west once the player heads south, B two ticks behind. At its end they look up the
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
const DOOR_OPEN_TICKS = 5;

const CLIMB_ANIM = 828;
const LADDER_TICKS = 3;
const THROWN_ANIM = 4191; // the fall the player gets up from in the swamp
const THROW_MOVE_TICKS = 3;
const THROW_FADE_TICKS = 4;
const CAUGHT_MESSAGE = "You are caught and thrown out of the tunnel.";

/** The player heading south past here sets the first two guards going. */
const PATROL_TRIGGER_Y = 5552;
/** A runs back from the passage to his place [2291-2295], calls, and leaves six ticks later, B eight. */
const A_RUN_FROM = [2405, 5536];
const A_POST = [2410, 5536];
const B_POST = [2411, 5536];
const C_POST = [2413, 5527];
const D_START = [2412, 5527];
const A_LEAVES = 6;
const B_LEAVES = 8;
const MIDDLE_GUARD_X = 2402;
const CORRIDOR_WEST_END = [2398, 5537];
const PASSAGE_TOP = [2397, 5551];
const PATROL_WEST = { a: [[2409, 5537], CORRIDOR_WEST_END], b: [[2410, 5537], CORRIDOR_WEST_END],
  d: [[2412, 5529], [2411, 5530], [2411, 5536], [2410, 5537], CORRIDOR_WEST_END] };
const PATROL_BACK = { a: [CORRIDOR_WEST_END, [2409, 5537], A_POST], b: [CORRIDOR_WEST_END, [2410, 5537], B_POST],
  d: [CORRIDOR_WEST_END, [2410, 5537], [2411, 5535]] };
const LOOK_TICKS = 2;
const REST_TICKS = 20;
const CORRIDOR_SIGHT = 3;
const PASSAGE_SIGHT = 10;
const CATCH_LIMIT_TICKS = 12;
/** C sees the player from the corner on. */
const CORNER = { minX: 2410, maxY: 5536 };
const SERGEANT_REACH = 3;
const C_FIGHT_TILE = [2411, 5531];
const C_SERGEANT_TILE = [2411, 5532];

const SWING_TICKS = 5;
const GUARD_SWING_ANIM = 390;
const GUARD_BLOCK_ANIM = 388;
const SERGEANT_SWING_ANIM = 6154;
const SERGEANT_BLOCK_ANIM = 6155;
const GUARD_MAX_LOSS = 7;
const GUARD_MIN_HITPOINTS = 8;
const FIGHT_SOUND = 1980;
const FIGHT_SOUND_RANGE = 8;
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

/** `hooks`: descend(player), down the far ladder to the railway. */
module.exports = function createSliceTunnel(api, stage, hooks) {
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  const near = (a, b, range) => stage.distance(a, b) <= range;

  function enter(player) {
    const state = stage.open(player, {
      kind: "tunnel", ...COPY, bounds: BOUNDS, at: START_TILE, exit: CAVE_TILE, music: MUSIC, onTick, onEnd,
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
    stage.later(state, 1, () => {
      stage.Scenes.fade(player, false);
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
    stage.walk(state.actors.lookout, [2398, 5541]);
    stage.later(state, 6, () => stage.remove(state, "lookout"));
  }

  function introDone(state) {
    stage.endTalk(state);
    stage.cutscene(state, false);
    state.phase = "sneak";
    addGuard(state, "a", A_POST, "off");
    addGuard(state, "b", B_POST, "off", [2411, 5530]);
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
    if (state.phase !== "sneak") return;
    const here = stage.at(state.player);
    if (!state.patrolling && here[1] <= PATROL_TRIGGER_Y) startPatrol(state);
    hideInRoom(state, here);
    if (!state.middle && state.patrolling && here[0] >= MIDDLE_GUARD_X && !isRoom(here)) addMiddleGuard(state);
    for (const sergeant of state.sergeants) sergeantTick(state, sergeant, here);
    for (const guard of state.guards) {
      guardTick(state, guard, here);
      if (state.phase !== "sneak") return;
    }
  }

  function startPatrol(state) {
    state.patrolling = true;
    const [a, b] = state.guards;
    a.npc.moveTo(stage.Scenes.tileFor(a.npc, [...A_RUN_FROM, 0]));
    // A placed NPC takes its first step the tick after.
    stage.later(state, 1, () => stage.walk(a.npc, A_POST));
    const called = stage.distance(A_RUN_FROM, A_POST) + 1;
    stage.later(state, called, () => a.npc.forceChat("Goblins!"));
    for (const [guard, wait] of [[a, A_LEAVES], [b, B_LEAVES]]) {
      guard.mode = "wait";
      guard.wait = called + wait;
    }
  }

  function addMiddleGuard(state) {
    state.middle = true;
    state.player.getPacketSender().sendVarbit(VARBIT_MIDDLE_GUARD, 1);
    const guard = addGuard(state, "d", D_START, "wait", [2412, 5520]);
    if (guard) guard.wait = 1;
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
      case "off":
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
        guard.wait = LOOK_TICKS;
        return;
      case "look":
        if (notices(state, guard, at, here, PASSAGE_SIGHT) || --guard.wait > 0) return;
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
    if (!hiddenFrom(state, at, here) && near(at, here, range) && inLine(at, here)) {
      guard.npc.forceChat("You there!");
      spotted(state, guard);
      return true;
    }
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

  function engage(state, guard, at) {
    const tile = stage.at(state.actors[guard.sergeant.name]);
    if (guard.post ? same(at, guard.post) : near(at, tile, 1)) {
      guard.mode = "fight";
      guard.swing = state.tick;
      guard.sergeant.mode = "fight";
      guard.npc.setPositionToFace(state.actors[guard.sergeant.name].getLocation());
      return;
    }
    step(guard.npc, at, guard.post ?? tile);
  }

  /** The show fight: guard and sergeant swing every five ticks, out of step with each other. */
  function fight(state, guard) {
    const sergeant = state.actors[guard.sergeant.name];
    const beat = (state.tick - guard.swing) % SWING_TICKS;
    const lead = state.guards.find((other) => other.mode === "fight" && other.sergeant === guard.sergeant) === guard;
    if (beat === 0) {
      stage.anim(guard.npc, GUARD_SWING_ANIM);
      if (lead) stage.anim(sergeant, SERGEANT_BLOCK_ANIM);
    } else if (beat === 1) {
      stage.hit(sergeant, 0);
    } else if (beat === 3 && lead) {
      stage.anim(sergeant, SERGEANT_SWING_ANIM);
      stage.anim(guard.npc, GUARD_BLOCK_ANIM);
      sergeant.setPositionToFace(guard.npc.getLocation());
    } else if (beat === 4 && lead) {
      const spare = guard.npc.getHitpoints() - GUARD_MIN_HITPOINTS;
      stage.hit(guard.npc, Math.max(0, Math.min(spare, Math.floor(Math.random() * (GUARD_MAX_LOSS + 1)))));
      if (near(stage.at(guard.npc), stage.at(state.player), FIGHT_SOUND_RANGE)) stage.sound(state, FIGHT_SOUND);
    }
    if (lead && Math.random() < 0.3) sergeant.forceChat(FIGHT_SHOUTS[Math.floor(Math.random() * FIGHT_SHOUTS.length)]);
  }

  function caught(state) {
    if (state.phase === "caught") return;
    const { player } = state;
    state.phase = "caught";
    if (state.hidden) stage.stand(state, false);
    stage.endTalk(state);
    player.getPacketSender().sendInterfaceRemoval();
    player.getMovementQueue().reset().setBlockMovement(true);
    player.sendMessage(CAUGHT_MESSAGE);
    stage.Scenes.fade(player, true);
    stage.later(state, THROW_MOVE_TICKS, () => {
      stage.leave(state, THROWN_OUT_TILE);
      player.getMovementQueue().setBlockMovement(true);
      stage.Scenes.later(player, THROW_FADE_TICKS, () => {
        player.getMovementQueue().setBlockMovement(false);
        stage.anim(player, THROWN_ANIM);
        stage.Scenes.fade(player, false);
      });
    });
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
      .find((tile) => isFloor(tile) && isRoom(tile) === isRoom(at));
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
    if (sergeant.mode !== "follow") return;
    const apart = isRoom(at) !== isRoom(here);
    if (near(at, here, 1) && !apart) {
      // The first sergeant keeps his tile; only the second makes way for him.
      const ahead = state.sergeants.slice(0, state.sergeants.indexOf(sergeant));
      const taken = [here, ...ahead.map((other) => stage.at(state.actors[other.name]))];
      if (taken.some((tile) => same(tile, at))) standAside(npc, at, taken);
      return;
    }
    step(npc, at, here);
  }

  /** Off a tile somebody else stands on, to a free one beside it. */
  function standAside(npc, at, taken) {
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const tile = [at[0] + dx, at[1] + dy];
      if (isFloor(tile) && isRoom(tile) === isRoom(at) && !taken.some((other) => same(other, tile))) return stage.walk(npc, tile);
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
    const { startTranscript } = require("../QuestRuntime");
    const variant = busy ? BUSY_VARIANT : sergeant.mode === "follow" && other.mode === "follow" ? BOTH_VARIANT : ONE_VARIANT;
    npc.setPositionToFace(player.getLocation());
    return startTranscript(api, player, sergeant.id, "Another Slice of H.A.M.", variant, undefined, npc);
  }

  /** Whoever the player talks to is the one who answers. */
  function handleLine(event) {
    const state = stage.stateOf(event.player);
    const variant = event.pages?.[0]?.variants?.[0];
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

  /** The side room's door lets the player through and swings shut behind them [2296-2304]. */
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
    stage.later(state, DOOR_OPEN_TICKS, () => {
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

  function climbOut(player) {
    const state = stage.stateOf(player);
    if (state?.kind !== "tunnel") return false;
    if (state.phase === "sneak") climb(state, () => stage.leave(state, CAVE_TILE));
    return true;
  }

  function climbDown(player) {
    const state = stage.stateOf(player);
    if (state?.kind !== "tunnel") return false;
    if (state.phase === "sneak") climb(state, () => {
      stage.leave(state, CAVE_TILE);
      hooks.descend(player);
    });
    return true;
  }

  function climb(state, arrive) {
    state.phase = "ladder";
    state.player.getMovementQueue().reset().setBlockMovement(true);
    stage.anim(state.player, CLIMB_ANIM);
    stage.Scenes.fade(state.player, true);
    stage.later(state, LADDER_TICKS, () => {
      state.player.getMovementQueue().setBlockMovement(false);
      arrive();
    });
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
