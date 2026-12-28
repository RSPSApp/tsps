/**
 * Tolna's chamber: Brana pleads with what his son has become, the player steps in, and the three heads fight where
 * they stand. The last to die leaves Tolna himself on the path. Only ground-floor tiles: see Common's `groundOnly`.
 */
const { gone } = require("../../world/ScopedTalks");
const { wake } = require("./Combat.SoulsBane");
const { HEAD, NPC, ROOM, STAGE, VARBIT } = require("./Common.SoulsBane");
const Talk = require("./Talk.SoulsBane");

const HEAD_TILES = [[2986, 5211], [2983, 5209], [2983, 5213]]; // 1075, 1076, 1077
const BRANA_PLEADING = [2979, 5210];
const BRANA_WATCHING = [2969, 5210];
const HUMAN = [2984, 5211];
/** Where the player comes to stand: before the heads as Brana pleads, and before Tolna himself, who looks there. */
const MEETING = [2979, 5212];
const BEFORE_TOLNA = [2980, 5212];
/** Ticks the walk to the meeting takes, a tile each from the entrance. */
const MEETING_WALK = 8;
/** A second of silence, with which the chamber's song stops as the heads appear (rsprox 00053d5d tick 3161, ef167fcf tick 4015). */
const JINGLE = { INTRO: 184, SILENCE: 266 };
const SOUND = { FADE: 1773 };
const ANIM = { FADE: 3834, WAKE: 3807 };
const FADE_TICKS = 4;
const HUMAN_TALK = "finding-tolna-talking-to-human-tolna";

