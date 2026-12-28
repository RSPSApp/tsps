/**
 * The Tar Swamp's sulliusceps on Fossil Island (https://oldschool.runescape.wiki/w/Sulliuscep): six
 * spots, one of them grown for each player. docs/sulliusceps.md.
 *
 * The six map locs (fossil_cep_multi1-6) are multilocs on the varbit fossil_cep: its value is the
 * grown one, every other shows a sprout with no options. Felling or injecting the grown one moves
 * the varbit on by one, for that player only; no object in the world changes.
 *
 * The chop itself is the Woodcutting plugin's own loop, with this row's differences (rsprox
 * recordings 711, rev 231, main game; 1843, rev 227, Leagues V):
 * - a roll and an animation every 5 ticks, the first 4 after the swing (5 in some recorded swings);
 * - "You get some mushrooms." and the logs-chopped tracker only for the mushroom table. A numulite or
 *   fossil find takes the mushroom's place without a line (711 ticks 3682, 3687, 3692, 3759).
 *   Leagues V gave both at once (1843): the main game is followed;
 * - fossil_activity_sulliuscepchop goes to 1 on the first yield (711 tick 2931).
 */
const TREE_NAME = "sulliuscep";
const OBJECT_NAME = "Sulliuscep";
const GROWN_ATTRIBUTE = "sulliuscep:grown";
const CHOPPED_ATTRIBUTE = "sulliuscep:chopped";
const INJECTED_ATTRIBUTE = "sulliuscep:injected";
const GROWN_VARBIT = "fossil_cep";
const CHOPPED_VARBIT = "fossil_activity_sulliuscepchop";
const INJECTED_VARBIT = "fossil_activity_sulliusceppoison";
const SPOTS = 6;

/** Wiki, "Main drops": rolled when the fossil table gives nothing. */
const FUNGUS_PERCENT = 9;
const CAP_PERCENT = 1;

/** Wiki, "Pre-roll drops" ({{FossilDropLines|fossil=5|numulite=12}}): chance per successful chop. */
const FOSSIL_FACTOR = 5;
const NUMULITE_CHANCE = (9 * FOSSIL_FACTOR) / 175;
const NUMULITE_MIN = 5;
const NUMULITE_MAX = 16;
const FOSSILS = [
  ["UNIDENTIFIED_SMALL_FOSSIL", 350],
  ["UNIDENTIFIED_MEDIUM_FOSSIL", 700],
  ["UNIDENTIFIED_LARGE_FOSSIL", 875],
  ["UNIDENTIFIED_RARE_FOSSIL", 3500],
];

// Recording 711 ticks 1856 and 4445.
const NEED_POISON = "You need fungicide and a mosquito proboscis to inject the poison further into the flesh of the sulliuscep.";
const INJECTED = "You inject the fungicide into the Sulliuscep with help of the proboscis - instantly killing it.";
const INJECT_SOUND = 1967;

let api = null;
let core = null;
let helpers = null;

/** Wiki cut chance chart, bronze to dragon, and the crystal axe's own row. */
const CUT_CHANCE = [[11, 55], [17, 85], [23, 115], [26, 131], [29, 147], [35, 177], [41, 208], [45, 228]];
const CRYSTAL_CUT_CHANCE = [48, 240];

/** The Woodcutting plugin's row: kept out of its TREES, whose yields are all logs. */
function buildTree(ItemIds) {
  return Object.freeze({
    name: TREE_NAME,
    noun: TREE_NAME,
    objectNames: [],
    requiredLevel: 65,
    xpReward: 127,
    logId: ItemIds.MUSHROOM,
    yieldName: "mushrooms",
    logMessage: "You get some mushrooms.",
    petBase: 343000,
    cutChance: CUT_CHANCE,
    crystalCutChance: CRYSTAL_CUT_CHANCE,
    actionTicks: 5,
    firstRollTicks: 4,
    multi: true,
    depleteChance: 16,
    // Wiki (Endless Harvest): sulliusceps are left out, so nothing but the inventory takes the yield.
    storage: false,
    // Ours: no Forestry group bonus, as the mushroom is each player's own. None is recorded.
    groupBonus: false,
    rollYield,
    onSuccess: markChopped,
    onFelled: growNext,
  });
}

function random() {
  return Math.random();
}

function grownSpot(player) {
  return player.getAttribute(GROWN_ATTRIBUTE) ?? 0;
}

function sendVarbit(player, name, value) {
  player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId(name), value);
}

/** The next spot grows for this player. */
function growNext(player) {
  const next = (grownSpot(player) + 1) % SPOTS;
  player.setAttribute(GROWN_ATTRIBUTE, next);
  sendVarbit(player, GROWN_VARBIT, next);
}

function setOnce(player, attribute, varbit) {
  if (player.getAttribute(attribute) === true) return;
  player.setAttribute(attribute, true);
  sendVarbit(player, varbit, 1);
}

function markChopped(player) {
  setOnce(player, CHOPPED_ATTRIBUTE, CHOPPED_VARBIT);
}

