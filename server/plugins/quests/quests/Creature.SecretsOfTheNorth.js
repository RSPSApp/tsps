/**
 * The Strange Creature and what follows (capture 1694 ticks 7925-8367): the cutscene as the player
 * comes through the crevice, the fight (the Phantom Muspah's engine, asked for with
 * "phantom-muspah:strange-creature"), Jhallan, the vision of the assassin taking him, the run to
 * Khazard at the barrier, and Hazeel's teleport to East Ardougne.
 */
const { STAGE, DUNGEON, ATTRIBUTE } = require("./Stages.SecretsOfTheNorth");

const LAIR = "sotn-lair";
const VISION = "sotn-vision";
const LAIR_CHUNK = [351, 526];
const VISION_CHUNK = [350, 526];
const LAIR_BOUNDS = [[2816, 2879, 4224, 4287, 0]];
const LAIR_ARRIVAL = [2859, 4259, 0];
const LAIR_START = [2856, 4259, 0];
/** Where the player lands back in the dungeon, by the crevice. */
const CREVICE_SIDE = [2909, 10317, 0];
const BARRIER_FRONT = [2927, 10349, 0];
const ARDOUGNE = [2564, 3284, 0];

const CREATURE_CUTSCENE = 12063;
const CREATURE_TILE = [2845, 4257, 0];
const JHALLAN = 12064;
const JHALLAN_VISION = 12065;
const ASSASSIN_VISION = 12061;
const HAZEEL_CUTSCENE = 12052;
const HAZEEL_TALK = 12051;
const KHAZARD_SWORD = 12058;
const KHAZARD_AFTER = 12056;

const ESCAPE = 46599;
const ESCAPE_AFTER = 46598;
const ESCAPE_TILE = [2860, 4258, 0];
const BARRIER_TILE = [2926, 10353, 0];

const FIGHT_MUSIC = 742; // More Than Meets the Eye
const THEME = 743;
const LEAVE_HOOK = "secrets-of-the-north:leave-creature";
const LEAVE_PROMPT = "Are you sure you want to leave?";

const ANIM = Object.freeze({
  creatureRoar: 9923, creatureFalls: 9939, jhallanRises: 9906,
  assassinCasts: 1979, jhallanHeld: 9890, assassinEscapes: 9854, assassinGone: 9960,
  hazeelAppears: 9871, hazeelCasts: 9869, teleport: 1816,
});
const SPOT = Object.freeze({
  creatureFalls: 2318, jhallanRises: 2317, jhallanHeld: 2387, puff: 86, hazeelAppears: 2385, barrier: 2286,
  teleport: 2285,
});

