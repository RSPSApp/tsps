/**
 * Cold War's scenes and journeys, as the user's revision 243.1 capture (ColdWar.bin) plays them; ticks are that
 * recording's.
 *
 * - Larry's teleports (zoo to iceberg t272-283, Lumbridge to zoo, iceberg to zoo is refused live): fade out, the move
 *   three ticks later, fade in.
 * - The boats (21175 on the iceberg t519, 21177 and Larry's "Do you want to use the boat?" at Rellekka t340): fade
 *   out, two ticks later the ship journey (505 peng_ship_journey) over the black screen, seven ticks later the landing
 *   (iceberg 2660,3989,1; Rellekka 2706,3735,0), fade in three ticks after.
 * - The observation (t397-433, replayed at t448-473): fade out, three ticks later a copy of the iceberg with the player
 *   on 2667,3989,1 and the two cutscene penguins (832) walking in from 2672,3996 and 2660,3996 to meet at
 *   2667,3996 and 2665,3996; the camera at 2666,3992 (height 275, rates 90) looking at 2666,4007 (225); the
 *   observer-eyes overlay (504) in the atmosphere slot. After Larry's lines the penguin plays the greeting's three
 *   emotes three ticks apart, the screen cuts to black six ticks later and the player is back on their tile.
 * - The bards (t3365-3410): fade, a copy of the bards' room with the player on 2666,10397; Ping (836) on 2668,10397 and
 *   Pong (838) on 2668,10395; the camera at 2663,10396 (300) looking at 2666,10396 (300). They play (5673, 5675) on
 *   the count-in and are swapped for their playing forms (835, 837) as the song starts; the guard (833) comes in on
 *   2665,10395 and shouts three lines overhead two ticks apart; fade; peng_multi_kgp = 2; back on 2662,10396.
 * - Pescaling Pax (t3420-3479): "You are caught." as the player reaches the war room, fade, a copy with the player on
 *   2674,10417; the camera at 2676,10414 (300) looking at 2672,10423 (300); Pax (834) on 2679,10419 and two guards
 *   (833) on 2674,10416 and 2675,10418. The suit is taken and the player lands in the Icelords' pen, 2645,10424.
 * - The KGP breach (t3062-3080): the suit off inside the outpost. "The KGP thinks you are a threat."; a guard (841)
 *   appears with a smokepuff and shouts "There's been a breach! Red alert!" (flap 5699); the player falls (836); fade;
 *   on 2660,3989,1 the player falls again and is stunned (245), and says "Urrrrrgh!" when they next move.
 * - The war plans (t3614-3636): after Larry's last line, fade, a copy of the war room with the player on 2680,10416 and
 *   the camera sweeping round it a step a tick (rates 5); the quest completes and the player is back on 2664,3986,1.
 */
const { createQuestScenes } = require("../QuestScenes");
const { aboard, onTheWay } = require("../../world/Landing");

const EXIT_ATTRIBUTE = "cold-war:scene-exit";
const FADE_TICKS = 3;
const ATMOSPHERE_UID = (161 << 16) | 1;

const ICEBERG = [2660, 3989, 1];
const RELLEKKA = [2706, 3735, 0];
const ZOO = [2595, 3266, 0]; // t1717

