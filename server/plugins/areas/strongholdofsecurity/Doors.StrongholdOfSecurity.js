/**
 * The Stronghold's doors, as captured. Doors come in pairs with a gap between them. Entering the
 * gap is free. Each click to leave it either asks a security question or, by chance, lets the
 * player through. Leagues and Grid Master never ask, and nothing asks once the whole Stronghold is
 * done (Wiki). Any answer lets the player through: the door gives its response, then opens.
 *
 * Passing a door: busy, the drag animation (4282) and sound 2858; a tick later the player is on
 * the other side; a tick after that busy clears and the door's appear animation (4283) plays.
 * After a question this starts on the response's continue. A player who has just walked up is
 * held by the arrive delay first.
 *
 * Some doors are two leaves side by side, and a leaf can be opened from in front of the other one.
 * The player still lands behind the leaf they clicked.
 */
const { died } = require("../../world/Landing");
const { Location } = require("../../../src/main/typescript/elvarg/game/model/Location");
const { Animation } = require("../../../src/main/typescript/elvarg/game/model/Animation");
const { Task } = require("../../../src/main/typescript/elvarg/game/task/Task");
const { Sound } = require("../../../src/main/typescript/elvarg/game/Sound");
const { Sounds } = require("../../../src/main/typescript/elvarg/game/Sounds");
const { MapObjects } = require("../../../src/main/typescript/elvarg/game/entity/impl/object/MapObjects");
const { ObjectDefinition } = require("../../../src/main/typescript/elvarg/game/definition/ObjectDefinition");
const { DialogueChainBuilder } = require("../../../src/main/typescript/elvarg/game/model/dialogues/builders/DialogueChainBuilder");
const { ActionDialogue } = require("../../../src/main/typescript/elvarg/game/model/dialogues/entries/impl/ActionDialogue");
const { DoorChatDialogue } = require("./Dialogues.StrongholdOfSecurity");
const Data = require("./Data.StrongholdOfSecurity");
const ArriveDelay = require("../../objects/ArriveDelay");

const BUSY_VARBIT = 12393;
const DRAG = new Animation(4282);
const APPEAR = new Animation(4283);
const DOOR_SOUND = new Sound(2858, 1, 0, 0);
/** A wall door's side by its rotation: west, north, east, south. */
const SIDE = [[-1, 0], [0, 1], [1, 0], [0, -1]];
/** How far a door's partner can be. */
const PAIR_RANGE = 4;
/**
 * How often a click on the way out of a gap passes without a question. An estimate: 38 of the 123 such clicks in recordings
 * of ordinary worlds, by players who had not finished the Stronghold (31%, 95% range 23-40%). The chance itself isn't published.
 */
const FREE_CHANCE = 0.3;
const ASK = "To pass you must answer me this: ";

let pluginApi;
let TaskManager;

function bind(api) {
  pluginApi = api;
  TaskManager = api.getTaskManager();
}

const distance = (a, b) => Math.abs(a.getX() - b.getX()) + Math.abs(a.getY() - b.getY());

/** How far `at` is from the door's tile along the passage: above 0 is behind the door's wall. */
function depth(door, at) {
  const doorTile = door.getLocation();
  const [dx, dy] = SIDE[door.getFace() & 3];
  return (at.getX() - doorTile.getX()) * dx + (at.getY() - doorTile.getY()) * dy;
}

/** The tile on the far side of a door's wall. */
function across(door) {
  const at = door.getLocation();
  const [dx, dy] = SIDE[door.getFace() & 3];
  return new Location(at.getX() + dx, at.getY() + dy, at.getZ());
}

/**
 * The other door of the pair: the nearest door of the same name on the same axis along the passage
 * (some doors are double, two leaves side by side - those are not the pair).
 */
