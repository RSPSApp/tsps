/**
 * Sins of the Father, the Blisterwood Arboretum and the new weapons (stages 102-120): the old note
 * on the shelves, the two valves, the tree, the hideout's silver sickle crate, the Lvl-3 Enchant of
 * the ruby sickle and the sickle and flail the logs make. RSProx captures local 101499 and 1140
 * ticks 21479-21933.
 *
 * Chopping is Woodcutting's own; this only refuses it until the water is right.
 *
 * Ours (not captured): the refusal for a wrong valve total, the knife still being needed for the
 * sickle, and the water-bucket line (the transcript's, unrecorded).
 */
const STAGE = require("./Stages.SinsOfTheFather");

const SHELVES_ID = 37999;
const VALVE_NORTH_ID = 37997; // +7 a turn
const VALVE_SOUTH_ID = 37998; // +4 a turn
const TREE_ID = 37989;
const CRATE_ID = 32575; // Old Man Ral's base

const OLD_NOTE_ID = 24682;
const SILVER_SICKLE_ID = 2963;
const RUBY_SICKLE_ID = 24693;
const ENCHANTED_RUBY_SICKLE_ID = 24695;
const LOGS_ID = 24691;
const SICKLE_ID = 24697;
const FLAIL_ID = 24699;
const IVANDIS_FLAIL_ID = 22398;
const EMERALD_SICKLE_ID = 22435;
const KNIFE_ID = 946;
const ENCHANT_TABLET_ID = 8018;
const BUCKET_OF_WATER_ID = 1929;

// Cache valve menu: script 217 writes the "set the valve to" options into 187:3.
const VALVE_MENU = 187;
const VALVE_MENU_CHOICES = 3;
const VALVE_MENU_SLOTS = 127;
const VALVE_MAIN_MODAL = (161 << 16) | 16;
const SCRIPT_MAINMODAL_OPEN = 2524;
const VALVE_SCRIPT_MENU = 217;
const VALVE_SCRIPT_RESTORE_INPUT = 2158;
const VALVE_PAUSE_BUTTON = 1;
const VALVE_MENU_UID = (VALVE_MENU << 16) | VALVE_MENU_CHOICES;
const SOUND_VALVE = 2372;

// The quest bits: the two 3-bit valve settings and the 6-bit gallons the note asks for.
const VALVE_NORTH_SHIFT = 20;
const VALVE_SOUTH_SHIFT = 23;
const GALLONS_SHIFT = 26;
// Captured totals: north 2-5 turns, south 2-4 (26, 29, 37, 40, 47 gallons).
const NORTH_TURNS = [2, 5];
const SOUTH_TURNS = [2, 4];

const SEQ_SICKLE = 1248;
const ENCHANT_SPELL = "Lvl-3 Enchant";
const SEQ_ENCHANT = 931;
const GFX_ENCHANT = 238;
const SOUND_ENCHANT = 146;
const SIDE_BUTTON_SWITCH_SCRIPT = 915; // the cast brings the spellbook back
const MAGIC_TAB = 6;

const noteLines = (gallons) => [
  "Sentinel Gortstein",
  "",
  "In case you're asked to look at that tree again, I've made some notes you may find useful.",
  "",
  "I've spent many days trying to remove the tree to no success. However, I've found that while the tree can't be killed, it can at least be weakened. Without the right amount of water, the bark of the tree will grow so hard that it will become impossible to chop logs or collect sap.",
  "",
  `There are two valves in the Arboretum that can be used to control how much water the tree receives. The northern one gives seven gallons of water per interval. The southern one gives four gallons of water per interval. For the tree to be healthy, it requires ${gallons} gallons of water.`,
  "",
  "Hopefully this information is of use to you.",
  "",
  "Sentinel Bloodmyre",
];

