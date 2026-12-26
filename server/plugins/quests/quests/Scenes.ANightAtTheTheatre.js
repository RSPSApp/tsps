/**
 * A Night at the Theatre: Ranis' memories and the final Verzik memory, staged as live plays them
 * (RSProx leagues-v/rsprox-101-rev227; cross-checked unlabelled/rsprox-1695-rev226).
 *
 * The wiki transcript already carries every memory's dialogue between its action steps, so this
 * module only stages the pictures around it: at each memory's opening action it fades out, puts the
 * player in a private copy of the Theatre room the capture shows, spawns that room's cast, moves
 * the camera as captured and holds the conversation while the room settles; at the closing action
 * it fades out, puts the player back beside the Mysterious Stranger and lets the conversation run
 * on. Quest stages stay where ANightAtTheTheatre.Quest.js already puts them (the closing steps),
 * so a memory interrupted before its closing step replays whole from the hand-in, exactly as a
 * closed conversation does today.
 *
 * Captured facts per memory (101 ticks): 1st 23870-23933 (Maiden's chamber, music 570), 2nd
 * 24380-24447 (Pestilent Bloat's chamber, 578), 3rd (nylocas chamber, 580), 4th 24776-24847
 * (Sotetseg's chamber, 584), 5th (Xarpus' chamber plane 1, 567, the nylocas bites Verzik at
 * seq 9140/9141, sounds 537/538) and the final Verzik memory 27348-27453 (Verzik's chamber, 702;
 * the explosion at seq 8118, sound 1647, the Nylocas Queen and her brood, then the mind threshold
 * at 3295,5914,1 with the Stranger, 147). Every memory fades out with script 948 to alpha 200, in
 * to alpha 170 of colour 5570560 over 50 cycles, and hands the side tabs, minimap and
 * cutscene_status back on the way out (QuestScenes' `cutscene` controls do that).
 */
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");

const FADE_OUT_ALPHA = 200;
const FADE_IN_ALPHA = 170;
const FADE_COLOUR = 5570560; // 0x550000, script 948's captured colour
const RETURN_MUSIC = 556; // Welcome to the Theatre, back at Ver Sinhaza

const INSTANT_MOVE = { rate: 2, rate2: 0 };
const INSTANT_LOOK = { rate: 1, rate2: 0 };

