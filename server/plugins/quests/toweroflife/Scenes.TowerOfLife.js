/**
 * Tower of Life's scenes as the revision 242 capture plays them (TowerOfLife.bin; docs/quests/tower-of-life/README.md,
 * "Scenes"). The words are the "Tower of Life" transcript's; each scene hangs its packets on the lines they come with.
 *
 * - Off to the top (Effigy at tol_prog 8, all three machines working; tick 2645): on the player's "Wait! What about-"
 *   the chat closes as the screen fades (15 cycles); two ticks later tol_prog is 10 (the alchemists vanish), the
 *   screen fades back in and the player's "Why does nobody listen?" line plays.
 * - The creation (the ladder up to the top floor at tol_prog 10; tick 2712): the climb (828) and a fade out; five
 *   ticks later a copy of the tower with the player on (2648,3221,3), the side tabs closed and the three alchemists'
 *   still forms at their places; the camera at +1, the fade in and a pan at +6, +11 and +16, the talk at +21. The
 *   Homunculus is summoned after "It begins!", breaks the cage on "Arghhh!", and the screen fades on "Flee for your
 *   lives!"; three ticks later the player is back on (2648,3221,2), and two after that tol_prog is 11 with the tabs
 *   back, the fade in and the player's last line.
 * - The scare (Effigy at tol_prog 16; tick 3361): a cutscene on the ground floor: the tabs close and the camera
 *   frames Effigy as the talk starts; the Homunculus appears (tol_homonc_pres) with its "Boo."; after its last line
 *   the screen fades, and three ticks later tol_prog is 17, it is gone, and the tabs and camera come back.
 */
const { died, taken } = require("../../world/Landing");
const { createQuestScenes } = require("../QuestScenes");

const SCENE_EXIT_ATTRIBUTE = "tower-of-life:scene-exit";
const RATE = (rate) => ({ rate, rate2: rate });

/** The capture's rebuild_region (zone 1602,1282): 13 x 13 chunks from chunk (325,396), every plane. */
const TOWER = Object.freeze({ sourceChunk: [325, 396], size: 13 });
const TOP_FLOOR_BOUNDS = [[2636, 2662, 3205, 3235, 3]];
const TOP_FLOOR_ARRIVAL = [2648, 3221, 3];
const TOP_FLOOR_EXIT = [2648, 3221, 2];

const NPC = Object.freeze({
  EFFIGY_STILL: 3586, // tol_npc_efergy01_still
  TRANSMUTE_STILL: 3593, // tol_npc_mage01_still
  CURRENCY_STILL: 3595, // tol_npc_mage02_still
  HOMUNCULUS: 3589, // tol_homonculus
  HOMUNCULUS_FREE: 3590, // the form it takes as it breaks the cage (2339)
});
/** Where the player and the three alchemists all face on arriving (capture ticks 2721-2722): the cage. */
const CAGE_TILE = [2649, 3218];
const STILL_ACTORS = [
  [NPC.EFFIGY_STILL, [2652, 3217, 3]],
  [NPC.TRANSMUTE_STILL, [2647, 3215, 3]],
  [NPC.CURRENCY_STILL, [2650, 3215, 3]],
];
const SUMMON_TILES = [[2649, 3216], [2649, 3220], [2651, 3218], [2651, 3220], [2651, 3216], [2647, 3218], [2647, 3216], [2647, 3220]];
const BLAST_WAVES = [
  [2, [[2651, 3221], [2651, 3216], [2647, 3219]]],
  [5, [[2649, 3221], [2651, 3219], [2646, 3216]]],
  [8, [[2648, 3216], [2652, 3218], [2647, 3217]]],
  [11, [[2648, 3220], [2650, 3220], [2650, 3215]]],
  [14, [[2652, 3220], [2647, 3220]]],
];

const ANIM = Object.freeze({ CLIMB: 828, PUSH_MAGIC: 4411, SUMMON: 5833, BREAK: 5834 });
const GFX = Object.freeze({ ENERGY: 736, MAGIC: 1026 });
const SOUND = Object.freeze({ APPEAR: 3422, CRY: 3424, EXPLOSIONS: 3428, BREAK_CAGE: 3418, BOO: 3423 });
const VARBIT_CAGE_STATE = 3354; // tol_cage_state
const VARBIT_HOMONC_PRES = 3359; // tol_homonc_pres
/** Plays from the climb on (rsprox.com f82409b7009a44c5a18eb9b3e21e8fa2 tick 2159). */
const CREATURE_CRUELTY_TRACK = 234;
const CREATION_VARIANT = "finished-work-going-to-the-top-of-the-tower";

