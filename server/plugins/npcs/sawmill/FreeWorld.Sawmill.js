/**
 * The sawmill operator on a free world (Wiki, Transcript:Sawmill operator and Transcript:Dragon Slayer I): he pays nobody
 * any attention, except a player in Dragon Slayer I who has bought the Lady Lumbridge. For them he makes nine regular
 * planks in all, a log and 100 coins each.
 *
 * Ours: every option and a log used on him start the same talk, the planks are chosen in the members' menu with the regular
 * plank alone, and coupons and vouchers are not taken.
 */
const { startTranscript } = require("../../quests/QuestRuntime");

const OPERATOR_PAGE = "Sawmill operator";
const QUEST_PAGE = "Dragon Slayer I";
const QUEST_VARIANT = "an-old-crandorian-ship-interacting-with-the-sawmill-operator-after-buying-the-lady-lumbridge";
/** The transcript's conditions: nine planks made, no logs or coins, too few coins. */
const STEP = { ALL_MADE: "GnFNKY", NO_LOGS: "sAiCM-", NO_COINS: "HGYUV5" };
/** Dragon Slayer I from the ship bought (3) until it is complete (10). */
const STAGE = { BOUGHT_SHIP: 3, COMPLETE: 10 };
const MOST_PLANKS = 9;
const MADE_ATTRIBUTE = "sawmill:dragon-slayer-planks";

/** `mill`: Sawmill.plugin.js' data, convert and openMenu. */
function register(api, mill) {
  const { core } = api;
  const regular = () => mill.data().planks.find((plank) => plank.name === "Wood");
  const left = (player) => Math.max(0, MOST_PLANKS - (Number(player.getAttribute(MADE_ATTRIBUTE)) || 0));

  function needsPlanks(player) {
    const request = { player, key: "dragon_slayer_i", stage: 0 };
    api.emitCustomEvent("quest:get-stage", request);
    return request.stage >= STAGE.BOUGHT_SHIP && request.stage < STAGE.COMPLETE;
  }

  function openMenu(player, npcId) {
    const plank = regular();
    mill.openMenu(player, npcId, [plank], Math.min(left(player), player.getInventory().getAmount(plank.log)), (amount) => {
      const made = mill.convert(player, npcId, plank, Math.min(amount, left(player)), { extras: false });
      player.setAttribute(MADE_ATTRIBUTE, MOST_PLANKS - left(player) + made);
    });
  }

  /** The talk up to his price, then what he says to this player's logs and coins as it gets there. */
  function questTalk(steps) {
    const at = (id) => steps.findIndex((step) => step.id === id);
    const said = (id) => steps[at(id)].steps;
    return [...steps.slice(0, at(STEP.ALL_MADE)), { type: "play", play: (player) => {
      if (left(player) === 0) return said(STEP.ALL_MADE);
      const inventory = player.getInventory(), plank = regular(), coins = inventory.getAmount(mill.data().coins);
      const price = steps.slice(at(STEP.ALL_MADE) + 1, at(STEP.NO_LOGS));
      if (!inventory.contains(plank.log) || coins === 0) return [...price, ...said(STEP.NO_LOGS)];
      if (coins < plank.cost) return [...price, ...said(STEP.NO_COINS)];
      return [...price, { type: "action", action: "open_interface", target: "Plank-making" }];
    } }];
  }

  function meet(player, npc) {
    if (needsPlanks(player)) startTranscript(api, player, npc.getId(), QUEST_PAGE, QUEST_VARIANT, questTalk, npc);
    else startTranscript(api, player, npc.getId(), OPERATOR_PAGE, "free-to-play", undefined, npc);
    return true;
  }

  const approach = ({ player, npc }) => meet(player, npc);
  for (const name of mill.data().operators) api.onNpcInteraction(name, { "Talk-to": approach, "Buy-plank": approach, Trade: approach });
  api.onItemOnNpc((event) => {
    const { player, target, itemId } = event;
    if (!mill.data().operators.includes(target?.getDefinition?.()?.getName?.()) || !mill.data().planks.some((plank) => plank.log === itemId)) return;
    event.handled = true;
    meet(player, target);
  }, { noted: false });
  return { openMenu };
}

module.exports = { register, MADE_ATTRIBUTE };
