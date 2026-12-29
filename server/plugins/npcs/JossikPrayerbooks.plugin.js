/** Jossik's salvaged prayerbooks: Wiki Jossik; cache horror_prayerbooks (302), scripts 1251/1253.
 * Recording 4255 rev239 tick66 opens Rewards with if1..if6 before interface302.
 * He stands still, turned to the player, for as long as it is open (4255 ticks 62-95, rsprox.com c3e72485 tick 6310).
 * Page assembly is separate; owned completed books establish completion for future reclaims.
 */
const QuestRuntime = require("../quests/QuestRuntime");
const godBooks = require("../items/data/god-books.json");
const INTERFACE = 302;
const TARGET = "Jossik's salvaged prayerbooks";
const UNLOCKED_ATTRIBUTE = "jossik:unlocked-books";
const COMPLETED_ATTRIBUTE = "jossik:completed-books";
const PRICE = 5000;
// Cache script1251 order: Saradomin, Guthix, Zamorak, Bandos, Armadyl, Ancient.
const BOOKS = [[3839, 3840], [3843, 3844], [3841, 3842], [12607, 12608], [12609, 12610], [12611, 12612]];
const COMPLETE_FORMS = new Map(Object.values(godBooks.gods).map(god => [god.complete,
  [god.complete, ...(god.ornamented ?? []).map(form => form.id)],
]));
const BUTTONS = [3, 4, 5, 6, 7, 8].map(child => (INTERFACE << 16) | child);
const pending = new WeakMap();
const sessions = new WeakMap();
/** The Jossik each player with the prayerbooks open is seen by. */
const watchers = new WeakMap();
let api;

