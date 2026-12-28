"use strict";

/**
 * Rogue Trader's timed scenes at the blackjack seller's stall (3351,2971): the chat lines come on the server's clock,
 * with no "Click here to continue", and the player stands still until the scene is over. Recording ids are rsprox's;
 * 1003246 is a local revision 243 recording.
 *
 * - The urchin's call (1003246 t1780-1785, 3170 t687, 549 t3577-3582): after "Hmm... I'll have to think of a cunning
 *   plan." the nearest urchin says "Psst... <name> Come here." overhead, the camera looks at the tile they stand on
 *   (height 100, rates 100) and is reset five ticks later (ten in 3170). The chat line stays up until the player does something.
 * - The theft (1003246 t1838-1863, 3170 t726-748, 549 t3611-3636; the same clock in all three): the player steps up to
 *   the seller, says "Hi, I'm back."; +6 "What is it now?", +11 "Yoink!", +16 the seller swings, +17 "Hey come back you
 *   thief!", +22 the varbits and the box. The urchin is put on 3353,2972 at +5.
 * - A blow (3170 t1227-1246, 1003246 t1716-1722): the swing (401 and synth 2508, delay 15); a tick later the stun
 *   graphic, a 0 hit and the player's line; five ticks after that the talk goes on.
 * - A knock-out (1003246 t1730-1734): a tick after the swing 918 = 1 and the player drops (838); three ticks later
 *   918 = 0, 3 damage, and they get up (1332). Nothing is said.
 */

const SWING = 401, SWING_SOUND = 2508;
const STUN_GRAPHIC = 245, STUN_HEIGHT = 124, STUN_SOUND = 2727;
const FALL = 838, GET_UP = 1332, HURT_SOUND = 518;
const OUT_FOR_THE_COUNT = 918;
const KNOCK_OUT_DAMAGE = 3;
const LOOK = { height: 100, rate: 100, rate2: 100 };
const CALL_TICKS = 5;
const URCHIN = 3539;
const URCHIN_SPOT = [3353, 2972, 0];
/** How far the urchin's voice carries, and how far from the stall the scenes still make sense. */
const CALL_RANGE = 15, STALL_RANGE = 6;
/** Ticks between continuing the line before a blow and the swing. */
const WIND_UP = 2;