const OBSERVATION = {
  instance: { sourceChunk: [2640 >> 3, 3968 >> 3], size: 5 },
  bounds: [[2640, 2679, 3968, 4007, 1]],
  at: [2667, 3989, 1],
  penguins: [{ from: [2672, 3996, 1], to: [2667, 3996, 1] }, { from: [2660, 3996, 1], to: [2665, 3996, 1] }],
  camera: [[2666, 3992, 275], [2666, 4007, 225], { rate: 90, rate2: 90 }],
};
const BARDS = {
  instance: { sourceChunk: [2656 >> 3, 10384 >> 3], size: 4 },
  bounds: [[2656, 2687, 10384, 10415, 0]],
  at: [2666, 10397, 0],
  exit: [2662, 10396, 0],
  ping: [2668, 10397, 0],
  pong: [2668, 10395, 0],
  guard: [2665, 10395, 0],
  camera: [[2663, 10396, 300], [2666, 10396, 300], { rate: 90, rate2: 90 }],
  guardLines: ["All right, that's enough racket.", "Shut those instruments up or I'm throwing you in solitary!", "I don't care if your vibes are harmonious!"],
};
const PAX = {
  instance: { sourceChunk: [2664 >> 3, 10408 >> 3], size: 3 },
  bounds: [[2664, 2687, 10408, 10431, 0]],
  at: [2674, 10417, 0],
  pen: [2645, 10424, 0],
  pax: [2679, 10419, 0],
  guards: [[2674, 10416, 0], [2675, 10418, 0]],
  camera: [[2676, 10414, 300], [2672, 10423, 300], { rate: 90, rate2: 90 }],
};
const WAR_PLANS = {
  instance: { sourceChunk: [2672 >> 3, 10400 >> 3], size: 3 },
  bounds: [[2672, 2695, 10400, 10423, 0]],
  at: [2680, 10416, 0],
  exit: [2664, 3986, 1],
  first: [[2678, 10404, 300], [2678, 10412, 300], { rate: 1, rate2: 90 }, { rate: 90, rate2: 90 }],
  /** t3621-3627, one a tick. */
  sweep: [
    [[2680, 10404, 325], [2678, 10412, 300]], [[2681, 10405, 325], [2676, 10412, 300]],
    [[2682, 10406, 325], [2672, 10410, 300]], [[2682, 10407, 375], [2672, 10410, 300]],
    [[2682, 10409, 375], [2673, 10405, 300]], [[2681, 10410, 400], [2673, 10401, 300]],
    [[2680, 10409, 425], [2676, 10401, 300]],
  ],
};