/** A memory: chunk is the south-west chunk of its room; actors are [part, id, tile, faced tile]. */
const MEMORIES = {
  // 101 ticks 23872-23933: the Maiden of Sugadinti's chamber. Ranis walks west to Verzik (n-kMd9).
  first: {
    start: "KzuUxf", end: "evA_XO", name: "first-memory", chunk: [395, 555], z: 0,
    at: [3170, 4447, 0], music: 570, introTicks: 22,
    actors: [
      ["maiden", 11183, [3162, 4444, 0], [3182, 4446]],
      ["ranis", 11177, [3184, 4462, 0], [3183, 4461]],
      ["vyrewatch", 11173, [3192, 4462, 0], [3185, 4462]],
    ],
    locs: [[29733, [3162, 4444, 0], 10, 0]],
    cameras: [
      [2, [3182, 4449, 1200], [3162, 4446, 1100]],
      [13, [3184, 4449, 1290], [3184, 4462, 390]],
    ],
    staging(player, scene, Scenes) {
      // The Vyrewatch walks west to Ranis (23886-23892); Ranis turns to him.
      Scenes.later(player, 14, () => { if (Scenes.get(player) === scene) Scenes.walk(scene.parts.vyrewatch, [3185, 4462, 0]); });
      Scenes.later(player, 21, () => { if (Scenes.get(player) === scene) Scenes.face(scene.parts.ranis, [3185, 4462]); });
    },
    mid: {
      "n-kMd9": (player, scene, resume, Scenes) => {
        if (Scenes.get(player) !== scene) return;
        scene.parts.verzik = Scenes.actor(scene, 11178, [3168, 4462, 0], [3168, 4461]);
        Scenes.camera(player, [3178, 4455, 1290], [3168, 4462, 390], INSTANT_MOVE, INSTANT_LOOK);
        Scenes.walk(scene.parts.ranis, [3169, 4462, 0]);
        Scenes.later(player, 14, () => { if (Scenes.get(player) === scene) Scenes.face(scene.parts.verzik, [3169, 4462]); });
        Scenes.later(player, 15, resume);
        return true;
      },
    },
    // Tied to Ranis' lines as he reaches Verzik (23918-23919 in the capture).
    lineCameras: {
      "I see you've wasted no time in introducing our new guest to the Theatre.": [[3182, 4449, 1200], [3162, 4446, 1100]],
      "I must say, I find the name you've given her to be quite interesting. Not the kind of thing I'd have expected from you.": [[3178, 4455, 1290], [3168, 4462, 390]],
    },
  },
  // 101 ticks 24382-24447: the Pestilent Bloat's chamber, plane 1 then 0. The Bloat lumbers west
  // and north across the room while Ranis and Verzik talk, then is gone as they walk east to the
  // Nylocas Athanatos (tGtV6C).
  second: {
    start: "zChD5v", end: "0vgPPw", name: "second-memory", chunk: [411, 554], z: 0,
    at: [3290, 4438, 0], music: 578, introTicks: 10,
    actors: [
      ["verzik", 11178, [3291, 4434, 0], [3291, 4435]],
      ["ranis", 11177, [3289, 4434, 0], [3289, 4435]],
      ["bloat", 11184, [3295, 4440, 0], [3294, 4440]],
      ["athanatos", 11188, [3303, 4433, 0], [3302, 4433]],
    ],
    locs: [
      [32953, [3297, 4440, 1], 10, 2],
      [29733, [3295, 4445, 0], 10, 0],
      [42516, [3304, 4446, 0], 10, 1], [42516, [3304, 4447, 0], 10, 1],
      [42516, [3304, 4448, 0], 10, 1], [42516, [3304, 4449, 0], 10, 1],
    ],
    cameras: [
      [1, [3290, 4457, 1010], [3290, 4432, 10]],
      [1, [3290, 4449, 1010], [3290, 4432, 10], INSTANT_MOVE, INSTANT_LOOK],
    ],
    staging(player, scene, Scenes) {
      Scenes.walk(scene.parts.bloat, [3288, 4451, 0]);
      Scenes.walk(scene.parts.bloat, [3299, 4451, 0]);
    },
    lineCameras: {
      "Bloat? Not the most elaborate of names, is it?": [[3290, 4449, 1420], [3290, 4432, 620], INSTANT_MOVE, INSTANT_LOOK],
    },
    mid: {
      "tGtV6C": (player, scene, resume, Scenes) => {
        if (scene.parts.bloat) Scenes.removeActor(scene, scene.parts.bloat);
        Scenes.camera(player, [3290, 4443, 1420], [3303, 4432, 620], { rate: 3, rate2: 0 }, INSTANT_LOOK);
        Scenes.walk(scene.parts.verzik, [3300, 4435, 0]);
        Scenes.walk(scene.parts.ranis, [3300, 4433, 0]);
        Scenes.later(player, 9, resume);
        return true;
      },
    },
  },
  // 101 third memory: the nylocas (Vasilias) chamber. The Vasilias rises at seq 9030 a few ticks in.
  third: {
    start: "dJ7vMP", end: "Jb3C2v", name: "third-memory", chunk: [411, 530], z: 0,
    at: [3296, 4246, 0], music: 580, introTicks: 9,
    actors: [
      ["verzik", 11178, [3295, 4253, 0], [3295, 4252]],
      ["ranis", 11177, [3296, 4253, 0], [3296, 4252]],
    ],
    locs: [
      [29733, [3290, 4240, 0], 10, 1], [42516, [3295, 4255, 0], 10, 0],
      [29733, [3301, 4240, 0], 10, 1], [42516, [3296, 4255, 0], 10, 0],
    ],
    cameras: [[1, [3283, 4248, 740], [3298, 4248, 440]]],
    staging(player, scene, Scenes, api) {
      Scenes.later(player, 6, () => {
        if (Scenes.get(player) !== scene) return;
        scene.parts.vasilias = Scenes.actor(scene, 11185, [3294, 4247, 0], [3294, 4248]);
        scene.parts.vasilias?.performAnimation?.(new api.core.Animation(9030));
        Scenes.camera(player, [3283, 4248, 740], [3298, 4252, 440], INSTANT_LOOK, INSTANT_LOOK);
      });
    },
  },
  // 101 ticks 24776-24847: Sotetseg's chamber.
  fourth: {
    start: "dBA6Mc", end: "MyJYx0", name: "fourth-memory", chunk: [408, 540], z: 0,
    at: [3273, 4326, 0], music: 584, introTicks: 10,
    actors: [
      ["verzik", 11178, [3268, 4322, 0], [3269, 4323]],
      ["ranis", 11177, [3268, 4324, 0], [3269, 4323]],
      ["sotetseg", 11186, [3279, 4325, 0], [3278, 4324]],
    ],
    locs: [],
    cameras: [
      [1, [3276, 4318, 610], [3282, 4329, 430]],
      [4, [3276, 4318, 1110], [3266, 4324, 510], INSTANT_MOVE, INSTANT_MOVE],
    ],
  },
  // 101 fifth memory: Xarpus' chamber, plane 1. Verzik and Ranis walk west to the young Queen
  // Nylocas; it bites her (SkKk8M: seq 9140, sound 537; dies at seq 9141, sound 538).
  fifth: {
    start: "40Q3eB", end: "BZhXee", name: "fifth-memory", chunk: [395, 547], z: 1,
    at: [3170, 4384, 1], music: 567, introTicks: 8,
    actors: [
      ["nylocas", 11182, [3164, 4382, 1], [3164, 4383]],
      ["xarpus", 11187, [3168, 4389, 1], [3168, 4388]],
      ["verzik", 11178, [3169, 4386, 1], [3169, 4385]],
      ["ranis", 11177, [3171, 4386, 1], [3171, 4385]],
    ],
    locs: [
      [42516, [3169, 4379, 1], 10, 2], [42516, [3170, 4379, 1], 10, 2], [42516, [3171, 4379, 1], 10, 2],
      [42516, [3169, 4395, 1], 10, 0], [42516, [3170, 4395, 1], 10, 0], [42516, [3171, 4395, 1], 10, 0],
      [29733, [3171, 4397, 1], 10, 0], [42515, [3169, 4400, 1], 10, 0],
    ],
    cameras: [
      [1, [3170, 4385, 780], [3170, 4396, 560]],
      [1, [3170, 4377, 780], [3170, 4396, 560], INSTANT_MOVE, INSTANT_MOVE],
    ],
    // Between Verzik's "come take a look" line and Ranis' reply, both walk west to the nylocas.
    lineCameras: {
      "Anyway, I have something you simply have to see. Come take a look.": [[3176, 4381, 700], [3164, 4383, 100]],
    },
    lineWalks: {
      "Anyway, I have something you simply have to see. Come take a look.": (scene, Scenes) => {
        Scenes.walk(scene.parts.verzik, [3164, 4384, 1]);
        Scenes.walk(scene.parts.ranis, [3166, 4384, 1]);
      },
    },
    mid: {
      "SkKk8M": (player, scene, resume, Scenes, api) => {
        const nylocas = scene.parts.nylocas;
        if (!nylocas) return;
        Scenes.walk(nylocas, [3164, 4383, 1]);
        Scenes.later(player, 1, () => {
          if (Scenes.get(player) !== scene) return;
          nylocas.performAnimation?.(new api.core.Animation(9140));
          player.getPacketSender().sendSound?.(537, 1, 0);
        });
        Scenes.later(player, 3, () => {
          if (Scenes.get(player) !== scene) return;
          nylocas.performAnimation?.(new api.core.Animation(9141));
          player.getPacketSender().sendSound?.(538, 1, 0);
        });
        Scenes.later(player, 5, () => { if (Scenes.get(player) === scene) Scenes.removeActor(scene, nylocas); });
      },
    },
  },
  // 101 ticks 27348-27453: Verzik's chamber as the bite takes hold. Vulcan Orvoros walks up to her,
  // leaves (TqOx8f), and she explodes (48AQhe) into the Nylocas Queen and her brood.
  final: {
    start: "8pCP_J", end: "lkh_C-", name: "final-memory", chunk: [395, 538], z: 0,
    at: [3168, 4321, 0], music: 702, introTicks: 8,
    actors: [
      ["verzik", 11179, [3167, 4317, 0], [3167, 4316]],
      ["vulcan", 11180, [3168, 4309, 0], [3168, 4310]],
    ],
    locs: [
      [32556, [3161, 4306, 0], 10, 0], [32556, [3161, 4312, 0], 10, 0], [32556, [3161, 4318, 0], 10, 0],
      [32556, [3173, 4306, 0], 10, 0], [32556, [3173, 4312, 0], 10, 0], [32556, [3173, 4318, 0], 10, 0],
    ],
    cameras: [[1, [3168, 4304, 870], [3168, 4318, 470]]],
    staging(player, scene, Scenes) {
      Scenes.later(player, 6, () => { if (Scenes.get(player) === scene) Scenes.walk(scene.parts.vulcan, [3168, 4314, 0]); });
    },
    endSounds: [[3932, 0], [4006, 10], [4006, 20], [3932, 30], [3932, 40], [889, 50]],
    endMusic: 147,
    mid: {
      "TqOx8f": (player, scene, resume, Scenes) => {
        Scenes.camera(player, [3176, 4310, 500], [3164, 4310, 140]);
        Scenes.walk(scene.parts.vulcan, [3168, 4310, 0]);
        Scenes.later(player, 5, resume);
        return true;
      },
      "48AQhe": (player, scene, resume, Scenes, api) => {
        Scenes.camera(player, [3168, 4304, 950], [3168, 4318, 550]);
        const verzik = scene.parts.verzik;
        Scenes.later(player, 2, () => {
          if (Scenes.get(player) !== scene) return;
          verzik?.performAnimation?.(new api.core.Animation(8118));
          Scenes.fade(player, true, 15, 0, 11141120);
          player.getPacketSender().sendSound?.(1647, 1, 0);
        });
        Scenes.later(player, 3, () => {
          if (Scenes.get(player) !== scene) return;
          if (verzik) Scenes.removeActor(scene, verzik);
          scene.parts.queen = Scenes.actor(scene, 11181, [3165, 4315, 0], [3165, 4314]);
        });
        Scenes.later(player, 8, () => {
          if (Scenes.get(player) !== scene) return;
          for (const [id, x, y] of FINAL_BROOD) Scenes.actor(scene, id, [x, y, 0], [x, y - 1]);
          Scenes.camera(player, [3168, 4296, 840], [3168, 4318, 440]);
          Scenes.camera(player, [3168, 4304, 840], [3168, 4318, 440], INSTANT_MOVE, INSTANT_LOOK);
          Scenes.fade(player, false, 50, FADE_IN_ALPHA, FADE_COLOUR);
        });
        Scenes.later(player, 11, resume);
        return true;
      },
    },
  },
  // 101 ticks 27451-27453: the mind threshold, where the Stranger contacts her master. One actor,
  // plane 1; it ends at dUYNsb as the quest completes and the player returns to Ver Sinhaza.
  threshold: {
    start: "NfbuHA", end: "dUYNsb", name: "mind-threshold", chunk: [411, 738], z: 1,
    at: [3295, 5914, 1], music: 147, introTicks: 5,
    actors: [["stranger", 10877, [3295, 5918, 1], [3295, 5917]]],
    locs: [],
    cameras: [[1, [3286, 5916, 560], [3304, 5916, 260]]],
  },
};

