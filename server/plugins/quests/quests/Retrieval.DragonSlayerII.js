/**
 * Dragon Slayer II's item retrieval (Wiki: Item Retrieval Service):
 * - the Item Chest by the Ceremonial Brazier on Lunar Isle keeps what a death to Robert the Strong loses, for 100,000
 *   coins;
 * - Torfinn keeps what a death in the assault (the ship, its dragons and Galvek) loses, in the same store as Vorkath's
 *   deaths (Retrieval.Vorkath.js), which already has the quest's Vorkath.
 */
const Torfinn = require("../../bosses/vorkath/Retrieval.Vorkath");
const { createItemRetrieval } = require("../../bosses/itemretrieval/Service.ItemRetrieval");
const { loadTranscripts, startTranscript } = require("../QuestRuntime");
const { keepReachable } = require("../../bosses/itemretrieval/Keeper.ItemRetrieval");

const CHEST = { parent: 32439 /* lunar_moonclan_bench_chest */, form: 32440, tile: { x: 2074, y: 3914, z: 0 } };
const ASK_ITEMS = "Do you have any of my items?";
const TORFINN_TALK = { page: "Torfinn", variant: "after-dragon-slayer-ii-rellekka" };
// Not recorded: the Theatre of Blood chest's line.
const EMPTY = "The chest seems to be empty. If it did have any of your items, but you died before collecting them, they'll now be lost.";

/** @param {{ fight: (player) => "robert" | "assault" | null }} quest the fight the player is in */
module.exports = function registerDragonSlayerIIRetrieval(api, { fight }) {
  const { DialogueChainBuilder, OptionDialogue, PluginManager } = api.core;
  const chest = createItemRetrieval({
    attribute: "quest-retrieval:dragon-slayer-ii",
    fee: 100000,
    states: { unpaid: 7, paid: 8 },
    inside: (player) => fight(player) === "robert",
    // Ours, after the lines recorded for the other services.
    retrieved: "A magical chest has retrieved some of your items. You can collect them from it on Lunar Isle.",
    reminder: "<col=ff3045>You have items stored in an item retrieval service. Please visit the item chest on Lunar Isle. If you die again before retrieving them, they will be lost.</col>",
  });
  chest.attach(api);
  keepReachable(api, { service: chest, kind: "object", parent: CHEST.parent, form: CHEST.form, tile: CHEST.tile });
  api.onObjectInteraction("Item Chest", {
    Claim: ({ player }) => {
      if (chest.held(player)) chest.open(player);
      else player.sendMessage(EMPTY);
      return true;
    },
  });

  Torfinn.keepQuestDeaths((player) => fight(player) === "assault");

  /** The steps that ask Torfinn for the items, from his own page: they open the service when he has any. */
  const askSteps = () => loadTranscripts(api)[TORFINN_TALK.page].variants[TORFINN_TALK.variant]
    .find((step) => step.type === "choice").options.find((option) => option.text === ASK_ITEMS).steps;

  /** The assault's talk has the question but only the "I'm afraid not" answer; his own page has both. */
  const answerItems = (talk) => talk.map((step) => (step.type !== "choice" ? step : {
    ...step, options: step.options.map((option) => (option.text === ASK_ITEMS ? { ...option, steps: askSteps() } : option)),
  }));

  /**
   * Before Vorkath is beaten his form has no Collect, and his talk leaves for Ungael at once. With items held he is
   * asked what the player came for; the choice is ours.
   */
  let asking = false;
  api.onBeforeNpcInteraction((event) => {
    const { player, npc, definition, clickType } = event;
    if (asking || definition?.getName?.() !== "Torfinn" || !Torfinn.held(player)) return;
    const actions = definition.getActions() ?? [];
    if (actions[clickType - 1] !== "Talk-to" || actions.includes("Collect")) return;
    event.handled = true;
    const npcId = npc.getContentId(player);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new OptionDialogue(0, {
      executeOption: (option) => {
        player.getPacketSender().sendInterfaceRemoval();
        if (Number(option) === 1) {
          startTranscript(api, player, npcId, TORFINN_TALK.page, TORFINN_TALK.variant, () => askSteps());
          return;
        }
        asking = true;
        try {
          PluginManager.emitNpcInteraction({ player, npc, npcId, definition, clickType, handled: false });
        } finally {
          asking = false;
        }
      },
    }, "Ask about collecting items.", "Ask about something else.")));
  });

  return { answerItems };
};
