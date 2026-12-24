/**
 * Lanthus by NPC Contact (docs/npc-contact.md): when the next game starts and who is in the waiting rooms. The Wiki's
 * Transcript:Astral_Contact has the talk up to his three questions; the answers are the RuneScape Wiki's Transcript:NPC_Contact,
 * the same talk in the later game, which lacks his words for a room with people in it.
 */
const castleWarsData = require("./Data.CastleWars");
const { CONTACT_SELECTED, CONTACTS, answerContact, live } = require("../../interface/npccontact/Contacts.NpcContact");

const HOW_LONG = "How long till another game starts?";
const HOW_MANY = "How many people are waiting in each room?";
const GOODBYE = "That is all. Now keep out of trouble.";

/** Minutes until the next game, or null while nothing is counting down to one. */
function minutesToNext(game) {
  const phase = game.getPhase();
  if (phase === "starting") return Math.max(1, Math.ceil(game.startSecondsLeft() / 60));
  return phase === "active" ? Math.max(1, game.gameMinutesLeft()) : null;
}

function nextGame(game) {
  const minutes = minutesToNext(game);
  // Ours: here a game waits for someone in both rooms, which no line covers.
  if (minutes === null) return "The n-next game starts when there are people in b-both rooms. Sir.";
  return `The n-next game starts in ${minutes} minute${minutes === 1 ? "" : "s"}. Sir.`;
}

/** Ours past "no one": both Wikis lack his words for a room with people in it. */
const people = (count) => (count === 0 ? "There's no one" : count === 1 ? "There's one person" : `There are ${count} people`);
const lower = (text) => `${text[0].toLowerCase()}${text.slice(1)}`;

/** His three questions; the menu comes back after an answer. */
function menu(api, game) {
  const { SARADOMIN, ZAMORAK } = castleWarsData(api.core).TEAM;
  const again = live(() => [menu(api, game)]);
  return {
    type: "choice",
    options: [
      { text: HOW_LONG, steps: [
        { player: HOW_LONG },
        live(() => [{ npc: nextGame(game) }]),
        { player: "Very well." }, { npc: "But why do you want to know that?" }, { player: "Silence!" },
        again,
      ] },
      { text: HOW_MANY, steps: [
        { player: HOW_MANY },
        live(() => [{ npc: `${people(game.queueCounts()[ZAMORAK])} in the Zamorak room,` }]),
        live(() => [{ npc: `and ${lower(people(game.queueCounts()[SARADOMIN]))} in the Saradomin room.` }]),
        again,
      ] },
      { text: GOODBYE, steps: [{ player: GOODBYE }, { npc: "Y-yes." }, { player: "I'm watching you, Lanthus." }] },
    ],
  };
}

function contacted(api, game, { near }) {
  return {
    steps: [
      { player: "Hello Lanthus." },
      { npc: "Huh?" },
      { player: "Be not afraid! I am the all mighty god of all! Bow down before your creator!" },
      ...(near ? [{ npc: "No you're not. You're standing over there. Leave me alone!" }] : [
        { npc: "Ok ok, I'm bowing, I'm bowing. Don't h...h...hurt me!" },
        { player: "Are you listening to me, Lanthus?" },
        { npc: "I... I am.. how may I h...help y...y...you?" },
        menu(api, game),
      ]),
    ],
  };
}

module.exports = function attachLanthus(api, game) {
  api.onCustomEvent(CONTACT_SELECTED, answerContact.bind(null, api, CONTACTS.LANTHUS, contacted.bind(null, api, game)));
};