function partnerOf(door, name) {
  const at = door.getLocation();
  const [sx, sy] = SIDE[door.getFace() & 3];
  let best = null;
  for (let step = -PAIR_RANGE; step <= PAIR_RANGE; step++) {
    if (step === 0) continue;
    for (const object of MapObjects.mapObjects.get(MapObjects.getHash(at.getX() + sx * step, at.getY() + sy * step, at.getZ())) ?? []) {
      // Same axis: the pair may face the same way or be mirrored (a door and its _mirr).
      if (object.getType() !== 0 || (object.getFace() & 1) !== (door.getFace() & 1)) continue;
      if (ObjectDefinition.forId(object.getId())?.getName?.() !== name) continue;
      if (!best || distance(object.getLocation(), at) < distance(best.getLocation(), at)) best = object;
    }
  }
  return best;
}

/** Where passing `door` takes a player standing at `from`: the other side of its wall, also from in front of the leaf beside it. */
function passage(door, from) {
  return depth(door, from) > 0 ? door.getLocation().clone() : across(door);
}

/** Leaving the gap: the move takes the player away from the door's partner. */
function leavesGap(door, name, from, to) {
  const partner = partnerOf(door, name);
  if (!partner) return false;
  const gap = depth(door, partner.getLocation());
  return Math.abs(depth(door, to) - gap) > Math.abs(depth(door, from) - gap);
}

class PassTask extends Task {
  constructor(player, to) {
    super(1);
    this.player = player;
    this.from = player.getLocation().clone();
    this.to = to;
    this.step = 0;
  }

  execute() {
    this.step++;
    if (this.step === 1) {
      // Moved elsewhere meanwhile (a teleport, a respawn): the door does not fetch them back.
      if (!died(this.player) && this.player.getLocation().equals(this.from)) this.player.moveTo(this.to);
    } else {
      this.stop();
      this.player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
      this.player.performAnimation(APPEAR);
      this.player.getMovementQueue().setBlockMovement(false);
    }
  }
}

/** Opens the door: the captured animations, sound and one-tile move. */
function pass(player, to) {
  player.getMovementQueue().reset();
  player.getMovementQueue().setBlockMovement(true);
  player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
  player.performAnimation(DRAG);
  Sounds.sendSound(player, DOOR_SOUND);
  TaskManager.submit(new PassTask(player, to));
}

function randomQuestion(random = Math.random) {
  const questions = Data.DATA.questions;
  return questions[Math.floor(random() * questions.length)];
}

/** A security question; whatever the answer, its response, then through the door. */
function ask(player, name, to, random = Math.random) {
  const question = randomQuestion(random);
  const floor = Data.FLOORS.find((entry) => entry.door === name);
  const say = (index, text) => new DoorChatDialogue(index, floor.doorHead, floor.doorSpeaker, text);
  const chain = new DialogueChainBuilder();
  chain.add(say(0, `${ASK}${question.question}`));
  chain.add(new ActionDialogue(1, { execute: () => {
    pluginApi.sendMultiChatboxPrompt(player, "Select an option", ...question.options.flatMap((option) => [option.text, () => {
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
        say(0, option.response),
        new ActionDialogue(1, { execute: () => {
          player.getPacketSender().sendInterfaceRemoval();
          pass(player, to);
        } }),
      ));
    }]));
  } }));
  player.getDialogueManager().startDialogues(chain);
}

function open(event) {
  ArriveDelay.afterArrival(pluginApi.core, event.player, () => openNow(event));
  return true;
}

/** The doors never speak on a Deadman world either (Wiki, Stronghold of Security, Changes, 27 November 2024); Count Check's offer is not theirs. */
const deadmanWorld = () => pluginApi.getPluginConfig("DeadmanMode:enabled", false) === true;

function openNow(event) {
  const { player, object } = event;
  const name = event.definition?.getName?.() ?? ObjectDefinition.forId(object.getId())?.getName?.();
  const from = player.getLocation();
  const to = passage(object, from);
  if (leavesGap(object, name, from, to) && !Data.isComplete(player) && !Data.inSpecialMode(pluginApi, player) && !deadmanWorld() && Math.random() >= FREE_CHANCE) {
    ask(player, name, to);
  } else {
    pass(player, to);
  }
}

module.exports = { FREE_CHANCE, bind, open, pass, ask, passage, partnerOf, leavesGap, across };