function restoreVarbits({ player }) {
  if (grownSpot(player) > 0) sendVarbit(player, GROWN_VARBIT, grownSpot(player));
  if (player.getAttribute(CHOPPED_ATTRIBUTE) === true) sendVarbit(player, CHOPPED_VARBIT, 1);
  if (player.getAttribute(INJECTED_ATTRIBUTE) === true) sendVarbit(player, INJECTED_VARBIT, 1);
}

/**
 * The fossil table's find, or null. A fossil Peter was told to hold back leaves the roll to the
 * mushroom table (Mod Ash, quoted on the Wiki: turning fossils off helps the other drops a little).
 */
function rollFossil(player) {
  const I = core.ItemIdentifiers;
  let draw = random();
  if (draw < NUMULITE_CHANCE) {
    return { itemId: I.NUMULITE, amount: NUMULITE_MIN + Math.floor(random() * (NUMULITE_MAX - NUMULITE_MIN + 1)) };
  }
  draw -= NUMULITE_CHANCE;
  // Content may make fossils commoner ("minigame:chance", a league fragment): `multiplier` times.
  const boost = { player, minigame: "fossil-island", kind: "fossil", multiplier: 1 };
  api.emitCustomEvent("minigame:chance", boost);
  for (const [key, outOf] of FOSSILS) {
    const chance = (FOSSIL_FACTOR * Math.max(1, boost.multiplier)) / outOf;
    if (draw >= chance) {
      draw -= chance;
      continue;
    }
    const drop = { player, itemId: I[key], blocked: false };
    api.emitCustomEvent("fossil-island:fossil-drop", drop);
    return drop.blocked ? null : { itemId: I[key], amount: 1 };
  }
  return null;
}

/** One chop's yield; `main` for the mushroom table, which has the line and counts for the tracker. */
function rollYield(player) {
  const find = rollFossil(player);
  if (find) return { ...find, main: false };
  const I = core.ItemIdentifiers;
  const roll = random() * 100;
  const itemId = roll < CAP_PERCENT ? I.SULLIUSCEP_CAP
    : roll < CAP_PERCENT + FUNGUS_PERCENT ? I.MORT_MYRE_FUNGUS
      : I.MUSHROOM;
  if (itemId === I.MUSHROOM) {
    // Content may keep the mushrooms out of the pack ("woodcutting:sulliuscep-mushroom", a league fragment).
    const mushroom = { player, blocked: false };
    api.emitCustomEvent("woodcutting:sulliuscep-mushroom", mushroom);
    if (mushroom.blocked) return { itemId, amount: 0, main: false };
  }
  return { itemId, amount: 1, main: true };
}

/** Whether this loc is a sulliuscep spot and, for this player, the grown one. */
function isGrownFor(player, object) {
  return core.ObjectDefinition.forPlayer(object.getId(), player)?.getName?.() === OBJECT_NAME;
}

function cut(event) {
  const { player, object } = event;
  if (isGrownFor(player, object)) helpers.startChopping(player, object, helpers.tree);
  event.handled = true;
}

/** The carried spray with the fewest charges left. Ids run from 10 charges to 0, so the next id has one fewer. */
function carriedSpray(player) {
  const I = core.ItemIdentifiers;
  for (let id = I.FUNGICIDE_SPRAY_1; id >= I.FUNGICIDE_SPRAY_10; id--) {
    const slot = player.getInventory().getItems().findIndex((item) => item?.getId() === id);
    if (slot >= 0) return { id, slot };
  }
  return null;
}

/** Wiki: "causes the current sulliuscep to die off and the next one to grow". */
function inject(event) {
  const { player, object } = event;
  event.handled = true;
  if (!isGrownFor(player, object)) return;
  helpers.stopChopping(player);
  const inventory = player.getInventory();
  const spray = carriedSpray(player);
  if (!spray || !inventory.contains(core.ItemIdentifiers.PROBOSCIS)) {
    player.getDialogueManager().startDialogues(
      new core.DialogueChainBuilder().add(new core.StatementDialogue(0, NEED_POISON)),
    );
    return;
  }
  inventory.deleteNumber(core.ItemIdentifiers.PROBOSCIS, 1);
  inventory.setItem(spray.slot, new core.Item(spray.id + 1, 1));
  inventory.refreshItems();
  player.sendMessage(INJECTED);
  player.getPacketSender().sendSoundEffect(INJECT_SOUND, 1, 0, 1);
  setOnce(player, INJECTED_ATTRIBUTE, INJECTED_VARBIT);
  growNext(player);
}

/** `woodcutting`: { tree, startChopping(player, object, tree), stopChopping(player) }. */
function attach(pluginApi, woodcutting) {
  api = pluginApi;
  core = pluginApi.core;
  helpers = woodcutting;
  pluginApi.persistAttribute(GROWN_ATTRIBUTE, 0);
  pluginApi.persistAttribute(CHOPPED_ATTRIBUTE, false);
  pluginApi.persistAttribute(INJECTED_ATTRIBUTE, false);
  pluginApi.onPlayerLogin(restoreVarbits);
  pluginApi.onObjectInteraction(OBJECT_NAME, { Cut: cut, Inject: inject });
}

module.exports = {
  attach,
  buildTree,
  _test: { rollYield, growNext, GROWN_ATTRIBUTE, CHOPPED_ATTRIBUTE, INJECTED_ATTRIBUTE, NEED_POISON, INJECTED },
};
