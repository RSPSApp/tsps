/**
 * Brundt the Chieftain keeps what a death in Jormungand's Prison during The Fremennik Exiles loses, for 50,000 coins
 * (Wiki: Item Retrieval Service; Transcript:The Fremennik Exiles). He stands by the prison's cave on the Island of
 * Stone, and doesn't let a player with items there back in before they collect them.
 */
const { createItemRetrieval } = require("../../bosses/itemretrieval/Service.ItemRetrieval");
const { keepReachable } = require("../../bosses/itemretrieval/Keeper.ItemRetrieval");

const TILE = { x: 2466, y: 4010, z: 0 };
/** His form with a Collect option. */
const KEEPER = 9268;
const VARIANT = {
  wait: "island-of-stone-attempting-to-enter-the-prison-before-claiming-items-from-brundt-the-chieftain",
  ask: "island-of-stone-talking-to-brundt-while-he-has-items-in-his-item-retrieval-service",
  nothing: "island-of-stone-brundt-s-right-click-collect-option-while-he-does-not-have-items-in-his-item-retrieval-service",
};
/** The transcript's step that opens the service, and the answer that leads to it. */
const OPENS = "qY-jfP";
const COLLECTING = "Ask about collecting items.";

/**
 * @param {object} quest
 * @param {(player) => boolean} quest.fighting whether the player is in the quest's prison
 * @param {(player) => boolean} quest.askJormungand whether his quest talk about the Jormungand still applies
 * @param {(player) => boolean} quest.reachesIsland whether the player can sail to the Island of Stone
 * @param {(player, npcId, variant, select?) => boolean} quest.play plays a variant of the quest's transcript
 */
module.exports = function registerFremennikExilesRetrieval(api, { fighting, askJormungand, reachesIsland, play }) {
  const retrieval = createItemRetrieval({
    attribute: "quest-retrieval:the-fremennik-exiles",
    fee: 50000,
    states: { unpaid: 23, paid: 24 },
    inside: fighting,
    // Ours, after the lines recorded for the other services.
    retrieved: "Brundt the Chieftain has retrieved some of your items. You can collect them from him on the Island of Stone.",
    reminder: "<col=ff3045>You have items stored in an item retrieval service. Please visit Brundt the Chieftain on the Island of Stone. If you die again before retrieving them, they will be lost.</col>",
  });
  retrieval.attach(api);
  keepReachable(api, {
    service: retrieval, kind: "npc", parent: api.core.CacheDefinitions.getNpcId("vikingexile_brundt_island_multi"), form: KEEPER, tile: TILE,
  });

  /** His talk while he has items. Without the Jormungand to ask about, only the items are left. */
  const ask = (player, npcId) => play(player, npcId, VARIANT.ask, (steps) => (askJormungand(player) ? steps
    : steps[0].options.find(({ text }) => text === COLLECTING).steps));

  api.onBeforeNpcInteraction((event) => {
    const { player, npc, definition, clickType } = event;
    if (definition?.getName?.() !== "Brundt the Chieftain" || !retrieval.held(player)) return;
    if (definition.getActions()?.[clickType - 1] !== "Talk-to") return;
    const npcId = npc.getContentId(player);
    // The longhall's Brundt hands them over too when the island can't be reached (a quest reset).
    if (npcId === KEEPER || !reachesIsland(player)) event.handled = ask(player, npcId);
  });
  api.onCustomEvent("npc-dialogue:action", (event) => {
    if (event.stepId !== OPENS) return;
    event.handled = true;
    if (retrieval.held(event.player)) event.wait = () => retrieval.open(event.player);
  });

  function collect({ player }) {
    if (retrieval.held(player)) retrieval.open(player);
    else play(player, KEEPER, VARIANT.nothing);
    return true;
  }

  return { collect, warn: (player) => Boolean(retrieval.held(player)) && play(player, KEEPER, VARIANT.wait) };
};
