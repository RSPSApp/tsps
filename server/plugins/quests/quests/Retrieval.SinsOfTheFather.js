/**
 * Sins of the Father, a death in the Vanstrom fight: Veliaf keeps what the player loses and gives it back at the Icyene
 * Graveyard for 50,000 coins (rsprox 227/910447 ticks 12534-12580; Wiki: Item Retrieval Service): the shared service,
 * bosses/itemretrieval/Service.ItemRetrieval.js.
 *
 * The fights with Kroy and Damien are ordinary deaths with the grave outside the instance, as the
 * Wiki's quick guide says; nothing here covers them.
 */
const { createItemRetrieval } = require("../../bosses/itemretrieval/Service.ItemRetrieval");

const HELD_ATTRIBUTE = "sins-of-the-father:veliaf-items";
const NOTHING_VARIANT = "a-bloody-show-vanstrom-during-the-fight-talking-to-veliaf-after-dying-during-the-fight-right-click-collect-while-veliaf-does-not-have-any-items";

module.exports = function createSinsRetrieval(api, { inCastle, play, veliafIds }) {
  const retrieval = createItemRetrieval({
    attribute: HELD_ATTRIBUTE,
    fee: 50000,
    states: { unpaid: 31, paid: 32 },
    // The fight's copy, a death on the kill's tick too.
    inside: inCastle,
    retrieved: "Veliaf has retrieved some of your items. You can collect them from him in the Icyene Graveyard.",
  });

  function collect({ player, npc, npcId }) {
    const id = npcId ?? npc?.getContentId?.(player);
    if (!veliafIds.has(id)) return false;
    if (retrieval.held(player)) retrieval.open(player);
    else play(player, id, NOTHING_VARIANT);
    return true;
  }

  function openHeld(player) {
    if (!retrieval.held(player)) return false;
    retrieval.open(player);
    return true;
  }

  /** "action: open_interface, Death reclaim interface" in his talk after a death. */
  function openFromTalk(event) {
    if (event.action !== "open_interface" || event.target !== "Death reclaim interface" || !veliafIds.has(event.npcId)) return;
    // The wait closes the chatbox first; the interface it opens ends the talk.
    event.wait = () => openHeld(event.player);
  }

  retrieval.attach(api);
  api.onCustomEvent("npc-dialogue:action", openFromTalk);

  return { held: retrieval.held, collect };
};