function questComplete(player) {
  return QuestRuntime.getRegisteredQuests().find(quest => quest.key === "horror_from_the_deep")?.isComplete(player) === true;
}
function owns(player, id) {
  return [player.getInventory(), player.getEquipment(), ...player.getBanks()].some(container => (container?.getAmount(id) ?? 0) > 0);
}
function learnOwnedBooks(player) {
  let unlocked = Number(player.getAttribute(UNLOCKED_ATTRIBUTE) ?? 0) & 63;
  let completed = Number(player.getAttribute(COMPLETED_ATTRIBUTE) ?? 0) & 63;
  BOOKS.forEach(([damaged, full], index) => {
    const bit = 1 << index;
    if (COMPLETE_FORMS.get(full).some(id => owns(player, id))) completed |= bit;
    if (owns(player, damaged) || (completed & bit)) unlocked |= bit;
  });
  player.setAttribute(UNLOCKED_ATTRIBUTE, unlocked);
  player.setAttribute(COMPLETED_ATTRIBUTE, completed);
  return { unlocked, completed };
}
function refresh(player) {
  const { unlocked, completed } = learnOwnedBooks(player);
  BOOKS.forEach(([damaged], index) => {
    const bit = 1 << index;
    const state = completed & bit ? 3 : !(unlocked & bit) ? 0 : owns(player, damaged) ? 2 : 1;
    player.getPacketSender().sendConfig(261 + index, state);
  });
}
function eligible(player) {
  const request = { player, claimed: false };
  api.emitCustomEvent("jossik:book-status", request);
  return player.isRegistered() && questComplete(player) && request.claimed;
}
function samePlace(player, context) {
  return player.getPrivateArea() === context.area && player.getLocation().equals(context.location);
}
function open(player, npc) {
  if (!eligible(player)) return;
  refresh(player);
  player.getPacketSender().sendInterface(INTERFACE);
  letGo(player);
  if (npc) {
    npc.getMovementQueue().reset();
    npc.setMobileInteraction(player);
    watchers.set(player, npc);
  }
  sessions.set(player, { location: player.getLocation().clone(), area: player.getPrivateArea() });
}
/** He turns away and walks on, unless he has turned to someone else since. */
function letGo(player) {
  const npc = watchers.get(player);
  watchers.delete(player);
  if (npc?.getInteractingMobile() === player) npc.setMobileInteraction(null);
}
function closed({ player, interfaceId }) {
  if (interfaceId === INTERFACE) letGo(player);
}
function rewards({ player, npc }) {
  if (!eligible(player)) return false;
  open(player, npc);
  return true;
}
function dialogueAction(event) {
  if (event.handled || event.npcId !== api.core.NpcIdentifiers.JOSSIK || event.action !== "open_interface" || event.target !== TARGET) return;
  event.handled = true;
  event.end = true;
  const { player, npc } = event;
  if (!eligible(player)) return;
  const context = { location: player.getLocation().clone(), area: player.getPrivateArea() };
  pending.set(player, context);
  api.core.TaskManager.submit(new api.core.CountdownTask(player, 1, () => {
    if (pending.get(player) !== context) return;
    pending.delete(player);
    if (!samePlace(player, context) || player.getForceMovement() != null || player.getDialogueManager().isActive() || player.getInterfaceId() >= 0) return;
    open(player, npc);
  }));
}
function interrupted({ player }) {
  pending.delete(player);
  sessions.delete(player);
}
function loggedOut(event) {
  interrupted(event);
  letGo(event.player);
}
function firstBook({ player, itemId }) {
  const index = BOOKS.findIndex(([damaged]) => damaged === itemId);
  if (index < 0) return;
  player.setAttribute(UNLOCKED_ATTRIBUTE, (Number(player.getAttribute(UNLOCKED_ATTRIBUTE) ?? 0) & 63) | (1 << index));
}
function bookCompleted({ player, itemId }) {
  const index = BOOKS.findIndex(([, full]) => full === itemId);
  if (index < 0) return;
  const bit = 1 << index;
  player.setAttribute(UNLOCKED_ATTRIBUTE, (Number(player.getAttribute(UNLOCKED_ATTRIBUTE) ?? 0) & 63) | bit);
  player.setAttribute(COMPLETED_ATTRIBUTE, (Number(player.getAttribute(COMPLETED_ATTRIBUTE) ?? 0) & 63) | bit);
}
function chooseBook(event) {
  const { player, buttonId } = event;
  const index = (buttonId & 65535) - 3;
  const context = sessions.get(player);
  if ((buttonId >>> 16) !== INTERFACE || index < 0 || index >= BOOKS.length || (event.opId ?? event.action) !== 1) return false;
  if (!context || !eligible(player) || player.getInterfaceId() !== INTERFACE || !samePlace(player, context)) return false;
  const { unlocked, completed } = learnOwnedBooks(player);
  const bit = 1 << index;
  const [damaged, full] = BOOKS[index];
  const inventory = player.getInventory();
  if (!(completed & bit) && owns(player, damaged)) {
    // rsprox 930073 ticks 2561 and 2728 (rev 243).
    player.sendMessage("You already have an incomplete copy of that book.");
    refresh(player);
    return true;
  }
  const fee = unlocked & bit ? 0 : PRICE;
  if (inventory.getAmount(api.core.ItemIdentifiers.COINS) < fee) {
    // rsprox 930073 ticks 2555-2560 (rev 243).
    player.sendMessage("Jossik charges 5,000 coins for the books that he salvages.");
    refresh(player);
    return true;
  }
  if (inventory.getFreeSlots() < 1 && !(fee > 0 && inventory.getAmount(api.core.ItemIdentifiers.COINS) === fee)) {
    player.sendMessage("You need an open inventory space to take the book.");
    refresh(player);
    return true;
  }
  if (fee) inventory.deleteNumber(api.core.ItemIdentifiers.COINS, fee);
  inventory.adds(completed & bit ? full : damaged, 1);
  player.setAttribute(UNLOCKED_ATTRIBUTE, unlocked | bit);
  refresh(player);
  return true;
}

module.exports = {
  name: "JossikPrayerbooks",
  members: true,
  description: "Jossik's prayerbook unlocks and reclaims after Horror from the Deep.",
  register(pluginApi) {
    api = pluginApi;
    pluginApi.persistAttribute(UNLOCKED_ATTRIBUTE, 0);
    pluginApi.persistAttribute(COMPLETED_ATTRIBUTE, 0);
    pluginApi.onNpcInteraction("Jossik", { Rewards: rewards });
    pluginApi.onCustomEvent("npc-dialogue:action", dialogueAction);
    pluginApi.onCustomEvent("jossik:book-claimed", firstBook);
    pluginApi.onCustomEvent("jossik:book-completed", bookCompleted);
    pluginApi.onCustomEvent("player:interaction-cleared", interrupted);
    pluginApi.onCustomEvent("player:world-input", interrupted);
    pluginApi.onCustomEvent("interface:closed", closed);
    pluginApi.onPlayerLogout(loggedOut);
    pluginApi.onInterfaceActionButton(BUTTONS, chooseBook);
  },
};
