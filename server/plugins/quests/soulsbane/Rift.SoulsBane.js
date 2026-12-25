/**
 * The rift's mouth east of Varrock: the rope, the climb down into the room the quest has reached (or, once it is
 * done, the training caves), the ways back up and the warning signs.
 */
const { taken } = require("../../world/Landing");
const { gone } = require("../../world/ScopedTalks");
const { SURFACE, STAGE, VARBIT, roomFor, ROOM } = require("./Common.SoulsBane");
const Talk = require("./Talk.SoulsBane");

const ROPE = 954;
const ROPE_EDGE = 13968; // the edge the rope hangs from
const EDGES = new Set([13967, ROPE_EDGE, 13969, 13970, 13971, 13972, 13973, 13974, 13975, 13976, 13977, 13978, 13979, 13980]);
const ROPE_ATTRIBUTE = "souls-bane:rope-attached";
const CLIMB_ANIM = 3838;
const ROPE_SOUND = 1774;
const TRAINING_CAVE = [3105, 5280, 0];
const CLIMBING_ATTRIBUTE = "souls-bane:climbing";
const DESCENT = { move: [3307, 3444, 450], look: [3310, 3452, 25], rates: { rate: 100, rate2: 100 } };
/** The tick of the climb on which the player is down (rsprox 00053d5d ticks 419-424, ef167fcf ticks 1739-1744). */
const DOWN = 5;
const SIGN = "The sign has some rough text carved into it: 'Here lies the Dungeon<br>of Tolna! Since the rescue of Tolna from this rift, the monsters"
  + "<br>below have improved their combat strengths - so beware! Just because<br>you found the monsters easy to kill last time, doesn't mean they will<br>be easy this time!'";

function createRift(api, ctx) {
  const { Location, StatementDialogue } = api.core;
  const { S } = ctx;

  const hasRope = (player) => Number(player.getAttribute(ROPE_ATTRIBUTE)) === 1;

  function syncRope(player) {
    S.setVarbit(player, VARBIT.RIFT_ROPE, hasRope(player) ? 1 : 0);
  }

  /** A rope on any edge hangs where live hangs it. */
  function attachRope(player) {
    if (ctx.stage(player) < STAGE.STARTED || hasRope(player)) return false;
    player.getInventory().deleteNumber(ROPE, 1);
    player.setAttribute(ROPE_ATTRIBUTE, 1);
    S.sound(player, ROPE_SOUND);
    syncRope(player);
    return true;
  }

  function enter(player, objectId, location) {
    if (ctx.stage(player) < STAGE.STARTED) {
      player.sendMessage("You must be to Launa first."); // sic, as the Wiki quotes it
      return;
    }
    if (!hasRope(player)) {
      player.sendMessage("You can't just jump down there.");
      return;
    }
    if (objectId !== ROPE_EDGE && !atRope(location)) {
      player.sendMessage("You need to climb down at the rope.");
      return;
    }
    if (player.getAttribute(CLIMBING_ATTRIBUTE)) return;
    climbDown(player);
  }

  /** The rope edge's own tile, whichever of its multi-loc forms the click named. */
  const atRope = (location) => location?.getX?.() === 3310 && location.getY() === 3452;

  /** One tick after another, so that a death, a teleport or a move from anywhere, forced ones too, ends the climb on its own tick. */
  function climbDown(player) {
    const stage = ctx.stage(player);
    const first = stage === STAGE.STARTED;
    const edge = player.getLocation().clone();
    player.setAttribute(CLIMBING_ATTRIBUTE, true);
    player.getMovementQueue().reset().setBlockMovement(true);
    S.Scenes.face(player, [3310, 3452]);
    S.Scenes.camera(player, DESCENT.move, DESCENT.look, DESCENT.rates);
    const climb = (tick) => S.Scenes.later(player, 1, () => {
      const left = gone(player) || !player.getLocation().equals(edge);
      if (!left && tick < DOWN) {
        if (tick === 1) S.anim(player, CLIMB_ANIM);
        if (tick === 2 && first) S.fade(player, true);
        climb(tick + 1);
        return;
      }
      player.setAttribute(CLIMBING_ATTRIBUTE, null);
      if (!taken(player)) player.getMovementQueue().setBlockMovement(false); // a death or a teleport frees the player itself
      player.getPacketSender().sendCameraReset();
      if (left) S.closeOverlay(player);
      if (!gone(player)) S.anim(player, -1);
      if (!left) arrive(player, stage, first);
    });
    climb(1);
  }

  function arrive(player, stage, first) {
    if (stage >= STAGE.RESCUED) {
      player.moveTo(new Location(...TRAINING_CAVE));
      // Varrock medium: entering Tolna's rift after A Soul's Bane.
      if (stage >= STAGE.COMPLETE) api.emitCustomEvent("diary:task", { player, diary: "varrock", task: "enter-the-tolna-dungeon-after-completing-a-soul" });
      return;
    }
    if (first) ctx.rage.intro(player);
    else resume(player, roomFor(stage));
  }

  function resume(player, room) {
    switch (room) {
      case ROOM.rage: return ctx.rage.resume(player);
      case ROOM.fear: return ctx.fear.resume(player);
      case ROOM.confusion: return ctx.confusion.resume(player);
      case ROOM.hope: return ctx.hope.resume(player);
      case ROOM.bridge: return ctx.hope.resumeBridge(player);
      default: return ctx.tolna.resume(player);
    }
  }

  /** The way back up: an unfinished room asks first, as it will start again. */
  function askToLeave(player) {
    const run = S.runOf(player);
    if (run && S.busy(run)) return;
    const unfinished = [STAGE.RAGE, STAGE.FEAR, STAGE.CONFUSION, STAGE.HOPELESS, STAGE.TOLNA].includes(ctx.stage(player));
    if (!run || !unfinished) {
      S.leave(player);
      return;
    }
    Talk.ask(api, player, "Do you wish to leave?",
      "Yes, I don't mind starting this room again.", () => S.leave(player),
      "No, I'll finish this room first.", () => {});
  }

  function readSign(player) {
    StatementDialogue.send(player, SIGN);
  }

  return { attachRope, enter, askToLeave, readSign, syncRope };
}

module.exports = createRift;
Object.assign(module.exports, { EDGES, ROPE, ROPE_ATTRIBUTE, SURFACE });