module.exports = function createColdWarScenes(api, ids) {
  const { Animation, Graphic, Location } = api.core;
  const { NPC, SEQ, GFX, IF, SYNTH } = ids;
  const Scenes = createQuestScenes(api, { onEnd: sceneEnded, recoveryAttribute: EXIT_ATTRIBUTE });

  // The scenes' own tracks (live plays them as the copy goes up, unlocking them the first time): Penguin Plots for
  // the observation and Pax (t403, t3453), The Penguin Bards for the song (t3368). The area's track comes back after.
  const TRACK = { PENGUIN_PLOTS: 219, PENGUIN_BARDS: 218 };
  const SONG_FADES = { fadeOutDelay: 0, fadeOutSpeed: 60, fadeInDelay: 60, fadeInSpeed: 0 };

  function playSceneSong(player, trackId) {
    api.emitCustomEvent("music:unlock-track", { player, trackId });
    player.getPacketSender().sendSong?.(trackId, SONG_FADES);
  }

  function restoreAreaSong(player) {
    const track = player.getSession?.()?.getCurrentMusicTrack?.();
    if (Number.isInteger(track) && track >= 0) player.getPacketSender().sendSong?.(track, SONG_FADES);
  }
  /** Players who say "Urrrrrgh!" on their next step after a breach. */
  const groggy = new WeakSet();
  /** player -> ending(logout): what a scene commits as it ends, whichever way (its last line, a logout). */
  const endings = new WeakMap();

  function sceneEnded(player, scene, logout) {
    player.getPacketSender().closeSubInterface(ATMOSPHERE_UID);
    const ending = endings.get(player);
    endings.delete(player);
    ending?.(logout);
  }

  const toLocation = ([x, y, z = 0]) => new Location(x, y, z);

  /** Holds the player, fades out, runs `move` after three ticks, then fades back in. */
  function fadeMove(player, move, { holdTicks = 0, after } = {}) {
    Scenes.controls(player, true);
    Scenes.fade(player, true);
    Scenes.later(player, FADE_TICKS, () => {
      move();
      Scenes.later(player, Math.max(1, holdTicks), () => {
        Scenes.fade(player, false);
        Scenes.controls(player, false);
        after?.();
      });
    });
  }

  /** Larry's teleport (t272-283). */
  function teleport(player, tile, after) {
    const stillAboard = aboard(player);
    let landed = false;
    fadeMove(player, () => {
      landed = stillAboard();
      if (landed) player.moveTo(toLocation(tile));
    }, { after: () => landed && after?.() });
  }

  /** A boat (t340-354, t519-536): the ship journey over the black screen for seven ticks. */
  function sail(player, toIceberg, after) {
    const stillAboard = aboard(player);
    Scenes.controls(player, true);
    Scenes.fade(player, true);
    Scenes.later(player, 2, () => {
      player.getPacketSender().sendInterface(IF.SHIP_JOURNEY);
      Scenes.later(player, 7, () => {
        player.getPacketSender().sendInterfaceRemoval();
        const landed = stillAboard();
        if (landed) player.moveTo(toLocation(toIceberg ? ICEBERG : RELLEKKA));
        Scenes.later(player, FADE_TICKS, () => {
          Scenes.fade(player, false);
          Scenes.controls(player, false);
          if (landed) after?.();
        });
      });
    });
  }

  function cinematic(scene, player, [move, look, rates, lookRates]) {
    Scenes.controls(player, true, true);
    Scenes.camera(player, move, look, rates, lookRates ?? rates);
  }

  /**
   * The observation: `resume` carries the conversation on once the copy is up (Larry's "Look, here come two
   * penguins now." at t403).
   */
  function startObservation(player, resume) {
    const exit = player.getLocation();
    Scenes.fade(player, true);
    Scenes.controls(player, true);
    Scenes.later(player, FADE_TICKS, () => {
      const scene = Scenes.open(player, "cold-war:observation", OBSERVATION.bounds, {}, {
        instance: OBSERVATION.instance, at: OBSERVATION.at, exit: [exit.getX(), exit.getY(), exit.getZ()],
      });
      scene.returnTo = exit;
      scene.penguins = OBSERVATION.penguins.map(({ from, to }) => {
        const npc = Scenes.actor(scene, NPC.CUTSCENE_PENGUIN, from);
        Scenes.walk(npc, to);
        return npc;
      });
      cinematic(scene, player, OBSERVATION.camera);
      Scenes.later(scene, 1, () => {
        Scenes.fade(player, false);
        playSceneSong(player, TRACK.PENGUIN_PLOTS);
        resume();
      });
      // The eyes share the fade's atmosphere slot: up once the fade-in has closed it (live: with Larry's line, t403).
      Scenes.later(scene, 5, () => player.getPacketSender().mountSubInterface(ATMOSPHERE_UID, IF.OBSERVER_EYES, 1));
    });
  }

  /** The greeting (t420-426), the cut to black (t432) and the way back (t433). `done` runs on the real map. */
  function endObservation(player, moves, done) {
    const scene = Scenes.get(player);
    if (!scene || scene.name !== "cold-war:observation") {
      done?.();
      return;
    }
    const [first, second] = scene.penguins;
    first?.setPositionToFace?.(second.getLocation());
    second?.setPositionToFace?.(first.getLocation());
    moves.forEach((move, index) => {
      Scenes.later(scene, index * 3, () => first?.performAnimation(new Animation(ids.EMOTES[move].seq)));
    });
    // t432: a cut to black, then the real map and the fade-in (t433).
    Scenes.later(scene, 12, () => Scenes.fade(player, true, 1));
    Scenes.later(scene, 13, () => {
      const back = scene.returnTo;
      Scenes.end(player, false);
      if (back) player.moveTo(back);
      restoreAreaSong(player);
      Scenes.fade(player, false);
      done?.();
    });
  }

  /** The bards' room (t3365-3373): `resume` carries the song on; `ended` runs as the scene ends. */
  function startBards(player, resume, ended) {
    Scenes.fade(player, true);
    Scenes.controls(player, true);
    Scenes.later(player, FADE_TICKS, () => {
      const scene = Scenes.open(player, "cold-war:bards", BARDS.bounds, {}, { instance: BARDS.instance, at: BARDS.at, exit: BARDS.exit });
      if (ended) endings.set(player, ended);
      scene.ping = Scenes.actor(scene, NPC.PING_INSTRUMENT, BARDS.ping, [BARDS.at[0], BARDS.at[1]]);
      scene.pong = Scenes.actor(scene, NPC.PONG_INSTRUMENT, BARDS.pong, [BARDS.at[0], BARDS.at[1]]);
      Scenes.face(player, [BARDS.ping[0], BARDS.ping[1]]);
      cinematic(scene, player, BARDS.camera);
      playSceneSong(player, TRACK.PENGUIN_BARDS);
      Scenes.later(scene, 1, () => {
        Scenes.fade(player, false);
        resume();
      });
    });
  }

  /** "And a 1 and a 2 and a 3..." (t3375): they get ready. */
  function bardsReady(player) {
    const scene = Scenes.get(player);
    scene?.ping?.performAnimation(new Animation(SEQ.COWBELL_READY));
    scene?.pong?.performAnimation(new Animation(SEQ.BONGO_READY));
  }

  /** The song starts (t3382): the playing forms. */
  function bardsPlay(player) {
    const scene = Scenes.get(player);
    if (!scene || scene.name !== "cold-war:bards") return;
    Scenes.removeActor(scene, scene.ping);
    Scenes.removeActor(scene, scene.pong);
    scene.ping = Scenes.actor(scene, NPC.PING_PLAYING, BARDS.ping, [BARDS.at[0], BARDS.at[1]]);
    scene.pong = Scenes.actor(scene, NPC.PONG_PLAYING, BARDS.pong, [BARDS.at[0], BARDS.at[1]]);
  }

  /** The guard comes in (t3398) and shouts (t3403-3407). `resume` once his last line is out. */
  function bardsGuard(player, resume) {
    const scene = Scenes.get(player);
    if (!scene || scene.name !== "cold-war:bards") {
      resume();
      return;
    }
    const guard = Scenes.actor(scene, NPC.KGP_CUTSCENE, BARDS.guard, [BARDS.ping[0], BARDS.ping[1]]);
    BARDS.guardLines.forEach((line, index) => Scenes.later(scene, 5 + index * 2, () => guard?.forceChat(line)));
    Scenes.later(scene, 5, resume);
  }

  /** The cut back (t3407-3410). */
  function endBards(player, done) {
    const scene = Scenes.get(player);
    Scenes.fade(player, true);
    Scenes.later(player, FADE_TICKS, () => {
      if (scene && Scenes.get(player) === scene) Scenes.end(player, false);
      player.moveTo(toLocation(BARDS.exit));
      restoreAreaSong(player);
      Scenes.fade(player, false);
      done?.();
    });
  }

  /** Pax's scene: `resume` carries the transcript on once the copy is up; `ended` runs as the scene ends. */
  function startCaught(player, resume, ended) {
    Scenes.fade(player, true);
    Scenes.controls(player, true);
    Scenes.later(player, FADE_TICKS, () => {
      const scene = Scenes.open(player, "cold-war:caught", PAX.bounds, {}, { instance: PAX.instance, at: PAX.at, exit: PAX.pen });
      if (ended) endings.set(player, ended);
      scene.pax = Scenes.actor(scene, NPC.PAX_CUTSCENE, PAX.pax, [PAX.at[0], PAX.at[1]]);
      PAX.guards.forEach((tile) => Scenes.actor(scene, NPC.KGP_CUTSCENE, tile, [PAX.at[0], PAX.at[1]]));
      Scenes.face(player, [PAX.pax[0], PAX.pax[1]]);
      cinematic(scene, player, PAX.camera);
      scene.pax?.performAnimation(new Animation(SEQ.CLAP));
      playSceneSong(player, TRACK.PENGUIN_PLOTS);
      Scenes.later(scene, 1, () => {
        Scenes.fade(player, false);
        resume();
      });
    });
  }

  function paxWaves(player) {
    Scenes.get(player)?.pax?.performAnimation(new Animation(SEQ.WAVE));
  }

  /** Into the pen (t3479). */
  function endCaught(player, done) {
    Scenes.fade(player, true);
    Scenes.later(player, FADE_TICKS, () => {
      Scenes.end(player, false);
      player.moveTo(toLocation(PAX.pen));
      restoreAreaSong(player);
      Scenes.fade(player, false);
      done?.();
    });
  }

  /** The KGP breach (t3065-3080). */
  function breach(player) {
    const onWay = onTheWay(player);
    player.sendMessage("The KGP thinks you are a threat.");
    const at = player.getLocation();
    const guard = api.spawnNpc({ id: NPC.KGP_AGENT, x: at.getX(), y: at.getY() - 1, z: at.getZ(), owner: player, ownerOnly: true });
    if (guard) {
      guard.__skipDefaultRespawn = true;
      player.getPacketSender().sendGlobalGraphic(Graphic.atHeight(GFX.SMOKEPUFF, 124), guard.getLocation().clone());
      guard.setPositionToFace(at);
      guard.forceChat("There's been a breach! Red alert!");
    }
    player.getPacketSender().sendSoundEffect(SYNTH.PENGUIN_CALL, 1, 0);
    Scenes.controls(player, true);
    Scenes.later(player, 3, () => guard?.performAnimation(new Animation(SEQ.FLAP)));
    Scenes.later(player, 4, () => {
      player.performAnimation(new Animation(SEQ.HUMAN_DEATH));
      Scenes.fade(player, true);
    });
    Scenes.later(player, 8, () => {
      if (guard?.isRegistered?.()) api.removeNpc(guard);
      if (onWay()) player.moveTo(toLocation(ICEBERG));
      player.performAnimation(new Animation(SEQ.HUMAN_DEATH));
    });
    Scenes.later(player, 12, () => {
      player.performGraphic(Graphic.atHeight(GFX.STUNNED, 124));
      player.getPacketSender().sendSoundEffect(SYNTH.STUNNED, 1, 0);
      Scenes.fade(player, false);
    });
    // rsprox 1768 (revision 227), ticks 13108-13123: stunned on 13120, up and free on 13123.
    Scenes.later(player, 15, () => {
      player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
      Scenes.controls(player, false);
      groggy.add(player);
    });
  }

  /** "Urrrrrgh!" on the first step after a breach (the transcript's 0BlU-b). */
  function moved(player) {
    if (!groggy.has(player)) return;
    groggy.delete(player);
    player.forceChat("Urrrrrgh!");
  }

  /** The war plans (t3614-3636); `complete` runs on the last sweep (t3630), `done` back on the iceberg. */
  function warPlans(player, complete, done) {
    Scenes.fade(player, true);
    Scenes.controls(player, true);
    Scenes.later(player, FADE_TICKS, () => {
      const scene = Scenes.open(player, "cold-war:war-plans", WAR_PLANS.bounds, {}, {
        instance: WAR_PLANS.instance, at: WAR_PLANS.at, exit: WAR_PLANS.exit,
      });
      endings.set(player, (logout) => {
        if (logout) complete();
      });
      cinematic(scene, player, WAR_PLANS.first);
      Scenes.later(scene, 1, () => Scenes.fade(player, false));
      WAR_PLANS.sweep.forEach(([move, look], index) => {
        Scenes.later(scene, 4 + index, () => Scenes.camera(player, move, look, { rate: 5, rate2: 5 }));
      });
      Scenes.later(scene, 13, () => {
        endings.delete(player);
        complete();
        Scenes.fade(player, true);
        Scenes.later(scene, FADE_TICKS, () => {
          Scenes.end(player, false);
          player.moveTo(toLocation(WAR_PLANS.exit));
          Scenes.later(player, FADE_TICKS, () => {
            Scenes.fade(player, false);
            done?.();
          });
        });
      });
    });
  }

  return {
    Scenes, teleport, sail, startObservation, endObservation, startBards, bardsReady, bardsPlay, bardsGuard, endBards,
    startCaught, paxWaves, endCaught, breach, moved, warPlans, ICEBERG, RELLEKKA, ZOO,
    inScene: (player) => Scenes.get(player) != null,
    inPen: (player) => player.getLocation().equals(toLocation(PAX.pen)),
  };
};
