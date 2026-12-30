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
const DECK_VARIANT = "standard-dialogue-when-on-the-trawler-s-deck";
/** Murphy's deck-talked marker: his first deck talk offers the reminder, later ones ask again. */
const DECK_TALKED_ATTRIBUTE = "fishing-trawler:murphy-deck-talked";
/** Talked-on-deck state captured when the talk starts, so delivering the first-time
 * branch (which sets the marker) cannot also trigger the talked-before branch. */
const deckSnapshot = new WeakMap();
const DECK_CONDITIONS = {
  ukU9co: (player) => {
    deckSnapshot.set(player, player.getAttribute(DECK_TALKED_ATTRIBUTE) === true);
    return !Sea.atSea();
  },
  tTpygh: (player) => deckSnapshot.get(player) !== true && player.getAttribute(DECK_TALKED_ATTRIBUTE) !== true,
  kMCssV: (player) => deckSnapshot.get(player) === true,
  vGPNUr: () => Sea.atSea(),
};
const FIRST_DECK_LINE = "By the way, would you like me to remind you how the trawler works once the trip starts?";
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
  if (byContact(event) && Object.hasOwn(CONTACT_CONDITIONS, event.stepId)) return CONTACT_CONDITIONS[event.stepId](event.player);
  if (event.playing?.page === PAGE && Object.hasOwn(DECK_CONDITIONS, event.stepId)) return DECK_CONDITIONS[event.stepId](event.player);
  return null;
}

/**
 * The first-time deck branch counts as talked once its reminder line is delivered; the marker
 * is what later deck branches read. The Yes/No choice after it ("Info interface on?") records
 * whether the start (How to play) panel opens at the next voyage's arrival (Sea.arrive):
 * Yes keeps it, No suppresses it for later voyages until Murphy is asked again. The voyage
 * HUD opens either way.
 */
function deckTalked(event) {
  if (!event.player || event.playing?.page !== PAGE) return;
  if (!String(event.text ?? "").startsWith(FIRST_DECK_LINE)) return;
  const prior = event.before;
  event.before = () => {
    prior?.();
    event.player.setAttribute(DECK_TALKED_ATTRIBUTE, true);
  };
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
  if (npcId === seaMurphyId() && aboard(player)) return { page: PAGE, variant: AT_SEA_VARIANT };
  const { MURPHY_3, MURPHY_4, MURPHY_5 } = Shared.core().NpcIdentifiers;
  // MURPHY_5 (10707) is the playable docked trawler's Murphy at his configured deck spawn
  // (2671,3172): he never transforms into 5609/5610, so without this he falls through to the
  // generic port introduction. MURPHY_3/4 are the forms the instanced copies show.
  if (npcId === MURPHY_3 || npcId === MURPHY_4 || npcId === MURPHY_5) return { page: PAGE, variant: DECK_VARIANT };
  return null;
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

/** "Info interface on?": Yes keeps the start panel at the next arrival, No suppresses it. */
function deckChoice(choice) {
  if (choice.playing?.page !== PAGE || choice.playing?.variant !== DECK_VARIANT) return;
  if (choice.prompt !== "Info interface on?") return;
  if (!choice.player || (choice.option !== "Yes" && choice.option !== "No")) return;
  choice.player.setAttribute(Shared.START_PANEL_ATTRIBUTE, choice.option === "Yes");
}

function attachMurphy(api) {
  Shared.bind(api);
  api.persistAttribute(DECK_TALKED_ATTRIBUTE, false);
  api.persistAttribute(Shared.START_PANEL_ATTRIBUTE, true);
  api.onNpcDialogueVariant(selectVariant);
  api.onCustomEvent("npc-dialogue:line", deckTalked);
  api.onCustomEvent("npc-dialogue:choice", deckChoice);
  api.onCustomEvent("npc-dialogue:action", wreck);
  api.onCustomEvent(CONTACT_SELECTED, answerContact.bind(null, api, CONTACTS.MURPHY, contacted));
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", fillWaiting);
}

module.exports = { attachMurphy, selectVariant, wreck };