module.exports = function createSinsBlisterwood(api, { stageOf, advance, held, give, field, setField }) {
  const { Animation, DialogueChainBuilder, Graphic, ItemStatementDialogue, StatementDialogue } = api.core;
  const { openLongScroll } = require("../QuestRuntime");
  const valveMenus = new WeakMap();

  const chat = (player, dialogue) => player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(dialogue));
  const itemBox = (player, itemId, text) => chat(player, new ItemStatementDialogue(0, itemId, text));
  const roll = ([min, max]) => min + Math.floor(Math.random() * (max - min + 1));
  const between = (stage, from, to) => stage >= from && stage < to;

  function requiredGallons(player) {
    const stored = field(player, GALLONS_SHIFT, 6);
    if (stored > 0) return stored;
    const gallons = 7 * roll(NORTH_TURNS) + 4 * roll(SOUTH_TURNS);
    setField(player, GALLONS_SHIFT, 6, gallons);
    return gallons;
  }

  const waterTotal = (player) => 7 * field(player, VALVE_NORTH_SHIFT, 3) + 4 * field(player, VALVE_SOUTH_SHIFT, 3);

  // ---------------------------------------------------------------- the note

  /** 106 and 108 on the same tick. */
  function searchShelves(event) {
    const { player, objectId } = event;
    if (objectId !== SHELVES_ID || stageOf(player) < STAGE.ARBORETUM) return false;
    event.handled = true;
    if (held(player, OLD_NOTE_ID)) {
      player.sendMessage("You search the shelves but find nothing else of interest.");
      return true;
    }
    if (!give(player, OLD_NOTE_ID, 1)) return true;
    if (stageOf(player) < STAGE.NOTE_FOUND) {
      advance(player, STAGE.SHELVES_SEARCHED);
      advance(player, STAGE.NOTE_FOUND);
    }
    itemBox(player, OLD_NOTE_ID, "You find an old note on the shelves.");
    return true;
  }

  function readNote(event) {
    const { player, itemId } = event;
    if (itemId !== OLD_NOTE_ID || stageOf(player) < STAGE.ARBORETUM) return false;
    openLongScroll(player, "", noteLines(requiredGallons(player)));
    return true;
  }

  // ---------------------------------------------------------------- the valves

  function closeValveMenu(player) {
    if (!valveMenus.has(player)) return;
    valveMenus.delete(player);
    const sender = player.getPacketSender();
    sender.closeSubInterface(VALVE_MAIN_MODAL);
    sender.sendInterfaceScript(VALVE_SCRIPT_RESTORE_INPUT);
    player.setInterfaceId(-1);
  }

  function valveMenuClosed({ player, interfaceId }) {
    if (interfaceId !== VALVE_MENU || !valveMenus.has(player)) return;
    valveMenus.delete(player);
    player.getPacketSender().sendInterfaceScript(VALVE_SCRIPT_RESTORE_INPUT);
    player.setInterfaceId(-1);
  }

  function turnValve(event) {
    const { player, objectId } = event;
    if (objectId !== VALVE_NORTH_ID && objectId !== VALVE_SOUTH_ID) return false;
    if (stageOf(player) < STAGE.ARBORETUM) return false;
    event.handled = true;
    if (stageOf(player) < STAGE.VALVES_TURNED) advance(player, STAGE.VALVES_TURNED);
    const shift = objectId === VALVE_NORTH_ID ? VALVE_NORTH_SHIFT : VALVE_SOUTH_SHIFT;
    const current = field(player, shift, 3);
    const options = [];
    for (let value = 0; value <= 5; value++) options.push(value === current ? `${value} (current)` : String(value));
    options.push("(Cancel)");
    valveMenus.set(player, { shift });
    const sender = player.getPacketSender();
    sender.sendInterfaceScript(SCRIPT_MAINMODAL_OPEN, [-1, -1]);
    player.setInterfaceId(VALVE_MENU);
    sender.sendSubInterface(VALVE_MAIN_MODAL, VALVE_MENU, 0);
    sender.sendClientScript(VALVE_SCRIPT_MENU, "What would you like to set the valve to?", options.join("|"), 0);
    sender.sendInterfaceFlagsRange(VALVE_MENU_UID, 0, VALVE_MENU_SLOTS, VALVE_PAUSE_BUTTON);
    return true;
  }

  function chooseValve(event) {
    const { player } = event;
    const buttonId = Number(event.buttonId ?? 0);
    if ((event.groupId ?? (buttonId >>> 16)) !== VALVE_MENU
      || (event.childId ?? (buttonId & 0xffff)) !== VALVE_MENU_CHOICES) return;
    const pending = player && valveMenus.get(player);
    if (!pending) return;
    const choice = Number(event.action);
    if (!Number.isInteger(choice) || choice < 0 || choice > 6) return;
    event.handled = true;
    closeValveMenu(player);
    if (choice === 6) return;
    setField(player, pending.shift, 3, choice);
    player.getPacketSender().sendSound(SOUND_VALVE, 255, 0);
    chat(player, new StatementDialogue(0, `You set the valve to ${choice}.`));
  }

  // ---------------------------------------------------------------- the tree

  /** "woodcutting:validate-tree": the right water weakens the tree (112); until then it cannot be cut. */
  function validateTree(request) {
    const { player, object } = request;
    if (object?.getId?.() !== TREE_ID) return;
    const stage = stageOf(player);
    if (!between(stage, STAGE.ARBORETUM, STAGE.TREE_WEAKENED)) return;
    if (waterTotal(player) !== requiredGallons(player)) {
      request.allow = false;
      player.sendMessage("The tree is too dry to cut. You should set the valves by the entrance.");
      return;
    }
    advance(player, STAGE.TREE_WEAKENED);
  }

  function pourWater(event) {
    if (event.objectId !== TREE_ID || event.itemId !== BUCKET_OF_WATER_ID || event.handled) return;
    event.handled = true;
    event.player.sendMessage("You pour water onto the tree. It doesn't do anything though.");
  }

  // ---------------------------------------------------------------- the weapons

  const crafting = (player) => between(stageOf(player), STAGE.LOGS_GIVEN, STAGE.FLAIL);

  /** The hideout crate; true once handled. */
  function searchCrate(event) {
    const { player } = event;
    if (event.objectId !== CRATE_ID || stageOf(player) < STAGE.LOGS_GIVEN) return false;
    event.handled = true;
    if (!held(player, SILVER_SICKLE_ID) && give(player, SILVER_SICKLE_ID, 1)) {
      itemBox(player, SILVER_SICKLE_ID, "You take a blessed silver sickle from the crate.");
    }
    return true;
  }

  function enchanted(player) {
    player.getInventory().deleteNumber(RUBY_SICKLE_ID, 1);
    player.getInventory().adds(ENCHANTED_RUBY_SICKLE_ID, 1);
    player.sendMessage("You enchant the ruby sickle.");
  }

  /** "magic:enchant-item": the spell's own runes, level and XP (1140 tick 21903). */
  function enchantSickle(event) {
    const { player, spell, spellName, itemId } = event;
    if (itemId !== RUBY_SICKLE_ID || spellName !== ENCHANT_SPELL || !crafting(player)) return;
    event.handled = true;
    if (!held(player, RUBY_SICKLE_ID) || !spell.canCast(player, true)) return;
    player.getPacketSender().sendClientScript(SIDE_BUTTON_SWITCH_SCRIPT, MAGIC_TAB);
    player.performAnimation(new Animation(SEQ_ENCHANT));
    player.performGraphic(new Graphic(GFX_ENCHANT, 0, 92));
    player.getPacketSender().sendSound(SOUND_ENCHANT, 255, 0);
    enchanted(player);
    player.getSkillManager().addExperiences(api.core.Skill.MAGIC, spell.baseExperience());
  }

  function confirm(player, title, make) {
    api.sendMultiChatboxPrompt(player, title, "Yes.", () => make(), "No.", () => {});
  }

  function makeSickle(player) {
    if (!held(player, LOGS_ID) || !held(player, ENCHANTED_RUBY_SICKLE_ID) || !crafting(player)) return;
    player.getInventory().deleteNumber(LOGS_ID, 1);
    player.getInventory().deleteNumber(ENCHANTED_RUBY_SICKLE_ID, 1);
    player.getInventory().adds(SICKLE_ID, 1);
    player.performAnimation(new Animation(SEQ_SICKLE));
    itemBox(player, SICKLE_ID, "You combine the components into a blisterwood sickle.");
  }

  /** 120 on the "Yes." tick; the flail's emerald sickle comes back (1140 tick 21933). */
  function makeFlail(player) {
    if (!held(player, SICKLE_ID) || !held(player, IVANDIS_FLAIL_ID) || !crafting(player)) return;
    player.getInventory().deleteNumber(SICKLE_ID, 1);
    player.getInventory().deleteNumber(IVANDIS_FLAIL_ID, 1);
    player.getInventory().adds(FLAIL_ID, 1);
    player.getInventory().adds(EMERALD_SICKLE_ID, 1);
    advance(player, STAGE.FLAIL);
    itemBox(player, FLAIL_ID, "You combine the components into a blisterwood flail.");
  }

  function useItems(event) {
    const { player, usedItemId, usedWithItemId } = event;
    if (!player || event.handled) return;
    const pair = new Set([usedItemId, usedWithItemId]);
    const both = (a, b) => pair.has(a) && pair.has(b);
    if (!crafting(player)) return;
    if (both(ENCHANT_TABLET_ID, RUBY_SICKLE_ID)) {
      event.handled = true;
      player.getInventory().deleteNumber(ENCHANT_TABLET_ID, 1);
      enchanted(player);
    } else if (both(LOGS_ID, ENCHANTED_RUBY_SICKLE_ID)) {
      event.handled = true;
      if (!held(player, KNIFE_ID)) {
        player.sendMessage("You need a knife to carve the blisterwood.");
        return;
      }
      confirm(player, "Craft a blisterwood sickle?", () => makeSickle(player));
    } else if (both(SICKLE_ID, IVANDIS_FLAIL_ID)) {
      event.handled = true;
      confirm(player, "Create a blisterwood flail?", () => makeFlail(player));
    }
  }

  api.onObjectInteraction("Shelves", { Search: searchShelves });
  api.onObjectInteraction("Valve", { Turn: turnValve });
  api.onInterfaceActionClick(chooseValve);
  api.onCustomEvent("interface:closed", valveMenuClosed);
  api.onCustomEvent("woodcutting:validate-tree", validateTree);
  api.onItemOnObject(pourWater, { noted: false });
  api.onItemOnItem(useItems);
  api.onItemAction("Old note", { Read: readNote });
  api.onCustomEvent("magic:enchant-item", enchantSickle);
  api.onPlayerLogout(({ player }) => valveMenus.delete(player));

  return { searchCrate };
};
