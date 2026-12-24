// The charcoal furnaces on Hosidius' beach and mixing dynamite. Real player, packets, plugins, cache and map.
// From server/: node --test tests/charcoal-dynamite.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const WEST = { id: 14837, at: [1714, 3470], varbit: 4771 };
const EAST = { id: 14838, at: [1718, 3470], varbit: 4772 };
const BESIDE = [1717, 3469, 0];
const LIGHT = 1, CHECK = 2, EMPTY = 1;
const CYCLE = 10 * 60_000;
const FEE_LINE = "To make juniper charcoal, put some juniper logs in my furnaces, then set them alight. I'll keep an eye on it for a fee of 600 coins.";
const BURNING = "Logs are being reduced to juniper charcoal.";
const STATE = "charcoal-furnaces";
let I;

before(async () => {
  await h.setup([[1717, 3469], [1733, 3555]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

const login = (f) => { h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() }); h.tick(f); };
const logout = (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
const count = (f, name) => f.player.getInventory().getAmount(I[name]);
const varbit = (f, furnace) => f.player.getPacketSender().getVarbit(furnace.varbit);
const slotOf = (f, name) => f.player.getInventory().getItems().findIndex((item) => item.getId() === I[name]);

function player(t, items = {}, { at = BESIDE, attributes = {} } = {}) {
  const f = h.actor(t, { at, attributes });
  login(f);
  f.player.getInventory().resetItems();
  give(f, items);
  f.messages.length = 0;
  return f;
}
function give(f, items) {
  for (const [name, n] of Object.entries(items)) f.player.getInventory().adds(I[name], n);
}
/** Clicks a furnace's option; returns the box or line shown, if any, and closes it. */
async function click(f, furnace, option) {
  f.said.length = 0;
  await h.clickObject(f, furnace.id, furnace.at, option);
  return close(f);
}
async function useOn(f, name, furnace) {
  f.said.length = 0;
  await h.dispatch(f, { type: "item_on_object", itemId: I[name], slot: slotOf(f, name), widgetId: 149 << 16,
    objectId: furnace.id, x: furnace.at[0], y: furnace.at[1] });
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
  return close(f);
}
async function close(f) {
  const line = h.shown(f);
  if (line) await h.continueLine(f);
  return line ? `${line.who}: ${line.text}` : null;
}
const box = (text) => `StatementDialogue: ${text}`;
const advance = (f, ms) => {
  const event = { player: f.player, ms, handledBy: [] };
  h.PM.emitCustomEvent("agent:advance-time", event);
  h.tick(f);
};

test("60 logs in two trips, 600 coins and a tinderbox burn for 99 farming ticks into 3,000 charcoal", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const f = player(t, { JUNIPER_LOGS: 27 });
  assert.equal(await click(f, WEST, CHECK), box("For making juniper charcoal."));
  await useOn(f, "JUNIPER_LOGS", WEST);
  give(f, { JUNIPER_LOGS: 27 });
  await useOn(f, "JUNIPER_LOGS", WEST);
  assert.deepEqual([varbit(f, WEST), count(f, "JUNIPER_LOGS")], [1, 0]);
  give(f, { JUNIPER_LOGS: 10 });
  await useOn(f, "JUNIPER_LOGS", WEST);
  assert.equal(count(f, "JUNIPER_LOGS"), 4, "only 60 fit");
  assert.equal(await useOn(f, "JUNIPER_LOGS", WEST), box("Some juniper logs have been placed in here. (60/60)"));

  f.messages.length = 0;
  await click(f, WEST, LIGHT);
  assert.deepEqual(f.messages.map((m) => m.text), ["You need a tinderbox to light fires."]);
  give(f, { TINDERBOX: 1, COINS: 599 });
  assert.equal(await click(f, WEST, LIGHT), `Smoggy: ${FEE_LINE}`);
  assert.deepEqual([varbit(f, WEST), count(f, "COINS")], [1, 599], "a refusal takes nothing");
  give(f, { COINS: 601 });
  await click(f, WEST, LIGHT);
  assert.deepEqual([varbit(f, WEST), varbit(f, EAST), count(f, "COINS"), count(f, "TINDERBOX")], [3, 0, 600, 1]);
  assert.equal(await click(f, WEST, CHECK), box(`${BURNING} (1%)`));
  assert.equal(await useOn(f, "TINDERBOX", WEST), box(`${BURNING} (1%)`), "a burning furnace is not lit or paid for twice");
  assert.equal(await useOn(f, "JUNIPER_LOGS", WEST), box(`${BURNING} (1%)`), "nor filled");
  assert.deepEqual([count(f, "COINS"), count(f, "JUNIPER_LOGS")], [600, 4]);

  // Standing beside it, tick by farming tick: each adds 1%, and the 99th finishes.
  const first = f.player.getAttribute(STATE).west.nextAt;
  assert.ok(first - Date.now() <= CYCLE);
  t.mock.timers.setTime(first);
  h.tick(f);
  assert.equal(varbit(f, WEST), 4);
  t.mock.timers.setTime(first + 97 * CYCLE);
  h.tick(f);
  assert.equal(await click(f, WEST, CHECK), box(`${BURNING} (99%)`));
  assert.deepEqual([varbit(f, WEST), count(f, "JUNIPER_CHARCOAL")], [101, 0]);
  t.mock.timers.setTime(first + 98 * CYCLE);
  h.tick(f);
  assert.equal(varbit(f, WEST), 102);
  assert.equal(await click(f, WEST, CHECK), box("Your juniper charcoal is ready."));

  // A full inventory leaves it all in the furnace.
  give(f, { BUCKET: f.player.getInventory().getFreeSlots() });
  f.messages.length = 0;
  await click(f, WEST, EMPTY);
  assert.deepEqual([varbit(f, WEST), count(f, "JUNIPER_CHARCOAL")], [102, 0]);
  assert.equal(f.messages.length, 1);
  f.player.getInventory().deleteNumber(I.BUCKET, 1);
  const made = [];
  const emit = h.PM.emitCustomEvent;
  t.mock.method(h.PM, "emitCustomEvent", function (name, event) {
    if (name === "items:made") made.push([event.itemId, event.amount]);
    return emit.call(this, name, event);
  });
  await click(f, WEST, EMPTY);
  assert.deepEqual([varbit(f, WEST), count(f, "JUNIPER_CHARCOAL")], [0, 3000]);
  assert.deepEqual(made, [[I.JUNIPER_CHARCOAL, 3000]], "the leagues' Create 100 Juniper Charcoal counts these");
  await click(f, WEST, EMPTY);
  assert.equal(count(f, "JUNIPER_CHARCOAL"), 3000, "and only once");
  assert.equal(f.player.getAttribute(STATE), null);
});

test("each furnace burns on its own through a logout and a save, and a login after the end pays once", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const f = player(t, { JUNIPER_LOGS: 3, TINDERBOX: 1, COINS: 1200 });
  await useOn(f, "JUNIPER_LOGS", WEST);
  give(f, { JUNIPER_LOGS: 1 });
  await useOn(f, "JUNIPER_LOGS", EAST);
  await useOn(f, "TINDERBOX", WEST);
  advance(f, 30 * CYCLE);
  assert.equal(varbit(f, WEST), 33);
  await useOn(f, "TINDERBOX", EAST);
  assert.deepEqual([varbit(f, EAST), count(f, "COINS")], [3, 0]);
  // To the disk and back, as a restart does.
  const codec = new JsonPlayerPersistence();
  const text = JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec));
  logout(f);
  t.mock.timers.tick(68 * CYCLE);
  const back = h.actor(t, { at: BESIDE });
  codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec))).applyToPlayer(back.player);
  back.player.setLocation(new h.core.Location(...BESIDE));
  login(back);
  assert.deepEqual([varbit(back, WEST), varbit(back, EAST)], [101, 71]);
  logout(back);
  t.mock.timers.tick(500 * CYCLE);
  login(back);
  assert.deepEqual([varbit(back, WEST), varbit(back, EAST)], [102, 102]);
  await click(back, WEST, EMPTY);
  assert.equal(count(back, "JUNIPER_CHARCOAL"), 150);
  await click(back, EAST, EMPTY);
  assert.equal(count(back, "JUNIPER_CHARCOAL"), 200);
  assert.deepEqual([varbit(back, WEST), varbit(back, EAST)], [0, 0]);
});

