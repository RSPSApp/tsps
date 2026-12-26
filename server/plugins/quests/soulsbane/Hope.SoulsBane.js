/**
 * The room of hopelessness. Each of five creatures rises again, smaller, until its third death; food the player
 * eats heals them too. With the fifth gone for good the bridge of hope appears, and past it waits Tolna.
 */
const { HEAD, NPC, ROOM, STAGE, VARBIT } = require("./Common.SoulsBane");

const SPAWNS = [[3077, 5203], [3088, 5201], [3076, 5197], [3085, 5199], [3096, 5199]];
/** How far they roam from their places: the farthest of the recordings. */
const WANDER = 14;
const PHASES = NPC.HOPELESS.length;
/** soulbane_hope_monmes counts the player's hits round and round; every start of a round says so. */
const HITS_PER_MESSAGE = 8;
const FOOD_HEAL = 0.75;
const WHITE = 0xffffff;
/** A second of silence, with which the room's song stops for good as the fight starts (rsprox 00053d5d tick 2722, ef167fcf tick 3557). */
const JINGLE = { INTRO: 183, SILENCE: 266 };
const SOUND = { FLASH: 2425 };
const AFTER_KILL = [
  "Is there any end to killing these monsters?", "This is hard work!", "I've almost killed them all now.", "Maybe if I kill one more?",
];

function createHopeRoom(api, ctx) {
  const { S } = ctx;

  function prepare(run) {
    run.creatures = 0;
    run.hits = 0;
    S.setVarbit(run.player, VARBIT.HOPE_KILLS, 0);
    S.setVarbit(run.player, VARBIT.HOPE_HITS, 0);
    S.setVarbit(run.player, VARBIT.HOPE_BRIDGE, 0);
    for (const tile of SPAWNS) {
      S.monster(run, NPC.HOPELESS[0], tile, { kind: "hopeless", phase: 1 }, { face: [tile[0], tile[1] - 5], wanderRadius: WANDER });
    }
  }

  function resume(player) {
    prepare(S.enter(player, ROOM.hope));
  }

  function resumeBridge(player) {
    S.setVarbit(player, VARBIT.HOPE_BRIDGE, 1);
    S.enter(player, ROOM.bridge);
  }

  function* introScript(run) {
    const { player } = run;
    yield* S.filmIn(run, ROOM.hope, { boxed: true });
    S.setVarbit(player, VARBIT.HOPE_BRIDGE, 0);
    yield S.REGION_READY;
    S.jingle(run, JINGLE.INTRO);
    S.camera(run, [3095, 5194, 275], [3093, 5194, 25]);
    yield 1;
    S.held(run, "What's the point? No-one will ever help me.");
    S.fade(player, false);
    S.move(run, [3095, 5194, 925]);
    yield 4;
    S.look(run, [3083, 5194, 25]);
    yield 3;
    S.move(run, [3072, 5206, 925]);
    yield 8;
    yield S.again(run);
    S.held(run, "I'm not worth anything. Will anyone ever combat my HOPELESSNESS?");
    S.look(run, [3084, 5207, 25]);
    yield 8;
    yield S.again(run);
    yield* S.filmOut(run, ROOM.hope, { boxed: true });
    yield 2;
    ctx.setStage(player, STAGE.HOPELESS);
    prepare(run);
    S.jingle(run, JINGLE.SILENCE);
  }

  /** The player's hit lands on one of them. */
  function hitLanded(run) {
    run.hits = (run.hits + 1) % HITS_PER_MESSAGE;
    S.setVarbit(run.player, VARBIT.HOPE_HITS, run.hits);
    if (run.hits === 1) ctx.spam(run.player, "These monsters seem to draw my very lifeforce away!");
  }

  /**
   * At no hitpoints in its first two forms it comes back as the next, a tick later, poison and all forgotten. The fight is
   * over with it: the player's click is spent, and it walks off until it is hit again (rsprox 00053d5d ticks 2735-2742).
   */
  function dying(run, meta, event) {
    if (meta.phase >= PHASES) return;
    event.preventDeath = true;
    if (meta.changing) return;
    meta.changing = true;
    S.Scenes.later(run.scene, 1, () => {
      const { npc } = meta;
      if (!run.monsters.has(npc)) return;
      const next = NPC.HOPELESS[meta.phase];
      meta.phase += 1;
      meta.changing = false;
      npc.getCombat().getHitQueue().clear();
      npc.getCombat().reset();
      run.player.getCombat().clearAttackerIf(npc);
      if (run.player.getCombat().getTarget() === npc) run.player.getCombat().reset();
      npc.setPoisonDamage?.(0);
      npc.setNpcTransformationId(next);
      npc.setHitpoints(npc.getCurrentDefinition().getHitpoints());
    });
  }

  function killed(run) {
    const { player } = run;
    if (ctx.stage(player) !== STAGE.HOPELESS) return;
    run.creatures += 1;
    S.setVarbit(player, VARBIT.HOPE_KILLS, run.creatures);
    if (run.creatures < SPAWNS.length) {
      player.forceChat(AFTER_KILL[run.creatures - 1]);
      return;
    }
    ctx.setStage(player, STAGE.HOPELESS_DONE);
    S.setVarbit(player, VARBIT.HOPE_BRIDGE, 1);
    S.play(run, bridgeAppears(run));
  }

  function* bridgeAppears(run) {
    run.script.transitioning = true; // the exit is in the next copy
    const { player } = run;
    S.hold(run);
    S.fade(player, true, 50, 255, WHITE);
    S.sound(player, SOUND.FLASH);
    yield 3;
    S.enter(player, ROOM.bridge);
    run.script.transitioning = false;
    yield S.REGION_READY;
    S.fade(player, false, 50, 255, WHITE);
    S.sound(player, SOUND.FLASH);
    S.hold(run, false);
    yield S.me(run, "A bridge of hope! Tolna should feel that help is at hand by now!", HEAD.NEUTRAL_LONG);
  }

  /** "These monsters' health is restored when a player eats": three quarters of what each has left. */
  function ate(player) {
    const run = S.runOf(player);
    if (run?.room !== ROOM.hope) return;
    for (const [npc, meta] of run.monsters) {
      const left = npc.getHitpoints();
      if (meta.kind === "hopeless" && left > 0) npc.setHitpoints(Math.min(npc.getCurrentDefinition().getHitpoints(), left + Math.floor(left * FOOD_HEAL)));
    }
  }

  return { introScript, resume, resumeBridge, hitLanded, dying, killed, ate };
}

module.exports = createHopeRoom;
module.exports.SPAWNS = SPAWNS;