function createTolnaRoom(api, ctx) {
  const { CombatFactory, World } = api.core;
  const { S } = ctx;

  function prepare(run) {
    const { player } = run;
    const human = ctx.stage(player) >= STAGE.TOLNA_HUMAN;
    HEAD_TILES.forEach((_, index) => S.setVarbit(player, VARBIT.TOLNA_HEAD_DEAD + index, human ? 1 : 0));
    S.actor(run, NPC.BRANA, BRANA_WATCHING, { face: [2981, 5210] });
    if (human) standHuman(run);
    else heads(run).forEach((npc, index) => npc && run.monsters.set(npc, { kind: "tolna", index, run, npc }));
  }

  /** The three heads grow from the rock: they turn and strike, and never move. */
  function heads(run) {
    return HEAD_TILES.map((tile, index) => {
      const npc = S.actor(run, NPC.HEADS[index], tile, { face: [tile[0], tile[1] - 5] });
      npc?.getMovementQueue().setBlockMovement(true);
      return npc;
    });
  }

  function standHuman(run) {
    return S.actor(run, NPC.TOLNA_FREED, HUMAN, { face: BEFORE_TOLNA });
  }

  function resume(player) {
    prepare(S.enter(player, ROOM.tolna, ROOM.tolna.back));
  }

  /** Through the way out past the bridge. */
  function approach(player) {
    const run = S.runOf(player);
    if (!run || S.busy(run) || ctx.stage(player) !== STAGE.HOPELESS_DONE) return;
    S.play(run, confrontation(run));
  }

  function* confrontation(run) {
    const { player } = run;
    yield* S.filmIn(run, ROOM.tolna);
    const [, south, north] = heads(run);
    const brana = S.actor(run, NPC.BRANA, BRANA_PLEADING, { face: [2981, 5210] });
    const pleads = (text, head) => S.say(run, brana, "Brana", text, head);
    yield S.REGION_READY;
    S.jingle(run, JINGLE.INTRO);
    S.camera(run, [2960, 5219, 600], [2982, 5211, 100]);
    yield 1;
    S.fade(player, false);
    yield 1;
    S.move(run, [2977, 5220, 700], { rate: 5, rate2: 5 });
    yield 10;
    yield pleads("Son! Is that you?", HEAD.SHOCKED);
    yield 1;
    yield pleads("Please speak to me! Tolna?", HEAD.SHOCKED);
    yield 1;
    yield S.box(run, "Why should I speak to you? Besides, I'm no longer the boy you once knew.");
    yield 1;
    yield pleads("What do you mean?", HEAD.SHOCKED);
    yield 1;
    yield pleads("You'll always be my son!", HEAD.SHOCKED);
    yield 1;
    yield S.box(run, "No. Something evil in this dungeon has morphed my body and mind.");
    yield 1;
    yield pleads("There must be a way.", HEAD.NEUTRAL);
    yield 1;
    yield pleads("Don't give up so easily!", HEAD.NEUTRAL);
    yield 1;
    yield S.box(run, "Don't give up? You had your chance to help me, 25 years it's taken you!");
    yield 1;
    yield pleads("Sorry but your mother and I...", HEAD.NEUTRAL);
    yield 1;
    yield pleads("...tried so hard to find you!", HEAD.NEUTRAL);
    yield 2;
    const from = World.getProcessCycle();
    S.walkPlayer(run, [...MEETING, 0]);
    yield 1;
    run.script.each = () => {
      for (const head of [south, north]) if (head) S.Scenes.face(head, player.getLocation());
    };
    yield 3;
    yield S.box(run, "Lies!");
    const left = from + MEETING_WALK - 1 - World.getProcessCycle();
    if (left > 0) yield left;
    S.held(run);
    yield 1;
    run.script.each = null;
    S.endWalk(run);
    S.Scenes.face(player, [2981, 5212]);
    yield S.box(run, "Ah, we have a visitor!");
    yield 1;
    yield (resume) => {
      player.forceChat("Your father isn't lying.");
      S.me(run, "Your father isn't lying.", HEAD.NEUTRAL)(resume);
    };
    yield 1;
    yield S.box(run, "Hah! If that's the way you think, then you shall both die!");
    yield* S.filmOut(run, ROOM.tolna, {
      built: () => {
        ctx.setStage(player, STAGE.TOLNA);
        S.setVarbit(player, VARBIT.TOLNA_MET, 1);
      },
      slow: true,
    });
    prepare(run);
    S.jingle(run, JINGLE.SILENCE);
  }

  /**
   * The last head does not drop dead: it fades as the player walks up the path, and Tolna lies where it was
   * (rsprox 00053d5d tick 3265, ef167fcf tick 4121).
   */
  function dying(run, meta, event) {
    if (meta.gone) {
      event.preventDeath = true;
      return;
    }
    const others = [...run.monsters.values()].filter((other) => other !== meta && other.kind === "tolna" && !other.dead);
    if (others.length > 0 || ctx.stage(run.player) !== STAGE.TOLNA) return;
    event.preventDeath = true;
    meta.gone = true;
    const { player } = run;
    meta.npc.setUntargetable(true);
    S.Scenes.later(run.scene, 1, () => {
      S.setVarbit(player, VARBIT.TOLNA_HEAD_DEAD + meta.index, 1);
      ctx.setStage(player, STAGE.TOLNA_HUMAN);
      meta.npc.getCombat().reset();
      S.anim(meta.npc, ANIM.FADE);
      S.sound(player, SOUND.FADE);
      player.getCombat().reset();
      const at = S.Scenes.toSource(player);
      const tiles = Math.max(BEFORE_TOLNA[0] - at.getX(), Math.abs(BEFORE_TOLNA[1] - at.getY()));
      if (!gone(player) && at.getX() < BEFORE_TOLNA[0]) S.stroll(run, BEFORE_TOLNA, tiles); // ours: one beside the heads stays there
      S.Scenes.later(run.scene, FADE_TICKS, () => {
        S.removeMonster(run, meta.npc);
        S.anim(standHuman(run), ANIM.WAKE);
      });
    });
  }

  /** "If a player poisons one head, then all the heads are poisoned" (Wiki); the poison lands just after its hit. */
  function hitLanded(run, meta) {
    wake(meta.npc);
    S.Scenes.later(run.scene, 1, () => {
      if (!meta.npc.isPoisoned()) return;
      for (const [npc, other] of run.monsters) {
        if (other.kind === "tolna" && !other.dead && npc.getHitpoints() > 0 && !npc.isPoisoned()) {
          CombatFactory.poisonEntity(npc, meta.npc.getPoisonDamage(), meta.npc.isVenomed() ? 2 : 1);
        }
      }
    });
  }

  function killed(run, meta) {
    S.setVarbit(run.player, VARBIT.TOLNA_HEAD_DEAD + meta.index, 1);
  }

  /** Tolna himself again; his last line takes the three of them up (the transcript's teleport step). */
  function talkToHuman(player, npc) {
    Talk.play(api, player, npc, NPC.TOLNA_FREED, HUMAN_TALK, { select: (steps) => steps.filter((step) => step.type !== "end") });
  }

  function rescue(player) {
    if (ctx.stage(player) !== STAGE.TOLNA_HUMAN) return;
    ctx.setStage(player, STAGE.RESCUED);
    S.setVarbit(player, VARBIT.TOLNA_SURFACE, 1);
    S.setVarbit(player, VARBIT.LAUNA_GONE, 1);
    S.leave(player);
  }

  return { approach, resume, dying, killed, hitLanded, talkToHuman, rescue };
}

module.exports = createTolnaRoom;
module.exports.HEAD_TILES = HEAD_TILES;
