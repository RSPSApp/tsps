/**
 * Death to the Dorgeshuun's last chapter: Zanik carried past the dwarf in a crate, the machine Sigmund's people are
 * building under the water mill, and the way home through his tunnel. The fight itself is Fight.DeathToTheDorgeshuun.
 *
 * Captured: the crate's every step, and Zanik climbing out of it as it is carried off; the cellar, a copy whose south
 * row is the Dorgeshuun mine's end of the tunnel; the machine and the ending.
 */
const { STAGE, BIT } = require("./Script.DeathToTheDorgeshuun");
const { inside } = require("./Tour.DeathToTheDorgeshuun");
const { createFight } = require("./Fight.DeathToTheDorgeshuun");

const MILL = { minX: 3215, maxX: 3245, minY: 3272, maxY: 3296 };
/** After the quest, the empty crates by the mill (rsprox 232/03179 tick 13286). */
const EMPTY_CRATE_AFTER = "The crate is empty.";
/** Ours: no source shows the trapdoor tried before the mill. */
const LOCKED = "The trapdoor is locked.";
const TRAPDOOR = [3230, 3286];
/** Captured: nine tiles from the trapdoor Zanik was out of her crate. */
const CRATE_RANGE = 8;
const SURFACE = [3230, 3285, 0];
/** The cellar on the real map, where the Wiki sends a finisher with no light and no room for a torch. */
const REAL_CELLAR = [3240, 9696, 0];

const tunnelRow = Array.from({ length: 7 }, (_, x) => [x, 0, 0, 400 + x, 1207, 0]);
const cellarRows = Array.from({ length: 6 }, (_, y) => Array.from({ length: 7 }, (_, x) => [x, y + 1, 0, 248 + x, 632 + y, 0])).flat();
const CELLAR = {
  name: "dttd-mill-cellar",
  bounds: [[1984, 2039, 5048, 5103, 0]],
  instance: { sourceChunk: [248, 631], layout: { size: [7, 7], filler: [248, 637, 0], chunks: [...tunnelRow, ...cellarRows] } },
  at: [2024, 5088, 0],
};
const ENDING = {
  name: "dttd-ending",
  bounds: [[3304, 3327, 9600, 9623, 0]],
  instance: { sourceChunk: [413, 1200], size: 3 },
  at: [3312, 9612, 0],
};
const HOME = [3316, 9612, 0];
const MACHINE = { x: 1997, y: 5087, z: 0, type: 10, face: 2 };
const SONG_SHOWDOWN = 640; // Sigmund's Showdown
const JINGLE_HOME = 27;
const ANIM = {
  INTO_CRATE: 4204, PICK_UP: 827, CLIMB: 828, SLASH: 390, ZANIK_STRIKE: 6001, SMASHING: 4222,
  BOW: 2127, // human_cave_goblin_bow
  UR_TAG_BOW: 6000,
};
/** Where Zanik arrives home, and stays (1002638 tick 641). */
const ZANIK_HOME = [3312, 9613, 0];
const GFX = { LID: 693, PARTS: [701, 702, 703] };
const PART_TARGETS = [[1997, 5092], [2002, 5084], [1994, 5091], [1995, 5093], [2002, 5087], [1996, 5089]];
const SOUND = { CRATE: 1094, PICK_UP: 2581, SLASH: 2500, MACHINE: 1093 };
const CUT = { rate: 232, rate2: 232 };
/** The workers' round: captured over six turns of 37 ticks. */
const ROUND = 37;
const WORKER = { WITH_CRATE: 6220, EMPTY_HANDED: 6221 };
const MESSAGE = {
  PICKED_UP: "You pick up the crate with Zanik in it.",
  SMASH: "You smash the machine.",
  TORCH: "Zanik gives you a torch so you can see.",
};
const P = "showdown-with-sigmund-";

