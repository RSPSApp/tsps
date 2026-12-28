// Run after `yarn build`: node --test tests/blood-moon-castle-clocks.test.cjs
//
// The Blood Moon Rises: the dining room's two grandfather clocks (rsprox 239/04288 ticks 3316-4206). The hands are turned in
// the clock window (963) and the client is told what each clock shows. Real quest plugin, player, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const Q = "quest.the_blood_moon_rises.";
const SMALL = 33744, LARGE = 33745, SCROLL = 33746, EMBLEM = 33732;
const WEST = [61656, [2344, 7372]], EAST = [61657, [2350, 7372]], FIREPLACE = [61662, [2346, 7372]];
/** Where the hands lie, and an open tile beside each. */
const SHELVES = { id: 61752, at: [2323, 7386], from: [2324, 7386, 0] }, CRATE = { id: 61751, at: [2466, 7370], from: [2467, 7370, 0] };
const CLOCK = 963, MAP = 964, BIG = 10, BIG_BACK = 11, SMALL_ON = 14, SMALL_BACK = 15;

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[2346, 7371], [2323, 7386], [2466, 7370]], { definitions: true });
});
after(() => h.teardown());

const sent = (f, id) => f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === id).at(-1)?.args[1];
const opened = (f, id) => f.player.getInterfaceId() === id;
const has = (f, id) => f.player.getInventory().getAmount(id);
const turn = async (f, childId, times) => {
  for (let i = 0; i < times; i++) {
    h.PM.emitInterfaceActionClick({ player: f.player, groupId: CLOCK, childId, buttonId: (CLOCK << 16) | childId, action: 1 });
  }
};
const actor = (t, clocks, items) => h.actor(t, { at: [2346, 7371, 0], stage: 40, items,
  attributes: { [`${Q}castle-native-stage`]: 71, ...(clocks ? { [`${Q}castle-clocks`]: clocks } : {}) } });
const fit = async (f, [objectId, [x, y]], itemId) => {
  await h.dispatch(f, { type: "item_on_object", itemId, slot: itemId === SMALL ? 0 : 1, widgetId: h.core.Inventory.INTERFACE_ID, objectId, x, y });
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  assert.match(JSON.stringify(h.shown(f)), /You replace the missing clock hand\./);
  await h.continueLine(f);
  assert.match(JSON.stringify(h.shown(f)), /Change the time on the clock\?/);
  await h.choose(f, "Yes.");
};

test("both clocks are fitted, set and open the fireplace", async (t) => {
  const f = actor(t, null, [SMALL, LARGE, SCROLL]);
  await h.clickObject(f, ...WEST);
  assert.match(JSON.stringify(h.shown(f)), /the small hand is missing\./);

  await fit(f, WEST, SMALL);
  assert.equal(has(f, SMALL), 0);
  assert.equal(sent(f, 15509), 1, "the client draws the fitted hand");
  assert.equal(sent(f, 15520), 0, "the window shows the west clock");
  assert.ok(opened(f, CLOCK));
  await turn(f, BIG_BACK, 1);
  assert.equal(sent(f, 15514), 11);
  await turn(f, SMALL_BACK, 3);
  assert.equal(sent(f, 15513), 9);

  await h.clickObject(f, ...FIREPLACE);
  await h.choose(f, "Search the fireplace.");
  assert.equal(has(f, EMBLEM), 0, "one clock is not enough");

  await fit(f, EAST, LARGE);
  assert.equal(sent(f, 15510), 1);
  assert.equal(sent(f, 15520), 1, "the window shows the east clock");
  await turn(f, BIG, 12);
  assert.equal(sent(f, 15517), 0, "twelve turns come full circle");
  await turn(f, SMALL_ON, 4);
  assert.ok(!opened(f, CLOCK), "the window closes");
  assert.equal(sent(f, 15515), 4);
  assert.match(JSON.stringify(h.shown(f)), /You hear a click come from the nearby fireplace\./);
  assert.equal(has(f, SCROLL), 0, "the poem scroll is used up");

  await h.clickObject(f, ...FIREPLACE);
  await h.choose(f, "Search the fireplace.");
  assert.equal(has(f, EMBLEM), 1);
});

test("each hand is found in its own room and fits only its own clock", async (t) => {
  const f = h.actor(t, { at: SHELVES.from, stage: 40, items: [], attributes: { [`${Q}castle-native-stage`]: 71 } });
  await h.clickObject(f, SHELVES.id, SHELVES.at);
  assert.equal(has(f, SMALL), 1);
  f.player.moveTo(new h.core.Location(...CRATE.from));
  h.tick(f);
  await h.clickObject(f, CRATE.id, CRATE.at);
  assert.equal(has(f, LARGE), 1);

  f.player.moveTo(new h.core.Location(2346, 7371, 0));
  h.tick(f);
  for (const [[objectId, [x, y]], itemId] of [[WEST, LARGE], [EAST, SMALL]]) {
    await h.dispatch(f, { type: "item_on_object", itemId, slot: itemId === SMALL ? 0 : 1, widgetId: h.core.Inventory.INTERFACE_ID, objectId, x, y });
    h.ticks(f, 10);
    assert.equal(has(f, itemId), 1, "the wrong hand stays in the pack");
  }
  assert.equal(f.player.getAttribute(`${Q}castle-clocks`)?.west?.installed ?? false, false);
  assert.equal(f.player.getAttribute(`${Q}castle-clocks`)?.east?.installed ?? false, false);
});

test("clocks set before this change still open the fireplace, and the map can be read", async (t) => {
  const f = actor(t, { west: { installed: true, large: 11, small: 9 }, east: { installed: true, large: 0, small: 4 }, emblem: false }, []);
  await h.clickObject(f, ...FIREPLACE);
  await h.choose(f, "Inspect the map.");
  assert.ok(opened(f, MAP));
  await h.clickObject(f, ...FIREPLACE);
  await h.choose(f, "Search the fireplace.");
  assert.equal(has(f, EMBLEM), 1);
});

test("a login tells the client what the clocks show", (t) => {
  const f = actor(t, { west: { installed: true, large: 11, small: 9 }, east: {}, emblem: false }, []);
  f.calls.length = 0;
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  h.ticks(f, 1);
  assert.deepEqual([15509, 15514, 15513, 15510].map((id) => sent(f, id)), [1, 11, 9, 0]);
});

test("a turn that arrives after the window closed changes nothing", async (t) => {
  const f = actor(t, null, [SMALL]);
  await fit(f, WEST, SMALL);
  await turn(f, BIG_BACK, 1);
  h.tick(f);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.tick(f);
  await h.dispatch(f, { type: "widget_action", widgetId: (CLOCK << 16) | BIG_BACK, groupId: CLOCK, childId: BIG_BACK, opId: 1, buttonNum: 1, slot: -1, itemId: -1 });
  await turn(f, BIG_BACK, 1);
  h.tick(f);
  assert.equal(f.player.getAttribute(`${Q}castle-clocks`).west.large, 11);
  assert.equal(sent(f, 15514), 11);
});
