/**
 * The room of fear. One of six dark holes holds a fear reaper (soulbane_fear_enemydoor); looking into it scares the
 * player and lets it out, and the next one is never in the same hole. The fifth lights the way on (13898) and shows
 * Tolna climbing into the rift.
 */
const { HEAD, NPC, ROOM, STAGE, VARBIT } = require("./Common.SoulsBane");

const REAPERS = 5;
/** 13891-13896, and where each one's reaper lands. */
const HOLES = [[3065, 5243], [3067, 5228], [3063, 5221], [3052, 5221], [3048, 5229], [3048, 5239]];
const FIRST_HOLE = 13891;
const FACES = 168;
const JINGLE = { INTRO: 182, FLASHBACK: 180 };
const SOUND = { SCARE: 2398, FALL: 1777 };
const ANIM = { FALL: 3836, OPENING: 3835 };
const PAN = { rate: 100, rate2: 100 };
/** Where Tolna looks before the ground opens under him, a tick each. */
const LOOKS = [[3300, 3421], [3298, 3422], [3297, 3419]];
const OPENING = { id: 13925, x: 3297, y: 3419, type: 10, face: 0 };
const LOOKING = [
  "Hello?", "What's going on?", "What on Gielinor?", "Ahhhh", "Help me!", "Oh no!", "Who's there?", "Is anybody there?",
  "I can't see!", "Who's that?",
];
const AFTER_KILL = [
  "I don't like looking in these holes but I must!", "I don't feel quite so afraid now.", "These holes aren't that spooky.",
  "This isn't so scary after all!",
];

