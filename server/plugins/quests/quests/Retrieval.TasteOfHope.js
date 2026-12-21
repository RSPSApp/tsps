/**
 * The chest in Ver Sinhaza's courtyard keeps what a death to Ranis Drakan in A Taste of Hope loses, for 20,000 coins
 * (Wiki: Item Retrieval Service; Chest (Ver Sinhaza)). It is the Theatre of Blood's chest: this answers first while it
 * has Ranis' items, and the raid's own service (Retrieval.TheatreOfBlood.js) answers otherwise.
 */
const { createItemRetrieval } = require("../../bosses/itemretrieval/Service.ItemRetrieval");

const CHEST = 32656; // tob_surface_gravestone_chest

/** @param {{ fighting: (player) => boolean }} quest whether the player is in the fight with Ranis */
module.exports = function registerTasteOfHopeRetrieval(api, { fighting }) {
  const retrieval = createItemRetrieval({
    attribute: "quest-retrieval:taste-of-hope",
    fee: 20000,
    states: { unpaid: 9, paid: 10 },
    inside: fighting,
    // Ours, after the lines recorded for the other services.
    retrieved: "A magical chest has retrieved some of your items. You can collect them from it in Ver Sinhaza.",
    reminder: "<col=ff3045>You have items stored in an item retrieval service. Please visit the chest in Ver Sinhaza. If you die again before retrieving them, they will be lost.</col>",
  });
  retrieval.attach(api);
  api.onBeforeObjectInteraction((event) => {
    if (event.objectId !== CHEST || !retrieval.held(event.player)) return;
    event.handled = true;
    retrieval.open(event.player);
  });
  return retrieval;
};
