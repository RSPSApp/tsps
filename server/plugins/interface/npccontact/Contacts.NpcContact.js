/**
 * What a contact's own content uses to answer NPC Contact (docs/npc-contact.md): the contacts by the npc_contact table's
 * contact_id, and `answerContact`, which starts the talk its content returns.
 */
const CONTACTS = Object.freeze({
  HONEST_JIMMY: 1, BERT: 2, LANTHUS: 3, ADVISOR_GHRIM: 4, DARK_MAGE: 5, MURPHY: 12, CYRISUS: 13, CAPTAIN_GINEA: 15,
  RANDOM: 17, BARBARIAN_GUARD: 19, AMY: 21,
});

/** The event of a contact picked from the list, or by the spell's right-click. */
const CONTACT_SELECTED = "magic:npc-contact-selected";

/**
 * A plugin's answer for one contact: api.onCustomEvent(CONTACT_SELECTED, answerContact.bind(null, api, CONTACTS.X, talk)).
 * talk({ player, npcId, alt, near }) -> what npc-dialogue:start plays with the contact's head: { variant, select } of
 * their own page, or { steps }. Null leaves the contact to the next answerer, true means the talk is already open.
 */
function answerContact(api, contactId, talk, event) {
  if (event.contactId !== contactId || event.handled) return;
  const answer = talk(event);
  if (!answer || answer === true) {
    event.handled = answer === true;
    return;
  }
  const request = { player: event.player, npc: null, npcId: event.npcId, exact: true, whileTalking: true, handled: false, ...answer };
  api.emitCustomEvent("npc-dialogue:start", request);
  event.handled = request.handled === true;
}

/** Steps that wait until the talk gets to them: play() works them out from how things are then. */
const live = (play) => ({ type: "play", play });

module.exports = { CONTACT_SELECTED, CONTACTS, answerContact, live };
