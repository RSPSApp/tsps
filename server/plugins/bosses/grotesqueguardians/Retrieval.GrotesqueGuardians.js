/**
 * The Magical Chest by the roof entrance (3422, 3544, 2) keeps what a death on the Slayer Tower roof loses, for 50,000
 * coins (Wiki: Item Retrieval Service; rsprox 227/910274, 910276, 910284, 910285, 228/2224). The roof stays shut until
 * it is emptied, by collecting or discarding (Roof.GrotesqueGuardians.js; 227/910284 t10565).
 */
const Common = require("./Common.GrotesqueGuardians");
const Roof = require("./Roof.GrotesqueGuardians");
const { createItemRetrieval } = require("../itemretrieval/Service.ItemRetrieval");

const RETRIEVAL_ATTRIBUTE = "grotesque-guardians:retrieval";

const retrieval = createItemRetrieval({
  attribute: RETRIEVAL_ATTRIBUTE,
  fee: 50000,
  states: { unpaid: 3, paid: 4 },
  inside: (player) => Boolean(Roof.roofOf(player)),
  retrieved: "A magical chest has retrieved some of your items. You can collect them from it in the Slayer Tower.",
  // No line is known for a second death losing the chest's items, so none is sent.
  reminder: "<col=ff3045>You have items stored in an item retrieval service. Please visit the magical chest in the Slayer Tower. If you die again before retrieving them, they will be lost.</col>",
});

function search({ player, objectId }) {
  if (objectId !== Common.ids.locs.chest) return false;
  if (retrieval.held(player)) retrieval.open(player);
  else Common.box(player, Common.message("chestEmpty"));
  return true;
}

function attach(api) {
  retrieval.attach(api);
  api.onObjectInteraction("Magical Chest", { Search: search });
}

module.exports = { ...retrieval, attach, search };