function createMill(api, ctx) {
  const {
    CountdownTask, Equipment, Flag, GameObject, Item, ItemIdentifiers, Location, NpcIdentifiers: N, ObjectIdentifiers: O,
    TaskManager, WeaponInterfaceManager,
  } = api.core;
  const { hasLightSource } = require("../../world/Darkness.plugin");
  const { script: S, stagehand, follower } = ctx;
  const { Scenes } = stagehand;
  const CRATE_ITEM = ItemIdentifiers.CRATE_WITH_ZANIK;
  const WORKERS = new Set([N.H_A_M_MEMBER_5, N.H_A_M_MEMBER_6, WORKER.WITH_CRATE, WORKER.EMPTY_HANDED]);
  /** player -> the empty crate they searched last. */
  const crateTile = new WeakMap();

  const atMill = (player) => player.getLocation().getZ() === 0 && inside(player, MILL);
  const chapter = (player) => ctx.stage(player) >= STAGE.TEARS && ctx.stage(player) < STAGE.COMPLETE;
  const cellarOf = (player) => {
    const state = stagehand.get(player);
    return state?.kind === "mill-cellar" ? state : null;
  };
  const fight = createFight(api, ctx, cellarOf);

  // --- The dwarf and the workers

  function talkDwarf({ player, npcId, npc }) {
    if (!chapter(player) || !atMill(player)) return false;
    return S.talk(player, npcId, ctx.wearingHam(player)
      ? `${P}talking-to-dwarf-while-in-disguise` : `${P}talking-to-the-dwarf-at-the-mill-without-a-disguise`, undefined, npc);
  }

  function talkWorker({ player, npcId, npc }) {
    if (!WORKERS.has(npcId) || !chapter(player)) return false;
    return S.talk(player, npcId, ctx.wearingHam(player)
      ? `${P}talking-to-ham-while-in-disguise` : `${P}talking-to-ham-member-without-a-disguise`, undefined, npc);
  }

  /** The member who carries crates from the stack to the trapdoor, for everyone (varbit 2258 shows them once they are there). */
  function startWorkers() {
    const key = {};
    const round = () => {
      const npc = api.spawnNpc({ id: WORKER.WITH_CRATE, x: 3229, y: 3281, z: 0, wanderRadius: 0 });
      const after = (ticks, fn) => TaskManager.submit(new CountdownTask(key, ticks, () => { if (npc?.isRegistered?.()) fn(); }));
      const go = (x, y) => npc.getMovementQueue().addCheckpoint(new Location(x, y, 0));
      const lift = () => {
        const at = npc.getLocation();
        stagehand.anim(npc, ANIM.PICK_UP);
        for (const player of api.core.World.getPlayers()) {
          if (player && !player.getPrivateArea?.() && player.getLocation().isWithinDistance(at, 5)) stagehand.areaSound(player, SOUND.PICK_UP, [at.getX(), at.getY(), 0]);
        }
      };
      after(2, () => { lift(); npc.setNpcTransformationId(WORKER.EMPTY_HANDED); });
      after(6, () => go(3225, 3285));
      after(10, () => go(3224, 3285));
      after(11, () => go(3224, 3286));
      after(14, lift);
      after(15, () => npc.setNpcTransformationId(WORKER.WITH_CRATE));
      after(19, () => go(3224, 3285));
      after(20, () => go(3225, 3284));
      after(21, () => go(3230, 3284));
      after(26, () => go(3230, 3285));
      after(28, () => api.removeNpc(npc));
      TaskManager.submit(new CountdownTask(key, ROUND, round));
    };
    round();
  }

  function talkZanik(player, npcId, npc) {
    const state = cellarOf(player);
    if (state) {
      if (state.busy) return true;
      const stage = ctx.stage(player);
      const name = stage === STAGE.SIGMUND_DEFEATED ? "talking-to-zanik-before-destroying-the-machine"
        : stage === STAGE.MACHINE_SMASHED ? "talking-to-zanik-after-destroying-the-machine" : "talking-to-zanik-during-the-fight";
      return S.talk(player, npcId, P + name, undefined, npc);
    }
    if (ctx.stage(player) !== STAGE.REVIVED) return false;
    if (!ctx.hasBit(player, BIT.MEETING)) return ctx.tears.retell(player);
    return S.talk(player, npcId, `${P}${atMill(player) ? "talking-to-zanik-at-the-mill" : "talking-to-zanik"}`, undefined, npc);
  }

  // --- The crates

  function searchCrate(event, empty) {
    const { player } = event;
    if (empty && ctx.stage(player) >= STAGE.COMPLETE) {
      // rsprox 232/03179 tick 13286 (dttd_main 13, complete): an empty crate at the mill, no Zanik line.
      // Before the quest is unrecorded and keeps the plain crate line.
      event.handled = true;
      player.sendMessage(EMPTY_CRATE_AFTER);
      return;
    }
    if (!chapter(player) || !atMill(player)) return;
    event.handled = true;
    if (ctx.hasBit(player, BIT.CRATE) || stagehand.isPlaying(player)) return;
    const withZanik = follower.isFollowing(player) && ctx.hasBit(player, BIT.MEETING);
    if (!empty) {
      S.talk(player, N.ZANIK_7, `${P}searching-the-crates-with-parts${withZanik ? "" : "-without-zanik-with-you"}`);
      return;
    }
    const alone = `${P}searching-an-empty-crate-without-zanik-with-you`;
    if (!withZanik) {
      S.talk(player, N.ZANIK_7, alone);
      return;
    }
    crateTile.set(player, [event.location.x, event.location.y]);
    player.sendMessage(S.variant(alone)[0].text);
    S.talk(player, N.ZANIK_7, `${P}searching-an-empty-crate`);
  }

  /** Where she steps in from: the open side of each of the five empty crates. */
  const besideCrate = ([x, y]) => [x, y === 3280 ? 3281 : x === 3229 ? 3280 : 3278, 0];

  function intoCrate(player) {
    const tile = crateTile.get(player);
    if (!tile || !follower.isFollowing(player) || stagehand.isPlaying(player)) return;
    const [x, y] = tile;
    const state = stagehand.begin(player, "crate");
    stagehand.open(player, state, { name: "dttd-crate", bounds: [[MILL.minX - 5, MILL.maxX + 5, MILL.minY - 5, MILL.maxY + 5, 0]] });
    const crate = (id) => player.getPacketSender().sendObject(new GameObject(id, new Location(x, y, 0), 10, 0, null));
    state.onEnd = (_, logout) => { if (!logout) crate(O.CRATE_125); };
    const zanik = stagehand.actor(state, "zanik", N.ZANIK_7, besideCrate(tile), tile);
    player.setPositionToFace(new Location(x, y, 0));
    const steps = [
      [1, () => {
        zanik?.setNpcTransformationId(N.ZANIK_9);
        stagehand.anim(zanik, ANIM.INTO_CRATE);
        crate(O.CRATE_126);
        stagehand.areaSound(player, SOUND.CRATE, besideCrate(tile));
      }],
      [2, () => Scenes.walk(zanik, [x, y, 0])],
      [3, () => stagehand.remove(state, "zanik")],
      [4, () => { crate(O.CRATE_127); stagehand.mapAnim(player, GFX.LID, [x, y, 0]); }],
      [6, () => crate(O.CRATE_128)],
      [7, () => stagehand.sound(player, SOUND.PICK_UP)],
      [8, () => {
        crate(O.CRATE_125);
        if (ctx.handsFree(player)) {
          wear(player, new Item(CRATE_ITEM, 1));
          ctx.setBit(player, BIT.CRATE);
          player.sendMessage(MESSAGE.PICKED_UP);
        }
        stagehand.free(player, state);
      }],
    ];
    for (const [ticks, fn] of steps) stagehand.at(player, state, ticks, fn);
  }

  function wear(player, item) {
    player.getEquipment().setItem(Equipment.WEAPON_SLOT, item);
    player.getEquipment().refreshItems();
    WeaponInterfaceManager.assign(player);
    api.getBonusManager().update(player);
    player.getUpdateFlag().flag(Flag.APPEARANCE);
  }

  const carriesCrate = (player) => player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.() === CRATE_ITEM;

  /** The crate is gone, and Zanik is out of it (the follower's own rules put her where she belongs). */
  function dropCrate(player) {
    if (carriesCrate(player)) wear(player, new Item(-1, 0));
    if (ctx.hasBit(player, BIT.CRATE)) ctx.setBit(player, BIT.CRATE, false);
  }

  /** Both hands hold the crate: taking it off, or arming oneself, puts it down. */
  function handsFull(event) {
    const { player, slot } = event;
    if ((slot !== Equipment.WEAPON_SLOT && slot !== Equipment.SHIELD_SLOT) || !carriesCrate(player)) return;
    event.allow = false;
    dropCrate(player);
    follower.sync(player);
  }

  function beforeDeath({ player, preventDeath }) {
    if (preventDeath) return;
    fight.playerDied(player);
    if (!ctx.hasBit(player, BIT.CRATE)) return;
    dropCrate(player);
    ctx.setBit(player, BIT.WAITING);
  }

  function tick(player) {
    const carried = ctx.hasBit(player, BIT.CRATE), worn = carriesCrate(player);
    if (!carried && !worn) return;
    const at = player.getLocation();
    if (carried && worn && at.getZ() === 0
      && Math.max(Math.abs(at.getX() - TRAPDOOR[0]), Math.abs(at.getY() - TRAPDOOR[1])) <= CRATE_RANGE) return;
    dropCrate(player);
    if (!carried) return;
    follower.sync(player);
    S.talk(player, N.ZANIK_7, `${P}carrying-zanik-away-from-the-mill`);
  }

  // --- Down the trapdoor

  /** Once the quest is done the way down is LocTeleports' recorded one; before its last chapter it is shut. */
  function useTrapdoor(event) {
    const { player } = event;
    if (ctx.stage(player) < STAGE.REVIVED) {
      event.handled = true;
      player.sendMessage(LOCKED);
      return;
    }
    if (!chapter(player)) return;
    event.handled = true;
    if (stagehand.isPlaying(player)) return;
    const carried = ctx.hasBit(player, BIT.CRATE) && carriesCrate(player);
    const known = ctx.hasBit(player, BIT.IN_MILL) || ctx.stage(player) >= STAGE.MILL;
    if (known || (carried && ctx.wearingHam(player))) {
      const from = player.getLocation().clone();
      stagehand.anim(player, ANIM.CLIMB);
      Scenes.later(player, 1, () => {
        if (player.getLocation().equals(from) && player.getHitpoints() > 0 && chapter(player) && !stagehand.isPlaying(player)) enterCellar(player);
      });
      return;
    }
    const refusal = !ctx.wearingHam(player) ? "without-a-disguise"
      : follower.isFollowing(player) ? "while-zanik-is-following-you" : "while-disguised-without-zanik";
    S.talk(player, N.DWARF_16, `${P}trying-to-enter-the-trapdoor-${refusal}`);
  }

  function enterCellar(player) {
    const first = ctx.hasBit(player, BIT.CRATE);
    const stage = ctx.stage(player);
    // Once Sigmund has been confronted, the song the player comes with plays on (rsprox 243/923208 tick 4788, 243/923654 tick 7674).
    const heard = stage < STAGE.MILL ? -1 : player.getSession?.()?.getCurrentMusicTrack?.() ?? -1;
    const musicTrack = heard < 0 || heard === api.core.Music.SILENCE_TRACK ? SONG_SHOWDOWN : heard;
    const state = stagehand.begin(player, "mill-cellar", { hold: false });
    dropCrate(player);
    ctx.setBit(player, BIT.IN_MILL);
    stagehand.open(player, state, {
      ...CELLAR, exit: SURFACE,
      rules: {
        musicTrack, canTeleport: () => null, npcAggression: () => false, barsFollowers: true, allowSummonPet: false,
        canAttack: (attacker, target) => fight.mayAttack(state, attacker, target),
      },
    });
    stagehand.unlockMusic(player, SONG_SHOWDOWN);
    const zanik = stagehand.actor(state, "zanik", stage >= STAGE.MILL ? N.ZANIK_10 : N.ZANIK_7, [2023, 5088, 0], [2023, 5083]);
    zanik?.setFollowing(player);
    if (stage >= STAGE.MACHINE_SMASHED) Scenes.loc(state.scene, { id: O.BROKEN_DRILLING_MACHINE, ...MACHINE });
    if (stage <= STAGE.MILL) fight.place(player, state, stage === STAGE.MILL);
    ctx.sync(player);
    const loop = () => {
      stagehand.at(player, state, 1, loop);
      fight.tick(player, state);
    };
    stagehand.at(player, state, 1, () => {
      if (first) S.talk(player, N.ZANIK_7, `${P}arriving-in-the-water-mill-cellar`);
      else if (stage === STAGE.MACHINE_SMASHED) S.talk(player, N.ZANIK_7, `${P}leaving-and-returning-to-the-water-mill-cellar`);
      else if (stage === STAGE.SIGMUND_DEFEATED) {
        S.talk(player, N.ZANIK_7, `${P}leaving-and-returning-to-the-water-mill-cellar-before-smashing-the-machine`);
      }
      else if (stage === STAGE.MILL) S.talk(player, N.ZANIK_7, `${P}re-entering-the-water-mill-cellar`);
      loop();
    });
  }

  // --- The machine, the ladder and the tunnel

  function useMachine(event) {
    const { player } = event;
    const state = cellarOf(player);
    if (!state) return;
    event.handled = true;
    if (state.busy) return;
    const stage = ctx.stage(player);
    if (stage < STAGE.SIGMUND_DEFEATED) {
      S.talk(player, N.ZANIK_10, `${P}trying-to-smash-the-machine-while-sigmund-is-undefeated`);
      return;
    }
    if (stage !== STAGE.SIGMUND_DEFEATED) return;
    const { zanik } = state.cast;
    const machine = (id) => Scenes.loc(state.scene, { id, ...MACHINE });
    const swing = () => {
      stagehand.anim(player, ANIM.SLASH);
      stagehand.sound(player, SOUND.SLASH);
    };
    state.busy = true;
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.face(player, [1998, 5088]);
    player.sendMessage(MESSAGE.SMASH);
    swing();
    if (zanik) {
      zanik.setFollowing(null);
      zanik.moveTo(Scenes.tileFor(player, [1999, 5090, 0]));
      Scenes.face(zanik, [1998, 5088]);
      stagehand.anim(zanik, ANIM.ZANIK_STRIKE);
    }
    stagehand.at(player, state, 1, () => {
      swing();
      machine(O.DRILLING_MACHINE_2);
    });
    stagehand.at(player, state, 2, () => stagehand.locAnim(player, { id: O.DRILLING_MACHINE_2, ...MACHINE }, ANIM.SMASHING));
    stagehand.at(player, state, 5, () => {
      ctx.advance(player, STAGE.MACHINE_SMASHED);
      machine(O.BROKEN_DRILLING_MACHINE);
      PART_TARGETS.forEach((to, index) => stagehand.projectile(player, {
        id: GFX.PARTS[index % 3], from: [1998, 5088, 0], to: [...to, 0], start: 0, end: 20, startHeight: 0, endHeight: 0, angle: 0, progress: 0,
      }));
      stagehand.sound(player, SOUND.MACHINE);
      stagehand.speak(player, state, N.ZANIK_10, S.variant(`${P}smashing-the-machine`), () => {
        state.busy = false;
        player.getMovementQueue().setBlockMovement(false);
        zanik?.setFollowing(player);
      });
    });
  }

  function climbUp(event) {
    const { player } = event;
    const state = cellarOf(player);
    if (!state) return;
    event.handled = true;
    if (state.busy) return;
    S.talk(player, N.ZANIK_10, ctx.stage(player) >= STAGE.SIGMUND_DEFEATED
      ? `${P}trying-to-leave-via-the-ladder` : `${P}trying-to-leave-the-cellar-whilst-zanik-is-still-fighting`);
  }

  /** "Don't worry, I'll be back!": up the ladder once she has answered. */
  function handleLine(request) {
    const { player, step } = request;
    if (!cellarOf(player) || !S.onPage(request) || step?.text !== "Hurry, [player name]!") return;
    const previous = request.after;
    request.after = () => {
      previous?.();
      const state = cellarOf(player);
      if (!state || state.busy) return;
      const from = player.getLocation().clone();
      stagehand.anim(player, ANIM.CLIMB);
      stagehand.at(player, state, 1, () => {
        if (player.getHitpoints() > 0 && player.getLocation().equals(from)) stagehand.leave(player, state, SURFACE);
      });
    };
  }

  function useTunnel(event) {
    const { player } = event;
    const state = cellarOf(player);
    if (!state) return;
    event.handled = true;
    if (state.busy) return;
    const stage = ctx.stage(player);
    if (stage < STAGE.MACHINE_SMASHED) {
      S.talk(player, N.ZANIK_10, stage < STAGE.SIGMUND_DEFEATED
        ? `${P}trying-to-unlock-the-water-mill-tunnel` : `${P}trying-to-unlock-the-tunnel-before-destroying-the-machine`);
      return;
    }
    const [first, ...rest] = S.variant(`${P}leaving-through-the-tunnel`);
    state.busy = true;
    player.getMovementQueue().reset().setBlockMovement(true);
    stagehand.speak(player, state, N.ZANIK_10, [first], () => {
      stagehand.remove(state, "zanik");
      follower.sync(player);
      stagehand.jingle(player, JINGLE_HOME);
      Scenes.fade(player, true);
      stagehand.at(player, state, 3, () => {
        stagehand.leave(player, state, SURFACE);
        ending(player, rest.slice(0, rest.findIndex((step) => step.id === "WqL2SU")));
      });
    });
  }

  /**
   * Home (recording 1002638, ticks 640-730): the player is put down west of Ur-tag and walks two steps in, and two more
   * when Zanik speaks up for them; Ur-tag and the player bow at his welcome. Zanik is there for one tick only (added
   * at tick 641, removed at 642, and not back before the end), so she speaks from where she arrived, unseen.
   */
  function ending(player, steps) {
    const state = stagehand.begin(player, "ending");
    stagehand.open(player, state, { ...ENDING, exit: SURFACE });
    stagehand.cinematic(player, true);
    const east = (ticks) => stagehand.at(player, state, ticks, () => player.getMovementQueue().stepWhileHeld(1, 0));
    stagehand.at(player, state, 1, () => {
      stagehand.actor(state, "mistag", N.MISTAG, [3317, 9611, 0], [3316, 9612]);
      stagehand.actor(state, "urtag", N.UR_TAG_3, [3318, 9612, 0], [3316, 9613]);
      stagehand.actor(state, "zanik", N.ZANIK_7, ZANIK_HOME, [3313, 9613]);
      Scenes.fade(player, false);
      Scenes.camera(player, [3320, 9617, 550], [3315, 9612, 200], CUT);
    });
    stagehand.at(player, state, 2, () => stagehand.remove(state, "zanik"));
    east(1);
    east(2);
    stagehand.at(player, state, 4, () => {
      const look = Scenes.tileFor(player, [3317, 9612, 0]);
      player.getPacketSender().sendCameraLookAt(look.getX(), look.getY(), 200, { rate: 1, rate2: 1 });
    });
    const welcome = S.run(() => {
      Scenes.face(player, [3318, 9612]);
      stagehand.anim(player, ANIM.BOW, 30);
      Scenes.face(state.cast.urtag, [ZANIK_HOME[0], ZANIK_HOME[1]]);
      stagehand.anim(state.cast.urtag, ANIM.UR_TAG_BOW);
    });
    const forward = S.run(() => {
      east(0);
      east(1);
    });
    steps = steps.flatMap((step, index) => {
      if (index === 0) return [welcome, step];
      if (String(step.text ?? "").startsWith("And not all surface-dwellers are bad")) return [forward, step];
      return [step];
    });
    stagehand.speak(player, state, N.ZANIK_7, steps, () => {
      const lit = hasLightSource(player);
      const room = ctx.freeSlots(player) > 0;
      stagehand.closeChat(player);
      ctx.complete(player);
      // With the completion, so a logout in the fade cannot lose it; she says so once the cave is in sight.
      if (!lit && room) player.getInventory().adds(ItemIdentifiers.LIT_TORCH, 1);
      Scenes.fade(player, true);
      stagehand.at(player, state, 3, () => {
        // The scroll and its box stay up through the move (rsprox.com a3ea7b13567246248821e3962dc67445 ticks 2722-2739).
        stagehand.leave(player, state, lit || room ? HOME : REAL_CELLAR, { keepChat: true });
        Scenes.later(player, 1, () => {
          stagehand.cinematic(player, false);
          Scenes.fade(player, false);
          if (!lit && room) player.sendMessage(MESSAGE.TORCH);
        });
      });
    });
  }

  function handleAction(event) {
    const { player, stepId } = event;
    if (stepId === "__zVMg") {
      event.handled = true;
      if (!ctx.handsFree(player)) {
        event.steps = [S.pick(`${P}searching-an-empty-crate`, "You ought to free both your hands")];
        return;
      }
      event.end = true;
      intoCrate(player);
    } else if (stepId === "ZTAXWw" || stepId === "abXvEG") event.box = { statement: true };
  }

  const answer = ({ player, stepId }) => (stepId === "t7lhoo" ? !ctx.handsFree(player) : null);

  return {
    startWorkers, talkDwarf, talkWorker, talkZanik, searchCrate, dropCrate, handsFull, beforeDeath, tick, useTrapdoor, useMachine,
    climbUp, useTunnel, handleLine, handleAction, answer, cellarOf, sync: fight.sync, hitTaken: fight.hitTaken, dying: fight.dying,
    guardDied: fight.guardDied,
  };
}

module.exports = { createMill };
