/**
 * The storerooms under the H.A.M. base's hidden trapdoor, until the capture (Storeroom.DeathToTheDorgeshuun has them
 * afterwards): five guards between the ladder and the meeting room, whom the player
 * turns round so that Zanik can shoot them unseen. It plays in a copy of the map (chunks 320,648 on, as captured),
 * so each player has their own guards. How many are dead is saved; being caught puts all of them back.
 *
 * Captured: every guard's tile and facing, the third's walk (eight steps, four ticks standing at each end), the
 * shots' tiles, cameras, timings and lines, and the two ways of being caught. The Wiki gives where the others see the
 * player. Ours: how far the second and fourth can see, where the recording and the Wiki only say "in line of sight".
 */
const { STAGE, BIT } = require("./Script.DeathToTheDorgeshuun");
const { died } = require("../../world/Landing");

const ROOM = {
  name: "dttd-store-room",
  bounds: [[2560, 2599, 5184, 5239, 0]],
  instance: { sourceChunk: [320, 648], size: [5, 7] },
  at: [2569, 5185, 0],
};
const EXIT = [3166, 9623, 0];
const STOREROOMS = { minX: 2555, maxX: 2595, minY: 5175, maxY: 5230 };
const ZANIK_START = [2568, 5185, 0];
const SONG = 638; // H.A.M. Fisted
const HALL_Y = 5189, CORRIDOR_Y = 5195, TOP_Y = 5201, WEST_X = 2566, EAST_X = 2577;
const PATROL = { west: 2567, east: 2575, stand: 4 };
const WARNING_RANGE = 4;
const STEP_OFF = 3;
const AGILITY_LEVEL = 23;
const SPAM_CLIMB = "You climb up the ladder.";
/** The cache's squeeze through the cracks. */
const SEQ = { CRACK: "dttd_player_through_crack" };
const ANIM = { DEATH: 4200, LISTEN: 4201, PLAYER_LISTEN: 4195, SHOOT: 4206, SLASH: 390, CLIMB_UP: 828 };
/** At the meeting room's doors (1002637 tick 2354): the player at the right one, Zanik at the left. */
const PLAYER_AT_DOOR = [2572, 5203, 0];
const ZANIK_AT_DOOR = [2571, 5203, 0];
const GFX = { CROSSBOW: 694, BOLT: 696 };
/** How far off her shooting tile Zanik is put on it rather than walked (live: one or two tiles). */
const SNAP = 2;
/** Ticks she is given to walk to it before she is put there. */
const WALK_LIMIT = 10;
const SOUND = { SQUEEZE: 2491, BOW: 1081, HIT: 512, SLASH: 2500 };
/** Each guard's varbits: warned (the fifth has none), dead. */
const DEAD_VARBITS = [2275, 2277, 2278, 2280, 2282];
const WARNED_VARBITS = [2274, 2276, 2279, 2281];
/** The cracks and locked doors sit on one edge of their own tile (rotation 0 west, 1 north, 2 east, 3 south). */
const PASSAGES = new Map([
  ["15731:2569,5190", 3], ["15731:2569,5194", 1],
  ["15759:2567,5192", 0], ["15759:2567,5198", 0], ["15759:2576,5192", 2], ["15759:2576,5198", 2],
]);
const EDGE_STEP = [[-1, 0], [0, 1], [1, 0], [0, -1]];
const MESSAGE = {
  SQUEEZE: "You squeeze through.",
  NOTHING: "Nothing interesting happens.",
};
const SEEN = "ham-seek-talking-to-zanik-after-seeing-her-snipe-the-guard";
const SECOND = "ham-seek-dealing-with-the-second-third-guard";

