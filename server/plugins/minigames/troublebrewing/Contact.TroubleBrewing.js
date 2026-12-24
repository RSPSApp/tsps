/**
 * Honest Jimmy by NPC Contact (docs/npc-contact.md): when the next game starts and who is waiting for it, from his
 * transcript's "contacting-through-astral-contact". Its conditions and blanks are answered from the waiting rooms: Fancy
 * Dan signs the red team, San Fan the blue one.
 */
const Common = require("./Common.TroubleBrewing");
const Game = require("./Game.TroubleBrewing");
const Lobby = require("./Lobby.TroubleBrewing");
const { CONTACT_SELECTED, CONTACTS, answerContact } = require("../../interface/npccontact/Contacts.NpcContact");

const VARIANT = "contacting-through-astral-contact";
const MIN_COOKING = 40;
const TICKS_PER_MINUTE = 100;

/** player -> whether Honest Jimmy could see them when they cast. */
const near = new WeakMap();

const dans = () => Lobby.queues.red.size;
const sans = () => Lobby.queues.blue.size;
const cooking = (player) => player.getSkillManager().getMaxLevel(Common.core.Skill.COOKING);

const CONDITIONS = {
  Ww4uFD: (player) => cooking(player) < MIN_COOKING,
  gMF0ac: (player) => near.get(player) === true,
  W3rJdS: (player) => near.get(player) !== true,
  // Ours: during the 30 seconds before a game he still says one is ready to start.
  m1nUa_: () => !Game.current,
  BFr5bx: () => Boolean(Game.current),
  // "A game has just ended": here the next one may start at once.
  ze9ixb: () => false,
  "0X-1An": () => dans() + sans() === 0,
  QvxFiO: () => dans() + sans() > 0,
};

function minutesLeft() {
  return Math.max(1, Math.ceil((Common.GAME_TICKS - Game.current.elapsed) / TICKS_PER_MINUTE));
}

const people = (count) => (count === 0 ? "is no one" : count === 1 ? "is one person" : `are ${count} people`);
const BLANKS = "[is/are]] [no one/one person/X people]";

function fill(text) {
  if (text.startsWith("There are [X] people on Dan's team")) return text.replace("[X]", dans()).replace("[X]", sans());
  if (text.includes("in [X] minutes time")) return text.replace("[X]", Game.current ? minutesLeft() : 1);
  if (text.includes(BLANKS)) return text.replace(BLANKS, people(text.includes("Dan's") ? dans() : sans()));
  return text;
}

const ours = (event) => event.playing?.variant === VARIANT && event.npcId === Common.core.NpcIdentifiers.HONEST_JIMMY;

function answerCondition(event) {
  return ours(event) && Object.hasOwn(CONDITIONS, event.stepId) ? CONDITIONS[event.stepId](event.player) : null;
}

function fillLine(event) {
  if (ours(event)) event.text = fill(event.text);
}

function contacted(event) {
  near.set(event.player, event.near);
  return { variant: VARIANT };
}

module.exports = function attachContact(api) {
  api.onCustomEvent(CONTACT_SELECTED, answerContact.bind(null, api, CONTACTS.HONEST_JIMMY, contacted));
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", fillLine);
};
