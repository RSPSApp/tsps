// God books: pages, Check and Preach, against the messages, menu, timing and special energy cost of an
// rsprox recording (Armadyl and Zaros books). Fakes stand in for the player, inventory and task queue.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");

const plugin = require("../plugins/items/GodBooks.plugin");
const { checkPages, addPage, preach, missingText, pagesOf, PAGES_ATTRIBUTE, MESSAGES } = plugin._test;

const ARMADYL = { damaged: 12609, complete: 12610, pages: [12617, 12618, 12619, 12620] };
const ZAROS = { damaged: 12611, complete: 12612, pages: [12621, 12622, 12623, 12624] };
const SARADOMIN_BOOK = 3839;
const SERMON_TICKS = [1, 3, 6];
const BUSY_VARBIT = 12393;
const PREACH_ARMADYL = 7154;

const tasks = [];
const prompts = [];
const itemActions = new Map();
const itemOnItem = [];
const events = [];
class Item { constructor(id, amount) { this.id = id; this.amount = amount; } }
class CountdownTask { constructor(owner, ticks, run) { this.ticks = ticks; this.run = run; } }
const api = new Proxy({
  core: {
    Item,
    CountdownTask,
    Animation: class { constructor(id) { this.id = id; } },
    CombatSpecial: { ensureRestoreTask: (player) => player.restores++, updateBar: (player) => player.bars++ },
    TaskManager: { submit: (task) => tasks.push(task) },
    DialogueChainBuilder: class { add(...entries) { this.entries = entries; return this; } },
    StatementDialogue: class { constructor(index, text) { this.text = text; } },
    EndDialogue: class {},
  },
  emitCustomEvent: (name, payload) => events.push([name, payload]),
  onItemAction: (name, actions) => itemActions.set(name, actions),
  onItemOnItem: (page, book, handler) => itemOnItem.push([page, book, handler]),
  sendMultiChatboxPrompt: (player, title, ...pairs) => prompts.push({ player, title, pairs }),
}, { get: (target, key) => target[key] ?? (() => {}) });

before(() => {
  plugin.register(api);
  plugin._test.initialize(api);
});

function fakePlayer(inventoryIds, special = 100) {
  const attributes = { [PAGES_ATTRIBUTE]: 0 };
  const slots = inventoryIds.map((id) => new Item(id, 1));
  const player = {
    restores: 0, bars: 0, messages: [], boxes: [], chat: [], animations: [], varbits: [], special,
    getAttribute: (key) => attributes[key],
    setAttribute: (key, value) => { attributes[key] = value; },
    sendMessage(text) { this.messages.push(text); },
    getSpecialPercentage() { return this.special; },
    decrementSpecialPercentage(value) { this.special = Math.max(0, this.special - value); },
    forceChat(text) { this.chat.push(text); },
    performAnimation(animation) { this.animations.push(animation.id); },
    getPacketSender: () => ({ sendVarbit: (id, value) => player.varbits.push([id, value]) }),
    getDialogueManager: () => ({ startDialogues: (chain) => player.boxes.push(chain.entries[0].text) }),
    getEquipment: () => ({ getAmount: (id) => (player.worn ?? []).filter((w) => w === id).length }),
    getInventory: () => ({
      getAmount: (id) => slots.filter((slot) => slot?.id === id).length,
      deleteAtSlot: (slot) => { slots[slot] = null; },
      setItem: (slot, item) => { slots[slot] = item; return { refreshItems() {} }; },
    }),
    slots,
  };
  return player;
}

function use(player, pageId, pageSlot, bookId, bookSlot) {
  return addPage({ player, usedItemId: pageId, usedItemSlot: pageSlot, usedWithItemId: bookId, usedWithItemSlot: bookSlot });
}

test("Check lists the pages placed and missing, one sentence per line", () => {
  const player = fakePlayer([ARMADYL.damaged, ARMADYL.pages[1]]);
  checkPages({ player, itemId: ARMADYL.damaged });
  assert.equal(player.boxes[0], missingText(0));
  assert.equal(player.boxes[0], "The first page is missing.<br>The second page is missing.<br>The third page is missing.<br>The fourth page is missing.");
  use(player, ARMADYL.pages[1], 1, ARMADYL.damaged, 0);
  use(player, ARMADYL.pages[2], 2, ARMADYL.damaged, 0);
  assert.equal(missingText(pagesOf(player, { index: 4 })),
    "The first page is missing.<br>The second page has been placed.<br>The third page has been placed.<br>The fourth page is missing.");
});