/** The Homunculus's first cry: over its head two ticks after "Beautiful." is continued, the talk going on four later (2251-2257). */
const CRY_WAIT_TICKS = 2;
const CRY_TICKS = 4;

/** Whose the open chat is: the talk's own token, or undefined for a chat without one (or none at all). */
function chatOwner(player) {
  return player.getDialogueManager().getOwner() ?? player.getPacketSender().getChatboxOwner();
}

/** Whether the chat is still the talk's, box, menu or wait between two lines; without an `owner`, whether none is open. */
function ownsChat(player, owner) {
  const manager = player.getDialogueManager(), sender = player.getPacketSender();
  const active = manager.isActive() === true, boxed = sender.getChatboxGroupId() >= 0;
  if (!owner) return !active && !boxed;
  return (active || boxed) && (!active || manager.getOwner() === owner) && (!boxed || sender.getChatboxOwner() === owner);
}

/**
 * Ends the talk of `owner`, and nothing else: a lone message or item box opened over it leaves its chain waiting, to go
 * on over that box or on its Continue.
 */
function dropTalk(player, owner) {
  if (!owner) return;
  player.getPacketSender().closeChatboxFor(owner);
  const manager = player.getDialogueManager();
  if (manager.getOwner() === owner) manager.reset();
}

/**
 * `ctx`: { setStage(player, stage), sendVarbit(player, id, value), sendCage(player), startTranscript(player, npcId, variant),
 * talkGoesWith(request) }: `talkGoesWith` keeps a line's talk going where the scene has taken its player.
 */
