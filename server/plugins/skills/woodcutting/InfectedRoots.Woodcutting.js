/**
 * Infected roots (OSRS Wiki "Infected root" and "Woodcutting"): the northern end of the Ruins of
 * Mokhaiotl, Woodcutting 80, after completion of The Final Dawn. No recording of chopping them
 * exists locally, so the rates are the Wiki's: a roll every 4 game ticks with the axe/level cut
 * chance charted on the page, then demon tears at rarity 15/17 and logs at 2/17 (Drop Rate
 * Project, 2,723,232 samples), worth 10 XP per tear and 25 XP per log (35 when both come).
 * The roots never deplete, so one click chops until the inventory fills with logs: on average
 * 202.5 tears and 2,700 XP beside the 27 logs. The Kandarin headgear does not double these
 * logs and felling axes neither spend rations nor destroy tears or logs, but an infernal axe
 * can burn the logs. A player who drops below 80 Woodcutting mid-chop carries on: the level
 * is only checked when the action starts.
 *
 * Cache: the map places the multiloc parent 56780 at (1289,9515), (1295,9516), (1300,9509),
 * (1321,9509), (1325,9516) and (1332,9508) on plane 1. Its multivar is vmq4 (varbit 16663,
 * The Final Dawn's stage): stages 0-67 show 56782 "Strange root" with no options, and the
 * default at stage 68 (complete) shows 56781 "Infected root" with Chop. The validate hook
 * repeats that gate server-side for clicks that reach the handler directly.
 *
 * Ours: the refusal wording (the pre-quest roots offer no Chop to refuse), silent tears (only
 * the log line is sent), no bird nests, clue nests or beaver chance (the Wiki drop table
 * lists only tears and logs), and the bronze cut-chance row, scaled off iron as the Wiki
 * chart starts there; iron's low end and crystal's are the chart's two ambiguous endpoints.
 */
const MULTILOC_ID = 56780; // demon_tear_tree_3x3, the placed parent of the two variants below
const QUEST_KEY = "the_final_dawn";
const QUEST_REFUSAL = "You need to complete The Final Dawn quest to chop the infected roots.";
const TEAR_WEIGHT = 15;
const LOG_WEIGHT = 2;
const RARITY_TOTAL = TEAR_WEIGHT + LOG_WEIGHT;
const XP_TEAR = 10;
const XP_LOG = 25;

/** The Wiki chart's [low, high] per axe tier (bronze scaled, see header), rounded like the scrapey tree's. */
const CUT_CHANCE = [[17, 51], [25, 76], [33, 101], [37, 113], [41, 126], [49, 151], [57, 176], [61, 188]];
const CRYSTAL_CUT_CHANCE = [65, 196];

let api = null;
let itemIds = null;
let rootIds = new Set([MULTILOC_ID]);

/** One successful chop's yield: its tear and log rolls are independent, so both can come (35 XP). */
function rollYield() {
  const tear = Math.random() * RARITY_TOTAL < TEAR_WEIGHT;
  const log = Math.random() * RARITY_TOTAL < LOG_WEIGHT;
  if (tear && log) {
    return { itemId: itemIds.LOGS, amount: 1, main: true, xp: XP_TEAR + XP_LOG, extraItemId: itemIds.DEMON_TEAR, extraAmount: 1 };
  }
  if (log) {
    return { itemId: itemIds.LOGS, amount: 1, main: true, xp: XP_LOG };
  }
  if (tear) {
    return { itemId: itemIds.DEMON_TEAR, amount: 1, main: false, xp: XP_TEAR };
  }
  return { itemId: itemIds.DEMON_TEAR, amount: 0, main: false, xp: 0 };
}

/** The Woodcutting plugin's row for the roots. */
function buildTree(ItemIds, ObjectIds) {
  itemIds = ItemIds;
  rootIds = new Set([MULTILOC_ID, ObjectIds.INFECTED_ROOT, ObjectIds.STRANGE_ROOT]);
  return Object.freeze({
    name: "infected root",
    members: true,
    objectNames: ["Infected root"],
    action: "Chop",
    requiredLevel: 80,
    // Per log; a chop's own XP comes from rollYield (10 a tear, 25 a log, 35 both).
    xpReward: XP_LOG,
    logId: ItemIds.LOGS,
    objectIds: [MULTILOC_ID, ObjectIds.INFECTED_ROOT, ObjectIds.STRANGE_ROOT],
    cutChance: CUT_CHANCE,
    crystalCutChance: CRYSTAL_CUT_CHANCE,
    roundedCutChance: true,
    respawnTicks: 0,
    multi: true,
    depletes: false,
    birdNests: false,
    felling: false,
    levelAtStart: true,
    groupBonus: false,
    rollYield,
  });
}

/** "woodcutting:validate-tree": the roots answer only once The Final Dawn is complete. */
function validateTree(request) {
  const { player, object } = request;
  if (!player || !rootIds.has(object?.getId?.())) return;
  const quest = { player, key: QUEST_KEY, complete: false };
  api?.emitCustomEvent?.("quest:is-complete", quest);
  if (quest.complete !== true) {
    request.allow = false;
    player.sendMessage(QUEST_REFUSAL);
  }
}

function attach(pluginApi) {
  api = pluginApi;
  api.onCustomEvent("woodcutting:validate-tree", validateTree);
}

module.exports = {
  attach,
  buildTree,
  _test: { rollYield, QUEST_REFUSAL, ROOT_IDS: () => rootIds },
};
