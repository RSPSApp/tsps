// Run after `yarn build`: node --test tests/redirection-and-scroll-options.test.cjs
// Item options that did nothing: a scroll of redirection (used on a house tablet, and Refund), Trollheim's Revert,
// the clothes pouch blueprint's Craft and the impling scroll's Toggle-view.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");

const TILE = [3222, 3230], PURO = [2591, 4320];
const POINTS = "nightmare-zone:points";
const TOWNS = [["Rimmington", 1], ["Taverley", 10], ["Pollnivneach", 20], ["Hosidius", 25], ["Rellekka", 30], ["Aldarin", 35],
  ["Brimhaven", 40], ["Yanille", 50], ["Prifddinas", 70], ["Trollheim", 1]];
const WALK = { type: "move", worldX: TILE[0] + 1, worldY: TILE[1], modifierFlags: 0, run: false };
const OVERLAY = (161 << 16) | 8, II_SCROLL = 157;
let core, I, menu;
const quests = new Set();
before(async () => {
  let api;
  ({ core, api } = await World.start([TILE, PURO], { questsDone: false }));
  api.onCustomEvent("quest:is-complete", (request) => { request.complete = quests.has(request.key); });
  I = core.ItemIdentifiers;
  menu = core.CacheDefinitions.getInterfaceId("menu");
});
after(() => World.stop());

const has = (it, id) => it.getInventory().getAmount(id);
const names = (it) => it.getInventory().getValidItems().map((item) => `${item.getAmount()} ${item.getDefinition().getName()}`).sort();
function level(it, skill, value) { it.getSkillManager().setMaxLevels(core.Skill[skill], value, false).setCurrentLevel(core.Skill[skill], value, false); }
function holding(t, items, tile = TILE) {
  const it = World.player(t, tile);
  for (const [id, amount] of items) it.getInventory().adds(id, amount);
  return it;
}
async function click(it, id, option) { await World.clickItem(it, id, option); World.tick(1); }
async function use(it, id, on) {
  const slot = (item) => it.getInventory().getSlotForItemId(item);
  await World.send(it, { type: "inventory_use_on", slot: slot(id), itemId: id, target: { kind: "inventory", slot: slot(on), itemId: on } });
  World.tick(1);
}
async function redirect(it, town) {
  await use(it, I.SCROLL_OF_REDIRECTION, I.TELEPORT_TO_HOUSE);
  await World.click(it, menu, 3, TOWNS.findIndex(([name]) => name === town));
  World.tick(1);
}

test("a scroll turns one house tablet into each town's, at its level and no lower", async (t) => {
  for (const key of ["children_of_the_sun", "eadgars_ruse", "song_of_the_elves"]) quests.add(key);
  for (const [town, needed] of TOWNS) {
    const it = holding(t, [[I.SCROLL_OF_REDIRECTION, 2], [I.TELEPORT_TO_HOUSE, 2]]);
    if (needed > 1) {
      level(it, "CONSTRUCTION", needed - 1);
      await redirect(it, town);
      assert.deepEqual(names(it), ["2 Scroll of Redirection", "2 Teleport to house"], town);
    }
    level(it, "CONSTRUCTION", needed);
    await redirect(it, town);
    assert.deepEqual(names(it), [`1 ${town} teleport`, "1 Scroll of Redirection", "1 Teleport to house"].sort(), town);
  }
});

test("Aldarin, Trollheim and Prifddinas need their quests, and nothing is used up without them", async (t) => {
  quests.clear();
  const it = holding(t, [[I.SCROLL_OF_REDIRECTION, 1], [I.TELEPORT_TO_HOUSE, 1]]);
  level(it, "CONSTRUCTION", 99);
  for (const town of ["Aldarin", "Trollheim", "Prifddinas"]) {
    await redirect(it, town);
    assert.deepEqual(names(it), ["1 Scroll of Redirection", "1 Teleport to house"], town);
    assert.match(it.messages.at(-1), /^You need to have completed /);
  }
});

test("a full pack keeps both, a slot freed by either stack is enough, and a scroll gone before the pick makes nothing", async (t) => {
  const it = holding(t, [[I.SCROLL_OF_REDIRECTION, 2], [I.TELEPORT_TO_HOUSE, 2], [I.BONES, 26]]);
  await redirect(it, "Rimmington");
  assert.equal(has(it, I.SCROLL_OF_REDIRECTION), 2);
  it.getInventory().deleteNumber(I.TELEPORT_TO_HOUSE, 1);
  await redirect(it, "Rimmington");
  assert.deepEqual(names(it).filter((name) => !/Bones/.test(name)), ["1 Rimmington teleport", "1 Scroll of Redirection"]);
  const gone = holding(t, [[I.SCROLL_OF_REDIRECTION, 1], [I.TELEPORT_TO_HOUSE, 1]]);
  await use(gone, I.SCROLL_OF_REDIRECTION, I.TELEPORT_TO_HOUSE);
  gone.getInventory().deleteNumber(I.SCROLL_OF_REDIRECTION, 1);
  await World.click(gone, menu, 3, 0);
  World.tick(1);
  assert.deepEqual(names(gone), ["1 Teleport to house"]);
});

