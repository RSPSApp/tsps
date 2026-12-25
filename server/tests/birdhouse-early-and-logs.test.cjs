// Run after `yarn build`: node --test tests/birdhouse-early-and-logs.test.cjs
// Wiki (Bird house trapping): emptying a bird house before it is ready gives a warning, saves the clockwork and loses
// the house, its seeds and its catch; with several kinds of logs, Reset asks which to use. Real packets, real plugins,
// cache and map: the bird house by Fossil Island's Mushroom Meadow, clicked by its own options.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const Birdhouses = require("../plugins/skills/hunter/Birdhouses.Hunter");

const SPACE = 30565, TILE = [3677, 3882], BESIDE = [3677, 3881, 0], OAK = 1, YEW = 6;
const MENU = "Which logs would you like to use?";
const MINUTE = 60_000;
let core, I, Skill;

before(async () => {
  await h.setup([TILE]);
  core = h.core;
  I = core.ItemIdentifiers;
  Skill = core.Skill;
});
after(() => h.teardown());

const count = (f, id) => f.player.getInventory().getAmount(id);
const house = (f) => f.player.getAttribute(Birdhouses.ATTRIBUTE)?.[SPACE];
const texts = (f) => f.messages.map((message) => String(message.text).replace(/<[^>]*>/g, ""));
const xp = (f) => f.player.getSkillManager().getExperience(Skill.HUNTER);

/** An account beside the space, with `state` standing on it (`left`: ms until it is ready). */
function actor(t, { items = [], tier = OAK, left = null, hunter = 99, crafting = 99 } = {}) {
  const f = h.actor(t, { at: BESIDE });
  for (const [skill, level] of [[Skill.HUNTER, hunter], [Skill.CRAFTING, crafting]]) {
    f.player.getSkillManager().setMaxLevels(skill, level);
    f.player.getSkillManager().setCurrentLevel(skill, level, false);
  }
  for (const [id, amount = 1] of items) f.player.getInventory().adds(id, amount);
  if (left !== null) f.player.setAttribute(Birdhouses.ATTRIBUTE, { [SPACE]: { tier, seeds: 10, filled: Date.now() - Birdhouses.DURATION + left } });
  Birdhouses.sync({ player: f.player }, true);
  t.mock.method(core.ItemOnGroundManager, "registerLocation", (_player, item) => { f.floor.push([item.getId(), item.getAmount()]); });
  f.floor = [];
  h.ticks(f, 2);
  f.messages.length = 0;
  return f;
}

/** Clicks an option of what stands on the space now, as the client numbers it. */
async function click(f, option) {
  const state = house(f);
  const value = state ? 1 + state.tier * 3 + Birdhouses.status(state) : 0;
  const shown = core.CacheDefinitions.getObject(core.CacheDefinitions.getObject(SPACE).transforms[value]);
  const clickType = shown.actions.findIndex((action) => action === option) + 1;
  assert.ok(clickType > 0, `${option} in ${JSON.stringify(shown.actions)}`);
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await f.connection.dispatch([{ type: "object_option", id: SPACE, x: TILE[0], y: TILE[1], clickType }]);
  h.ticks(f, 2);
}

/** The two-option menu that is up, or null. */
function menu(f) {
  const current = f.player.getDialogueManager().getCurrent();
  return current instanceof core.OptionDialogue ? current : null;
}

/** The packet that picks an option of it. */
function choice(f, option) {
  const index = menu(f).getOptions().indexOf(option) + 1;
  assert.ok(index > 0, `${option} in ${JSON.stringify(menu(f).getOptions())}`);
  return { type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: index };
}

/** Continues the warning's item box to its menu. */
async function toMenu(f) {
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (f.player.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 }]);
  h.tick(f);
  return menu(f);
}

/** Continues the warning's box to its menu, then picks. */
async function answer(f, option) {
  assert.match(h.shown(f)?.text ?? "", /won't be ready for another/);
  await toMenu(f);
  await f.connection.dispatch([choice(f, option)]);
  h.tick(f);
}

async function pick(f, logs) {
  const logsMenu = f.player.getCreationMenu();
  assert.equal(logsMenu?.getTitle(), MENU);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | (15 + logsMenu.getItems().indexOf(logs)), childIndex: 1 }]);
  h.tick(f);
}