test("Check ignores items that are not a god's damaged book", () => {
  assert.equal(checkPages({ player: fakePlayer([]), itemId: 995 }), false);
});

test("adding a page uses it up and says so; the same page twice keeps it", () => {
  const player = fakePlayer([ARMADYL.damaged, ARMADYL.pages[1], ARMADYL.pages[1]]);
  use(player, ARMADYL.pages[1], 1, ARMADYL.damaged, 0);
  assert.deepEqual(player.messages, [MESSAGES.added]);
  assert.equal(player.slots[1], null);
  use(player, ARMADYL.pages[1], 2, ARMADYL.damaged, 0);
  assert.equal(player.messages.at(-1), MESSAGES.already);
  assert.equal(player.slots[2].id, ARMADYL.pages[1], "the repeated page stays in the inventory");
});

test("a page from another god's set is refused and kept", () => {
  const player = fakePlayer([ZAROS.damaged, ARMADYL.pages[1]]);
  use(player, ARMADYL.pages[1], 1, ZAROS.damaged, 0);
  assert.deepEqual(player.messages, [MESSAGES.foreign]);
  assert.equal(player.slots[1].id, ARMADYL.pages[1]);
});

test("the fourth page completes the book in its slot and clears the pages", () => {
  const player = fakePlayer([ZAROS.damaged, ...ZAROS.pages]);
  ZAROS.pages.forEach((page, index) => use(player, page, index + 1, ZAROS.damaged, 0));
  assert.deepEqual(player.messages.slice(-2), [MESSAGES.added, MESSAGES.complete]);
  assert.equal(player.slots[0].id, ZAROS.complete);
  assert.ok(player.slots.slice(1).every((slot) => slot === null));
  const again = fakePlayer([ZAROS.damaged, ZAROS.pages[0]]);
  use(again, ZAROS.pages[0], 1, ZAROS.damaged, 0);
  assert.equal(again.messages[0], MESSAGES.added, "pages are tracked per player");
});

test("every god book and damaged book is registered", () => {
  for (const name of ["Holy book", "Unholy book", "Book of Balance", "Book of War", "Book of Law", "Book of Darkness"]) {
    assert.equal(typeof itemActions.get(name)?.Preach, "function", `${name} has Preach`);
    assert.equal(itemActions.get(name).Read, itemActions.get(name).Preach, `${name} worn Read preaches`);
  }
  assert.equal(typeof itemActions.get("Damaged book")?.Check, "function");
  assert.equal(itemOnItem.length, 24, "four pages for each of six gods");
});

test("Preach without 25% special energy says so and opens nothing", () => {
  const player = fakePlayer([ARMADYL.complete], 24);
  prompts.length = 0;
  preach({ player, itemId: ARMADYL.complete });
  assert.deepEqual(player.messages, [MESSAGES.noSpecial]);
  assert.equal(prompts.length, 0);
});

test("Preach opens the four-passage menu; a passage animates, speaks in three beats and pays on the last line", () => {
  const player = fakePlayer([ARMADYL.complete], 100);
  prompts.length = 0;
  tasks.length = 0;
  preach({ player, itemId: ARMADYL.complete });
  const [{ title, pairs }] = prompts;
  assert.equal(title, "Select a relevant passage");
  assert.deepEqual(pairs.filter((entry) => typeof entry === "string"), ["Wedding Ceremony", "Last Rites", "Blessings", "Preach"]);
  assert.equal(player.special, 100, "choosing nothing costs nothing");

  pairs[0 + 1](player); // Wedding Ceremony
  assert.deepEqual(player.animations, [PREACH_ARMADYL]);
  assert.deepEqual(player.varbits, [[BUSY_VARBIT, 1]]);
  assert.deepEqual(tasks.map((task) => task.ticks), SERMON_TICKS);
  tasks.forEach((task, index) => {
    task.run();
    assert.equal(player.chat.length, index + 1);
    assert.equal(player.special, index === tasks.length - 1 ? 75 : 100, "paid with the last line");
    if (index === tasks.length - 1) assert.deepEqual([player.restores, player.bars], [1, 1], "restore started, orb sent");
  });
  assert.equal(player.chat[2], "I now pronounce you united in the law of Armadyl.");
  assert.deepEqual(player.varbits.at(-1), [BUSY_VARBIT, 0]);
});

test("a two-line passage speaks twice and pays on the second", () => {
  const player = fakePlayer([ARMADYL.complete], 100);
  prompts.length = 0;
  tasks.length = 0;
  preach({ player, itemId: ARMADYL.complete });
  prompts[0].pairs[5](player); // Blessings
  assert.deepEqual(tasks.map((task) => task.ticks), [1, 3]);
  tasks.forEach((task) => task.run());
  assert.deepEqual(player.chat, ["For thy task is lawful...", "May the blessing of Armadyl be upon thee."]);
  assert.equal(player.special, 75);
});