test("the furnaces and the Hosidius allotments share two varbits: the nearest one shows", (t) => {
  const f = player(t, {}, { attributes: { [STATE]: { west: { logs: 60 }, east: { logs: 60, percent: 100 } } } });
  const walk = (y) => { f.player.setLocation(new h.core.Location(1717, y, 0)); h.PM.updatePlayerZones(f.player); h.ticks(f, 2); };
  assert.deepEqual([varbit(f, WEST), varbit(f, EAST)], [1, 102]);
  walk(3540);
  const weeds = [varbit(f, WEST), varbit(f, EAST)];
  assert.ok(weeds.every((value) => value < 4), `an untouched patch shows its weeds: ${weeds}`);
  walk(3475);
  assert.deepEqual([varbit(f, WEST), varbit(f, EAST)], [1, 102]);
});

test("Smoggy answers an Astral Contact with how far the burners are", async (t) => {
  const contact = async (attributes) => {
    const f = player(t, {}, { attributes });
    f.player.getPacketSender().sendVarbit(h.core.CacheDefinitions.getVarbitId("zeah_playerhasvisited"), 1);
    f.player.getPacketSender().sendInterface(75); // the spell's contact list
    // The Contact op's script trigger: his contact id (14) and "no alternate", as zigzag varints.
    await h.dispatch(f, { type: "local_trigger", widgetId: (75 << 16) | 4, childIndex: -1, itemId: -1,
      argsData: Buffer.from([28, 0]), opcodeParam: 0 });
    return close(f);
  };
  assert.equal(await contact({}), "Smoggy: No, I've got nothing for you in either of my burners.");
  assert.equal(await contact({ [STATE]: { west: { logs: 5, percent: 100 }, east: { logs: 5 } } }), box("Your juniper charcoal is ready."));
});

