/**
 * The room of confusion. Five beasts at a time in new places each round, only the first of them real: the player's hits on the others do
 * nothing (though they still pay experience) and an illusion goes after eight. Each real beast takes the illusions
 * and one of the confusing doors with it; the fifth leaves the last door open. The other doors lead nowhere.
 */
const { HEAD, NPC, ROOM, STAGE, VARBIT } = require("./Common.SoulsBane");

const ROUNDS = 5;
/** How far a beast roams from its place: 1,100 steps of the recordings' beasts, none farther. */
const WANDER = 3;
/** The box they appear in: the outermost places of the recordings' eleven rounds. */
const PLACES = { x: [3049, 3066], y: [5189, 5204] };
/** How often three places are drawn before a recorded round is taken instead (rsprox 00053d5d tick 2054). */
const DRAWS = 50;
const RECORDED_ROUND = [[3055, 5201], [3062, 5203], [3058, 5194]];
const DOUBT_HITS = 3;
const ILLUSION_HITS = 8;
/** base loc -> its place and the open door it shows. */
const DOORS = new Map([
  [13907, { x: 3055, y: 5205, type: 10, face: 1, open: 13914 }],
  [13908, { x: 3061, y: 5204, type: 11, face: 1, open: 13916 }],
  [13909, { x: 3062, y: 5199, type: 10, face: 2, open: 13918 }],
  [13910, { x: 3060, y: 5195, type: 11, face: 2, open: 13920 }],
  [13911, { x: 3054, y: 5195, type: 10, face: 3, open: 13922 }],
  [13912, { x: 3051, y: 5200, type: 10, face: 0, open: 13924 }],
]);
const LAST_DOOR = 13912;
const JINGLE = { INTRO: 181, FLASHBACK: 182 };
const SOUND = { DOOR: 1775, NOWHERE: 2420, VANISH: 380 };
const ANIM = { OPEN: 3071, SCARED: 3837 };
const BACK = [3057, 5199, 0];

