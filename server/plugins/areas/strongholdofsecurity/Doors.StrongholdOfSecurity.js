/**
 * The Stronghold's doors, as captured. Doors come in pairs with a gap between them. Entering the
 * gap is free. Each click to leave it either asks a security question or, by chance, lets the
 * player through. Leagues and Grid Master never ask, and nothing asks once the whole Stronghold is
 * done (Wiki). Any answer lets the player through: the door gives its response, then opens.
 * Now and then a security tip comes before the question (Wiki, Transcript:Gate of War and the other doors').
 *
 * Passing a door: busy, the drag animation (4282) and sound 2858; a tick later the player is on
 * the other side; a tick after that busy clears and the door's appear animation (4283) plays.
 * After a question this starts on the response's continue. A player who has just walked up is
 * held by the arrive delay first.
 *
 * Some doors are two leaves side by side, and a leaf can be opened from in front of the other one.
 * The player still lands behind the leaf they clicked.
 *
 * The first Gate of War greets everyone who goes in through it, every time, then pulls them through; the first
 * time ever, the player has a line of their own to say about it.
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
/** How often a tip comes before a question. Ours: the Wiki gives no rate, and none of 86 recorded questions had one (95%: under 3.5%). */
const TIP_CHANCE = 0.02;
const ASK = "To pass you must answer me this: ";
/** The player's face for their line behind the first door (chathead sequence 574), as recorded. */
const SHAKEN = 574;
/** Set once a player has had their own line to say behind the first door. */
const GREETED_ATTRIBUTE = "stronghold-of-security:greeted";

let pluginApi;
let TaskManager;

function bind(api) {
  pluginApi = api;
  TaskManager = api.getTaskManager();
  api.persistAttribute(GREETED_ATTRIBUTE, false);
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
    this.moved = false;
  }

  move() {
    // Moved elsewhere meanwhile (a teleport, a respawn): the door does not fetch them back.
    this.moved = !died(this.player) && this.player.getLocation().equals(this.from);
    if (this.moved) this.player.moveTo(this.to);
  }

  finish() {
    this.stop();
    this.player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
    this.player.getMovementQueue().setBlockMovement(false);
  }

  execute() {
    this.step++;
    if (this.step === 1) this.move();
    else {
      this.finish();
      this.player.performAnimation(APPEAR);
    }
  }
}

/** Behind the first door's greeting, the player appears on the tick of the move, not the one after. */
class GreetedPassTask extends PassTask {
  constructor(player, to) {
    super(player, to);
    this.first = !greeted(player);
  }

  execute() {
    this.step++;
    if (this.step === 1) {
      this.move();
      this.player.performAnimation(APPEAR);
      if (!this.first || !this.moved) this.finish();
      return;
    }
    this.finish();
    if (!died(this.player) && this.player.getLocation().equals(this.to)) {
      const { core } = pluginApi;
      this.player.setAttribute(GREETED_ATTRIBUTE, true);
      // A click on the way in doesn't close the line on the tick it opens (rsprox 3275, tick 377).
      ArriveDelay.ignoreInputNow(core, this.player);
      this.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new core.PlayerDialogue(0, Data.DATA.firstDoor.firstTime, SHAKEN)));
    }
  }
}

/** Been in through the first door, and said so, before. A reward claimed before that was recorded tells the same. */
const greeted = (player) => player.getAttribute(GREETED_ATTRIBUTE) === true || Data.claimed(player).size > 0;

/** Opens the door: the captured animations, sound and one-tile move. */
function pass(player, to, PassKind = PassTask) {
  player.getMovementQueue().reset();
  player.getMovementQueue().setBlockMovement(true);
  player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
  player.performAnimation(DRAG);
  Sounds.sendSound(player, DOOR_SOUND);
  TaskManager.submit(new PassKind(player, to));
}

const pick = (list, random) => list[Math.floor(random() * list.length)];

/** The door of floor `name` speaks: each line on as many chatboxes as it fills, then `next` on the last one's continue. */
function speak(player, name, lines, next) {
  const { doorHead, doorSpeaker } = Data.FLOORS.find((entry) => entry.door === name);
  const chain = new DialogueChainBuilder();
  const pages = lines.flatMap((line) => pluginApi.core.ChatTextLayout.pages(line));
  pages.forEach((page, index) => chain.add(new DoorChatDialogue(index, doorHead, doorSpeaker, page)));
  chain.add(new ActionDialogue(pages.length, { execute: next }));
  player.getDialogueManager().startDialogues(chain);
}

/** Sometimes a tip, then a security question; whatever the answer, its response, then through the door. */
function ask(player, name, to, random = Math.random) {
  const tip = random() < TIP_CHANCE ? [pick(Data.DATA.tips, random)] : [];
  const question = pick(Data.DATA.questions, random);
  speak(player, name, [...tip, `${ASK}${question.question}`], () => {
    pluginApi.sendMultiChatboxPrompt(player, "Select an option", ...question.options.flatMap((option) => [option.text, () => {
      speak(player, name, [option.response], () => {
        player.getPacketSender().sendInterfaceRemoval();
        pass(player, to);
      });
    }]));
  });
}

/** The first door's greeting on the way in, then through it. */
function greet(player, name, to) {
  speak(player, name, Data.DATA.firstDoor.greeting, () => {
    player.getPacketSender().sendInterfaceRemoval();
    pass(player, to, GreetedPassTask);
  });
}

function open(event) {
  ArriveDelay.afterArrival(pluginApi.core, event.player, () => openNow(event));
  return true;
}

/** The doors never ask on a Deadman world either (Wiki, Stronghold of Security, Changes, 27 November 2024); Count Check's offer is not theirs. */
const deadmanWorld = () => pluginApi.getPluginConfig("DeadmanMode:enabled", false) === true;

function openNow(event) {
  const { player, object } = event;
  const name = event.definition?.getName?.() ?? ObjectDefinition.forId(object.getId())?.getName?.();
  const from = player.getLocation();
  const to = passage(object, from);
  const out = leavesGap(object, name, from, to);
  if (!out && Data.isFirstDoor(object)) greet(player, name, to);
  else if (out && !Data.isComplete(player) && !Data.inSpecialMode(pluginApi, player) && !deadmanWorld() && Math.random() >= FREE_CHANCE) {
    ask(player, name, to);
  } else {
    pass(player, to);
  }
}

module.exports = { FREE_CHANCE, GREETED_ATTRIBUTE, bind, open, pass, ask, passage, partnerOf, leavesGap, across };