// rsprox.net 2919 tick 3648.
const ROWS = ["Rimmington - no requirement", "Taverley - level 10 Construction", "Pollnivneach - level 20 Construction",
  "Hosidius - level 25 Construction", "Rellekka - level 30 Construction", "Aldarin - level 35 Construction",
  "Brimhaven - level 40 Construction", "Yanille - level 50 Construction", "Prifddinas - level 70 and Song of the Elves",
  "Trollheim - Eadgar's Ruse"];

test("the menu is the recorded one, and the chat gets its typing back when it closes", async (t) => {
  const it = holding(t, [[I.SCROLL_OF_REDIRECTION, 1], [I.TELEPORT_TO_HOUSE, 1]]);
  const sender = it.getPacketSender(), scripts = [];
  for (const name of ["sendClientScript", "sendInterfaceScript"]) {
    const send = sender[name].bind(sender);
    sender[name] = (id, ...args) => { scripts.push([id, ...args]); return send(id, ...args); };
  }
  await use(it, I.SCROLL_OF_REDIRECTION, I.TELEPORT_TO_HOUSE);
  assert.deepEqual(scripts.filter(([id]) => id === 217), [[217, 1, "House Tablets", ROWS.join("|")]]);
  assert.ok(!scripts.some(([id]) => id === 2158));
  sender.sendInterfaceRemoval();
  assert.ok(scripts.some(([id]) => id === 2158));
});

test("walking away forgets the menu, so a later menu's pick spends nothing", async (t) => {
  const it = holding(t, [[I.SCROLL_OF_REDIRECTION, 1], [I.TELEPORT_TO_HOUSE, 1]]);
  await use(it, I.SCROLL_OF_REDIRECTION, I.TELEPORT_TO_HOUSE);
  await World.send(it, WALK);
  World.tick(2);
  assert.notDeepEqual([it.getLocation().getX(), it.getLocation().getY()], TILE, "walked");
  it.getPacketSender().sendInterface(menu); // as a spirit tree opens its own
  await World.click(it, menu, 3, 0);
  World.tick(1);
  assert.deepEqual(names(it), ["1 Scroll of Redirection", "1 Teleport to house"]);
});

test("Refund asks for the whole stack, and only Yes exchanges what is held then", async (t) => {
  const it = holding(t, [[I.SCROLL_OF_REDIRECTION, 15]]);
  it.setAttribute(POINTS, 10);
  const state = () => [has(it, I.SCROLL_OF_REDIRECTION), it.getAttribute(POINTS)];
  const answer = async (row) => { await World.send(it, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: row }); World.tick(1); };
  await click(it, I.SCROLL_OF_REDIRECTION, "Refund");
  assert.deepEqual(state(), [15, 10], "nothing before the answer");
  await answer(2);
  assert.deepEqual(state(), [15, 10], "No");
  await click(it, I.SCROLL_OF_REDIRECTION, "Refund");
  it.getInventory().deleteNumber(I.SCROLL_OF_REDIRECTION, 5);
  await answer(1);
  assert.deepEqual(state(), [0, 7760]);
  it.getInventory().adds(I.SCROLL_OF_REDIRECTION, 2);
  it.setAttribute(POINTS, 2147483647 - 1000);
  await click(it, I.SCROLL_OF_REDIRECTION, "Refund");
  await answer(1);
  assert.equal(has(it, I.SCROLL_OF_REDIRECTION), 2, "kept when the points would pass the cap");
});

test("Trollheim's tablet reverts as the others do", async (t) => {
  const trollheim = core.CacheDefinitions.getObjId("nzone_teletab_trollheim");
  const tablet = holding(t, [[trollheim, 1]]);
  await click(tablet, trollheim, "Revert");
  assert.deepEqual(names(tablet), ["1 Teleport to house"]);
});

test("the blueprint's Craft makes the clothes pouch, and asks for leather without any", async (t) => {
  const it = holding(t, [[I.CLOTHES_POUCH_BLUEPRINT, 1], [I.NEEDLE, 1], [I.THREAD, 5]]);
  level(it, "CRAFTING", 50);
  level(it, "WOODCUTTING", 50);
  await click(it, I.CLOTHES_POUCH_BLUEPRINT, "Craft");
  assert.equal(it.messages.at(-1), "You need some leather to make that.");
  it.getInventory().adds(I.LEATHER, 1);
  await click(it, I.CLOTHES_POUCH_BLUEPRINT, "Craft");
  World.tick(4);
  assert.deepEqual([has(it, I.CLOTHES_POUCH), has(it, I.CLOTHES_POUCH_BLUEPRINT), has(it, I.LEATHER)], [1, 0, 0]);
});

test("the impling scroll's view opens and closes in Puro-Puro only, and closes on leaving", async (t) => {
  const view = (it) => it.getPacketSender().getSubInterfaceAt(OVERLAY)?.groupId;
  const outside = holding(t, [[I.IMPLING_SCROLL, 1]]);
  await click(outside, I.IMPLING_SCROLL, "Toggle-view");
  assert.notEqual(view(outside), II_SCROLL);
  const it = holding(t, [[I.IMPLING_SCROLL, 1]], PURO);
  World.tick(1);
  await click(it, I.IMPLING_SCROLL, "Toggle-view");
  assert.equal(view(it), II_SCROLL);
  await click(it, I.IMPLING_SCROLL, "Toggle-view");
  assert.notEqual(view(it), II_SCROLL);
  await click(it, I.IMPLING_SCROLL, "Toggle-view");
  it.moveTo(new core.Location(...TILE, 0));
  World.tick(2);
  assert.notEqual(view(it), II_SCROLL);
});