module.exports = function createCreature(ctx) {
  const { api, scenes } = ctx;
  const { Location, Skill } = ctx.core;
  const stage = ctx.stage;
  const encounters = new WeakMap(); // player -> the fight's stop()

  const inLair = (player) => ctx.sceneName(player) === LAIR;

  function stopFight(player) {
    const stop = encounters.get(player);
    encounters.delete(player);
    stop?.();
  }

  // ------------------------------------------------------------------ in through the crevice

  function openLair(player, at) {
    scenes.open(player, LAIR, LAIR_BOUNDS, { canTeleport: () => null },
      { instance: { sourceChunk: LAIR_CHUNK }, at, exit: ctx.ghorrock.OUTSIDE });
    const scene = scenes.get(player);
    scene.parts = {};
    return scene;
  }

  function enter(player) {
    const at = stage(player);
    if (at >= STAGE.COMPLETE) return;
    if (at >= STAGE.JHALLAN) {
      ctx.play(player, HAZEEL_TALK, "more-mahjarrat-more-problems-entering-the-crevice-after-defeating-the-strange-creature");
      return;
    }
    if (at >= STAGE.CREATURE) {
      scenes.fade(player, true);
      scenes.later(player, 2, () => {
        openLair(player, LAIR_START);
        beginFight(player);
        scenes.fade(player, false);
      });
      return;
    }
    ctx.play(player, CREATURE_CUTSCENE, "more-mahjarrat-more-problems-upon-entering-the-strange-creature-room");
  }

  /** Ticks 7925-7956: the creature, seen from the door, then it turns. */
  function introduce(player) {
    scenes.fade(player, true);
    ctx.hold(player);
    scenes.later(player, 2, () => {
      const scene = openLair(player, LAIR_ARRIVAL);
      scene.parts.creature = scenes.actor(scene, CREATURE_CUTSCENE, CREATURE_TILE, [2869, 4260]);
      ctx.cinematic(player, true);
      scenes.face(player, [2849, 4259]);
      ctx.later(player, 1, () => ctx.camera(player, [2850, 4259, 400], [2860, 4259, 200]));
      ctx.later(player, 2, () => {
        scenes.fade(player, false);
        ctx.cutsceneWalk(player, [2856, 4259, 0]);
      });
      ctx.later(player, 6, () => ctx.playerLine(player, "What on Gielinor...!"));
      ctx.later(player, 11, () => {
        ctx.hold(player);
        ctx.camera(player, [2852, 4261, 400], [2855, 4252, 200], 5, 0);
      });
      ctx.later(player, 12, () => ctx.camera(player, [2858, 4261, 400], [2851, 4254, 200], 5, 0));
      ctx.later(player, 14, () => ctx.camera(player, [2860, 4259, 400], [2850, 4259, 200], 5, 0));
      ctx.later(player, 17, () => ctx.camera(player, [2864, 4259, 800], [2850, 4259, 300], 5, 0));
      ctx.later(player, 25, () => ctx.anim(scene.parts.creature, ANIM.creatureRoar));
      ctx.later(player, 29, () => beginFight(player));
    });
  }

  function beginFight(player) {
    const scene = scenes.get(player);
    if (!scene || scene.name !== LAIR) return;
    player.getPacketSender().sendInterfaceRemoval();
    if (scene.parts.creature) scenes.removeActor(scene, scene.parts.creature);
    scene.parts.creature = null;
    ctx.cinematic(player, false);
    player.getPacketSender().sendCameraReset();
    ctx.advance(player, STAGE.CREATURE);
    ctx.music(player, FIGHT_MUSIC);
    scene.parts.escape = ctx.sceneLoc(scene, ESCAPE, ESCAPE_TILE, 10, 0);
    const request = { player, area: scene.area, handled: false, onDefeated: (npc) => defeated(player, npc) };
    api.emitCustomEvent("phantom-muspah:strange-creature", request);
    if (request.handled) encounters.set(player, request.stop);
  }

  // ------------------------------------------------------------------ leaving

  /** Back to the dungeon by the crevice. */
  function leaveLair(player) {
    stopFight(player);
    if (stage(player) >= STAGE.JHALLAN) {
      ctx.advance(player, STAGE.AFTERMATH);
      ctx.ghorrock.fadeInto(player, BARRIER_FRONT, () => ctx.ghorrock.placeMahjarrat(player));
      return;
    }
    ctx.ghorrock.fadeInto(player, CREVICE_SIDE, () => ctx.ghorrock.placeMahjarrat(player));
  }

  const withLeaveHook = (steps) => steps.map((step) => step.type !== "choice" || step.prompt !== LEAVE_PROMPT ? step : {
    ...step,
    options: step.options.map((option) => option.text === "Yes." ? { ...option, hook: LEAVE_HOOK } : option),
  });

  function object({ player, clickType, definition }, id) {
    if (!inLair(player)) return false;
    if (id === ESCAPE_AFTER) {
      leaveLair(player);
      return true;
    }
    if (id !== ESCAPE) return false;
    const option = String(definition?.getInteractions?.()?.[clickType - 1] ?? "");
    if (option === "Quick-escape" || !encounters.has(player)) leaveLair(player);
    else {
      ctx.play(player, HAZEEL_TALK, "more-mahjarrat-more-problems-leaving-the-strange-creature-room-during-the-fight",
        withLeaveHook);
    }
    return true;
  }

  // ------------------------------------------------------------------ Jhallan

  /** Ticks 8252-8264: the creature falls into Jhallan. */
  function defeated(player, npc) {
    const scene = scenes.get(player);
    if (!scene || scene.name !== LAIR) return;
    // Saved at once: leaving from here on goes to the barrier, and the fight is not had again.
    ctx.advance(player, STAGE.JHALLAN);
    ctx.anim(npc, ANIM.creatureFalls);
    ctx.spot(npc, SPOT.creatureFalls);
    scene.parts.jhallan = scenes.actor(scene, JHALLAN, [2846, 4257, 0], [2827, 4238]);
    ctx.anim(scene.parts.jhallan, ANIM.jhallanRises);
    ctx.spot(scene.parts.jhallan, SPOT.jhallanRises);
    ctx.later(player, 2, () => ctx.music(player, THEME));
    ctx.later(player, 7, () => {
      stopFight(player);
      ctx.removeLoc(scene, scene.parts.escape);
      scene.parts.escape = ctx.sceneLoc(scene, ESCAPE_AFTER, ESCAPE_TILE, 10, 0);
      scenes.controls(player, true, false);
      ctx.cutsceneWalk(player, [2845, 4257, 0]);
    });
    ctx.later(player, 11, () => {
      scenes.face(player, [2848, 4259]);
      scenes.face(scene.parts.jhallan, [2845, 4257]);
      ctx.play(player, JHALLAN, "more-mahjarrat-more-problems-defeating-the-creature");
    });
  }

  /** "The assassin appears.": the vision of Jhallan's prison cell (ticks 8278-8284). */
  function vision(player, resume) {
    scenes.fade(player, true);
    scenes.later(player, 2, () => {
      scenes.open(player, VISION, LAIR_BOUNDS, {},
        { instance: { sourceChunk: VISION_CHUNK }, at: [2853, 4259, 0], exit: ctx.ghorrock.OUTSIDE });
      const scene = scenes.get(player);
      scene.parts = {
        jhallan: scenes.actor(scene, JHALLAN_VISION, [2849, 4258, 0], [2869, 4260]),
        assassin: scenes.actor(scene, ASSASSIN_VISION, [2856, 4259, 0], [2829, 4258]),
      };
      ctx.sceneLoc(scene, ESCAPE_AFTER, ESCAPE_TILE, 10, 0);
      ctx.cinematic(player, true);
      scenes.face(player, [2829, 4259]);
      ctx.music(player, THEME);
      ctx.later(player, 1, () => ctx.camera(player, [2853, 4251, 510], [2849, 4266, 310]));
      ctx.later(player, 2, () => scenes.fade(player, false));
      ctx.later(player, 4, resume);
    });
  }

  /** "The assassin casts a spell and teleports him and Jhallan away." (ticks 8296-8303). */
  function jhallanTaken(player, resume) {
    const scene = scenes.get(player);
    if (!scene || scene.name !== VISION) return resume();
    const { jhallan, assassin } = scene.parts;
    ctx.anim(assassin, ANIM.assassinCasts);
    ctx.later(player, 2, () => {
      ctx.anim(jhallan, ANIM.jhallanHeld);
      ctx.spot(jhallan, SPOT.jhallanHeld);
    });
    ctx.later(player, 3, () => ctx.anim(assassin, ANIM.assassinEscapes));
    ctx.later(player, 4, () => {
      scenes.removeActor(scene, jhallan);
      ctx.mapSpot(player, [2856, 4259, 0], SPOT.puff, 0, 10);
    });
    ctx.later(player, 5, () => ctx.anim(assassin, ANIM.assassinGone));
    ctx.later(player, 6, () => {
      scenes.removeActor(scene, assassin);
      scenes.face(player, [2861, 4259]);
    });
    ctx.later(player, 7, resume);
  }

  /** "The player runs to Khazard back at the strange barrier." (ticks 8305-8314). */
  function runToKhazard(player, resume) {
    ctx.cutsceneWalk(player, [2859, 4259, 0]);
    scenes.later(player, 1, () => scenes.fade(player, true));
    scenes.later(player, 4, () => {
      ctx.ghorrock.openDungeon(player, [2927, 10344, 0]);
      const scene = scenes.get(player);
      scene.parts.khazard = scenes.actor(scene, KHAZARD_SWORD, [2928, 10349, 0], [2928, 10360]);
      ctx.cinematic(player, true);
      ctx.camera(player, [2927, 10341, 494], [2927, 10358, 294]);
      ctx.later(player, 1, () => {
        ctx.camera(player, [2927, 10343, 494], [2927, 10358, 294], 1, 0);
        ctx.cutsceneWalk(player, BARRIER_FRONT);
      });
      ctx.later(player, 2, () => scenes.fade(player, false));
      ctx.later(player, 5, () => {
        scenes.face(player, [2928, 10349]);
        scenes.face(scene.parts.khazard, [2926, 10348]);
        resume();
      });
    });
  }

  function hazeelAppears(player, resume) {
    const scene = scenes.get(player);
    if (!scene?.parts) return resume();
    scene.parts.hazeel = scenes.actor(scene, HAZEEL_CUTSCENE, [2925, 10349, 0], [2935, 10348]);
    ctx.anim(scene.parts.hazeel, ANIM.hazeelAppears);
    ctx.spot(scene.parts.hazeel, SPOT.hazeelAppears);
    ctx.later(player, 1, () => scenes.face(player, [2924, 10349]));
    ctx.later(player, 2, resume);
  }

  /** "The strange barrier disappears.": behind a fade, the assassin is through (ticks 8327-8339). */
  function barrierGone(player, resume) {
    const scene = scenes.get(player);
    if (!scene?.parts) return resume();
    if (scene.parts.khazard) scenes.face(scene.parts.khazard, [2928, 10360]);
    if (scene.parts.hazeel) scenes.face(scene.parts.hazeel, [2925, 10360]);
    scenes.face(player, [2926, 10360]);
    ctx.mapSpot(player, [2927, 10353, 0], SPOT.barrier, 110, 30);
    ctx.later(player, 1, () => scenes.fade(player, true));
    ctx.later(player, 7, () => {
      ctx.advance(player, STAGE.AFTERMATH);
      if (scene.parts.barrier) ctx.removeLoc(scene, scene.parts.barrier);
      for (const actor of [scene.parts.khazard, scene.parts.hazeel]) if (actor) scenes.removeActor(scene, actor);
      ctx.cinematic(player, false);
      player.getPacketSender().sendCameraReset();
      scenes.place(player, BARRIER_FRONT);
      ctx.ghorrock.placeMahjarrat(player);
    });
    ctx.later(player, 8, () => {
      ctx.music(player, THEME);
      scenes.fade(player, false);
    });
    ctx.later(player, 11, resume);
  }

  /** Talking to Hazeel or Khazard after leaving the finale's conversation part way. */
  function aftermath(player) {
    ctx.advance(player, STAGE.AFTERMATH);
    ctx.play(player, HAZEEL_TALK, "more-mahjarrat-more-problems-defeating-the-creature", (steps) => {
      const gone = steps.findIndex((step) => step.id === "BsyVHb");
      return gone < 0 ? steps : steps.slice(gone + 1);
    });
  }

  /** "Hazeel teleports the player." */
  function teleportToArdougne(player) {
    const scene = scenes.get(player);
    const hazeel = scene?.parts?.hazeel;
    if (hazeel) ctx.anim(hazeel, ANIM.hazeelCasts);
    ctx.later(player, 2, () => {
      ctx.spot(player, SPOT.teleport, 92);
      ctx.anim(player, ANIM.teleport);
    });
    ctx.later(player, 5, () => {
      scenes.end(player, false);
      player.moveTo(new Location(...ARDOUGNE));
      ctx.anim(player, 65535);
      ctx.addBits(player, ATTRIBUTE.DUNGEON, DUNGEON.ARDOUGNE_TELEPORT);
    });
  }

  const waitFor = (scene) => (event) => {
    event.wait = (resume) => scene(event.player, resume);
  };

  return {
    enter,
    aftermath,
    leftScene: stopFight,
    object,
    hooks: { [LEAVE_HOOK]: (player) => { if (inLair(player)) leaveLair(player); } },
    actions: {
      HWDQ6d: ({ player }) => introduce(player),
      "-gmPXV": waitFor(vision),
      "1jsvX1": waitFor(jhallanTaken),
      "0QH9r5": waitFor(runToKhazard),
      vvqW3S: waitFor(hazeelAppears),
      BsyVHb: waitFor(barrierGone),
      kQnPVV: ({ player }) => teleportToArdougne(player),
    },
    lines: [
      ["Then let him come!", (player) => {
        if (stage(player) === STAGE.JHALLAN) ctx.setStage(player, STAGE.VISION);
      }],
      ["And who are you?", (player) => {
        if (ctx.sceneName(player) !== VISION) return;
        ctx.camera(player, [2853, 4251, 510], [2853, 4266, 310], 1, 0);
        scenes.face(player, [2869, 4259]);
      }],
      ["We should get to work.", (player) => {
        if (stage(player) === STAGE.AFTERMATH) ctx.setStage(player, STAGE.TELEPORT);
      }],
    ],
  };
};