function createFearRoom(api, ctx) {
  const { Animation, Misc } = api.core;
  const { S } = ctx;

  function prepare(run) {
    const { player } = run;
    const done = ctx.stage(player) >= STAGE.FEAR_DONE;
    run.reapers = done ? REAPERS : 0;
    S.setVarbit(player, VARBIT.FEAR_KILLS, run.reapers);
    S.setVarbit(player, VARBIT.FEAR_REAPER_UP, 0);
    S.setVarbit(player, VARBIT.FEAR_EXIT_LIT, done ? 1 : 0);
    if (!done) hide(run, Misc.getRandom(HOLES.length - 1));
  }

  /** Puts the next reaper in `hole`. */
  function hide(run, hole) {
    run.hole = hole;
    S.setVarbit(run.player, VARBIT.FEAR_HOLE, hole);
  }

  function* wonder(run) {
    yield S.me(run, "Hmmm, no light sources. So why can I still see down here? This can't be just a simple dungeon.", HEAD.NEUTRAL_LONG);
  }

  function resume(player) {
    const run = S.enter(player, ROOM.fear);
    prepare(run);
    if (ctx.stage(player) === STAGE.FEAR) S.play(run, wonder(run));
  }

  const intro = (run) => S.play(run, introScript(run));

  function* introScript(run) {
    const { player } = run;
    yield* S.filmIn(run, ROOM.fear, { boxed: true });
    ctx.rage.returnWeapon(player); // "cannot be taken from the room" (Wiki)
    hide(run, Misc.getRandom(HOLES.length - 1));
    S.setVarbit(player, VARBIT.FEAR_EXIT_LIT, 0);
    yield S.REGION_READY;
    S.jingle(run, JINGLE.INTRO);
    S.camera(run, [3047, 5246, 400], [3053, 5218, 200]);
    yield 1;
    S.held(run, "It's so quiet and dark. I FEAR I may never escape this horrid place.");
    S.fade(player, false);
    S.move(run, [3052, 5226, 375]);
    yield 8;
    S.camera(run, [3067, 5235, 375], [3069, 5216, 150], PAN);
    yield 4;
    yield S.again(run);
    S.held(run, "Mum, Dad, help me!");
    S.camera(run, [3051, 5234, 400], [3045, 5236, 100], PAN);
    yield 4;
    S.camera(run, [3058, 5237, 375], [3062, 5241, 100], PAN);
    yield 5;
    yield S.again(run);
    yield* S.filmOut(run, ROOM.fear, { boxed: true, slow: true });
    ctx.setStage(player, STAGE.FEAR);
    prepare(run);
    if (!S.chatUp(player)) yield* wonder(run);
  }

  // ==========================================================================
  // The dark holes
  // ==========================================================================

  function lookInside(player, objectId) {
    const run = S.runOf(player);
    if (!run || run.room !== ROOM.fear || S.busy(run)) return;
    if (ctx.stage(player) >= STAGE.FEAR_DONE) {
      player.sendMessage("There is nothing in there to be afraid of.");
      return;
    }
    S.play(run, peer(run, objectId - FIRST_HOLE));
  }

  function* peer(run, hole) {
    const { player } = run;
    S.hold(run);
    yield 1;
    S.lock(run, true);
    S.fade(player, true, 0, 0);
    yield 3;
    player.forceChat(LOOKING[Misc.getRandom(LOOKING.length - 1)]);
    if (hole !== run.hole || run.reaper) {
      yield 5;
      S.closeOverlay(player);
      S.lock(run, false);
      run.held = false;
      return;
    }
    yield 3;
    S.setVarbit(player, VARBIT.FEAR_REAPER_UP, 1);
    run.reaper = S.monster(run, NPC.REAPER, HOLES[hole], { kind: "reaper" }, { wanderRadius: 0 });
    const { reaper } = run;
    if (reaper) S.Scenes.later(run.scene, 1, () => reaper.getCombat().attack(player)); // it strikes the next tick, in the dark
    S.overlay(player, FACES);
    S.sound(player, SOUND.SCARE);
    yield 2;
    S.closeOverlay(player);
    S.lock(run, false);
    run.held = false;
  }

  function killed(run) {
    const { player } = run;
    run.reaper = null;
    S.setVarbit(player, VARBIT.FEAR_REAPER_UP, 0);
    if (ctx.stage(player) !== STAGE.FEAR) return;
    run.reapers += 1;
    S.setVarbit(player, VARBIT.FEAR_KILLS, run.reapers);
    S.setVarbit(player, VARBIT.FEAR_LAST_HOLE, run.hole);
    hide(run, (run.hole + 1 + Misc.getRandom(HOLES.length - 2)) % HOLES.length);
    if (run.reapers < REAPERS) {
      player.forceChat(AFTER_KILL[run.reapers - 1]);
      return;
    }
    ctx.setStage(player, STAGE.FEAR_DONE);
    ctx.oweCutscene(player, true);
    S.setVarbit(player, VARBIT.FEAR_EXIT_LIT, 1);
    S.play(run, (function* relief() {
      S.hold(run);
      yield 3;
      yield S.me(run, "Phew, I don't feel so scared now. This feels like the figment of someone's imagination!", HEAD.NEUTRAL_LONG);
      yield* flashback(run);
    })());
  }

  // ==========================================================================
  // Tolna climbs down
  // ==========================================================================

  function* flashback(run) {
    const { player } = run;
    yield* S.filmIn(run, ROOM.surface);
    yield S.REGION_READY;
    const tolna = S.actor(run, NPC.TOLNA_YOUNG, [3304, 3424]);
    const opening = S.Scenes.loc(run.scene, OPENING, 0);
    S.jingle(run, JINGLE.FLASHBACK);
    S.camera(run, [3300, 3428, 950], [3299, 3421, 75]);
    yield 1;
    S.Scenes.walk(tolna, [3298, 3420, 0]);
    yield 2;
    S.fade(player, false);
    yield 6;
    for (const look of LOOKS) {
      if (tolna) S.Scenes.face(tolna, look);
      yield 1;
    }
    yield 2;
    S.anim(tolna, ANIM.FALL);
    player.getPacketSender().sendObjectAnimation(opening, new Animation(ANIM.OPENING));
    S.sound(player, SOUND.FALL);
    yield 1;
    S.Scenes.removeActor(run.scene, tolna);
    yield 5;
    yield* S.filmOut(run, ROOM.fear, { at: [3050, 5221, 0] });
    ctx.oweCutscene(player, false);
    prepare(run);
  }

  /** The lit hole. */
  function takeHole(player) {
    const run = S.runOf(player);
    if (!run || S.busy(run) || ctx.stage(player) < STAGE.FEAR_DONE) return;
    if (ctx.owesCutscene(player)) S.play(run, flashback(run));
    else {
      S.setVarbit(player, VARBIT.FEAR_EXIT_LIT, 0);
      ctx.confusion.intro(run);
    }
  }

  return { intro, resume, lookInside, killed, takeHole };
}

module.exports = createFearRoom;
module.exports.FIRST_HOLE = FIRST_HOLE;
module.exports.HOLES = HOLES;
