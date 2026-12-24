/**
 * Death to the Dorgeshuun in the Chasm of Tears: the story of Zanik's mark, her body laid before Juna, the twenty
 * tears (collected in Cave.TearsOfGuthix) and her return, and what she heard at the H.A.M. meeting.
 *
 * Captured: both scenes play in a copy of Juna's ledge and the meeting in a copy of its room; every tile, camera,
 * sound and jingle here is from that run.
 */
const { STAGE, BIT } = require("./Script.DeathToTheDorgeshuun");

const LEDGE = {
  name: "dttd-juna",
  bounds: [[3240, 3263, 9504, 9527, 2]],
  instance: { sourceChunk: [405, 1188], size: 3 },
};
const MEETING_ROOM = {
  name: "dttd-meeting",
  bounds: [[2560, 2583, 5200, 5223, 0]],
  instance: { sourceChunk: [320, 650], size: 3 },
  at: [2572, 5203, 0],
};
const BY_JUNA = [3251, 9516, 2];
const JUNA = { id: 3193, x: 3252, y: 9516, z: 2, type: 10, face: 1 };
/** Her body at Juna's coils, a multiloc that shows from the body being laid there until she is back (varbit 2258). */
const BODY_LOC = { id: 15710, x: 3250, y: 9515, z: 2, type: 10, face: 1 };
const LIGHT_CREATURE_TILES = [[3244, 9515, 2], [3244, 9516, 2], [3245, 9515, 2], [3245, 9516, 2]];
const GOAL = 20;
const COLLECTING_VARBIT = 2272;
const ANIM = {
  JUNA_OPEN: 2055, JUNA_MEDITATE: 2056, JUNA_LISTEN: 2057, LISTEN: 4201, TOAST: 4209, REVIVE: 4219, BLOCK: 6008,
  LAUGH: 5991, DRINK: 5996, IN_PAIN: 4205, PLAYER_LISTEN: 4195,
};
const GFX = { BOWL_MAGIC: 692 };
/** Chathead animations of the story's held lines (chathap1, chatshock1, chatscared1). */
const EXPRESSION = { HAPPY: 567, SHOCKED: 571, SCARED: 596 };
/** Where the young Zanik of the story stands before Juna. */
const STORY_SPOT = [3251, 9516, 2];
const IGNORE_CLIPPING = "movement:ignore-clipping";
const SOUND = { HISS: 1797, DRINK: 1085, BRAND: 1089, MEDITATE: 1091, BODY: 1092, RESURRECTION: 1095, TOAST: 2131 };
const JINGLE = { MARK: 27, RESURRECTION: 202, PLOT: 13 };
const CUT = { rate: 232, rate2: 232 };
const SLOW = { rate: 2, rate2: 2 };
const MARK = "a-tour-of-lumbridge-talking-to-zanik";
const REVIVAL = "the-power-of-the-tears-upon-collecting-twenty-tears";
const GET_OUT = "I want to get out now!";

