"use strict";

/**
 * The four curtains: what Enter and an item used on one say (Wiki, Transcript:Curtain (Basement of Doom); rsprox 3213 has the
 * menu for a following cat, ticks 89 to 102), and which spice lies behind each (Wiki, Hell-Rat Behemoth, Drops; the cache's
 * map has the spice's own loc in each alcove).
 *
 * `stand` is the curtain's own tile, where its player stands; `cat` the tile behind it; `rat` the behemoth's south-western
 * tile, its spawn in the basement. The south-western curtain's are recorded; ours: the cat's tile at the other three, the one
 * behind the curtain again.
 *
 * Before the Evil Dave subquest nobody gets in (Wiki). What the curtain says then isn't recorded; ours: that the player is too
 * big, without a word of cats. Ours too: a cat from the pack doesn't go in while another pet is out ("You already have a
 * follower.", what dropping a second pet says), as the one that fights is the player's follower.
 */
const Fight = require("./Fight.HellRatBehemoths");

/** Cache loc 539; many other curtains share its name, and these four stand in the basement alone. */
const CURTAIN = 539;
const CURTAINS = [
  { spice: "RED_SPICE_4_", stand: [3078, 9899, 0], cat: [3078, 9900, 0], rat: [3078, 9901, 0] }, // north
  { spice: "ORANGE_SPICE_4_", stand: [3072, 9896, 0], cat: [3071, 9896, 0], rat: [3069, 9895, 0] }, // north-west
  { spice: "YELLOW_SPICE_4_", stand: [3073, 9882, 0], cat: [3072, 9882, 0], rat: [3070, 9881, 0] }, // south-west
  { spice: "BROWN_SPICE_4_", stand: [3082, 9878, 0], cat: [3082, 9877, 0], rat: [3081, 9875, 0] }, // south
];

const TOO_BIG = "You're too big to enter the narrow alcove.";
const A_CAT_COULD = "You're too big to enter the narrow alcove, but a cat could get in.";
const YOUR_CAT_COULD = "You're too big to enter the narrow alcove, but your cat could get in.";
const NOT_A_CAT = "Regrettably, that pet isn't sufficiently interested in killing rats.";
const NOTHING_GAINED = "If you were to insert that, the rat might eat it, and you would gain nothing.";
const SECOND_PET = "You already have a follower.";
const LEAVE_IT = "Don't insert your cat.";

const at = (location, [x, y, z]) => location.getX() === x && location.getY() === y && location.getZ() === z;

let api, core;
let petItems = null;

const say = (player, text) => player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, text)));

/** Which curtain a clicked loc is: in a copy of the basement, the one it is a copy of. */
function curtainAt(player, objectId, { x, y, z }) {
  if (objectId !== CURTAIN) return null;
  const tile = Fight.toSource(player, new core.Location(x, y, z));
  return CURTAINS.find(({ stand }) => at(tile, stand)) ?? null;
}

function subquestDone(player) {
  const request = { player, rescue: "evil-dave", complete: false };
  api.emitCustomEvent("recipe-for-disaster:rescue-status", request);
  return request.complete === true;
}

/** "hell-rat-behemoths:enter" { player, refused }: a kind of world can close the curtains to a player (Deadman, to the skulled), and says why. */
function mayEnter(player) {
  const request = { player, refused: false };
  api.emitCustomEvent("hell-rat-behemoths:enter", request);
  return !request.refused;
}

function catsOf(player) {
  const request = { player, cats: [] };
  api.emitCustomEvent("pets:cats", request);
  return request.cats;
}

function currentPet(player) {
  const request = { player, pet: null };
  api.emitCustomEvent("pets:current", request);
  return request.pet;
}

function pets() {
  const request = { pets: [] };
  api.emitCustomEvent("pets:definitions", request);
  return request.pets;
}

/** "Pet kitten": a cat is called by its item's name, a following one too. */
const nameOf = (cat) => core.ItemDefinition.forId(cat.itemId ?? pets().find((pet) => pet.petId === cat.npc.getId()).itemId).getName();

function enter({ player, objectId, location }) {
  const curtain = curtainAt(player, objectId, location);
  if (!curtain) return false;
  if (Fight.visitOf(player) || !subquestDone(player)) return void say(player, TOO_BIG);
  const [cat] = catsOf(player);
  if (!cat) return void say(player, A_CAT_COULD);
  offer(player, curtain, cat);
}

/** The menu; a cat in the pack is shown first. */
function offer(player, curtain, cat) {
  if (!mayEnter(player)) return;
  const insert = () => { if (mayEnter(player)) (cat.npc ? sendFollower : sendCarried)(player, curtain, cat.itemId); };
  const menu = (title) => api.sendMultiChatboxPrompt(player, title, `Insert your cat (${nameOf(cat)}).`, insert, LEAVE_IT, () => {});
  if (cat.npc) return void menu(TOO_BIG);
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
    .add(new core.ItemStatementDialogue(0, cat.itemId, YOUR_CAT_COULD))
    .add(new core.ActionDialogue(1, { execute: () => menu("Select an Option") })));
}

/** The cat at the player's heels, as it is by the time it goes in: it may have grown while the menu was open. */
function sendFollower(player, curtain) {
  Fight.insert(player, curtain, { ready: () => Boolean(catsOf(player)[0]?.npc), bring: () => {} });
}

/** Why the cat in the pack can't come out: another pet, or a quest's companion (Zanik) at the player's heels. */
function noRoomFor(player, itemId) {
  if (currentPet(player)) return SECOND_PET;
  const place = { player, itemId, reward: false, message: null };
  api.emitCustomEvent("pets:can-drop", place);
  return place.message;
}

/** The cat in the pack: it becomes the follower as it goes in, and leaves the pack in the same moment. */
function sendCarried(player, curtain, itemId) {
  const refusal = noRoomFor(player, itemId);
  if (refusal) return void player.sendMessage(refusal);
  Fight.insert(player, curtain, {
    ready: () => !noRoomFor(player, itemId) && player.getInventory().contains(itemId),
    bring: () => {
      const request = { player, itemId, summoned: false, following: false, pet: null };
      api.emitCustomEvent("pets:summon", request);
      if (request.summoned) player.getInventory().deleteNumber(itemId, 1);
    },
  });
}

function useItem(event) {
  const { player, objectId, itemId, itemSlot, location } = event, curtain = curtainAt(player, objectId, location);
  if (!curtain) return;
  event.handled = true;
  if (Fight.feed(player, itemId, itemSlot)) return;
  const cat = catsOf(player).find((entry) => entry.itemId === itemId);
  if (cat) {
    if (Fight.visitOf(player) || !subquestDone(player)) return void say(player, TOO_BIG);
    return void offer(player, curtain, cat);
  }
  petItems ??= new Set(pets().map((pet) => pet.itemId));
  say(player, petItems.has(itemId) ? NOT_A_CAT : NOTHING_GAINED);
}

function init(pluginApi) {
  api = pluginApi;
  core = api.core;
}

function attach(pluginApi) {
  pluginApi.onObjectInteraction("Curtain", { Enter: enter });
  pluginApi.onItemOnObject(useItem);
}

module.exports = { CURTAINS, attach, init };
