/**
 * The six god books. A damaged book takes the god's four pages (an item on it; each page is
 * kept per player, not in the book), Check lists which are placed in a message box, and the fourth completes the
 * book (and tells Jossik's plugin, so a lost complete book can be reclaimed). A complete book can Preach: a menu of four passages, the player's animation, the
 * passage said overhead in three beats, and 25% special energy paid with the last line (the orb updates and
 * the restore starts). Preach is the inventory option, Read the worn one. Messages, menu, line timing and the cost are from an rsprox recording of the Armadyl and
 * Zaros books (plugins/items/data/god-books.json); the other gods follow the same pattern.
 */
const data = require("./data/god-books.json");

const BOOK_COMPLETED_EVENT = "jossik:book-completed";
const PAGES_ATTRIBUTE = "god-books:pages";
const BITS_PER_GOD = 4;
const FULL_PAGES = 0b1111;
const BUSY_VARBIT = 12393;
const SPECIAL_COST = 25;
const PASSAGE_MENU_TITLE = "Select a relevant passage";
const ORDINALS = ["first", "second", "third", "fourth"];
/** Ticks after choosing a passage that each of its lines is said; the last also pays and ends the sermon. */
const LINE_TICKS = [1, 3, 6];

const MESSAGES = {
  added: "You add the page to the book.",
  complete: "The book is now complete!",
  already: "You have already added this page to the book.",
  foreign: "This page does not appear to come from this book.",
  noSpecial: "You do not have enough Special Energy to preach.",
};

let core;
let pluginApi;
/** Players mid-sermon: a second Preach is ignored until the last line. */
// The task key of each player's running sermon: tasks are cancelled by key, so one sermon's lines
// can be dropped (a logout, a rowboat) without leaving Preach blocked.
const sermons = new WeakMap();
const gods = Object.entries(data.gods).map(([name, god], index) => ({ name, index, ...god }));
const godByDamaged = new Map(gods.map((god) => [god.damaged, god]));
const ornamentedForms = (god) => god.ornamented ?? [];
/** Every complete form of a god's book, the plain one and its Shattered Relics ornamented ones: its god and preach animation. */
const formByComplete = new Map(gods.flatMap((god) => [
  [god.complete, { god, preachSequence: god.preachSequence }],
  ...ornamentedForms(god).map((form) => [form.id, { god, preachSequence: form.preachSequence }]),
]));
const completeIds = (god) => [god.complete, ...ornamentedForms(god).map((form) => form.id)];
const godByPage = new Map(gods.flatMap((god) => god.pages.map((id, page) => [id, { god, page }])));

function initialize(api) {
  core = api.core;
  pluginApi = api;
}

function pagesOf(player, god) {
  return (player.getAttribute(PAGES_ATTRIBUTE) >> (god.index * BITS_PER_GOD)) & FULL_PAGES;
}

function setPages(player, god, pages) {
  const shift = god.index * BITS_PER_GOD;
  const others = player.getAttribute(PAGES_ATTRIBUTE) & ~(FULL_PAGES << shift);
  player.setAttribute(PAGES_ATTRIBUTE, others | (pages << shift));
}

function missingText(pages) {
  return ORDINALS.map((ordinal, page) => `The ${ordinal} page ${pages & (1 << page) ? "has been placed" : "is missing"}.`).join("<br>");
}

function messageBox(player, text) {
  const { DialogueChainBuilder, StatementDialogue, EndDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text), new EndDialogue(1)));
}

/** Check on a damaged book: the pages placed and missing, in a message box (recorded; the chat line is the box's own echo). */
function checkPages({ player, itemId }) {
  const god = godByDamaged.get(itemId);
  if (!god) return false;
  messageBox(player, missingText(pagesOf(player, god)));
  return true;
}