function createTears(api, ctx) {
  const { Graphic, ItemIdentifiers, NpcIdentifiers: N } = api.core;
  const TearsCave = require("../../minigames/tearsofguthix/Cave.TearsOfGuthix");
  const { script: S, stagehand, follower } = ctx;
  const { Scenes } = stagehand;
  const BODY = ItemIdentifiers.ZANIK;

  const collecting = new WeakSet();

  const juna = (player, animation) => stagehand.locAnim(player, JUNA, animation);
  const hiss = (player) => {
    juna(player, ANIM.JUNA_OPEN);
    stagehand.sound(player, SOUND.HISS);
  };
  const lightCreatures = (state) => LIGHT_CREATURE_TILES.forEach((tile) =>
    stagehand.actor(state, null, N.LIGHT_CREATURE, tile, undefined, { wanderRadius: 3 }));
  const place = (player) => {
    const at = player.getLocation();
    return [at.getX(), at.getY(), at.getZ()];
  };

  function slowCamera(player, [x, y, height], rates) {
    const to = Scenes.tileFor(player, [x, y, 0]);
    player.getPacketSender().sendCameraMoveTo(to.getX(), to.getY(), height, rates);
  }

  // --- The mark

  /**
   * "I'll tell you about this mark": the story, and the tour is over. Asked for once the tour is done, the page's own
   * line ("All right. But I don't really understand it myself.") comes first and its action starts this (captured: the
   * page goes from the question straight to the story).
   */
  function mark(player) {
    if (ctx.stage(player) !== STAGE.TOURING || stagehand.isPlaying(player) || player.getPrivateArea?.()) return;
    const exit = place(player);
    const state = stagehand.begin(player, "mark");
    stagehand.closeChat(player);
    stagehand.jingle(player, JINGLE.MARK);
    stagehand.blackout(player, state, 3, () => story(player, state, exit));
  }

  /**
   * The story, as live tells it (recording 1002637, ticks 1221-1305): the player is Zanik as she was, walks up to Juna,
   * goes past her to the tears and back with the bowl, and drinks; the lines from "I collected the tears" to "What --
   * what's happening?" come on the server's clock, with no continue.
   */
  function story(player, state, exit) {
    stagehand.open(player, state, { ...LEDGE, at: [3243, 9525, 2], exit });
    stagehand.cinematic(player, true);
    const ended = state.onEnd;
    // However the story ends (a logout or death in it), the player is themselves again and walls hold them.
    state.onEnd = (who, logout) => {
      asHerself(player, null);
      player.removeFlag(IGNORE_CLIPPING);
      ended?.(who, logout);
    };
    stagehand.at(player, state, 1, () => {
      lightCreatures(state);
      asHerself(player, N.ZANIK_2);
      stroll(player, [STORY_SPOT]);
      stagehand.at(player, state, 10, () => Scenes.face(player, [JUNA.x, JUNA.y + 1]));
      Scenes.fade(player, false);
      Scenes.camera(player, [3242, 9517, 500], [3248, 9521, 100], CUT);
      stagehand.speak(player, state, N.ZANIK_2, [
        S.pick(MARK, "It was about the same time"),
        S.run(() => {
          stagehand.anim(player, ANIM.LAUGH, 15);
          juna(player, ANIM.JUNA_LISTEN);
          Scenes.camera(player, [3258, 9517, 300], [3246, 9516, 300], CUT);
        }),
        S.pick(MARK, "...And when they opened up"),
        S.pick(MARK, "Your stories have entertained me."),
      ], () => drink(player, state, exit));
    });
  }

  /** The player as Zanik (`id`), or as themselves again (null). */
  function asHerself(player, id) {
    player.setNpcTransformationId(id ?? -1);
  }

  /** Steps to each tile in turn, straight past Juna's coils as she lets them by. */
  function stroll(player, tiles) {
    const movement = player.getMovementQueue();
    movement.setBlockMovement(false);
    movement.reset();
    player.setFlag(IGNORE_CLIPPING);
    for (const tile of tiles) movement.addSteps(Scenes.tileFor(player, tile));
  }

  function drink(player, state, exit) {
    const held = (ticks, npcId, words, expression) => stagehand.at(player, state, ticks, () =>
      stagehand.heldLine(player, npcId, S.pick(MARK, words).text, expression));
    asHerself(player, N.ZANIK_3);
    hiss(player);
    held(0, null, "I collected the tears");
    stagehand.at(player, state, 2, () => stroll(player, [[3253, 9516, 2], [3253, 9517, 2], [3257, 9517, 2]]));
    stagehand.at(player, state, 10, () => {
      stroll(player, [[3253, 9517, 2], [3253, 9516, 2], STORY_SPOT]);
      Scenes.camera(player, [3247, 9512, 350], [3251, 9516, 100], CUT);
    });
    stagehand.at(player, state, 15, () => hiss(player));
    stagehand.at(player, state, 19, () => {
      player.removeFlag(IGNORE_CLIPPING);
      player.getMovementQueue().setBlockMovement(true);
      Scenes.face(player, [JUNA.x, JUNA.y + 1]);
    });
    held(20, N.ZANIK_3, "I hope I get ranging XP!", EXPRESSION.HAPPY);
    stagehand.at(player, state, 24, () => {
      stagehand.anim(player, ANIM.DRINK);
      stagehand.sound(player, SOUND.DRINK);
    });
    stagehand.at(player, state, 26, () => {
      player.performGraphic(new Graphic(GFX.BOWL_MAGIC));
      asHerself(player, N.ZANIK_4);
      stagehand.anim(player, ANIM.IN_PAIN);
      stagehand.sound(player, SOUND.BRAND, 5);
      slowCamera(player, [3248, 9522, 275], SLOW);
    });
    held(26, N.ZANIK_3, "Aaaah!", EXPRESSION.SHOCKED);
    held(31, N.ZANIK_4, "What -- what's happening?", EXPRESSION.SCARED);
    stagehand.at(player, state, 38, () => stagehand.speak(player, state, N.ZANIK_4,
      ["It is not normal", "I know! What happened?", "It is a sign.", "I cannot tell you more now.", "Wow..."].map((line) => S.pick(MARK, line)),
      () => told(player, state, exit)));
  }

  function told(player, state, exit) {
    Scenes.fade(player, true);
    stagehand.at(player, state, 3, () => {
      asHerself(player, null);
      stagehand.leave(player, state, exit);
      stagehand.cinematic(player, false);
      ctx.advance(player, STAGE.TOUR_DONE);
      Scenes.fade(player, false);
      follower.sync(player);
      S.play(player, N.ZANIK_7, [S.pick(MARK, "Ever since then"), S.pick(MARK, "I've seen enough of Lumbridge now.")]);
    });
  }

  // --- Juna

  function talkJuna(event) {
    const { player } = event;
    const stage = ctx.stage(player);
    let name = null;
    if (stage === STAGE.BODY && player.getInventory().getAmount(BODY) > 0) name = "the-power-of-the-tears-talking-to-juna-about-zanik-s-fate";
    else if (stage === STAGE.TEARS) {
      if (TearsCave.isQuestRun(player)) name = "the-power-of-the-tears-trying-to-exit-tears-of-guthix-before-collecting-all-the-tears";
      else if (ctx.hasBit(player, BIT.TEARS_READY)) {
        event.handled = true;
        resurrect(player);
        return true;
      } else name = "the-power-of-the-tears-talking-to-juna-before-collecting-the-tears";
    }
    if (!name) return false;
    event.handled = true;
    if (stage === STAGE.BODY) juna(player, ANIM.JUNA_LISTEN);
    return S.talk(player, N.JUNA, name);
  }

  function collect(player) {
    if (ctx.stage(player) !== STAGE.TEARS || ctx.hasBit(player, BIT.TEARS_READY) || TearsCave.isPlaying(player) || !ctx.handsFree(player)) return;
    TearsCave.enter(player, {
      goal: GOAL,
      onGoal: () => {
        if (ctx.stage(player) !== STAGE.TEARS) return;
        ctx.setBit(player, BIT.TEARS_READY);
        stagehand.Scenes.later(player, 2, () => resurrect(player));
      },
    });
    collecting.add(player);
    player.getPacketSender().sendVarbit(COLLECTING_VARBIT, 1);
  }

  /** However the run ended (twenty tears, Juna asked, a death), the varbit goes with it. */
  function tick(player) {
    if (!collecting.has(player) || TearsCave.isQuestRun(player)) return;
    collecting.delete(player);
    player.getPacketSender().sendVarbit(COLLECTING_VARBIT, 0);
  }

  function chosen({ player, npcId, option }) {
    if (npcId === N.JUNA && option === GET_OUT && ctx.stage(player) === STAGE.TEARS && TearsCave.isQuestRun(player)) TearsCave.finish(player);
  }

  function handleLine(request) {
    const { player, step } = request;
    if (ctx.stage(player) !== STAGE.TEARS || !S.onPage(request) || !String(step?.text ?? "").startsWith("Twenty tears should be sufficient")) return;
    const previous = request.after;
    request.after = () => { previous?.(); collect(player); };
  }

  function handleAction(event) {
    const { player, stepId } = event;
    if (stepId === "wton67") {
      event.handled = true;
      if (ctx.stage(player) !== STAGE.BODY || player.getInventory().getAmount(BODY) < 1) {
        event.end = true;
        return;
      }
      event.handled = false;
      event.box = { items: [BODY] };
      player.getInventory().deleteNumber(BODY, 1);
      stagehand.sound(player, SOUND.BODY);
      ctx.advance(player, STAGE.TEARS);
    } else if (stepId === "HroaTt") {
      event.box = { statement: true };
      juna(player, ANIM.JUNA_MEDITATE);
      stagehand.areaSound(player, SOUND.MEDITATE, [JUNA.x, JUNA.y, JUNA.z]);
      event.after = () => juna(player, ANIM.JUNA_LISTEN);
    } else if (["4x-Og3", "c9JwSt", "t5zOwK"].includes(stepId)) event.box = { statement: true };
  }

  function answer({ player, stepId }) {
    switch (stepId) {
      case "2qbFvH": case "zuY-vV": return !ctx.hasQuest(player, "tears_of_guthix");
      case "_0-r_3": case "RzA7Mr": return ctx.hasQuest(player, "tears_of_guthix");
      case "tHzN8W": return !ctx.handsFree(player);
      case "QpmtZU": return ctx.handsFree(player);
      default: return null;
    }
  }

  // --- Her return

  function resurrect(player) {
    if (ctx.stage(player) !== STAGE.TEARS || !ctx.hasBit(player, BIT.TEARS_READY) || stagehand.isPlaying(player) || player.getPrivateArea?.()) return;
    stagehand.closeChat(player);
    const state = stagehand.begin(player, "resurrection");
    state.heads = { Zanik: N.ZANIK_4 };
    stagehand.open(player, state, { ...LEDGE, at: BY_JUNA, exit: BY_JUNA });
    stagehand.cinematic(player, true);
    Scenes.face(player, [JUNA.x, JUNA.y]);
    stagehand.at(player, state, 1, () => {
      lightCreatures(state);
      juna(player, ANIM.JUNA_LISTEN);
      Scenes.camera(player, [3247, 9512, 350], [3251, 9516, 100], CUT);
      stagehand.speak(player, state, N.ZANIK_7, [
        S.pick(REVIVAL, "You have collected twenty tears."),
        S.run(() => {
          stagehand.jingle(player, JINGLE.RESURRECTION);
          hiss(player);
        }),
        S.pick(REVIVAL, "I have the Tears."),
        S.pick(REVIVAL, "Then I will call upon their power."),
        S.wait((resume) => {
          stagehand.sound(player, SOUND.RESURRECTION);
          slowCamera(player, [3247, 9519, 275], SLOW);
          stagehand.at(player, state, 1, () => stagehand.locAnim(player, BODY_LOC, ANIM.REVIVE));
          stagehand.at(player, state, 2, resume);
        }),
        S.pick(REVIVAL, "Uuuhhh!"),
        S.run(() => {
          ctx.advance(player, STAGE.REVIVED);
          stagehand.actor(state, "zanik", N.ZANIK_4, [3251, 9515, 2], [3251, 9520]);
        }),
        S.pick(REVIVAL, "Get off me, you monsters!"),
        S.run(() => stagehand.anim(state.cast.zanik, ANIM.BLOCK)),
        S.pick(REVIVAL, "What are you doing?"),
        S.run(() => Scenes.walk(state.cast.zanik, [3250, 9515, 2])),
        ...["Oh!", "They killed me, didn't they", "Yes.", "Then what am I doing here?", "Juna brought you back",
          "Listen to me, Zanik.", "But what does that mean?", "Someday you will know.", "The plot!"].map((line) => S.pick(REVIVAL, line)),
      ], () => {
        ctx.advance(player, STAGE.REVIVED);
        stagehand.jingle(player, JINGLE.PLOT);
        Scenes.fade(player, true);
        stagehand.at(player, state, 3, () => {
          stagehand.leave(player, state, BY_JUNA);
          meeting(player, stagehand.begin(player, "meeting"), BY_JUNA);
        });
      });
    });
  }

  // --- The meeting

  /** She tells it again to a player who left before the end. */
  function retell(player) {
    if (ctx.stage(player) !== STAGE.REVIVED || ctx.hasBit(player, BIT.MEETING) || stagehand.isPlaying(player) || player.getPrivateArea?.()) return false;
    const exit = place(player);
    const state = stagehand.begin(player, "meeting");
    stagehand.speak(player, state, N.ZANIK_7, [S.pick(REVIVAL, "The plot!")], () => {
      stagehand.jingle(player, JINGLE.PLOT);
      stagehand.blackout(player, state, 3, () => meeting(player, state, exit));
    });
    return true;
  }

  function meeting(player, state, exit) {
    // Her robed head, and the meeting's own Sigmund (1002637 ticks 2872-2926).
    state.heads = { Zanik: N.ZANIK_8, Sigmund: N.SIGMUND_6 };
    stagehand.open(player, state, { ...MEETING_ROOM, exit });
    stagehand.cinematic(player, true);
    const view = (from, to) => S.run(() => Scenes.camera(player, from, to, CUT));
    const line = (words) => S.pick(REVIVAL, words);
    stagehand.at(player, state, 1, () => {
      stagehand.actor(state, "zanik", N.ZANIK_5, [2571, 5203, 0], [2571, 5210]);
      stagehand.anim(state.cast.zanik, ANIM.LISTEN);
      // Both bent at the doors, as when it happened (1002637 tick 2869).
      stagehand.anim(player, ANIM.PLAYER_LISTEN);
      ctx.infiltration.meeting(state);
      Scenes.fade(player, false);
      Scenes.camera(player, [2571, 5200, 300], [2571, 5217, 100], CUT);
      stagehand.speak(player, state, N.ZANIK_7, [
        line("I can't hear anything."),
        S.run(() => slowCamera(player, [2571, 5213, 300], { rate: 1, rate2: 1 })),
        ...["Shh! I can hear them.", "Good news, brothers!", "Do we have to deal with the dwarves?", "If it wasn't for the King's tolerance",
          "Well said, brother!"].map(line),
        view([2577, 5212, 800], [2571, 5215, 100]), line("I'll need to take some"),
        view([2568, 5214, 500], [2571, 5215, 100]), line("By all means."),
        view([2577, 5215, 800], [2571, 5215, 100]), line("Soon the mighty River Lum"),
        view([2571, 5212, 300], [2571, 5217, 100]), line("Saradomin will surely bless us"),
        S.run(() => toast(player, state)), line("Death to the Dorgeshuun!"),
      ], () => heard(player, state, exit));
    });
  }

  function toast(player, state) {
    ctx.setBit(player, BIT.MEETING);
    for (const key of ["deacon", "member", "sigmund", "johanhus"]) {
      state.cast[key]?.forceChat("Death to the Dorgeshuun!");
      stagehand.anim(state.cast[key], ANIM.TOAST, 5);
    }
    stagehand.sound(player, SOUND.TOAST, 50);
  }

  function heard(player, state, exit) {
    ctx.setBit(player, BIT.MEETING);
    Scenes.fade(player, true);
    stagehand.at(player, state, 3, () => {
      stagehand.leave(player, state, exit);
      stagehand.anim(player, -1); // no longer listening (rsprox.com a3ea7b13567246248821e3962dc67445, tick 1795)
      Scenes.later(player, 3, () => {
        stagehand.cinematic(player, false);
        Scenes.fade(player, false);
      });
    });
  }

  return { mark, talkJuna, resurrect, retell, chosen, handleLine, handleAction, answer, tick };
}

module.exports = { createTears };
