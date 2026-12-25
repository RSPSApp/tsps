/**
 * Getting around the Stronghold:
 * - the Entrance in Barbarian Village drops the player onto floor 1 with a message box;
 * - a ladder (or vine) down shows the "Are you sure you want to climb down?" warning (579,
 *   cws_warning_4, shown by the WarningScreens plugin) - unless the player ticked "Don't ask
 *   me this again" - then the climb animation, and a tick later the next floor;
 * - the portal near each floor's start leads to its treasure room once the floor's reward is
 *   claimed, or (Wiki) from combat level 26, 51 and 76 on floors 1-3;
 * - a floor's ropes and chains (floor 1's spikey chain, floor 2's ropes, floor 3's goo covered vine)
 *   climb back to the start of their own floor (the Stronghold notes: "All ropes and chains will
 *   take you to the start of the level that you are on."), as floor 4's bone chain does, its two spam
 *   lines included (floor 2's rope at 2040,5208: Bandit-HaxUnit's local rsprox recording 1000342,
 *   revision 227, ticks 9879-9883); floor 1's chain and floor 3's vine climbing as the rope does
 *   are ours;
 * - the up-ladders climb as any ladder does, to the start of the floor above; floor 4's bone chain
 *   leads back to the surface (rsprox 1723 ticks 10235-10239: the arrival, a tick later the face,
 *   then the climb animation, the first spam line, and the second with the move, a tick apart).
 *   From beside the chain it starts on the click's tick: the arrive delay only follows a step
 *   (osrs-docs, Delays; rsprox 1044, the Slayer Tower chain).
 * Going down to floor 2 completes the Varrock diary task for it.
 */
const { Animation } = require("../../../src/main/typescript/elvarg/game/model/Animation");
const { Task } = require("../../../src/main/typescript/elvarg/game/task/Task");
const { DialogueChainBuilder } = require("../../../src/main/typescript/elvarg/game/model/dialogues/builders/DialogueChainBuilder");
const { StatementDialogue } = require("../../../src/main/typescript/elvarg/game/model/dialogues/entries/impl/StatementDialogue");
const { EndDialogue } = require("../../../src/main/typescript/elvarg/game/model/dialogues/entries/impl/EndDialogue");
const CountCheck = require("./CountCheck.StrongholdOfSecurity");
const Data = require("./Data.StrongholdOfSecurity");
const { died } = require("../../world/Landing");

/** cws_warning_4: "Are you sure you want to climb down?" (579). */
const LADDER_WARNING = 4;
const CLIMB = new Animation(828);
const BONE_CHAIN = 23732;
const BONE_CHAIN_LINES = [
  "You shin up the rope, squeeze through a passage then climb a ladder.",
  "You climb up the ladder which seems to twist and wind in all directions.",
];
const DIARY_FLOOR_TWO = { diary: "varrock", task: "enter-the-second-level-of-the-stronghold-of-secu" };

let pluginApi;
let TaskManager;

function bind(api) {
  pluginApi = api;
  TaskManager = api.getTaskManager();
}

class LaterTask extends Task {
  constructor(ticks, action) {
    super(ticks);
    this.action = action;
  }

  execute() {
    this.stop();
    this.action();
  }
}

function statement(player, text) {
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text), new EndDialogue(1)));
}

function enter(event) {
  if (event.object?.getId?.() !== Data.DATA.entrance.object) return false;
  event.player.moveTo(Data.toLocation(Data.DATA.entrance.to));
  statement(event.player, Data.DATA.entrance.message);
  CountCheck.entered(event.player);
  return true;
}

function descend(player, floor) {
  player.performAnimation(CLIMB);
  TaskManager.submit(new LaterTask(1, () => {
    if (died(player)) return;
    const index = Data.FLOORS.indexOf(floor);
    player.getPacketSender().sendTypedMessage(pluginApi.core.ChatType.SPAM, "You climb down the ladder to the next level.");
    player.moveTo(Data.toLocation(Data.FLOORS[index + 1].arrival));
    if (index === 0) pluginApi.emitCustomEvent("diary:task", { player, ...DIARY_FLOOR_TWO });
  }));
}

function climbDown(event) {
  const floor = Data.floorByObject("down", event.object?.getId?.());
  if (!floor) return false;
  const { player } = event;
  const warning = { player, warning: LADDER_WARNING, proceed: () => descend(player, floor) };
  pluginApi.emitCustomEvent("warning-screen:show", warning);
  if (!warning.handled) descend(player, floor);
  return true;
}

function climbUp(event) {
  const id = event.object?.getId?.();
  const floor = Data.floorByObject("up", id);
  if (!floor) return false;
  const { player } = event;
  if (id === BONE_CHAIN) {
    climbRopeUp(player, Data.toLocation(Data.DATA.surface));
    return true;
  }
  pluginApi.emitCustomEvent("ladders:climbUp", { player, destination: Data.upDestination(floor) });
  return true;
}

/** A floor's rope or chain up: back to the start of that floor. */
function climbRope(event) {
  const floor = Data.floorByObject("ropeUp", event.object?.getId?.());
  if (!floor) return false;
  climbRopeUp(event.player, Data.toLocation(floor.arrival));
  return true;
}

/**
 * A rope or chain up: after the arrive delay (a tick, when the player stepped last tick), the climb
 * animation, then the bone chain's two spam lines on the two ticks after it, the second with the move
 * to `destination`. The player is held in place throughout, as for any climb (the Ladders
 * plugin's climb).
 */
function climbRopeUp(player, destination) {
  const movement = player.getMovementQueue();
  if (movement.isMovementBlocked()) return;
  movement.setBlockMovement(true).reset();
  const start = player.getLocation().clone();
  let step = 0;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, player, !movement.didMovePreviousCycle()); }
    execute() {
      if (!player.getLocation().equals(start) || player.getHitpoints() <= 0) return void this.stop();
      if (step === 0) player.performAnimation(CLIMB);
      else player.getPacketSender().sendTypedMessage(pluginApi.core.ChatType.SPAM, BONE_CHAIN_LINES[step - 1]);
      if (step === 2) {
        player.moveTo(destination);
        this.stop();
      }
      step++;
    }

    stop() {
      movement.setBlockMovement(false);
      super.stop();
    }
  })());
}

function usePortal(event) {
  const floor = Data.floorByObject("portal", event.object?.getId?.());
  if (!floor) return false;
  const { player } = event;
  // Wiki: floors 1-3 also allow the portal at a high enough combat level before the reward is
  // claimed (26, 51, 76), so the first portal opening "right away" at 26+ is intended.
  const highEnough = floor.portalCombat != null && player.getSkillManager().getCombatLevel() >= floor.portalCombat;
  if (!Data.isClaimed(player, floor) && !highEnough) {
    // Floors 1-3: a player's report on the Wiki (Talk:Portal (Stronghold of Security), revision 14995018).
    player.sendMessage(floor.portalCombat != null
      ? "You are not of sufficient experience to take the shortcut through this level."
      : "You must have completed this level to take this shortcut.");
    return true;
  }
  player.getPacketSender().sendTypedMessage(pluginApi.core.ChatType.SPAM, "You enter the portal to be whisked through to the treasure room.");
  player.moveTo(Data.toLocation(floor.treasure));
  return true;
}

module.exports = { bind, enter, climbDown, climbUp, climbRope, usePortal, descend };
