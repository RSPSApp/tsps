/**
 * The strange casket keeps what a death to the Mimic loses, for 90,000 coins that can come "from its own storage" (Wiki:
 * Strange casket, Item Retrieval Service): the shared service, bosses/itemretrieval/Service.ItemRetrieval.js. No
 * recording has it; its states are the cache's "Things the Mimic rejected" (enum 1753). Dialogue.Mimic.js opens it.
 */
const Lair = require("./Lair.Mimic");
const { createItemRetrieval } = require("../itemretrieval/Service.ItemRetrieval");

const RETRIEVAL_ATTRIBUTE = "mimic:retrieval";

const retrieval = createItemRetrieval({
  attribute: RETRIEVAL_ATTRIBUTE,
  fee: 90000,
  states: { unpaid: 17, paid: 18 },
  inside: (player) => Lair.sessionOf(player.getArea?.())?.owner === player,
});

module.exports = { ...retrieval, ATTR: RETRIEVAL_ATTRIBUTE };
