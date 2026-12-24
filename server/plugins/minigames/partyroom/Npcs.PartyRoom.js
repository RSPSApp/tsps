"use strict";

/**
 * The Falador Party Room's people (Wiki: Party Room, Transcript:Megan, Transcript:Lucy,
 * Transcript:Party_Pete): Megan dances with the player, Party Pete dances for them, and the city's
 * barmaids' "What's this about the party room?" option is only offered while the chest holds a
 * party's worth of items, as is the news the drunken man of the Rising Sun Inn has for the player
 * (Transcript:Drunken man), which changes once the lever is pulled.
 *
 * The words are the generated transcript in data/definitions/npc-dialogues.json, and the barmaids'
 * beer is sold by DialogueHandouts.plugin.js like every other pub. This file only owns what the
 * Wiki leaves to this content: the chest-value condition and the two dance scenes. The dances are
 * one sequence, the cache's `partyroom_dance` (784, loops, 37 ticks), as live OSRS sends it in the
 * reporter's captures megan_dancing and party_pete_dancing: clicking Continue on the final line
 * sends it on the next tick (Megan and the player both, at tick 46; Pete alone, and his chatbox
 * closes, at tick 22). No sound is sent.
 */
const Store = require("./Store.PartyRoom");
const Room = require("./Room.PartyRoom");

/** The high-value line live OSRS uses to gate the city barmaids' party-room option (Wiki: Party Room). */
const HIGH_VALUE_CONDITION = "if there are high value items in the party room chest:";
const FREE_VALUE = 50000;
const MEMBERS_VALUE = 76000;
/** The generated names of the drunken man's two party conversations, by party state. */
const DRUNKEN_MAN_NEWS = (() => {
  const chest = "if-the-falador-party-room-drop-chest-is-at-least-50-000-coins-in-grand-exchange-value-in-a-free-to-play-world" +
    "-or-76-000-coins-in-grand-exchange-value-in-a-members-world";
  return { planned: `${chest}-if-the-lever-has-not-been-pulled`, dropping: `${chest}-if-the-lever-has-been-pulled` };
})();

let core = null;
let danceId = null;

/** The two dance actions, by step id, with the page that owns them and whether the player joins. */
const DANCES = new Map([
  ["eKRXdO", { page: "Megan", together: true }],
  ["GFvvhz", { page: "Party Pete", together: false }],
]);

const page = (event, wanted) => (event.pages ?? []).some((entry) => entry.page === wanted);

/** Whether the chest's contents reach the value the city NPCs call a party (50k free, 76k members). */
function chestHoldsParty() {
  if (!Store.available()) return false;
  const value = Store.chest().reduce((total, { id, amount }) => {
    const definition = core.ItemDefinition.forId(id);
    if (!definition) return total;
    const base = core.ItemDefinition.forId(definition.unNote());
    return total + Math.max(0, Math.floor(base?.getGuidePrice?.() ?? 0) || 0) * amount;
  }, 0);
  const threshold = core.WorldDefinition.isMembersWorld() ? MEMBERS_VALUE : FREE_VALUE;
  return value >= threshold;
}

/** Whether the balloons now about are a party's: the chest held its worth at some point of the drop. */
let partyDrop = false;

/**
 * What there is to say about the room: "planned" while the chest holds a party's worth, "dropping"
 * once the lever is pulled on one and until the last balloon is gone, whatever has left the chest by
 * then; otherwise null.
 */
function partyState() {
  const dropping = Room.dropping();
  partyDrop = dropping && (partyDrop || chestHoldsParty());
  if (dropping) return partyDrop ? "dropping" : null;
  return chestHoldsParty() ? "planned" : null;
}

/** The drunken man's conversation while the chest holds a party's worth, the lever pulled or not; his usual one otherwise. */
function drunkenManNews({ npcId }) {
  if (npcId !== core.NpcIdentifiers.DRUNKEN_MAN || !chestHoldsParty()) return undefined;
  return DRUNKEN_MAN_NEWS[partyState()];
}

/** The answer to the one condition this content owns; the barmaids' coin conditions are the pub's. */
function answerCondition(event) {
  if (String(event.text ?? "").trim().toLowerCase() !== HIGH_VALUE_CONDITION) return null;
  return chestHoldsParty();
}

/** The dance capture's sequence, resolved from the cache by its gameval name. */
function danceSequence() {
  const id = core.CacheDefinitions.getSeqId("partyroom_dance");
  if (id == null) throw new Error("PartyRoom: the cache has no animation named partyroom_dance");
  return id;
}

/** The action's dance: both dance for Megan, Pete alone for his; the chatbox closes in that tick. */
function dance(event) {
  const wanted = DANCES.get(event.stepId);
  if (!wanted || !page(event, wanted.page) || !event.npc) return;
  event.handled = true;
  if (wanted.together) event.player.performAnimation(new core.Animation(danceId));
  if (event.npc.isRegistered?.()) event.npc.performAnimation(new core.Animation(danceId));
}

function attach(pluginApi) {
  core = pluginApi.core;
  // Resolve the dance now, so a cache without it stops this plugin loading instead of a silent no-op.
  danceId = danceSequence();
  pluginApi.onNpcDialogueCondition(answerCondition);
  pluginApi.onNpcDialogueVariant(drunkenManNews);
  pluginApi.onCustomEvent("npc-dialogue:action", dance);
}

module.exports = { attach, partyState };