function createInfiltration(api, ctx) {
  const { Animation, CacheDefinitions, ChatType, Graphic, Location, NpcIdentifiers: N, ObjectIdentifiers: O, Skill } = api.core;
  const { storeroomDoor } = require("../../skills/thieving/LockedDoors.Thieving");
  const { script: S, stagehand } = ctx;
  const { Scenes } = stagehand;
  const GUARDS = [
    { id: N.GUARD_65, at: [2570, 5189, 0], face: [2575, 5189] },
    { id: N.GUARD_66, at: [2566, 5192, 0], face: [2566, 5187] },
    { id: N.GUARD_67, at: [2567, 5195, 0], face: [2575, 5195] },
    { id: N.GUARD_68, at: [2577, 5198, 0], face: [2577, 5190] },
    { id: N.GUARD_69, at: [2571, 5202, 0], face: [2571, 5195] },
  ];
  const MEETING = [
    ["deacon", N.H_A_M_DEACON_2, [2570, 5215, 0], [2575, 5220]],
    ["member", N.HAM_MEMBER, [2573, 5215, 0], [2568, 5220]],
    ["sigmund", N.SIGMUND_6, [2571, 5216, 0], [2576, 5211]],
    ["johanhus", N.JOHANHUS_ULSBRECHT_2, [2572, 5216, 0], [2567, 5211]],
  ];

  const roomOf = (player) => {
    const state = stagehand.get(player);
    return state?.kind === "store-room" ? state : null;
  };
  const here = (mobile) => {
    const at = Scenes.toSource(mobile);
    return { x: at.getX(), y: at.getY() };
  };
  const inStorerooms = (player) => {
    const at = player.getLocation();
    return at.getZ() === 0 && at.getX() >= STOREROOMS.minX && at.getX() <= STOREROOMS.maxX && at.getY() >= STOREROOMS.minY && at.getY() <= STOREROOMS.maxY;
  };
  const apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

  function sync(player) {
    const sender = player.getPacketSender();
    const dead = ctx.guards(player);
    DEAD_VARBITS.forEach((id, index) => sender.sendVarbit(id, dead > index ? 1 : 0));
    sender.sendVarbit(WARNED_VARBITS[0], dead > 0 || ctx.hasBit(player, BIT.WARNED) ? 1 : 0);
  }

  // --- In and out

  function enter(player) {
    if (stagehand.isPlaying(player)) return;
    const state = stagehand.begin(player, "store-room", { hold: false });
    stagehand.open(player, state, { ...ROOM, exit: EXIT, rules: { musicTrack: SONG, canTeleport: () => null, canAttack: () => false, allowSummonPet: false } });
    stagehand.unlockMusic(player, SONG);
    state.patrol = { x: PATROL.west, facing: 1, wait: 0 };
    GUARDS.forEach(({ id, at, face }, index) => {
      if (ctx.guards(player) <= index) stagehand.actor(state, `guard${index + 1}`, id, at, face);
    });
    if (ctx.guards(player) >= GUARDS.length) meeting(state);
    Scenes.loc(state.scene, { id: O.LARGE_DOOR_51, x: 2571, y: 5204, type: 0, face: 3 });
    Scenes.loc(state.scene, { id: O.LARGE_DOOR_52, x: 2572, y: 5204, type: 0, face: 3 });
    const zanik = stagehand.actor(state, "zanik", N.ZANIK_8, ZANIK_START);
    zanik?.setFollowing(player);
    ctx.sync(player);
    const tick = () => {
      stagehand.at(player, state, 1, tick);
      watch(player, state);
    };
    stagehand.at(player, state, 1, tick);
  }

  /** The scene's ladder; afterwards the storerooms', with the base ladder's own captured climb (rsprox 1723). */
  function climbUp(player) {
    const state = roomOf(player);
    if (state?.busy) return;
    if (!state) {
      api.emitCustomEvent("ladders:climbUp", {
        player, destination: new Location(...EXIT), animate: false,
        onArrival: () => {
          player.getPacketSender().sendTypedMessage(ChatType.SPAM, SPAM_CLIMB);
          stagehand.anim(player, ANIM.CLIMB_UP);
        },
      });
      return;
    }
    stagehand.anim(player, ANIM.CLIMB_UP);
    const from = player.getLocation().clone();
    Scenes.later(player, 1, () => {
      if (player.getLocation().equals(from) && stagehand.leave(player, state, EXIT)) ctx.follower.sync(player);
    });
  }

  function claimLadder(request) {
    if (request.handled || request.objectId !== O.LADDER_186) return;
    request.handled = true;
    climbUp(request.player);
  }

  const meeting = (state) => MEETING.forEach(([key, id, at, face]) => stagehand.actor(state, key, id, at, face));

  // --- Each tick: where Zanik goes, the patrol, and who sees whom

  /** Where Zanik stands instead of at the player's side: out of a living guard's sight, or where a crack stops her. */
  function post(player, state) {
    if (state.told) return state.told;
    const { x, y } = here(player);
    switch (ctx.guards(player)) {
      case 0: return y >= HALL_Y - 1 ? [2573, 5188, 0] : null;
      case 1: return y > HALL_Y ? [2569, 5189, 0] : null;
      // Coming back down with two dead, she follows as far as that corridor first.
      case 2: return here(state.cast.zanik).x === WEST_X ? [WEST_X, 5193, 0] : null;
      // She stops at the end of the corridor when the player goes to be seen.
      case 3: return x === EAST_X && y > HALL_Y ? [2575, CORRIDOR_Y, 0] : null;
      default: return null;
    }
  }

  function moveZanik(player, state) {
    const zanik = state.cast.zanik;
    if (!zanik) return;
    const tile = post(player, state);
    if (!tile) {
      if (zanik.getFollowing() !== player) zanik.setFollowing(player);
      return;
    }
    if (zanik.getFollowing()) zanik.setFollowing(null);
    const at = here(zanik);
    if (at.x !== tile[0] || at.y !== tile[1]) {
      if (!zanik.getMovementQueue().isMovings?.()) Scenes.walk(zanik, tile);
      return;
    }
    // Waiting, she faces nobody once the talk is over: whether she faces the player is how a client tells that she follows them.
    if (zanik.getInteractingMobile() === player && !player.getDialogueManager().isActive()) zanik.setMobileInteraction(null);
  }

  function walkPatrol(state) {
    const guard = state.cast.guard3;
    const { patrol } = state;
    if (!guard || patrol.halted) return;
    const end = patrol.facing > 0 ? PATROL.east : PATROL.west;
    patrol.x = here(guard).x;
    if (patrol.x !== end) {
      if (!guard.getMovementQueue().isMovings?.()) Scenes.walk(guard, [end, CORRIDOR_Y, 0]);
      return;
    }
    if (++patrol.wait <= PATROL.stand) return;
    patrol.wait = 0;
    patrol.facing = -patrol.facing;
    Scenes.walk(guard, [patrol.facing > 0 ? PATROL.east : PATROL.west, CORRIDOR_Y, 0]);
  }

  function watch(player, state) {
    walkPatrol(state);
    if (state.busy) return;
    moveZanik(player, state);
    const at = here(player);
    const dead = ctx.guards(player);
    const { guard1, guard2, guard3, guard4, guard5, zanik } = state.cast;

    if (dead === 0 && guard1) {
      if (!ctx.hasBit(player, BIT.WARNED) && at.y >= HALL_Y - 2 && apart(at, here(guard1)) <= WARNING_RANGE && !S.chatOpen(player)) {
        warn(player, state);
      } else if (at.x <= 2567 && at.y <= HALL_Y) {
        shootFirst(player, state);
      }
      return;
    }
    // Ours: the door leads onto his own tile, and speaking to him from there starts with a step off it, maybe in front of him.
    if (guard2 && apart(at, here(guard2)) === 0) state.beside = STEP_OFF;
    else if (state.beside > 0) state.beside--;
    if (guard2 && at.x === WEST_X && at.y < 5192) {
      if (state.beside > 0) return;
      if (at.y > HALL_Y) caught(player, state, guard2, "ham-seek-getting-spotted-by-the-guard-on-the-left");
      else if (!state.warnedLeft) {
        state.warnedLeft = true;
        player.getPacketSender().sendVarbit(WARNED_VARBITS[1], 1);
        overhead(guard2, "ham-seek-getting-spotted-by-the-guard-on-the-left");
      }
      return;
    }
    if (guard3 && at.y === CORRIDOR_Y && (at.x - here(guard3).x) * state.patrol.facing >= 0) {
      caughtByPatrol(player, state);
      return;
    }
    if (guard4 && (state.chase || (at.x === EAST_X && at.y > HALL_Y && at.y < 5198))) {
      chase(player, state, at, zanik);
      return;
    }
    if (guard5 && at.y >= TOP_Y && at.y <= TOP_Y + 1) {
      const across = zanik && state.told && Math.abs(here(zanik).x - at.x) >= 9 && here(zanik).y >= 5197;
      if (dead === 4 && across) shootFifth(player, state, at);
      else caught(player, state, guard5, "ham-seek-getting-spotted-by-the-guard-at-the-door");
    }
  }

  const overhead = (npc, name) => npc?.forceChat(S.variant(name)[0].text);

  /** The fourth guard comes down his corridor after the player, past the end of Zanik's. */
  function chase(player, state, at, zanik) {
    const guard = state.cast.guard4;
    if (!state.chase) {
      state.chase = true;
      overhead(guard, "ham-seek-getting-spotted-by-the-guard-on-the-right");
      player.getPacketSender().sendVarbit(WARNED_VARBITS[3], 1);
    }
    const where = here(guard);
    const waiting = zanik && apart(here(zanik), { x: 2575, y: CORRIDOR_Y }) <= 2 && here(zanik).x < EAST_X;
    if (ctx.guards(player) === 3 && waiting && where.y < CORRIDOR_Y) {
      state.chase = false;
      shootFourth(player, state);
    } else if (apart(where, at) <= 1) {
      caught(player, state, guard, null);
    } else if (!guard.getMovementQueue().isMovings?.()) {
      Scenes.walk(guard, [EAST_X, Math.max(HALL_Y, at.y + 1), 0]);
      // Out of his sight again before he came to Zanik: back to his post.
      if (at.x !== EAST_X) {
        state.chase = false;
        Scenes.walk(guard, GUARDS[3].at);
      }
    }
  }

  // --- The shots

  function hold(player, state, on) {
    state.busy = on;
    player.getMovementQueue().reset().setBlockMovement(on);
  }

  /** A line that shows until the scene's next one. */
  const show = (player, npcId, step) => S.play(player, npcId, [step, S.wait(() => {})]);

  /** Zanik's shot from `from` at guard `index`: drawn and fired now, and the guard down on the bolt. */
  /**
   * Zanik shoots guard `index` from `from`, then `after` runs ([ticks after the shot, callback]...). She walks to the
   * tile (issue #8247); how she gets there is the recording's for each guard (1002637), `mode`:
   * - "arrive": walked, and she shoots with her last step (guard 3, ticks 2245-2246; guard 5, 2339);
   * - "step": walked, and she shoots the tick after (guard 1, ticks 2176-2177);
   * - "snap": put there from a tile or two away, and she shoots the tick after (guard 2, ticks 2094 and 2204;
   *   guard 4, 2297-2298). Further off she walks the whole way.
   */
  function fire(player, state, index, from, after = [], mode = "arrive") {
    const zanik = state.cast.zanik;
    zanik.setFollowing(null);
    approach(player, state, zanik, from, mode, () => {
      shoot(player, state, index, from);
      for (const [ticks, then] of after) stagehand.at(player, state, ticks, then);
    });
  }
  function approach(player, state, zanik, from, mode, then, waited = 0) {
    const start = here(zanik), away = Math.max(Math.abs(start.x - from[0]), Math.abs(start.y - from[1]));
    const movement = zanik.getMovementQueue();
    if (away === 0) {
      movement.reset();
      then();
      return;
    }
    const put = () => {
      // A shot sent with the move is not seen, so she shoots the tick after, as live.
      movement.reset();
      zanik.moveTo(Scenes.tileFor(player, from));
      stagehand.at(player, state, 1, then);
    };
    if (waited === 0) {
      if (mode === "snap" && away <= SNAP) return put();
      movement.reset();
      Scenes.walk(zanik, from);
      if (mode === "step" && away === 1) {
        stagehand.at(player, state, 1, then);
        return;
      }
    } else if (waited >= WALK_LIMIT) {
      return put();
    }
    // Tasks run before NPCs move, so with one step left she takes it this tick, and the shot goes with it.
    if (mode === "arrive" && away === 1 && movement.size() > 0) {
      then();
      return;
    }
    stagehand.at(player, state, 1, () => approach(player, state, zanik, from, mode, then, waited + 1));
  }
  function shoot(player, state, index, from) {
    const guard = state.cast[`guard${index}`], zanik = state.cast.zanik;
    const at = here(guard);
    zanik.setPositionToFace(guard.getLocation());
    const end = 76 + 5 * Math.max(Math.abs(at.x - from[0]), Math.abs(at.y - from[1]));
    zanik.performGraphic(new Graphic(GFX.CROSSBOW));
    stagehand.anim(zanik, ANIM.SHOOT);
    stagehand.anim(guard, ANIM.DEATH, end);
    stagehand.projectile(player, {
      id: GFX.BOLT, from, to: [at.x, at.y, 0], start: 71, end, startHeight: 155, endHeight: 146, angle: 5, progress: 11,
    });
    stagehand.sound(player, SOUND.BOW, 50);
    stagehand.sound(player, SOUND.HIT, 100);
    ctx.setGuards(player, index);
  }


  /** The guard is gone, the camera comes back and `steps` follow. */
  function fallen(player, state, index, steps, after = () => {}) {
    stagehand.remove(state, `guard${index}`);
    player.getPacketSender().sendCameraReset();
    stagehand.speak(player, state, N.ZANIK_8, steps, () => {
      hold(player, state, false);
      after();
    });
  }

  function warn(player, state) {
    ctx.setBit(player, BIT.WARNED);
    hold(player, state, true);
    stagehand.speak(player, state, N.GUARD_65, S.variant("ham-seek-getting-spotted-by-the-first-guard"), () => hold(player, state, false));
  }

  function shootFirst(player, state) {
    const [where, uh, ...rest] = S.variant("ham-seek-walking-past-the-first-guard");
    hold(player, state, true);
    state.cast.guard1.setPositionToFace(player.getLocation());
    show(player, N.GUARD_65, where);
    Scenes.camera(player, [2565, 5189, 275], [2575, 5189, 100], { rate: 232, rate2: 232 });
    // 1002637 ticks 2175-2184: line, her step, the shot; "Uh!" 3 ticks after it, the body gone 7 after.
    stagehand.at(player, state, 1, () => fire(player, state, 1, [2573, 5188, 0], [
      [3, () => show(player, N.GUARD_65, uh)],
      [7, () => fallen(player, state, 1, rest)],
    ], "step"));
  }

  function shootSecond(player, state) {
    hold(player, state, true);
    state.cast.guard2.setPositionToFace(player.getLocation());
    stagehand.at(player, state, 1, () => {
      Scenes.camera(player, [2566, 5187, 325], [2568, 5195, 100], { rate: 232, rate2: 232 });
      show(player, N.GUARD_66, S.pick(SECOND, "Hey! What are you--"));
      // 1002637 ticks 2204-2212: put on her tile with the line, the shot a tick later; "Unk!" 3 ticks after it, 7 to the next.
      fire(player, state, 2, [2566, 5189, 0], [
        [3, () => show(player, N.GUARD_66, S.pick(SECOND, "Unk!"))],
        [7, () => {
          Scenes.walk(state.cast.zanik, [2566, 5191, 0]);
          fallen(player, state, 2, [S.pick(SECOND, "Thanks, [player name]!"), ...coast(player)]);
        }],
      ], "snap");
    });
  }

  /** "Is the coast clear to get past?", as after the second guard and each time she is asked again. */
  function coast(player) {
    return [
      S.pick(SECOND, "Is the coast clear"), S.pick(SECOND, "No, there's a guard patrolling"), S.pick(SECOND, "I'll take care of him!"),
      S.menu({ text: "Now!", steps: [S.run(() => now(player))] }, ...questions()),
    ];
  }

  const questions = () => [
    S.option(SEEN, "Isn't shooting people in the back wrong?"), S.option(SEEN, "How did you kill that guard in one hit?"),
  ];

  /** "Now!": his back is to her while he faces east. */
  function now(player) {
    const state = roomOf(player);
    if (!state?.cast.guard3 || ctx.guards(player) !== 2) return;
    const turned = state.patrol.facing > 0;
    state.called = true;
    hold(player, state, true);
    show(player, N.ZANIK_8, S.pick(SECOND, "Now!"));
    Scenes.walk(state.cast.zanik, [WEST_X, CORRIDOR_Y, 0]);
    stagehand.at(player, state, 1, () => (turned ? shootThird(player, state) : seenShooting(player, state)));
  }

  function shootThird(player, state) {
    state.patrol.halted = true;
    state.cast.guard3.getMovementQueue().reset();
    Scenes.camera(player, [2578, 5195, 350], [2566, 5195, 250], { rate: 232, rate2: 232 });
    fire(player, state, 3, [WEST_X, CORRIDOR_Y, 0], [[7, () => fallen(player, state, 3, [S.pick(SECOND, "We got him, [player name]!")])]]);
  }

  function seenShooting(player, state) {
    show(player, N.ZANIK_8, S.pick(SECOND, "Noo! He's seen us!"));
    state.patrol.halted = true;
    const guard = state.cast.guard3;
    guard.getMovementQueue().reset();
    Scenes.walk(guard, [WEST_X, CORRIDOR_Y, 0]);
    Scenes.walk(guard, [WEST_X, 5193, 0]);
    stagehand.at(player, state, 10, () => ctx.hideout.wakeInCell(player, state, false));
  }

  function shootFourth(player, state) {
    hold(player, state, true);
    const guard = state.cast.guard4;
    guard.getMovementQueue().reset();
    Scenes.camera(player, [2577, 5199, 325], [2577, 5189, 250], { rate: 232, rate2: 232 });
    fire(player, state, 4, [EAST_X, CORRIDOR_Y, 0], [[7, () => {
      state.told = null;
      fallen(player, state, 4, S.variant("ham-seek-luring-the-fourth-guard-towards-you"));
    }]], "snap");
  }

  function shootFifth(player, state, at) {
    const [seen, last] = S.variant("ham-seek-dealing-with-the-final-guard");
    const [from, look, move] = at.x < 2572
      ? [[EAST_X, TOP_Y, 0], [2566, 5201, 175], [2577, 5202, 275]]
      : [[WEST_X, TOP_Y, 0], [2577, 5201, 175], [2566, 5202, 275]];
    hold(player, state, true);
    state.cast.guard5.setPositionToFace(player.getLocation());
    state.cast.guard5.forceChat(seen.text);
    show(player, N.GUARD_69, seen);
    Scenes.camera(player, move, look, { rate: 232, rate2: 232 });
    stagehand.at(player, state, 1, () => fire(player, state, 5, from, [[7, () => {
      state.told = null;
      meeting(state);
      fallen(player, state, 5, [last]);
    }]]));
  }

  // --- Being caught

  function caught(player, state, guard, name) {
    hold(player, state, true);
    guard.setPositionToFace(player.getLocation());
    if (name) overhead(guard, name);
    stagehand.at(player, state, 2, () => ctx.hideout.wakeInCell(player, state, false));
  }

  function caughtByPatrol(player, state) {
    hold(player, state, true);
    state.patrol.halted = true;
    const guard = state.cast.guard3;
    guard.getMovementQueue().reset();
    guard.setPositionToFace(player.getLocation());
    stagehand.speak(player, state, N.GUARD_67, S.variant("ham-seek-getting-spotted-by-the-patrolling-guard"),
      () => ctx.hideout.wakeInCell(player, state, false));
  }

  // --- Talking

  function talkGuard({ player, npc }) {
    const state = roomOf(player);
    if (!state) return false;
    if (state.busy) return true;
    const { guard1, guard2, guard3 } = state.cast;
    const at = here(player);
    if (npc === guard1) {
      if (at.x < here(guard1).x) shootFirst(player, state);
      else S.talk(player, N.GUARD_65, "ham-seek-talking-to-the-guard", undefined, npc);
    } else if (npc === guard2 && (at.y >= here(guard2).y || state.beside > 0) && ctx.guards(player) === 1) {
      shootSecond(player, state);
    } else if (npc === guard3) {
      player.sendMessage(MESSAGE.NOTHING);
    }
    return true;
  }

  /** "Okay." and "Wait here." (or "Follow me!"), as every plan of Zanik's ends. */
  function plan(player, state) {
    const follow = () => {
      state.told = null;
      state.cast.zanik?.setFollowing(player);
    };
    // On the pick, before the two lines: she turns from the player as it is clicked (rsprox.com 1b129b1c t4854, a3ea7b13 t1202).
    const wait = () => {
      const { zanik } = state.cast;
      const { x, y } = here(zanik);
      state.told = [x, y, 0];
      zanik.setFollowing(null);
      zanik.setMobileInteraction(null);
    };
    const waitHere = S.option(SEEN, "Wait here.");
    const followMe = S.option(SEEN, "Follow me!");
    return S.menu(
      S.option(SEEN, "Okay."),
      state.told
        ? { text: followMe.text, steps: [...followMe.steps, S.run(follow)] }
        : { text: waitHere.text, steps: [S.run(wait), ...waitHere.steps.slice(0, 2)] },
      ...questions(),
    );
  }

  function talkZanik(player, npc) {
    const state = roomOf(player);
    if (!state) return false;
    if (state.busy) return true;
    const dead = ctx.guards(player);
    const lines = (name) => {
      const steps = S.variant(name);
      const menu = steps.findIndex((step) => step.type === "choice");
      return [...(menu < 0 ? steps : steps.slice(0, menu)), plan(player, state)];
    };
    let steps;
    if (dead === 0) {
      steps = S.variant(ctx.hasBit(player, BIT.WARNED) ? "ham-seek-talking-to-zanik-after-getting-spotted" : "ham-seek-talking-to-zanik-inside-the-trapdoor");
    } else if (dead === 1) steps = lines(SEEN);
    else if (dead === 2) steps = coast(player);
    else if (dead === 3) steps = lines(here(player).x >= 2573 ? "ham-seek-near-the-eastern-guard" : "ham-seek-three-down-two-more-to-go");
    else if (dead === 4) steps = lines("ham-seek-deciding-the-plan-for-the-final-guard");
    else steps = lines("ham-seek-before-listening-at-the-door");
    return S.play(player, N.ZANIK_8, steps, npc);
  }

  // --- Walls and doors

  /** The tile across a crack or a locked door from the player, in the map's own coordinates. */
  function across(player, objectId, location) {
    const at = Scenes.toSource(player, new Location(location.x, location.y, 0));
    const rotation = PASSAGES.get(`${objectId}:${at.getX()},${at.getY()}`);
    if (rotation === undefined) return null;
    const [dx, dy] = EDGE_STEP[rotation];
    const own = { x: at.getX(), y: at.getY() }, other = { x: at.getX() + dx, y: at.getY() + dy };
    const side = here(player);
    return apart(side, own) <= apart(side, other) ? [other.x, other.y, 0] : [own.x, own.y, 0];
  }

  /** "You squeeze through." on the click and across a tick later (captured; the squeeze is the cache's). */
  function squeeze(event) {
    const { player } = event;
    const tile = across(player, O.CRACK_8, event.location);
    if (!tile || ctx.stage(player) < STAGE.TRAPDOOR) return;
    event.handled = true;
    const state = roomOf(player);
    if (state?.busy) return;
    if (player.getSkillManager().getCurrentLevel(Skill.AGILITY) < AGILITY_LEVEL) {
      const steps = S.variant("ham-seek-trying-to-squeeze-through-a-crack-without-23-agility");
      S.play(player, N.ZANIK_8, state ? steps : steps.slice(0, 1));
      return;
    }
    if (state && ctx.guards(player) === 0) {
      S.talk(player, N.GUARD_65, "ham-seek-talking-to-the-guard");
      return;
    }
    player.sendMessage(MESSAGE.SQUEEZE);
    stagehand.sound(player, SOUND.SQUEEZE);
    const from = player.getLocation().clone();
    Scenes.later(player, 1, () => {
      if (died(player) || !player.getLocation().equals(from) || roomOf(player) !== state) return;
      Scenes.place(player, tile);
      player.performAnimation(new Animation(CacheDefinitions.getSeqId(SEQ.CRACK)));
    });
  }

  /** The scene's locked doors; afterwards they are skills/thieving/LockedDoors.Thieving.js's alone. */
  function useDoor(event) {
    const { player } = event;
    const state = roomOf(player);
    if (event.handled || !event.location || !state) return;
    const tile = across(player, O.DOOR_362, event.location);
    if (!tile) return;
    event.handled = true;
    if (state.busy) return;
    const { x } = here(player);
    storeroomDoor(player, x > WEST_X && x < EAST_X, event.option, () => {
      if (roomOf(player) === state && !state.busy) Scenes.place(player, tile);
    });
  }

  // --- The meeting room's door

  /**
   * Listening at either door (recording 1002637, ticks 2353-2366): the player steps to the right-hand door, Zanik is put at
   * the left one, and at the message both bend to listen.
   */
  function listen(event) {
    const { player } = event;
    const state = roomOf(player);
    event.handled = true;
    if (!state || state.busy || ctx.guards(player) < GUARDS.length) return;
    const name = "ham-seek-listening-at-the-door";
    hold(player, state, true);
    const at = here(player);
    const [dx, dy] = [Math.sign(PLAYER_AT_DOOR[0] - at.x), Math.sign(PLAYER_AT_DOOR[1] - at.y)];
    if (dx || dy) player.getMovementQueue().stepWhileHeld(dx, dy);
    const zanik = state.cast.zanik;
    stagehand.at(player, state, 1, () => {
      zanik.setFollowing(null);
      zanik.getMovementQueue().reset();
      zanik.moveTo(Scenes.tileFor(player, ZANIK_AT_DOOR));
      Scenes.face(zanik, [ZANIK_AT_DOOR[0], 5210]);
      Scenes.camera(player, [2572, 5201, 500], [2571, 5203, 100], { rate: 232, rate2: 232 });
      const to = Scenes.tileFor(player, [2571, 5200, 0]);
      player.getPacketSender().sendCameraMoveTo(to.getX(), to.getY(), 300, { rate: 1, rate2: 1 });
    });
    stagehand.at(player, state, 2, () => Scenes.face(player, [PLAYER_AT_DOOR[0], 5210]));
    stagehand.at(player, state, 5, () => {
      stagehand.anim(player, ANIM.PLAYER_LISTEN);
      stagehand.anim(zanik, ANIM.LISTEN);
      const steps = S.variant(name);
      stagehand.speak(player, state, N.ZANIK_8, steps.slice(0, -1), () => seized(player, state, steps.at(-1)));
    });
  }


  function seized(player, state, line) {
    stagehand.at(player, state, 2, () => {
      stagehand.actor(state, "senior", N.GUARD_70, [2573, 5201, 0], [2573, 5196]);
      Scenes.camera(player, [2571, 5200, 300], [2571, 5203, 100], { rate: 232, rate2: 232 });
    });
    stagehand.at(player, state, 3, () => {
      const guard = state.cast.senior;
      guard?.setPositionToFace(player.getLocation());
      stagehand.anim(guard, ANIM.SLASH, 90);
      stagehand.sound(player, SOUND.SLASH, 100);
      show(player, N.GUARD_70, line);
    });
    stagehand.at(player, state, 4, () => Scenes.walk(state.cast.senior, [2572, 5202, 0]));
    stagehand.at(player, state, 7, () => {
      ctx.setBit(player, BIT.LISTENED);
      ctx.hideout.wakeInCell(player, state, true);
    });
  }

  function handleAction(event) {
    if (event.stepId === "LUQJvZ" || event.stepId === "w44yWG") event.box = { statement: true };
  }

  return { enter, meeting, climbUp, claimLadder, talkGuard, talkZanik, squeeze, useDoor, listen, handleAction, sync, roomOf, inStorerooms, fire, EXIT, STOREROOMS };
}

module.exports = { createInfiltration, ROOM, PASSAGES };
