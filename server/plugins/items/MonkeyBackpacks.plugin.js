"use strict";

/**
 * The Monkey from the Crash Site Cavern's crate (docs/scenery-search.md) and the six it can become: Transform and Lap-count. Wiki:
 * Monkey (Monkey Madness II), revision 15419191 (the laps each needs, and that only transforming fills the collection log), and its
 * transcript, revision 15004494 (every line here). No recording has either option. Release is DestroyItem's prompt, with the Wiki's
 * note in data/destroy-notes.json.
 *
 * Ours: the menu is the client's shared list, as for the metamorphic pets, with the items' names in the order of their laps. Picking
 * the one it already is does nothing, and there is no way back to the plain monkey: the Wiki names none.
 */
const BASE = "mm2_monkey";
/** obj gameval -> laps of the Ape Atoll Agility Course, in the menu's order. */
const FORMS = [["mm2_monkey_karamja", 100], ["mm2_monkey_zombie", 250], ["mm2_monkey_maniacal", 500], ["mm2_monkey_skeleton", 1000],
  ["mm2_monkey_kruk", 1500], ["mm2_monkey_awowogei", 2000]];
const COURSE = "ape-atoll";
const TITLE = "Select a Monkey Transformation";
const MENU = 187, MENU_ROWS = (MENU << 16) | 3, MENU_SCRIPT = 217, MODAL_OPEN_SCRIPT = 2524;

let api = null;
/** player -> the inventory item the open menu is for */
const menus = new WeakMap();

const idOf = (name) => api.core.CacheDefinitions.getObjId(name);
const nameOf = (itemId) => api.core.ItemDefinition.forId(itemId).getName();
const isMonkey = (itemId) => itemId === idOf(BASE) || FORMS.some(([name]) => idOf(name) === itemId);
const number = (value) => value.toLocaleString("en-US");

function lapsOf(player) {
  const request = { player, course: COURSE, laps: 0 };
  api.emitCustomEvent("agility:lap-count", request);
  return request.laps;
}

function lapCount({ player, itemId }) {
  if (!isMonkey(itemId)) return false;
  player.sendMessage(`<col=ff0000>You've completed ${number(lapsOf(player))} laps of the Ape Atoll Agility Course.</col>`);
}

function transform({ player, item, itemId }) {
  if (!isMonkey(itemId)) return false;
  const laps = lapsOf(player);
  if (laps < FORMS[0][1]) {
    const { DialogueChainBuilder, StatementDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, `You need to complete ${FORMS[0][1]} `
      + `laps of the Ape Atoll agility course to transform your monkey, so far you've completed <col=ef1020>${laps}</col>`)));
    return;
  }
  const sender = player.getPacketSender();
  sender.sendInterfaceRemoval();
  sender.sendClientScript(MODAL_OPEN_SCRIPT, -1, -1).sendInterface(MENU);
  sender.sendClientScript(MENU_SCRIPT, TITLE, FORMS.map(([name]) => nameOf(idOf(name))).join("|"), 1);
  sender.sendInterfaceFlagsRange(MENU_ROWS, 0, FORMS.length - 1, 1);
  menus.set(player, item);
}

function pick(event) {
  const { player } = event, item = menus.get(player);
  if (event.buttonId !== MENU_ROWS || !item) return;
  const form = FORMS[event.slot ?? event.action];
  if (!form) return;
  event.handled = true;
  player.getPacketSender().sendInterfaceRemoval();
  const [name, needed] = form, itemId = idOf(name), missing = needed - lapsOf(player);
  if (missing > 0) {
    player.sendMessage(`<col=ff0000>You need to complete ${number(missing)} more laps to use this transformation.</col>`);
    return;
  }
  const inventory = player.getInventory();
  if (!inventory.getItems().includes(item) || !isMonkey(item.getId()) || item.getId() === itemId) return;
  item.setId(itemId);
  inventory.refreshItems();
  api.emitCustomEvent("collection-log:obtain", { player, itemId, amount: 1 });
}

module.exports = {
  name: "MonkeyBackpacks",
  description: "The Monkey Madness II monkey's Transform into its six Ape Atoll Agility Course forms, and its Lap-count.",
  register(pluginApi) {
    api = pluginApi;
    for (const name of new Set([BASE, ...FORMS.map(([form]) => form)].map((each) => nameOf(idOf(each))))) {
      api.onItemAction(name, { Transform: transform, "Lap-count": lapCount });
    }
    api.onInterfaceActionClick(pick);
    // The list menu is shared (teleports, rings): a closed one must not keep claiming clicks.
    api.onCustomEvent("interface:closed", ({ player, interfaceId }) => {
      if (interfaceId === MENU) menus.delete(player);
    });
  },
};