test("a burn keeps the time it is owed when the growth speed changes", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const burn = (nextAt, period) => ({ [STATE]: { west: { logs: 1, percent: 1, nextAt: Date.now() + nextAt, period } } });
  // Lit on a world five times as fast: three of its ticks overdue are three here, and the one after is half done.
  const f = player(t, {}, { attributes: burn(-2.5 * CYCLE / 5, CYCLE / 5) });
  assert.equal(varbit(f, WEST), 6);
  assert.equal(f.player.getAttribute(STATE).west.nextAt - Date.now(), CYCLE / 2);
  // Not yet due: half a tick to go stays half a tick.
  const g = player(t, {}, { attributes: burn(CYCLE / 10, CYCLE / 5) });
  assert.equal(varbit(g, WEST), 3);
  assert.equal(g.player.getAttribute(STATE).west.nextAt - Date.now(), CYCLE / 2);
});

/** Uses one item on another; answers the menu with `amount` and waits `ticks`. */
async function mix(f, used, target, amount, ticks) {
  await f.connection.dispatch([{ type: "inventory_use_on", itemId: I[used], slot: slotOf(f, used), widgetId: 149 << 16,
    target: { kind: "inventory", itemId: I[target], slot: slotOf(f, target) } }]);
  h.tick(f);
  const menu = f.player.getCreationMenu?.();
  if (menu && amount) await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: amount }]);
  h.ticks(f, ticks);
  return menu?.getOptions().maxAmount ?? null;
}

test("a pot, saltpetre, charcoal and sulphur make a dynamite pot, and a ball of wool finishes it, 3 ticks each", async (t) => {
  const f = player(t, { POT: 3, SALTPETRE: 3, JUNIPER_CHARCOAL: 100, VOLCANIC_SULPHUR: 3, BALL_OF_WOOL: 2 });
  const xp = h.core.Skill.values?.().map((skill) => f.player.getSkillManager().getExperience(skill));
  assert.equal(await mix(f, "JUNIPER_CHARCOAL", "POT", 3, 2), 3);
  assert.equal(count(f, "DYNAMITE_POT"), 0);
  h.ticks(f, 2);
  assert.equal(count(f, "DYNAMITE_POT"), 1);
  h.ticks(f, 3);
  assert.equal(count(f, "DYNAMITE_POT"), 2);
  h.ticks(f, 3);
  assert.deepEqual(["DYNAMITE_POT", "POT", "SALTPETRE", "VOLCANIC_SULPHUR", "JUNIPER_CHARCOAL"].map((name) => count(f, name)), [3, 0, 0, 0, 97]);
  assert.equal(await mix(f, "BALL_OF_WOOL", "DYNAMITE_POT", 2, 9), 2);
  assert.deepEqual([count(f, "DYNAMITE"), count(f, "DYNAMITE_POT"), count(f, "BALL_OF_WOOL")], [2, 1, 0]);
  assert.deepEqual(h.core.Skill.values?.().map((skill) => f.player.getSkillManager().getExperience(skill)), xp);
});

test("a missing ingredient mixes nothing, and dropping one mid-way stops the rest", async (t) => {
  const f = player(t, { POT: 2, SALTPETRE: 2, JUNIPER_CHARCOAL: 2 });
  assert.equal(await mix(f, "SALTPETRE", "POT", null, 5), null);
  assert.deepEqual([count(f, "DYNAMITE_POT"), count(f, "POT")], [0, 2]);
  assert.deepEqual(f.messages.map((m) => m.text), ["Nothing interesting happens."]);
  give(f, { VOLCANIC_SULPHUR: 2 });
  await mix(f, "VOLCANIC_SULPHUR", "SALTPETRE", 2, 4);
  assert.equal(count(f, "DYNAMITE_POT"), 1);
  f.player.getInventory().deleteNumber(I.VOLCANIC_SULPHUR, 1);
  h.ticks(f, 8);
  assert.deepEqual([count(f, "DYNAMITE_POT"), count(f, "POT"), count(f, "SALTPETRE")], [1, 1, 1]);
});