function createScenes(api, ctx) {
  const { Animation, Graphic, Location, TaskManager } = api.core;
  const Scenes = createQuestScenes(api, { recoveryAttribute: SCENE_EXIT_ATTRIBUTE, onEnd: sceneEnded });
  const playing = new Map();

  function sceneEnded(player, scene, logout) {
    const state = playing.get(player);
    if (!state || (state.scene && state.scene !== scene)) return;
    if (logout) {
      playing.delete(player);
      Scenes.controls(player, false);
    } else if (scene.left) {
      breakOff(player);
    }
  }

  const camera = (player, [mx, my, mh], [lx, ly, lh], rate) => Scenes.camera(player, [mx, my, mh], [lx, ly, lh], RATE(rate));
  const cameraMove = (player, [x, y, h], rate) => {
    const at = Scenes.tileFor(player, [x, y, 0]);
    player.getPacketSender().sendCameraMoveTo(at.getX(), at.getY(), h, RATE(rate));
  };
  const cameraLook = (player, [x, y, h], rate) => {
    const at = Scenes.tileFor(player, [x, y, 0]);
    player.getPacketSender().sendCameraLookAt(at.getX(), at.getY(), h, RATE(rate));
  };

  function energy(player, tiles, height) {
    for (const [x, y] of tiles) {
      const at = Scenes.tileFor(player, [x, y, 3]);
      player.getPacketSender().sendGraphic(new Graphic(GFX.ENERGY, 0, height), at);
    }
  }

  /** Whether a teleport is under way: its cast closes the chat some ticks before it lands. */
  const teleporting = (player) => player.isTeleportingReturn?.() === true;
  /** Whether `state` still plays for a player who is there for its next step: alive, not on their way out and in its own chat. */
  function goesOn(player, state) {
    if (playing.get(player) !== state || taken(player)) return false;
    if (ownsChat(player, state.owner)) return true;
    chatLost(player);
    return false;
  }

  /** A step of the scene `ticks` on, for a player it still goes on for. `key`: the player, or the copy it plays in. */
  function step(player, state, key, ticks, run) {
    Scenes.later(key, ticks, () => { if (goesOn(player, state)) run(); });
  }

  /** Asks each tick, also while a line waits to be continued. A death or a teleport under way closes the chat itself. */
  function watch(player, state) {
    Scenes.later({ watch: state.name }, 1, () => {
      if (playing.get(player) !== state || player.isRegistered?.() === false) return;
      if (taken(player) || goesOn(player, state)) watch(player, state);
    });
  }

  /** The scene's chat closed under it, or another's took its place: the scene goes, and that other chat stays. */
  function chatLost(player) {
    const inCopy = Boolean(Scenes.get(player));
    breakOff(player);
    if (inCopy) player.moveTo(new Location(...TOP_FLOOR_EXIT));
  }

  function endPlaying(player) {
    playing.delete(player);
    Scenes.controls(player, false);
    Scenes.restoreTabs(player);
    player.getPacketSender().sendCameraReset();
  }

  // ------------------------------------------------------------------ Effigy sends the alchemists up

  /**
   * "Wait! What about-": the fade as it is continued, and two ticks on tol_prog 10, the fade in and the player's last
   * line (rsprox.com f82409b7009a44c5a18eb9b3e21e8fa2 ticks 2102, 2104). The line event comes as the chain is built, before the line is
   * even shown, so every timer starts in `after`: started here, a slow reader got the fade in before the fade out
   * and was left on a black screen (#6485).
   */
  function toTheTop(request) {
    const { player } = request;
    request.after = () => {
      if (died(player)) return;
      const owner = chatOwner(player);
      if (!ownsChat(player, owner)) {
        // The Continue was a lone box's, opened over the line: it closes that box, and the talk is over.
        dropTalk(player, owner);
        player.getPacketSender().closeInterface(player.getPacketSender().getChatboxGroupId());
        return;
      }
      const state = { name: "to the top", scene: null, owner };
      playing.set(player, state);
      watch(player, state);
      Scenes.fade(player, true, 15);
      step(player, state, player, 2, () => {
        playing.delete(player);
        ctx.setStage(player, 10);
        Scenes.fade(player, false);
      });
    };
    request.pauseTicks = 2;
  }

  // ------------------------------------------------------------------ the creation

  function isPlaying(player) {
    return playing.has(player);
  }

  /** The ladder to the top floor at tol_prog 10. Not under a chat opened on the way there, which is not the scene's. */
  function creation(player) {
    if (playing.has(player) || !ownsChat(player, undefined)) return;
    const state = { name: "creation", scene: null, owner: undefined, actors: {} };
    playing.set(player, state);
    watch(player, state);
    Scenes.controls(player, true);
    player.performAnimation(new Animation(ANIM.CLIMB));
    Scenes.fade(player, true);
    step(player, state, player, 5, () => {
      ownMove(state, () => {
        state.scene = Scenes.open(player, "creation", TOP_FLOOR_BOUNDS, { musicTrack: CREATURE_CRUELTY_TRACK }, { instance: TOWER, at: TOP_FLOOR_ARRIVAL, exit: TOP_FLOOR_EXIT });
      });
      Scenes.controls(player, true, true);
      Scenes.hideTabs(player);
      Scenes.face(player, CAGE_TILE);
      for (const [id, tile] of STILL_ACTORS) state.actors[id] = Scenes.actor(state.scene, id, tile, CAGE_TILE);
      const at = (ticks, run) => step(player, state, state.scene, ticks, run);
      at(1, () => camera(player, [2632, 3231, 1450], [2651, 3219, 300], 100));
      at(6, () => {
        Scenes.fade(player, false);
        cameraMove(player, [2663, 3231, 1450], 4);
      });
      at(11, () => cameraMove(player, [2663, 3207, 1450], 4));
      at(16, () => cameraMove(player, [2647, 3207, 1450], 4));
      at(21, () => {
        camera(player, [2642, 3211, 1275], [2650, 3218, 25], 4);
        ctx.startTranscript(player, NPC.EFFIGY_STILL, CREATION_VARIANT);
        state.owner = chatOwner(player);
      });
    });
  }

  function summon(player, state) {
    for (const id of [NPC.EFFIGY_STILL, NPC.TRANSMUTE_STILL, NPC.CURRENCY_STILL]) {
      state.actors[id]?.performAnimation(new Animation(ANIM.PUSH_MAGIC));
    }
    step(player, state, state.scene, 3, () => {
      energy(player, SUMMON_TILES, 126);
      player.getPacketSender().sendSound(SOUND.APPEAR, 1, 0);
    });
    step(player, state, state.scene, 7, () => {
      state.homunculus = Scenes.actor(state.scene, NPC.HOMUNCULUS, [2648, 3217, 3], [2648, 3216]);
      state.homunculus?.performAnimation(new Animation(ANIM.SUMMON));
      cameraMove(player, [2642, 3218, 1275], 1);
    });
  }

  function blast(player, state) {
    state.homunculus?.setNpcTransformationId(NPC.HOMUNCULUS_FREE);
    state.homunculus?.performGraphic(new Graphic(GFX.MAGIC, 0, 102));
    state.homunculus?.performAnimation(new Animation(ANIM.BREAK));
    player.getPacketSender().sendSound(SOUND.EXPLOSIONS, 1, 0).sendSound(SOUND.BREAK_CAGE, 1, 0);
    for (const [ticks, tiles] of BLAST_WAVES) step(player, state, state.scene, ticks, () => energy(player, tiles, 80));
  }

  /**
   * "Flee for your lives!": the fade as it is continued, out of the copy three ticks on, tol_prog 11 and the tabs two after
   * (rsprox.net 1002189 ticks 9291-9296; rsprox.com f82409b7009a44c5a18eb9b3e21e8fa2 fades at 2352 and is out at 2355).
   */
  function flee(request, state) {
    const { player } = request;
    request.before = () => player.getPacketSender().sendSound(SOUND.EXPLOSIONS, 1, 0);
    request.after = () => {
      if (!goesOn(player, state)) return;
      Scenes.fade(player, true);
      step(player, state, player, 3, () => {
        ownMove(state, () => {
          Scenes.end(player, false);
          Scenes.place(player, [...TOP_FLOOR_EXIT]);
        });
        ctx.talkGoesWith(request);
        Scenes.controls(player, true, true);
      });
      step(player, state, player, 5, () => {
        ctx.setStage(player, 11);
        endPlaying(player);
        Scenes.fade(player, false);
      });
    };
    request.pauseTicks = 5;
  }

  /**
   * The creation's packets, on the lines they come with. The line event comes as the chain is built (all the lines
   * up to the next pause at once), so what a line shows with goes in `before`, which runs as the line is shown.
   */
  function creationLine(request, state) {
    const { player } = request;
    const text = String(request.text ?? "");
    // Asked ahead of the talk's own timer, submitted next: on the pause's last tick the talk would go on over another's box.
    const pause = (ticks) => {
      step(player, state, state.scene, ticks, () => {});
    };
    const sounds = (...ids) => () => { for (const id of ids) player.getPacketSender().sendSound(id, 1, 0); };
    if (text.startsWith("It begins!")) {
      request.after = () => {
        summon(player, state);
        pause(request.pauseTicks);
      };
      request.pauseTicks = 12;
    } else if (text === "It's alive!") {
      request.before = () => camera(player, [2649, 3224, 1275], [2649, 3218, 25], 1);
    } else if (text === "Beautiful.") {
      request.after = () => pause(CRY_WAIT_TICKS);
      request.pauseTicks = CRY_WAIT_TICKS;
    } else if (text.startsWith("Nwwooo!") || text.startsWith("Where me?") || text.startsWith("Whyeee cage?")) {
      request.before = sounds(SOUND.CRY);
      if (text.startsWith("Nwwooo!")) {
        request.actors = state.homunculus ? [state.homunculus] : request.actors;
        request.overheadTicks = CRY_TICKS;
        request.after = () => goesOn(player, state);
      }
    } else if (text.startsWith("This is terrible")) {
      request.before = () => cameraMove(player, [2654, 3218, 1275], 1);
    } else if (text === "Silence, creature!") {
      request.before = () => cameraMove(player, [2646, 3213, 1275], 1);
    } else if (text.startsWith("Stop this!")) {
      request.before = () => cameraMove(player, [2645, 3222, 1275], 1);
    } else if (text === "Arghhh!") {
      request.before = () => camera(player, [2653, 3222, 975], [2649, 3218, 150], 1);
    } else if (text === "Oh no...") {
      request.before = () => blast(player, state);
    } else if (text.startsWith("Get out of the tower")) {
      request.before = () => {
        cameraMove(player, [2644, 3222, 975], 1);
        sounds(SOUND.EXPLOSIONS)();
      };
    } else if (text === "Run away!") {
      request.before = () => {
        ctx.sendVarbit(player, VARBIT_CAGE_STATE, 0);
        sounds(SOUND.EXPLOSIONS)();
      };
    } else if (text === "Flee for your lives!") {
      flee(request, state);
    }
  }

  // ------------------------------------------------------------------ the scare

  /** Effigy at tol_prog 16: the talk plays as a cutscene on the ground floor. */
  function scare(player) {
    if (playing.has(player)) return false;
    const state = { name: "scare", scene: null, owner: undefined };
    playing.set(player, state);
    watch(player, state);
    Scenes.controls(player, true, true);
    Scenes.hideTabs(player);
    camera(player, [2641, 3213, 650], [2639, 3220, 25], 100);
    return true;
  }

  /** The scare's talk has begun. */
  function scareTalks(player) {
    const state = playing.get(player);
    if (state?.name === "scare") state.owner = chatOwner(player);
  }

  function scareLine(request, state) {
    const { player } = request;
    const text = String(request.text ?? "");
    if (text === "Boo.") {
      request.before = () => {
        ctx.sendVarbit(player, VARBIT_HOMONC_PRES, 1);
        player.getPacketSender().sendSound(SOUND.BOO, 1, 0);
      };
    } else if (text.startsWith("Me look dungeon")) {
      // Continued, the fade on that tick; three ticks on tol_prog 17, the Homunculus gone and the tabs back (rsprox.net
      // 1002189 ticks 9672, 9675). Recorded difference: the user's TowerOfLife.bin fades a tick after the continue
      // (3384 -> 3385 -> 3388), with the same three ticks from the fade to the end. Started as the chain was built, this ended the scene mid-talk and left the fade
      // out on (#6485).
      request.after = () => {
        if (!goesOn(player, state)) return;
        Scenes.fade(player, true);
        step(player, state, player, 3, () => {
          ctx.setStage(player, 17);
          ctx.sendVarbit(player, VARBIT_HOMONC_PRES, 0);
          endPlaying(player);
          Scenes.fade(player, false);
        });
      };
      request.pauseTicks = 3;
    }
  }

  /** Lines of the scene the player is in; false when none is playing. */
  function handleLine(request) {
    const state = playing.get(request.player);
    if (!state) return false;
    if (state.name === "creation" && state.scene) creationLine(request, state);
    else if (state.name === "scare") scareLine(request, state);
    return true;
  }

  /** A logout mid-scene leaves no cutscene state behind (the copy's own exit handles the tile). */
  function logout(player) {
    if (!playing.has(player)) return;
    Scenes.cancel(player);
    if (Scenes.get(player)) Scenes.end(player, true);
    playing.delete(player);
  }

  /** The scene's own move: the player is not leaving it (see `moved`). */
  function ownMove(state, move) {
    state.moving = true;
    try {
      move();
    } finally {
      state.moving = false;
    }
  }

  /**
   * A player who dies, is moved away or has another chat opened mid-scene loses the one whose last continue ends it: the
   * scene goes, with its timers and its line, and the controls, tabs, camera and screen come back. The stage stays, so the
   * scene plays again from its start. Ours: no public recording shows any of these in these scenes.
   */
  function breakOff(player) {
    const state = playing.get(player);
    if (!state) return;
    // A death or a teleport under way holds the player itself, and lets go when it is over.
    const held = died(player) || teleporting(player);
    const ownChat = ownsChat(player, state.owner);
    Scenes.cancel(player);
    if (state.name === "to the top") {
      playing.delete(player); // it holds nothing but the screen
    } else {
      if (Scenes.get(player)) ownMove(state, () => Scenes.end(player, false));
      ctx.sendVarbit(player, VARBIT_HOMONC_PRES, 0);
      if (state.name === "creation") ctx.sendCage(player); // broken from "Run away!" on
      endPlaying(player);
    }
    Scenes.closeFade(player);
    if (held) {
      player.getMovementQueue().setBlockMovement(true);
      player.setUntargetable(true);
    }
    if (ownChat) player.getPacketSender().sendInterfaceRemoval();
    else dropTalk(player, state.owner);
  }

  /**
   * `player:death-held`: the death has the player, ticks before `player:died`, and no timer may outrun it. In the copy
   * they stay where they fell until the respawn takes them out, so that their grave goes to its exit.
   */
  function dying({ player }) {
    if (!playing.has(player)) return;
    if (!Scenes.get(player)) return breakOff(player);
    Scenes.cancel(player);
    TaskManager.cancelTasks(playing.get(player).scene);
    Scenes.closeFade(player);
  }

  /** Before any move but a walk: one that takes the player out of the scene ends it. */
  function moved(mobile, target) {
    const state = playing.get(mobile);
    if (state && !state.moving && !Scenes.get(mobile)?.area?.contains(target)) breakOff(mobile);
  }

  return { toTheTop, creation, scare, scareTalks, handleLine, isPlaying, logout, breakOff, dying, moved, Location };
}

module.exports = { createScenes, chatOwner, ownsChat, dropTalk, SCENE_EXIT_ATTRIBUTE, TOP_FLOOR_EXIT };
