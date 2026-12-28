"use strict";

/**
 * The whirlpool in Baxtorian Falls' lake (brut_whirlpool, 5x5 at 2510,3506), Barbarian Training's way into the
 * Ancient Cavern. Words: Wiki "Transcript:Whirlpool (Baxtorian Falls)", all of them also seen live:
 *
 * - Before Otto's pyre-ship lesson (brut_craft_ship 0) the dive sweeps the player down the river to 2531,3446
 *   (leagues-vi rsprox 1149, ticks 9097-9122, lines 139033-139224), and hurts them at the fade in: a hitsplat of 12
 *   (hitpoints to 87) with the hurt sound 519 at tick 9120 (1149, as quoted in the review of #10621). The Wiki
 *   ("Ancient Cavern") says the swept player loses a small amount of hitpoints.
 * - After it, the first dive asks first: the message box, then "Are you really sure you wish to enter?"
 *   (1149 ticks 9607-9721, lines 147556-148235). Yes dives into the Ancient Cavern (1763,5365,1) and sets
 *   brut_tried_pool (3765) on the move's tick; No answers with the Wiki's line. Every later dive goes straight
 *   down (unlabelled rsprox 1056 ticks 172-199, brut_tried_pool already 1).
 *
 * The player dives from 2512,3516 (in both recordings), facing south. From the tick the click is handled: the
 * jump (seq 6723 and an exact move to the pool's middle, 2512,3508, at 15 and 255 cycles) at +3, the fade out at
 * +7, the move with the first line (type 105) at +17, the other two at +18 and +19, the fade in at +22. After the
 * question everything is a tick later, counted from the answer (the jump 4 ticks after it).
 *
 * Ours: the "No" line's chat type (the Wiki gives only its words); the fade overlay closes as QuestScenes closes
 * it, a tick after live's two; Logout is refused during a dive with the server's usual "You can't log out right
 * now." (nothing recorded), and a dropped connection mid-dive lands the player where the dive goes, before the save,
 * so no one is saved standing in the whirlpool. The sweep's hit is the recorded 12 whatever the player's hitpoints
 * (one recording, at 99), and it cannot kill: it leaves at least 1 hitpoint. A connection dropped mid-sweep lands the
 * player downstream without the hit.
 */
const { createQuestScenes } = require("../../quests/QuestScenes");
const { died } = require("../../world/Landing");

/** Cache loc brut_whirlpool. */
const WHIRLPOOL = 25274;
/** brut_tried_pool: 1 once the player has dived into the cavern. */
const TRIED_VARBIT = 3765;
const STAND = [2512, 3516, 0];
const POOL_MIDDLE = [2512, 3508, 0];
const DOWNSTREAM = [2531, 3446, 0];
const CAVERN = [1763, 5365, 1];
/** Direction 2: angle 0, south, as the recordings' exact move. */
const JUMP = { anim: 6723, speed: 15, reverseSpeed: 255, direction: 2 };
/** Ticks from the handled click. */
const AT = { jump: 3, fadeOut: 7, move: 17, fadeIn: 22 };
/** Ticks from the answer to the handled click's place in AT. */
const AFTER_ANSWER = 1;
const SWEPT = [
  "You are swept, out of control, through horrific underwater currents.",
  "You are swirled beneath the water, dashed against sharp rocks.",
  "You find yourself on the banks of the river, far below the lake.",
];
/** The sweep's hit at the fade in (1149 tick 9120). */
const SWEEP_DAMAGE = 12;
const DIVE = [
  "You dive into the swirling maelstrom of the whirlpool.",
  "You are swirled beneath the water, the darkness and pressure are overwhelming.",
  "Mystical forces guide you into a cavern below the whirlpool.",
];
const WARNING = "You realise that you are about to attempt entry an unknown and potentially hideously dangerous place, with no known exits. Doughty barbarian warriors have entered, never to return.";
const QUESTION = "Are you really sure you wish to enter?";
const YES = "Yes, I wish to enter the unknown.";
const NO = "No, I fear the unknown perils.";
const DECLINED = "You decide that discretion is the better part of valour.";

/**
 * @param api the plugin API
 * @param training `{ taught(player), tried(player), setTried(player) }`: whether Otto has given the pyre-ship
 *   lesson, and the saved brut_tried_pool
 */
