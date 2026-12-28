/**
 * King's Ransom: the statue by Camelot and Morgan's welcome (recording local 1003265, ticks 1991-2025), her "Back to
 * jail!" while she hunts the player (t2300, t2944), and the knights' pyramid under the vent (t2160-2218).
 */
const { STAGE } = require("./State.KingsRansom");
const { CUT, GLIDE } = require("./Scenes.KingsRansom");
const { says, playerSays, run, wait, linesOf, textOf, END } = require("./Script.KingsRansom");

const SCENE = "kings-ransom-statue";
const MUSIC = 385; // kr_betray_jingle, "The Sinclairs"
const CELL = [1905, 4278, 0];
const VENT_EXIT = [2779, 3400, 0];
const COPY = { sourceChunk: [344, 437], size: [3, 3] };
const BOUNDS = [[2752, 2775, 3496, 3519, 0]];
const ARRIVE = [2765, 3506, 0];
const TRAPDOOR = { id: 26080, x: 2765, y: 3505, type: 22, face: 0 }; // kr_loose_floor_tile
const MORGAN_AT = [2765, 3508, 0];
const SQUEEZE = 6922, CLIMB_IN = 827, KNOCKED_OUT = 6897, COSH = 6896;
const COSH_SOUNDS = [[2555, 0], [518, 20]];
const PYRAMID_SOUNDS = [[2453, 80], [2490, 150]]; // climb_wall, squeeze_out
const TELEPORT = { seq: 714, graphic: 111, height: 92 };
const GLIDE_TURN = [{ rate: 1, rate2: 90 }, { rate: 90, rate2: 90 }];