function createConfusionRoom(api, ctx) {
  const { Location, Misc, RegionManager } = api.core;
  const { S } = ctx;

  function prepare(run) {
    const { player } = run;
    const done = ctx.stage(player) >= STAGE.CONFUSION_DONE;
    run.beasts = done ? ROUNDS : 0;
    for (let door = 0; door < ROUNDS; door++) S.setVarbit(player, VARBIT.CONFUSION_DOOR + door, done ? 1 : 0);
    S.setVarbit(player, VARBIT.CONFUSION_FINAL_DOOR, done ? 1 : 0);
    if (!done) spawnRound(run);
  }

  const within = ([low, high]) => low + Misc.getRandom(high - low);
  /** Whether a beast, two tiles wide, fits there. */
  const fits = ([x, y]) => [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]].every(([tx, ty]) => !RegionManager.blocked(new Location(tx, ty, 0), null));
  /** No beast stands on another, not even with a corner: none does in the recordings' eleven rounds. */
  const apart = (round) => round.every(([x, y], index) => round.slice(index + 1).every(([ox, oy]) => Math.abs(x - ox) >= 2 || Math.abs(y - oy) >= 2));

  /**
   * The five places of a round, the real beast's first. The real one, the first illusion and the second are drawn at random;
   * the last two take the other corners of the first pair's rectangle, as in all eleven rounds of rsprox 00053d5d and ef167fcf.
   */
  function places() {
    for (let draw = 0; draw <= DRAWS; draw++) {
      const [real, first, second] = draw < DRAWS ? [0, 1, 2].map(() => [within(PLACES.x), within(PLACES.y)]) : RECORDED_ROUND;
      const round = [real, first, second, [real[0], first[1]], [first[0], real[1]]];
      if (draw === DRAWS || (apart(round) && round.every(fits))) return round;
    }
  }

  function spawnRound(run) {
    S.clearMonsters(run);
    places().forEach((tile, index) => {
      if (index > 0) S.setVarbit(run.player, VARBIT.CONFUSION_HITS + index - 1, 0);
      S.monster(run, NPC.CONFUSION[index], tile, { kind: "confusion", illusion: index, hits: 0 }, { wanderRadius: WANDER });
    });
  }

  function resume(player) {
    prepare(S.enter(player, ROOM.confusion));
  }

  const intro = (run) => S.play(run, introScript(run));

  function* introScript(run) {
    const { player } = run;
    yield* S.filmIn(run, ROOM.confusion, { boxed: true });
    prepare(run);
    yield S.REGION_READY;
    S.jingle(run, JINGLE.INTRO);
    S.camera(run, [3043, 5195, 650], [3057, 5199, 500]);
    yield 1;
    S.held(run, "Where am I? How long have I been here? Am I still the person I once was?");
    S.fade(player, false);
    S.camera(run, [3052, 5212, 825], [3057, 5197, 500], S.DRIFT);
    yield 8;
    S.camera(run, [3069, 5204, 825], [3057, 5199, 500], S.DRIFT);
    yield 8;
    S.move(run, [3058, 5185, 625]);
    yield 8;
    yield S.again(run);
    S.held(run, "Oh why am I so CONFUSED?");
    S.camera(run, [3054, 5201, 250], [3054, 5207, 200], S.DRIFT);
    yield 8;
    yield S.again(run);
    yield* S.filmOut(run, ROOM.confusion, {
      boxed: true,
      built: () => {
        ctx.setStage(player, STAGE.CONFUSION);
        prepare(run);
      },
    });
  }

  // ==========================================================================
  // The beasts
  // ==========================================================================

  /** A hit lands on an illusion: nothing comes of it. */
  function hitLands(run, meta, hit) {
    if (!meta.illusion) return;
    for (const splat of hit.getHits()) splat.setDamage(0);
    hit.updateTotalDamage();
    if (meta.gone) return;
    meta.hits = Math.min(ILLUSION_HITS, meta.hits + hit.getHits().length);
    S.setVarbit(run.player, VARBIT.CONFUSION_HITS + meta.illusion - 1, meta.hits);
    if (meta.hits >= DOUBT_HITS && !meta.doubted) {
      meta.doubted = true;
      run.player.sendMessage("Does this creature really exist?");
    }
    if (meta.hits < ILLUSION_HITS) return;
    meta.gone = true;
  }

  /** The eighth hit has landed: the illusion goes. */
  function hitLanded(meta) {
    if (meta.gone && meta.npc.getHitpoints() > 0) meta.npc.setHitpoints(0);
  }

  function killed(run, meta) {
    const { player } = run;
    if (meta.gone) {
      player.sendMessage("That monster wasn't even real!");
      S.sound(player, SOUND.VANISH);
    }
    if (meta.illusion || ctx.stage(player) !== STAGE.CONFUSION) return;
    S.setVarbit(player, VARBIT.CONFUSION_DOOR + run.beasts, 1);
    run.beasts += 1;
    player.sendMessage("Those other monsters were just hallucinations!");
    if (run.beasts < ROUNDS) {
      spawnRound(run);
      return;
    }
    S.clearMonsters(run);
    ctx.setStage(player, STAGE.CONFUSION_DONE);
    ctx.oweCutscene(player, true);
    S.setVarbit(player, VARBIT.CONFUSION_FINAL_DOOR, 1);
    S.play(run, (function* clear() {
      S.hold(run);
      yield 4;
      yield S.me(run, "Aha! The exit is now clear! This Tolna's mind really is a mess.", HEAD.NEUTRAL_LONG);
      yield* flashback(run);
    })());
  }

  // ==========================================================================
  // The doors
  // ==========================================================================

  function showDoor(run, base, open) {
    const { x, y, type, face, open: openId } = DOORS.get(base);
    S.Scenes.loc(run.scene, { id: open ? openId : base, x, y, type, face });
  }

  function enterDoor(player, base) {
    const run = S.runOf(player);
    if (!run || run.room !== ROOM.confusion || S.busy(run) || !DOORS.has(base)) return;
    if (base !== LAST_DOOR || ctx.stage(player) < STAGE.CONFUSION_DONE) S.play(run, nowhere(run, base));
    else if (ctx.owesCutscene(player)) S.play(run, flashback(run));
    else S.play(run, lastDoor(run));
  }

  /** A door that leads straight back into the room. */
  function* nowhere(run, base) {
    const { player } = run;
    S.lock(run, true);
    S.anim(player, ANIM.OPEN);
    showDoor(run, base, true);
    S.sound(player, SOUND.DOOR);
    yield 1;
    S.sound(player, SOUND.NOWHERE);
    S.fade(player, true);
    yield 6;
    S.fade(player, false);
    S.lock(run, false);
    yield 2;
    showDoor(run, base, false);
  }

  function* lastDoor(run) {
    S.anim(run.player, ANIM.OPEN);
    showDoor(run, LAST_DOOR, true);
    S.sound(run.player, SOUND.DOOR);
    yield* ctx.hope.introScript(run);
  }

  // ==========================================================================
  // Tolna's mind
  // ==========================================================================

  function* flashback(run) {
    const { player } = run;
    yield* S.filmIn(run, ROOM.confusion, { at: BACK });
    yield S.REGION_READY;
    const tolna = S.actor(run, NPC.TOLNA_YOUNG, [3064, 5187], { face: [3064, 5197] });
    S.anim(tolna, ANIM.SCARED);
    S.jingle(run, JINGLE.FLASHBACK);
    S.camera(run, [3064, 5199, 350], [3064, 5187, 25], { rate: 232, rate2: 232 }, { rate: 100, rate2: 100 });
    yield 1;
    S.fade(player, false);
    yield 2;
    S.move(run, [3064, 5191, 350], { rate: 5, rate2: 5 });
    yield S.say(run, tolna, "Tolna", "Leave me... But I don't want to... How can you say that...", HEAD.PLEADING);
    yield 5;
    yield S.say(run, tolna, "Tolna", "I've done nothing wrong... Arrrghhh...", HEAD.SHOCKED);
    yield 2;
    yield* S.filmOut(run, ROOM.confusion, { at: BACK, built: () => ctx.oweCutscene(player, false), slow: true });
    prepare(run);
  }

  return { intro, resume, hitLands, hitLanded, killed, enterDoor };
}

module.exports = createConfusionRoom;
module.exports.DOORS = DOORS;
module.exports.LAST_DOOR = LAST_DOOR;
module.exports.PLACES = PLACES;