test("Empty before the 50 minutes are up warns; Yes saves the clockwork and loses the house, its seeds and its catch", async (t) => {
  const f = actor(t, { left: 20 * MINUTE });
  const before = xp(f);
  await click(f, "Empty");
  assert.match(h.shown(f).text, /^The birdhouse won't be ready for another 20 minutes\./);
  assert.ok(house(f), "the warning alone changes nothing");
  await answer(f, "Empty it.");
  h.ticks(f, 3);
  assert.equal(house(f), undefined);
  assert.equal(count(f, I.CLOCKWORK), 1);
  assert.equal(count(f, I.FEATHER), 0);
  assert.deepEqual(f.floor, [], "no meat");
  assert.equal(xp(f), before, "no Hunter XP");
});

test("No, or walking away from the warning, leaves the house as it was", async (t) => {
  const f = actor(t, { left: 20 * MINUTE });
  const standing = house(f);
  await click(f, "Empty");
  await answer(f, "No, leave it.");
  h.ticks(f, 3);
  assert.equal(house(f), standing);
  await click(f, "Empty");
  await toMenu(f);
  f.player.moveTo(new core.Location(3677, 3870, 0));
  h.ticks(f, 2);
  if (menu(f)) await f.connection.dispatch([choice(f, "Empty it.")]);
  h.ticks(f, 3);
  assert.equal(house(f), standing);
  assert.equal(count(f, I.CLOCKWORK), 0);
});

test("a house that gets ready while the warning stands is emptied with its catch", async (t) => {
  const f = actor(t, { left: 5 * MINUTE });
  await click(f, "Empty");
  house(f).filled -= 6 * MINUTE;
  const before = xp(f);
  await answer(f, "Empty it.");
  h.ticks(f, 3);
  assert.equal(house(f), undefined);
  assert.ok(count(f, I.FEATHER) >= 30);
  assert.ok(xp(f) > before);
});

test("a ready house is emptied with no warning", async (t) => {
  const f = actor(t, { left: 0 });
  await click(f, "Empty");
  h.ticks(f, 3);
  assert.equal(h.shown(f), null);
  assert.equal(house(f), undefined);
  assert.ok(count(f, I.FEATHER) >= 30);
});

test("Reset with two kinds of logs asks which, and builds with the one picked, not the best", async (t) => {
  const f = actor(t, { left: 0, items: [[I.HAMMER], [I.CHISEL], [I.OAK_LOGS, 2], [I.YEW_LOGS, 2]] });
  await click(f, "Reset");
  assert.ok(house(f), "nothing happens before the pick");
  assert.deepEqual(f.player.getCreationMenu().getItems(), [I.OAK_LOGS, I.YEW_LOGS]);
  await pick(f, I.OAK_LOGS);
  h.ticks(f, 8);
  assert.deepEqual({ tier: house(f)?.tier, seeds: house(f)?.seeds }, { tier: OAK, seeds: 0 });
  assert.equal(count(f, I.OAK_LOGS), 1);
  assert.equal(count(f, I.YEW_LOGS), 2);
  assert.equal(count(f, I.CLOCKWORK), 0, "the old house's clockwork went into the new one");
});

test("closing the menu leaves the house and the logs alone", async (t) => {
  const f = actor(t, { left: 0, items: [[I.HAMMER], [I.CHISEL], [I.OAK_LOGS], [I.YEW_LOGS]] });
  const standing = house(f);
  await click(f, "Reset");
  assert.ok(f.player.getCreationMenu());
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(f, 5);
  assert.equal(house(f), standing);
  assert.equal(count(f, I.OAK_LOGS) + count(f, I.YEW_LOGS), 2);
});

test("only logs the player can build with are listed; one kind is used without asking", async (t) => {
  const items = [[I.HAMMER], [I.CHISEL], [I.LOGS], [I.OAK_LOGS], [I.YEW_LOGS]];
  const low = actor(t, { left: 0, items, hunter: 20, crafting: 20 });
  await click(low, "Reset");
  assert.deepEqual(low.player.getCreationMenu().getItems(), [I.LOGS, I.OAK_LOGS]);

  const one = actor(t, { left: 0, items: [[I.HAMMER], [I.CHISEL], [I.YEW_LOGS]] });
  await click(one, "Reset");
  h.ticks(one, 8);
  assert.equal(one.player.getCreationMenu() ?? null, null);
  assert.equal(house(one)?.tier, YEW);
});

test("Build with two kinds of logs asks too; logs gone by the pick build nothing", async (t) => {
  const kit = [[I.HAMMER], [I.CHISEL], [I.CLOCKWORK], [I.OAK_LOGS], [I.YEW_LOGS]];
  const f = actor(t, { items: kit });
  await click(f, "Build");
  await pick(f, I.OAK_LOGS);
  h.ticks(f, 8);
  assert.equal(house(f)?.tier, OAK);
  assert.equal(count(f, I.YEW_LOGS), 1);

  const late = actor(t, { items: kit });
  await click(late, "Build");
  late.player.getInventory().deleteNumber(I.OAK_LOGS, 1);
  await pick(late, I.OAK_LOGS);
  h.ticks(late, 8);
  assert.equal(house(late), undefined);
  assert.equal(count(late, I.YEW_LOGS), 1, "the other logs are not used instead");
  assert.equal(count(late, I.CLOCKWORK), 1);
});

test("Reset before it is ready warns first, then asks for the logs and rebuilds without the catch", async (t) => {
  const f = actor(t, { left: 20 * MINUTE, items: [[I.HAMMER], [I.CHISEL], [I.OAK_LOGS], [I.YEW_LOGS]] });
  const before = xp(f);
  await click(f, "Reset");
  await answer(f, "Empty it.");
  await pick(f, I.YEW_LOGS);
  h.ticks(f, 8);
  assert.deepEqual({ tier: house(f)?.tier, seeds: house(f)?.seeds }, { tier: YEW, seeds: 0 });
  assert.equal(count(f, I.FEATHER), 0);
  assert.equal(xp(f), before);
  assert.deepEqual(f.floor, []);
});

test("a full pack: the early Empty drops the clockwork, the early Reset keeps it for the new house", async (t) => {
  const filler = [[I.HAMMER], [I.CHISEL], [I.YEW_LOGS], [I.BRONZE_BAR, 25]];
  const f = actor(t, { left: 20 * MINUTE, items: filler });
  assert.equal(f.player.getInventory().isFull(), true);
  await click(f, "Empty");
  await answer(f, "Empty it.");
  h.ticks(f, 3);
  assert.deepEqual(f.floor, [[I.CLOCKWORK, 1]]);

  const again = actor(t, { left: 20 * MINUTE, items: filler });
  await click(again, "Reset");
  await answer(again, "Empty it.");
  h.ticks(again, 8);
  assert.equal(house(again)?.tier, YEW);
  assert.deepEqual(again.floor, []);
});

test("Reset puts down a carried bird house first, ready or early, without asking for logs", async (t) => {
  for (const left of [0, 20 * MINUTE]) {
    for (const logs of [[], [[I.OAK_LOGS], [I.MAPLE_LOGS]]]) {
      const f = actor(t, { left, items: [[I.HAMMER], [I.CHISEL], [I.YEW_BIRD_HOUSE], ...logs] });
      await click(f, "Reset");
      if (left) await answer(f, "Empty it.");
      assert.equal(f.player.getCreationMenu(), null);
      h.ticks(f, 8);
      assert.deepEqual({ tier: house(f)?.tier, seeds: house(f)?.seeds }, { tier: YEW, seeds: 0 });
      assert.deepEqual([count(f, I.YEW_BIRD_HOUSE), count(f, I.CLOCKWORK), ...logs.map(([id]) => count(f, id))], [0, 1, ...logs.map(() => 1)]);
    }
  }
});

test("Reset with a carried bird house and a full pack gives the clockwork back once", async (t) => {
  const f = actor(t, { left: 20 * MINUTE, items: [[I.YEW_BIRD_HOUSE], [I.BRONZE_BAR, 27]] });
  await click(f, "Reset");
  await answer(f, "Empty it.");
  h.ticks(f, 8);
  assert.equal(house(f)?.tier, YEW);
  assert.deepEqual([count(f, I.CLOCKWORK), f.floor], [1, []]);
});

test("Reset passes over a carried bird house above the player's Hunter level", async (t) => {
  const f = actor(t, { left: 0, hunter: 20, items: [[I.HAMMER], [I.CHISEL], [I.YEW_BIRD_HOUSE], [I.OAK_LOGS]] });
  await click(f, "Reset");
  h.ticks(f, 8);
  assert.deepEqual([house(f)?.tier, count(f, I.YEW_BIRD_HOUSE)], [OAK, 1]);
});

test("Build passes over a carried bird house above the player's Hunter level, and refuses it without logs", async (t) => {
  const f = actor(t, { hunter: 20, items: [[I.HAMMER], [I.CHISEL], [I.CLOCKWORK], [I.YEW_BIRD_HOUSE]] });
  await click(f, "Build");
  assert.equal(texts(f).at(-1), "You do not have a birdhouse with the required hunter level to build here.");
  f.player.getInventory().add(new h.core.Item(I.OAK_LOGS, 1), true);
  await click(f, "Build");
  h.ticks(f, 8);
  assert.deepEqual([house(f)?.tier, count(f, I.YEW_BIRD_HOUSE)], [OAK, 1]);
});

test("a carried bird house dropped during a Reset asks about the logs instead of taking the best", async (t) => {
  for (const left of [0, 20 * MINUTE]) {
    const f = actor(t, { left, items: [[I.HAMMER], [I.CHISEL], [I.YEW_BIRD_HOUSE], [I.OAK_LOGS], [I.MAPLE_LOGS]] });
    await click(f, "Reset");
    if (left) await answer(f, "Empty it.");
    f.player.getInventory().deleteNumber(I.YEW_BIRD_HOUSE, 1);
    h.ticks(f, 6);
    assert.ok(f.player.getCreationMenu(), "the logs menu is open");
    assert.deepEqual([count(f, I.CLOCKWORK), count(f, I.OAK_LOGS), count(f, I.MAPLE_LOGS)], [1, 1, 1]);
  }
});

test("two clicks on one warning's answer give one clockwork", async (t) => {
  const f = actor(t, { left: 20 * MINUTE });
  await click(f, "Empty");
  await toMenu(f);
  const packet = choice(f, "Empty it.");
  await f.connection.dispatch([packet, packet]);
  h.ticks(f, 4);
  assert.equal(count(f, I.CLOCKWORK), 1);
  assert.deepEqual(texts(f).filter((text) => text.startsWith("You dismantle the birdhouse")).length, 1);
});
