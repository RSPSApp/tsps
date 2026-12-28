"use strict";

/**
 * Murphy on the trawler at sea (Wiki transcript: "standard dialogue when at sea"): "I've had
 * enough, take me back." -> "I insist Murphy, take me back." makes him turn the ship sharply
 * and it is wrecked ("Save yourself! We're going down!"). That is the crew's way to bail out,
 * so the sea copy of Murphy answers with it while a trip is under way, and its wreck action
 * sinks the trawler for everyone aboard, exactly as the water reaching the top does.
 *
 * By NPC Contact (docs/npc-contact.md) he says whether the trawler is at sea and how many are waiting for the next trip.
 */

const Shared = require("./Shared.FishingTrawler");
const Sea = require("./Sea.FishingTrawler");
const Lobby = require("./Lobby.FishingTrawler");
const { CONTACT_SELECTED, CONTACTS, answerContact } = require("../../interface/npccontact/Contacts.NpcContact");

const PAGE = "Murphy";
const AT_SEA_VARIANT = "standard-dialogue-when-at-sea";
/** "(The fishing trawler is wrecked at sea.)" in that variant. */
const WRECK_ACTION_ID = "nqzBKN";

const CONTACT_VARIANT = "via-astral-contact";

/** player -> whether Murphy could see them when they cast. */
const near = new WeakMap();
const waiting = () => Lobby.waiting().length;
const CONTACT_CONDITIONS = {
  dozQ_R: (player) => near.get(player) === true,
  UU4DVI: (player) => near.get(player) !== true,
  Z7Bpz6: () => Sea.atSea(),
  sWxbBA: () => !Sea.atSea() && waiting() > 0,
  "8KiVdE": () => waiting() <= 1,
  XUhgGU: () => waiting() > 1,
  AvARop: () => !Sea.atSea() && waiting() === 0,
};

const byContact = (event) => event.playing?.variant === CONTACT_VARIANT && event.npcId === Shared.core().NpcIdentifiers.MURPHY;

function answerCondition(event) {
  return byContact(event) && Object.hasOwn(CONTACT_CONDITIONS, event.stepId) ? CONTACT_CONDITIONS[event.stepId](event.player) : null;
}

/** "No, there are [number] at the moment." */
function fillWaiting(event) {
  if (byContact(event)) event.text = event.text.replace("[number]", waiting());
}

function seaMurphyId() {
  return Shared.core().NpcIdentifiers.MURPHY_2; // 5608, spawned on the trawler copy
}

function aboard(player) {
  const voyage = Sea.sea.voyage;
  return !!voyage && !voyage.ended && voyage.crewList().includes(player)
    && Shared.inBounds(Shared.DATA.boat.bounds, player.getLocation());
}

function selectVariant({ npcId, player }) {
  if (npcId !== seaMurphyId() || !aboard(player)) return null;
  return { page: PAGE, variant: AT_SEA_VARIANT };
}

function wreck(event) {
  if (event.stepId !== WRECK_ACTION_ID || event.npcId !== seaMurphyId() || !aboard(event.player)) return;
  // The sea loop moves the whole crew into the wreck next tick, with the usual sinking messages.
  Sea.sea.voyage.end("sunk");
}

function contacted(event) {
  near.set(event.player, event.near);
  return { variant: CONTACT_VARIANT };
}

function attachMurphy(api) {
  Shared.bind(api);
  api.onNpcDialogueVariant(selectVariant);
  api.onCustomEvent("npc-dialogue:action", wreck);
  api.onCustomEvent(CONTACT_SELECTED, answerContact.bind(null, api, CONTACTS.MURPHY, contacted));
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", fillWaiting);
}

module.exports = { attachMurphy, selectVariant, wreck };