function createWhirlpool(api, training) {
  const { Location, ForceMovement, ForceMovementTask, TaskManager, Task, ChatType, HitDamage, HitMask,
    DialogueChainBuilder, StatementDialogue, OptionDialogue } = api.core;
  const Scenes = createQuestScenes(api);
  /** Player -> the dive under way: where it goes, what landing does, and whether the player is there yet. */
  const diving = new WeakMap();
  const tile = ([x, y, z]) => new Location(x, y, z);

  /**
   * One dive, `lead` ticks late: the jump, the fade, the move to `to` with `lines`, and the fade in, with a hit of
   * `damage` there if given. Movement is held throughout. It stops short if the player leaves, dies or is moved
   * before the move; a fade it began is undone.
   */
  function dive(player, to, lines, lead = 0, arrived = null, damage = 0) {
    const movement = player.getMovementQueue();
    const start = player.getLocation().clone();
    const middle = tile(POOL_MIDDLE);
    let tick = 0;
    let faded = false;
    const dive = { to: tile(to), arrived, landed: false };
    diving.set(player, dive);
    movement.reset().setBlockMovement(true);
    player.setPositionToFace(new Location(start.getX(), start.getY() - 1, start.getZ()));
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, player, false); }
      execute() {
        tick++;
        const at = tick - lead;
        const before = at <= AT.jump ? start : at <= AT.move ? middle : null;
        if (!player.isRegistered() || died(player) || (before && !player.getLocation().equals(before))) {
          this.stop();
          return;
        }
        if (at === AT.jump) {
          player.moveTo(middle);
          const offset = new Location(middle.getX() - start.getX(), middle.getY() - start.getY(), 0);
          TaskManager.submit(new ForceMovementTask(player, 1,
            new ForceMovement(start.clone(), offset, JUMP.speed, JUMP.reverseSpeed, JUMP.direction, JUMP.anim)));
        } else if (at === AT.fadeOut) {
          Scenes.fade(player, true);
          faded = true;
        } else if (at >= AT.move && at < AT.move + lines.length) {
          if (at === AT.move) {
            player.moveTo(dive.to);
            dive.landed = true;
            arrived?.(player);
          }
          player.getPacketSender().sendTypedMessage(ChatType.SPAM, lines[at - AT.move]);
        } else if (at === AT.fadeIn) {
          Scenes.fade(player, false);
          faded = false;
          const hit = Math.min(damage, player.getHitpointsAfterPendingDamage() - 1);
          if (hit > 0) player.getCombat().getHitQueue().addPendingDamage([new HitDamage(hit, HitMask.RED)]);
          this.stop();
        }
      }
      stop() {
        diving.delete(player);
        movement.setBlockMovement(false);
        if (faded && player.isRegistered()) Scenes.fade(player, false);
        faded = false;
        super.stop();
      }
    })());
  }

  /** Logout waits for a dive to finish, as Inferno's and the Fight Caves' do: the server's usual refusal line. */
  function holdLogout(event) {
    if (diving.has(event.player)) event.allow = false;
  }

  /**
   * A connection dropped mid-dive, before the save: land the player where the dive goes (and tell the training, for a
   * cavern dive), so nobody is saved standing in the whirlpool. The task then stops on its own cancelled tick.
   */
  function finishDiveOnLogout({ player }) {
    const dive = diving.get(player);
    if (!dive || dive.landed) return;
    player.moveTo(dive.to);
    dive.landed = true;
    dive.arrived?.(player);
  }

  /** The first dive's warning and question; Yes dives if the player is still where they asked. */
  function ask(player) {
    const start = player.getLocation().clone();
    const yes = () => {
      player.getPacketSender().sendInterfaceRemoval();
      if (!player.getLocation().equals(start) || diving.has(player)) return;
      dive(player, CAVERN, DIVE, AFTER_ANSWER, training.setTried);
    };
    const no = () => {
      player.getPacketSender().sendInterfaceRemoval();
      player.sendMessage(DECLINED);
    };
    const menu = new OptionDialogue(1, { executeOption: (option) => (Number(option) === 1 ? yes : no)() }, YES, NO);
    menu.setTitle?.(QUESTION);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, WARNING)).add(menu));
  }

  /**
   * Dive in (a before-hook: LocTeleports' generic row for this loc may load first and must not take it): down the
   * river before the pyre-ship lesson, the question the first time after it, else the cavern.
   */
  function diveIn(event) {
    const { player, object } = event;
    if (event.handled || event.clickType !== 1 || object?.getId?.() !== WHIRLPOOL) return;
    event.handled = true;
    if (diving.has(player)) return;
    if (!training.taught(player)) dive(player, DOWNSTREAM, SWEPT, 0, null, SWEEP_DAMAGE);
    else if (!training.tried(player)) ask(player);
    else dive(player, CAVERN, DIVE);
  }

  /** Both recordings dive from the bank north of the pool, not beside it. */
  function routeToWhirlpool(event) {
    if (!event.destination && event.object?.getId?.() === WHIRLPOOL) {
      event.destination = { x: STAND[0], y: STAND[1], z: STAND[2] };
    }
  }

  return { diveIn, routeToWhirlpool, holdLogout, finishDiveOnLogout, TRIED_VARBIT };
}

module.exports = { createWhirlpool, WHIRLPOOL, TRIED_VARBIT, STAND, DOWNSTREAM, CAVERN, SWEPT, DIVE, WARNING, QUESTION, YES, NO, DECLINED };