module.exports = function createCapture(api, state, script, Scenes) {
  const { Graphic, Location, NpcIdentifiers: N, CacheDefinitions } = api.core;
  const PYRAMID = CacheDefinitions.getInterfaceId("kr_pyramid_escape");
  /** Players Morgan is sending back. */
  const caught = new Map();

  // --- the statue -------------------------------------------------------------------------------------------------------

  function statue(player, option) {
    if (option !== "Search") return false;
    if (state.hunted(player)) {
      backToJail(player);
      return true;
    }
    if (state.stage(player) !== STAGE.STATUE) return false;
    if (Scenes.held(player)) return true;
    Scenes.hold(player);
    Scenes.later(player, 1, () => Scenes.animate(player, SQUEEZE));
    Scenes.later(player, 4, () => Scenes.fade(player, true));
    Scenes.later(player, 7, () => openStatue(player));
    return true;
  }

  function openStatue(player) {
    if (!Scenes.alive(player)) return;
    const scene = Scenes.open(player, SCENE, BOUNDS, { musicTrack: MUSIC, canTeleport: false, npcAggression: false, allowSummonPet: false, barsFollowers: true },
      { instance: COPY, at: ARRIVE, exit: [2781, 3508, 0] });
    Scenes.controls(player, true, true);
    Scenes.later(scene, 1, () => {
      scene.cast = {
        anna: Scenes.actor(scene, N.ANNA_2, [2763, 3506, 0], [2763, 3507]),
        david: Scenes.actor(scene, N.DAVID, [2763, 3507, 0], [2763, 3506]),
      };
      Scenes.loc(scene, TRAPDOOR);
      Scenes.camera(player, [2765, 3509, 300], [2765, 3505, 300], CUT);
      Scenes.fade(player, false);
    });
    Scenes.later(scene, 2, () => Scenes.animate(player, CLIMB_IN));
    Scenes.later(scene, 5, () => talkInTheDark(player));
  }

  /** The page's lines, with the heads live sends and what happens between them. */
  function talkInTheDark(player) {
    const HEADS = { Anna: N.ANNA_2, David: N.DAVID, "Morgan Le Faye": N.MORGAN_LE_FAYE_2 };
    const page = linesOf(script.variant("in-justice-has-prevailed-searching-the-statue-near-camelot-castle"));
    const heard = ["You see, I told", "Well done, sibling", "What can I say", "Why thank you"];
    const line = (start) => {
      const step = page.find((candidate) => textOf(candidate).startsWith(start));
      return step.player ? { ...step } : says(step.speaker, HEADS[step.speaker], step.text);
    };
    const david = (text) => says("David", N.DAVID, text);
    script.alone(player, N.DAVID, [
      { ...line(heard[0]), onShow: (who) => Scenes.camera(who, [2767, 3506, 300], [2752, 3508, 250], ...GLIDE_TURN) },
      ...heard.slice(1).map(line),
      playerSays("You! You planned this from the start! Where is King Arthur and his knights? I demand answers!"), // t2007
      david("Feisty one, isn't he? Easily duped as well. You didn't actually believe my sibling would help you, did you?"),
      playerSays("Why I oughta..."),
      line("Enough! I'm sick"), line("Do you think 'she'"), line("Most definitely."),
      wait((who, resume) => {
        const scene = Scenes.get(who);
        Scenes.camera(who, [2767, 3504, 250], [2752, 3519, 200], GLIDE);
        Scenes.later(scene, 1, () => {
          scene.cast.morgan = Scenes.actor(scene, N.MORGAN_LE_FAYE_2, MORGAN_AT, [2765, 3507]);
          Scenes.puff(who, MORGAN_AT);
          resume();
        });
      }),
      line("I hear you have something"), line("Yes, my lady."), line("I knew it."),
      { ...line("Oh, they are quite safe"), onShow: (who) => Scenes.camera(who, [2763, 3511, 375], [2764, 3506, 300], CUT) },
      line("I'll foil your plans"), line("I'm tired of this."),
      run(knockOut), END,
    ]);
  }

  function knockOut(player) {
    const scene = Scenes.get(player);
    const { morgan } = scene.cast;
    morgan?.moveTo(Scenes.tileFor(player, [2765, 3507, 0]));
    Scenes.later(scene, 1, () => {
      state.advance(player, STAGE.JAIL);
      Scenes.animate(player, KNOCKED_OUT);
      Scenes.animate(morgan, COSH);
      for (const [id, delay] of COSH_SOUNDS) Scenes.sound(player, id, delay);
      Scenes.fade(player, true);
    });
    Scenes.later(player, 4, () => {
      Scenes.end(player, false);
      player.moveTo(new Location(...CELL));
      Scenes.fade(player, false);
      Scenes.release(player);
    });
  }

  /** A chat closed on the scene leaves nobody in the dark: the talk is over and so is the freedom. */
  Scenes.onEnd((player, scene, logout) => {
    if (scene.name !== SCENE || state.stage(player) !== STAGE.STATUE || logout) return;
    Scenes.closeFade(player);
  });

  // --- "Back to jail!" --------------------------------------------------------------------------------------------------

  function letGo(player) {
    const morgan = caught.get(player);
    if (morgan) api.removeNpc(morgan);
    caught.delete(player);
  }

  function backToJail(player) {
    if (caught.has(player) || Scenes.held(player)) return;
    Scenes.hold(player);
    player.getMovementQueue().reset();
    const at = player.getLocation();
    const beside = [[0, 1], [1, 0], [0, -1], [-1, 0]].map(([dx, dy]) => new Location(at.getX() + dx, at.getY() + dy, at.getZ()))
      .find((tile) => !api.core.RegionManager.blocked(tile, player.getPrivateArea())) ?? at;
    const morgan = api.spawnNpc({ id: N.MORGAN_LE_FAYE, x: beside.getX(), y: beside.getY(), z: beside.getZ(), owner: player, ownerOnly: true, wanderRadius: 0 });
    caught.set(player, morgan);
    if (morgan) {
      morgan.__skipDefaultRespawn = true;
      morgan.setPositionToFace(at);
      morgan.forceChat("Back to jail!");
    }
    player.getPacketSender().sendGraphic(Graphic.atHeight(1180, 124), beside);
    Scenes.sound(player, 1930);
    Scenes.later(player, 1, () => {
      Scenes.animate(player, TELEPORT.seq);
      player.performGraphic(Graphic.atHeight(TELEPORT.graphic, TELEPORT.height));
    });
    Scenes.later(player, 4, () => {
      letGo(player);
      Scenes.release(player);
      if (!Scenes.alive(player)) return;
      player.moveTo(new Location(...CELL));
      Scenes.animate(player, -1);
    });
  }

  // --- the vent ---------------------------------------------------------------------------------------------------------

  function vent(player, option) {
    if (option !== "Reach") return false;
    const stage = state.stage(player);
    if (stage < STAGE.JAIL || stage >= STAGE.COMPLETE) return false;
    if (Scenes.held(player)) return true;
    if (stage < STAGE.PLAN) {
      script.alone(player, N.MERLIN, [playerSays("Hmm, someone could definitely fit through that. But it's too high up to reach. Maybe I should talk to Merlin about it.")]);
      return true;
    }
    if (stage < STAGE.MERLIN_OUT) {
      const [ladder, idea] = linesOf(script.variant("the-round-tables-have-turned-talking-to-the-knights-after-talking-to-merlin-reaching-for-the-vent"));
      script.alone(player, N.MERLIN, [ladder, wait((who, resume) => Scenes.later(who, 3, resume)), idea, run(pyramid), END]);
      return true;
    }
    script.alone(player, N.MERLIN, [...linesOf(script.variant("the-round-tables-have-turned-venting-out-after-rescuing-merlin")),
      run((who) => Scenes.travel(who, VENT_EXIT)), END]);
    return true;
  }

  function pyramid(player) {
    if (state.stage(player) >= STAGE.MERLIN_OUT || Scenes.held(player)) return;
    Scenes.hold(player);
    state.advance(player, STAGE.LIFTING);
    Scenes.fade(player, true);
    Scenes.later(player, 3, () => {
      state.advance(player, STAGE.MERLIN_OUT);
      Scenes.controls(player, true, true);
      Scenes.fade(player, false);
      player.getPacketSender().sendInterface(PYRAMID);
      for (const [id, delay] of PYRAMID_SOUNDS) Scenes.sound(player, id, delay);
    });
    Scenes.later(player, 10, () => {
      Scenes.controls(player, false, true);
      player.getPacketSender().sendInterfaceRemoval();
      Scenes.fade(player, true, 0);
      player.getPacketSender().sendCameraReset();
    });
    Scenes.later(player, 11, () => {
      Scenes.fade(player, false);
      Scenes.release(player);
    });
  }

  api.onPlayerLogout(({ player }) => letGo(player));
  return { statue, vent, backToJail };
};
Object.assign(module.exports, { CELL });