/** A god's page on a damaged book. */
function addPage({ player, usedItemId, usedItemSlot, usedWithItemId, usedWithItemSlot }) {
  const pageIsUsed = godByPage.has(usedItemId);
  const { god, page } = godByPage.get(pageIsUsed ? usedItemId : usedWithItemId) ?? {};
  const bookId = pageIsUsed ? usedWithItemId : usedItemId;
  const bookSlot = pageIsUsed ? usedWithItemSlot : usedItemSlot;
  const pageSlot = pageIsUsed ? usedItemSlot : usedWithItemSlot;
  if (!god || !godByDamaged.has(bookId)) return false;
  if (god.damaged !== bookId) {
    player.sendMessage(MESSAGES.foreign);
    return true;
  }
  const pages = pagesOf(player, god);
  if (pages & (1 << page)) {
    player.sendMessage(MESSAGES.already);
    return true;
  }
  const inventory = player.getInventory();
  inventory.deleteAtSlot(pageSlot, 1);
  player.sendMessage(MESSAGES.added);
  if ((pages | (1 << page)) !== FULL_PAGES) {
    setPages(player, god, pages | (1 << page));
    return true;
  }
  setPages(player, god, 0);
  inventory.setItem(bookSlot, new core.Item(god.complete, 1)).refreshItems();
  player.sendMessage(MESSAGES.complete);
  pluginApi.emitCustomEvent(BOOK_COMPLETED_EVENT, { player, itemId: god.complete });
  return true;
}

/** Preach on a complete book: the passage menu, once there is special energy to pay. */
function preach({ player, itemId }) {
  const form = formByComplete.get(itemId);
  if (!form) return false;
  const { god, preachSequence } = form;
  if (sermons.has(player)) return true;
  if (player.getSpecialPercentage() < SPECIAL_COST) {
    player.sendMessage(MESSAGES.noSpecial);
    return true;
  }
  const choices = Object.keys(god.passages).flatMap((passage) => [
    passage,
    (chosen) => sermon(god, passage, chosen, preachSequence),
  ]);
  pluginApi.sendMultiChatboxPrompt(player, PASSAGE_MENU_TITLE, ...choices);
  return true;
}

function ownsBook(player, god) {
  return completeIds(god).some((id) => player.getInventory().getAmount(id) > 0 || player.getEquipment().getAmount(id) > 0);
}

/** The animation at once (the ornamented book's own when preached from it), then the passage's lines; the last one pays the special energy. */
function sermon(god, passage, player, preachSequence = god.preachSequence) {
  if (sermons.has(player) || !ownsBook(player, god)) return;
  if (player.getSpecialPercentage() < SPECIAL_COST) {
    player.sendMessage(MESSAGES.noSpecial);
    return;
  }
  const key = {};
  sermons.set(player, key);
  const sender = player.getPacketSender();
  const lines = god.passages[passage];
  player.performAnimation(new core.Animation(preachSequence));
  sender.sendVarbit(BUSY_VARBIT, 1);
  lines.forEach((line, index) => {
    const last = index === lines.length - 1;
    core.TaskManager.submit(new core.CountdownTask(key, LINE_TICKS[index], () => {
      player.forceChat(line);
      if (!last) return;
      player.decrementSpecialPercentage(SPECIAL_COST);
      core.CombatSpecial.ensureRestoreTask(player);
      core.CombatSpecial.updateBar(player);
      sermons.delete(player);
      sender.sendVarbit(BUSY_VARBIT, 0);
    }));
  });
}

/** A sermon's lines are dropped with the player's tasks; forget it so Preach works again. */
function stopSermon({ player }) {
  const key = sermons.get(player);
  if (key) core.TaskManager.cancelTasks(key);
  sermons.delete(player);
}

module.exports = {
  name: "GodBooks",
  description: "Adding pages to the damaged god books, checking which are missing, and preaching from the complete books.",
  members: true,
  _test: { stopSermon, initialize, checkPages, addPage, preach, sermon, missingText, pagesOf, PAGES_ATTRIBUTE, MESSAGES },
  register(api) {
    api.onServerStartup(initialize.bind(null, api));
    api.persistAttribute(PAGES_ATTRIBUTE, 0);
    api.onPlayerLogout(stopSermon);
    api.onItemAction("Damaged book", { Check: checkPages });
    for (const god of gods) {
      api.onItemAction(god.bookName, { Preach: preach, Read: preach });
      for (const form of ornamentedForms(god)) {
        api.onItemAction(form.name, { Preach: preach, Read: preach });
      }
      for (let page = 1; page <= god.pages.length; page++) api.onItemOnItem(`${god.pageName} ${page}`, "Damaged book", addPage);
    }
  },
};