/** The Queen's brood as they appear around her (101 tick 27398): [id, x, y]. */
const FINAL_BROOD = [
  [11190, 3159, 4321], [11189, 3164, 4316], [11189, 3160, 4318], [11190, 3162, 4317],
  [11191, 3164, 4319], [11189, 3165, 4322], [11191, 3162, 4322], [11190, 3172, 4315],
  [11191, 3173, 4317], [11189, 3172, 4320], [11190, 3173, 4322], [11191, 3177, 4319],
  [11189, 3176, 4321],
];

const BY_START = new Map(Object.values(MEMORIES).map((memory) => [memory.start, memory]));
const BY_END = new Map(Object.values(MEMORIES).map((memory) => [memory.end, memory]));
const BY_MID = new Map();
for (const memory of Object.values(MEMORIES)) for (const [stepId, fn] of Object.entries(memory.mid ?? {})) BY_MID.set(stepId, { memory, fn });

module.exports = function createTheatreMemories(api) {
  /** player -> its memory's config and return tile, while the scene plays. */
  const playing = new Map();

  function music(player, track) {
    try {
      api.emitCustomEvent?.("music:unlock-track", { player, trackId: track });
      player.getPacketSender().sendSong?.(track);
    } catch { /* a stand-in sender without songs: the scene still plays */ }
  }

  function onEnd(player, scene, logout) {
    playing.delete(player);
    // A deliberate closing step sets scene.finished first. Anything else (death, a walk out, a
    // chat closed under the scene) must not leave the player held in the dark in a gone copy:
    // back beside the Stranger (a logout is saved at the exit instead), chat closed, stage untouched.
    if (scene?.finished) return;
    // Nothing booked for this scene may run again: Scenes.later tasks are keyed by the player, not
    // the scene, so end() alone leaves them live to spawn or move actors after the scene is gone.
    // The parts sweep catches any cast member end()'s actors list no longer holds.
    Scenes.cancel(player);
    for (const npc of Object.values(scene?.parts ?? {})) Scenes.removeActor(scene, npc);
    if (logout) return;
    try { player.getDialogueManager?.()?.reset?.(); } catch { /* already gone */ }
    if ((player.getHitpoints?.() ?? 1) > 0) {
      const back = scene?.backTile ?? playing.get(player)?.backTile;
      if (back) player.moveTo?.(new api.core.Location(back[0], back[1], back[2]));
      music(player, RETURN_MUSIC);
    }
    try { Scenes.closeFade(player); } catch { /* a stand-in sender */ }
  }

  const Scenes = createQuestScenes(api, { onEnd, recoveryAttribute: "night-at-the-theatre:memory-exit" });
  holdSceneClicks(api, (player) => playing.has(player));

  /** Puts the player back where they stood talking to the Stranger and gives the room back. */
  function leave(player, scene) {
    const back = scene.backTile;
    // Controls stay on until next tick's tasks have run: the zone hooks for the move back
    // run after this tick's tasks, and the Ver Sinhaza lobby must still see a scene player
    // then, or it mounts its party panel (slot 161:1, the fade's own slot) over the
    // fade-in booked for this same tick.
    Scenes.end(player, false, { release: false });
    // Any cast member end()'s actors list no longer holds still goes with the room.
    for (const npc of Object.values(scene.parts ?? {})) Scenes.removeActor(scene, npc);
    if (back && (player.getHitpoints?.() ?? 1) > 0) player.moveTo?.(new api.core.Location(back[0], back[1], back[2]));
    music(player, RETURN_MUSIC);
    Scenes.later(player, 1, () => {
      if (Scenes.get(player)) return;
      Scenes.controls(player, false);
      player.getPacketSender().sendCameraReset();
    });
  }

  function cameraAt(player, scene, [move, look, moveRates, lookRates], delay) {
    Scenes.later(player, delay, () => {
      if (Scenes.get(player) === scene) Scenes.camera(player, move, look, moveRates, lookRates);
    });
  }

  function start(event) {
    const memory = BY_START.get(event.stepId);
    if (!memory) return false;
    const { player } = event;
    const back = player.getLocation?.();
    const backTile = back ? [back.getX(), back.getY(), back.getZ()] : null;
    let scene = null;
    // Book the resume from inside the wait callback, where the dispatcher registers its
    // wrapper: a task booked during the emit is stranded when the idle entry takes over.
    // The guard keeps an interrupted memory (scene already ended) from restarting the talk.
    event.wait = (resume) => {
      Scenes.later(player, memory.introTicks, () => { if (Scenes.get(player) === scene) resume(); });
    };
    try {
      Scenes.fade(player, true, 50, FADE_OUT_ALPHA);
      const [chunkX, chunkY] = memory.chunk;
      const bounds = [[chunkX * 8, chunkX * 8 + 103, chunkY * 8, chunkY * 8 + 103, memory.z]];
      scene = Scenes.open(player, memory.name, bounds, {
        // The chat going away under a playing memory (never the player's own clicks, which
        // holdSceneClicks holds) ends it back at the Stranger, stage where it was.
        process(mobile) {
          if (mobile !== player || scene.finished) return;
          if (Scenes.chatOpen(player)) { scene.chatGone = 0; return; }
          if (++scene.chatGone < 2) return;
          scene.finished = true;
          Scenes.cancel(player);
          api.core.TaskManager.submit(new api.core.CountdownTask(scene, 1, () => {
            if (Scenes.get(player) === scene) leave(player, scene);
          }));
        },
      }, { instance: { sourceChunk: memory.chunk }, at: memory.at, exit: backTile ?? memory.at });
      scene.finished = false;
      scene.backTile = backTile;
      scene.memory = memory;
      scene.parts = {};
      for (const [part, id, tile, faceTile] of memory.actors) scene.parts[part] = Scenes.actor(scene, id, tile, faceTile);
      for (const [id, [x, y, z], type, rotation] of memory.locs) Scenes.loc(scene, { id, x, y, z, type, face: rotation });
      playing.set(player, { memory, scene, backTile });
      Scenes.controls(player, true, true);
      music(player, memory.music);
      for (const entry of memory.cameras) cameraAt(player, scene, entry.slice(1), entry[0]);
      memory.staging?.(player, scene, Scenes, api);
      Scenes.later(player, 2, () => { if (Scenes.get(player) === scene) Scenes.fade(player, false, 50, FADE_IN_ALPHA, FADE_COLOUR); });
    } catch {
      // A stand-in harness without a scene world: play the conversation straight through, as
      // before. Clearing the wait lets the dispatcher carry on; marking the scene finished
      // keeps its end from resetting the chat it is about to continue.
      event.wait = undefined;
      if (scene) scene.finished = true;
      playing.delete(player);
      try { Scenes.end(player, false); } catch { /* nothing opened */ }
      try { Scenes.closeFade(player); } catch { /* nothing faded */ }
    }
    return true;
  }

  function mid(event) {
    const entry = BY_MID.get(event.stepId);
    if (!entry) return false;
    const { player } = event;
    const scene = Scenes.get(player);
    if (!scene || scene.memory !== entry.memory) return false;
    let resumed = false;
    const resume = () => {
      if (resumed) return;
      resumed = true;
      if (Scenes.get(player) !== scene) return;
      event._resume?.();
    };
    // Staging runs from inside the wait callback, as in start: a mid step that holds the
    // conversation (a walk, the explosion) returns true and resumes itself from there; one
    // that does not (the bite) must not stall it, so resume next tick.
    event.wait = (cb) => {
      event._resume = cb;
      try {
        if (entry.fn(player, scene, resume, Scenes, api) !== true) Scenes.later(player, 1, resume);
      } catch { Scenes.later(player, 1, resume); }
    };
    return true;
  }

  function end(event) {
    const memory = BY_END.get(event.stepId);
    if (!memory) return false;
    const { player } = event;
    const scene = Scenes.get(player);
    if (!scene || scene.memory !== memory) return false;
    scene.finished = true;
    for (const [id, delay] of memory.endSounds ?? []) player.getPacketSender().sendSound?.(id, 1, delay);
    if (memory.endMusic) music(player, memory.endMusic);
    Scenes.fade(player, true, 50, memory === MEMORIES.final ? FADE_IN_ALPHA : FADE_OUT_ALPHA, memory === MEMORIES.final ? FADE_COLOUR : 0);
    event.wait = (resume) => {
      Scenes.later(player, 2, () => { if (Scenes.get(player) === scene) leave(player, scene); });
      Scenes.later(player, 2, () => Scenes.fade(player, false, 50, FADE_OUT_ALPHA));
      Scenes.later(player, 3, resume);
    };
    return true;
  }

  /** A memory line's own camera (and, for the fifth, its walk west) as the line is continued past. */
  function onLine(player, text) {
    const current = playing.get(player);
    const scene = Scenes.get(player);
    if (!current || !scene) return;
    const memory = current.memory;
    const camera = memory.lineCameras?.[text];
    if (camera) Scenes.camera(player, camera[0], camera[1], camera[2], camera[3]);
    try { memory.lineWalks?.[text]?.(scene, Scenes); } catch { /* the walk is dressing; the line still plays */ }
  }

  return { start, mid, end, onLine, has: (player) => playing.has(player), scenes: Scenes };
};