test("the fourth page tells Jossik's plugin the book is complete", () => {
  const player = fakePlayer([ZAROS.damaged, ...ZAROS.pages]);
  events.length = 0;
  ZAROS.pages.forEach((page, index) => use(player, page, index + 1, ZAROS.damaged, 0));
  assert.deepEqual(events.map(([name, payload]) => [name, payload.itemId]), [["jossik:book-completed", ZAROS.complete]]);
});

test("Preach is ignored while a sermon runs, and picking a passage re-checks energy and book", () => {
  const player = fakePlayer([ARMADYL.complete], 25);
  prompts.length = 0;
  tasks.length = 0;
  preach({ player, itemId: ARMADYL.complete });
  const pick = prompts[0].pairs[1];
  pick(player);
  pick(player);
  assert.equal(tasks.length, 3, "the second pick starts nothing");
  prompts.length = 0;
  preach({ player, itemId: ARMADYL.complete });
  assert.equal(prompts.length, 0, "no new menu mid-sermon");
  tasks.forEach((task) => task.run());
  assert.equal(player.special, 0);
  preach({ player, itemId: ARMADYL.complete });
  assert.equal(player.messages.at(-1), MESSAGES.noSpecial);

  const drained = fakePlayer([ARMADYL.complete], 100);
  prompts.length = 0;
  tasks.length = 0;
  preach({ player: drained, itemId: ARMADYL.complete });
  drained.special = 0;
  prompts[0].pairs[1](drained);
  assert.equal(tasks.length, 0);
  assert.equal(drained.messages.at(-1), MESSAGES.noSpecial);
  const lost = fakePlayer([ARMADYL.complete], 100);
  prompts.length = 0;
  preach({ player: lost, itemId: ARMADYL.complete });
  lost.slots[0] = null;
  prompts[0].pairs[1](lost);
  assert.equal(tasks.length, 0, "no book, no sermon");
});

const ORNAMENTED_BOOKS = new Map([
  [26496, ["Holy book (or)", 9403]],
  [26498, ["Unholy book (or)", 9404]],
  [26488, ["Book of Balance (or)", 9405]],
  [26494, ["Book of War (or)", 9414]],
  [26492, ["Book of Law (or)", 9440]],
  [26490, ["Book of Darkness (or)", 9441]],
]);

test("every ornamented god book has Preach and Read, and a worn ornamented book preaches with its own animation", () => {
  for (const [id, [name, preachSequence]] of ORNAMENTED_BOOKS) {
    assert.equal(typeof itemActions.get(name)?.Preach, "function", `${name} Preach`);
    assert.equal(itemActions.get(name)?.Read, itemActions.get(name)?.Preach, `${name} worn Read`);
    const player = fakePlayer([], 100);
    player.worn = [id];
    prompts.length = 0;
    tasks.length = 0;
    preach({ player, itemId: id });
    assert.equal(prompts.length, 1, `${name} opens its passage menu`);
    assert.deepEqual(prompts[0].pairs.filter((entry) => typeof entry === "string"), ["Wedding Ceremony", "Last Rites", "Blessings", "Preach"]);
    prompts[0].pairs[1](player);
    assert.deepEqual(player.animations, [preachSequence], `${name} plays the ornamented book's preach animation`);
    assert.ok(tasks.length >= 2, `${name} starts its sermon`);
    tasks.forEach((task) => task.run());
    assert.equal(player.special, 75, `${name} pays 25%`);
    assert.equal(player.messages.includes(MESSAGES.noSpecial), false);
  }
});

test("preaching from an ornamented book uses its animation even when the plain book is carried, and the plain one keeps its own", () => {
  const player = fakePlayer([ARMADYL.complete, 26492], 100);
  prompts.length = 0;
  tasks.length = 0;
  preach({ player, itemId: 26492 });
  prompts[0].pairs[1](player);
  assert.deepEqual(player.animations, [9440], "Book of Law (or)");
  tasks.forEach((task) => task.run());
  const plain = fakePlayer([ARMADYL.complete], 100);
  prompts.length = 0;
  tasks.length = 0;
  preach({ player: plain, itemId: ARMADYL.complete });
  prompts[0].pairs[1](plain);
  assert.deepEqual(plain.animations, [PREACH_ARMADYL], "plain Book of Law");
});