function attach(api, { lineOf }) {
  const core = () => api.core;
  const playing = new WeakMap();
  /** Actors kept still, by how many players' scenes need them: one scene's end does not free them in another's middle. */
  const keeping = new Map();
  const keepStill = (npc) => {
    keeping.set(npc, (keeping.get(npc) ?? 0) + 1);
    return npc.getMovementQueue().reset().setBlockMovement(true);
  };
  const release = (npc) => {
    const left = keeping.get(npc) - 1;
    if (left > 0) { keeping.set(npc, left); return; }
    keeping.delete(npc);
    npc.getMovementQueue().setBlockMovement(false);
  };
  /** Knock-outs on their way to the player. Never the killing blow (ours): cut as it lands, when other damage has had its turn. */
  const knockOuts = new WeakSet();
  api.onCustomEvent("combat:damage-apply", ({ target, hit }) => {
    if (knockOuts.has(hit)) hit.setDamage(Math.min(hit.getDamage(), Math.max(0, target.getHitpoints() - 1)));
  });

  const isPlaying = (player) => playing.has(player);

  /**
   * Plays `beats` ([tick, action]) with the player held still. Leaving (a logout, a death, a teleport) drops what is
   * left; `done` always runs, last.
   */
  function run(player, npc, beats, done = () => {}) {
    const { Task, TaskManager } = core();
    const last = beats.at(-1)[0];
    let tick = 0;
    const queue = player.getMovementQueue().reset().setBlockMovement(true);
    const hold = queue.getBlockMovementGeneration();
    const here = () => player.isRegistered?.() === true && player.getHitpoints() > 0
      && player.getLocation().isWithinDistance(npc.getLocation(), STALL_RANGE);
    const finish = () => {
      playing.delete(player);
      if (queue.getBlockMovementGeneration() === hold) queue.setBlockMovement(false);
      done();
    };
    const step = () => {
      for (const [at, action] of beats) if (at === tick) action();
    };
    playing.set(player, true);
    step();
    if (tick >= last) return finish();
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, null, false); }
      execute() {
        if (!here()) { this.stop(); return finish(); }
        tick += 1;
        step();
        if (tick >= last) { this.stop(); finish(); }
      }
    })());
  }

  /** A line with no "Click here to continue". */
  function held(player, who, text) {
    const { ActionDialogue, DialogueChainBuilder } = core();
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ActionDialogue(0, { execute: () => lineOf(player, 0, who, text).sendHeld(player) }, true)));
  }

  function nearestUrchin(player) {
    const { World } = core();
    let nearest = null, distance = CALL_RANGE + 1;
    for (const npc of World.getNpcs()) {
      if (npc?.getId?.() !== URCHIN || npc.getLocation().getZ() !== player.getLocation().getZ()) continue;
      const away = npc.getLocation().getDistance(player.getLocation());
      if (away < distance) { nearest = npc; distance = away; }
    }
    return nearest;
  }

  function urchinCalls(player, text) {
    const { Task, TaskManager } = core();
    const urchin = nearestUrchin(player);
    if (urchin) {
      urchin.forceChat(text);
      const at = urchin.getLocation();
      player.getPacketSender().sendCameraLookAt(at.getX(), at.getY(), LOOK.height, { rate: LOOK.rate, rate2: LOOK.rate2 });
      TaskManager.submit(new (class extends Task {
        constructor() { super(CALL_TICKS, null, false); }
        execute() { this.stop(); if (player.isRegistered?.() === true) player.getPacketSender().sendCameraReset(); }
      })());
    }
    held(player, "urchin", text);
  }

  function swing(player, seller, delay) {
    seller.performAnimation(new (core().Animation)(SWING, delay));
    player.getPacketSender().sendSound(SWING_SOUND, 1, delay);
  }

  /** `lines` are "Hi, I'm back.", "What is it now?", "Yoink!" and "Hey come back you thief!"; `stolen` ends it. */
  function theft(player, seller, lines, stolen) {
    const { Location } = core();
    const urchin = nearestUrchin(player);
    const line = (index) => () => held(player, ...lines[index]);
    const spot = new Location(...URCHIN_SPOT);
    let brought = false;
    keepStill(seller);
    run(player, seller, [
      [0, line(0)],
      [5, () => {
        seller.setPositionToFace(player.getLocation());
        if (!urchin) return;
        brought = true;
        keepStill(urchin);
        urchin.moveTo(spot);
        urchin.setPositionToFace(seller.getLocation());
      }],
      [6, line(1)],
      [11, line(2)],
      [16, () => { seller.setPositionToFace(spot); swing(player, seller, 10); }],
      [17, line(3)],
      [22, stolen],
    ], () => {
      release(seller);
      if (brought) release(urchin);
    });
  }

  /** One blow to the head: `holds` decides it, `line` is what the player says to one that holds, `after` follows. */
  function blow(player, seller, { holds, line, after }) {
    const { Animation, Graphic, HitDamage, HitMask } = core();
    const sender = player.getPacketSender();
    const hit = (damage) => {
      const splat = new HitDamage(damage, damage > 0 ? HitMask.RED : HitMask.BLUE);
      if (damage > 0) knockOuts.add(splat);
      player.getCombat().getHitQueue().addPendingDamage([splat]);
    };
    const stunned = () => {
      player.performGraphic(new Graphic(STUN_GRAPHIC, 0, STUN_HEIGHT));
      sender.sendSound(STUN_SOUND, 1, 0);
    };
    const swings = [WIND_UP, () => swing(player, seller, 15)];
    sender.sendInterfaceRemoval();
    if (holds) {
      let stood = false;
      run(player, seller, [
        swings,
        [WIND_UP + 1, () => { stunned(); hit(0); held(player, "player", line); }],
        [WIND_UP + 6, () => { stood = true; }],
      ], () => { if (stood) after(); });
      return;
    }
    run(player, seller, [
      swings,
      [WIND_UP + 1, () => {
        sender.sendVarbit(OUT_FOR_THE_COUNT, 1);
        stunned();
        player.performAnimation(new Animation(FALL, 10));
      }],
      [WIND_UP + 4, () => {
        hit(KNOCK_OUT_DAMAGE);
        player.performAnimation(new Animation(GET_UP));
        sender.sendSound(HURT_SOUND, 1, 20);
      }],
    ], () => sender.sendVarbit(OUT_FOR_THE_COUNT, 0));
  }

  return { isPlaying, urchinCalls, theft, blow };
}

module.exports = { attach };
