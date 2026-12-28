// Run after `yarn build`: node --test tests/priest-in-peril-hand-in.test.cjs
//
// Handing Drezel the essence and completing Priest in Peril, against public rsprox.com recordings on normal worlds
// (docs/quests/priest-in-peril/README.md). Real packets in real world ticks, every plugin, the real cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const DREZEL = 9805;
const DREZEL_BELOW = [3440, 9895, 0], BESIDE = [3439, 9895, 0], LUMBRIDGE = [3222, 3218, 0];
const RUNE_ESSENCE = 1436, PURE_ESSENCE = 7936, NOTED_ESSENCE = 7937, WOLFBANE = 2952;
const VARP = 302;
const HANDED_IN = "priest-in-peril:essence-handed-in";
const STAGE_REPAIRING = 55, STAGE_COMPLETE = 60;
const SCROLL = 153, SCROLL_CLOSE = (SCROLL << 16) | 16, JINGLE = 153;
const BOX = "You give Drezel some essence.";
const EXCELLENT = /^Excellent! That should do it!/;
const DAGGER = /^For now though, please take this dagger\./;
const PASS = "So can I pass through that barrier now?";
const LEVEL_UP = /you've just advanced your Prayer level/;
let core;

before(async () => {
  h.key = "priest_in_peril";
  await h.setup([[3440, 9894], [3222, 3218]], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

/** The real world tick: the shared harness looks for an arrival before it steps the player, which Player.process does not. */
h.tick = (f) => {
  f.tick++;
  core.World.process();
};

function actor(t, handedIn, items = []) {
  const f = h.actor(t, { stage: STAGE_REPAIRING, at: BESIDE, items, attributes: { [HANDED_IN]: handedIn }, done: [] });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  const sender = f.player.getPacketSender();
  f.jingles = [];
  f.positions = [];
  for (const [name, list] of [["sendJingle", f.jingles], ["sendInterfacePosition", f.positions]]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { list.push({ tick: f.tick, args }); return original(...args); };
  }
  h.ticks(f, 8); // a fresh login is busy for its first ticks
  f.drezel = h.spawn(f, DREZEL, DREZEL_BELOW);
  f.calls.length = 0;
  return f;
}
const essence = (count, id = PURE_ESSENCE) => Array(count).fill(id);
const line = (f) => h.shown(f)?.text;
const varps = (f) => f.calls.filter(({ name, args }) => name === "sendConfig" && args[0] === VARP).map(({ args }) => args[1]);
const useOn = (f, itemId) => f.connection.dispatch([{
  type: "item_on_npc", targetIndex: f.drezel.getIndex(), itemId, widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(itemId),
}]);
const closeScroll = (f) => f.connection.dispatch([{ type: "interface_close" }, { type: "widget_action", widgetId: SCROLL_CLOSE, groupId: SCROLL,
  childId: 16, slot: -1, buttonNum: 1 }]);
/** Continues every line until one matches. */
async function until(f, wanted) {
  for (let i = 0; i < 40 && !wanted.test(line(f) ?? ""); i++) await (h.shown(f) ? h.continueLine(f) : h.tick(f));
  assert.match(line(f) ?? "", wanted);
}
/** Hands in the last essence and continues past the dagger: the quest completes on that tick. */
async function complete(f) {
  await h.talk(f, f.drezel);
  await until(f, DAGGER);
  assert.equal(h.stage(f), STAGE_REPAIRING, "not before the player continues");
  await h.continueLine(f);
  assert.equal(h.stage(f), STAGE_COMPLETE);
}

// b63de824bdba4e69aa92d65753388aa8 ticks 1420-1423, cd06b7e1b28f4a0b89f455018a1cbbd6 ticks 1795-1802.
test("a first batch: the player's words, the box, what is left", async (t) => {
  for (const id of [PURE_ESSENCE, RUNE_ESSENCE]) {
    const f = actor(t, 0, essence(26, id));
    await h.talk(f, f.drezel);
    const said = [];
    while (h.shown(f)) { said.push(line(f)); await h.continueLine(f); }
    assert.deepEqual(said.filter((text) => text !== BOX), ["I brought you some rune essence.", "Thank you. I need 24 more."]);
    assert.deepEqual(varps(f), [36]);
    assert.equal(f.player.getInventory().getAmount(id), 0);
  }
});

// f1af1a4548214cc99975ccd2dddb7d5f ticks 1245-1251.
test("a later batch that is not the last is \"some more essence\"", async (t) => {
  const f = actor(t, 23, essence(23));
  await h.talk(f, f.drezel);
  assert.equal(line(f), "I brought you some more essence.");
  await until(f, /^Thank you\. I need 4 more\.$/);
  assert.deepEqual(varps(f), [56]);
});

// f1af1a45 ticks 1851-1884, cd06b7e1 ticks 2182-2204, ff298b272aa3422bacb43862f3a02bec ticks 19986-20010.
test("the last batch sends 59, and 60 comes with the quest's completion", async (t) => {
  const f = actor(t, 46, essence(5));
  await h.talk(f, f.drezel);
  assert.equal(line(f), "I brought you some more essence.");
  await until(f, EXCELLENT);
  assert.deepEqual(varps(f), [59]);
  assert.equal(f.player.getInventory().getAmount(PURE_ESSENCE), 1, "only what is owed is taken");
  await until(f, DAGGER);
  assert.deepEqual(varps(f), [59]);
  await h.continueLine(f);
  assert.deepEqual(varps(f), [59, 60]);
});

// e68afb9808ff4aff87ca11799ccae242 ticks 1114-1117 (22 more of 50), b63de824 tick 1437 (one). The last of it is inferred.
test("essence used on Drezel is handed in at once", async (t) => {
  for (const [handedIn, count, next] of [[22, 22, /^Thank you\. I need 6 more\.$/], [24, 1, /^Thank you\. I need 25 more\.$/], [44, 6, EXCELLENT]]) {
    const f = actor(t, handedIn, essence(count));
    await useOn(f, PURE_ESSENCE);
    h.tick(f);
    assert.deepEqual(varps(f), [Math.min(59, 10 + handedIn + count)], "on the tick the click is handled");
    assert.ok(!f.messages.some(({ text }) => /I brought you/.test(text)));
    await until(f, next);
  }
});

test("two uses in one tick hand in once, and nothing is taken outside that stage or for notes", async (t) => {
  const f = actor(t, 0, essence(5));
  await useOn(f, PURE_ESSENCE);
  await useOn(f, PURE_ESSENCE);
  h.ticks(f, 3);
  assert.deepEqual(varps(f), [15]);
  for (const [stage, itemId] of [[50, PURE_ESSENCE], [STAGE_COMPLETE, PURE_ESSENCE], [STAGE_REPAIRING, NOTED_ESSENCE]]) {
    const g = actor(t, 0, [itemId]);
    h.quest().setStage(g.player, stage);
    await useOn(g, itemId);
    h.ticks(g, 3);
    assert.equal(g.player.getInventory().getAmount(itemId), 1, `stage ${stage}, item ${itemId}`);
  }
});

// fe1eb0e6708f4afc83d109e92ec258de tick 2174.
test("the scroll comes with the completion, as live shows it", async (t) => {
  const f = actor(t, 47, essence(3));
  await complete(f);
  assert.equal(f.player.getInterfaceId(), SCROLL);
  assert.equal(h.shown(f), null, "the chat is closed");
  assert.deepEqual(f.jingles, [{ tick: f.tick, args: [JINGLE, 9955] }]);
  const now = (name) => f.calls.filter((call) => call.tick === f.tick && call.name === name).map((call) => call.args);
  const text = new Map(now("sendString").map(([value, uid]) => [uid, value]));
  assert.equal(text.get((SCROLL << 16) | 4), "You have completed Priest in Peril!");
  assert.deepEqual([9, 10, 11, 12, 13].map((child) => text.get((SCROLL << 16) | child)),
    ["1 Quest Point", "Access to Morytania", "1,406 Prayer XP", "The Wolfbane Dagger", ""]);
  assert.deepEqual(now("sendItemOnInterfaces"), [[(SCROLL << 16) | 5, WOLFBANE, 400]]);
  assert.deepEqual(f.positions, [{ tick: f.tick, args: [(SCROLL << 16) | 5, 76, 128] }]);
  assert.equal(f.player.getInventory().getAmount(WOLFBANE), 1);
  h.ticks(f, 10);
  assert.equal(h.shown(f), null, "and nobody speaks while it is up");
});

test("two Continues in one tick complete it once", async (t) => {
  const f = actor(t, 47, essence(3));
  await h.talk(f, f.drezel);
  await until(f, DAGGER);
  const next = { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 };
  await f.connection.dispatch([next, next]);
  h.ticks(f, 3);
  assert.equal(f.player.getInterfaceId(), SCROLL);
  assert.equal(f.player.getInventory().getAmount(WOLFBANE), 1);
  assert.deepEqual(varps(f), [59, 60]);
});

// f1af1a45 ticks 1884-1989, e68afb98 ticks 1599-1720, cd06b7e1 ticks 2204-2277, where the level-up comes after the talk.
test("the talk goes on as the scroll closes, to the blessing and live's last question; the level-up waits for its end", async (t) => {
  const f = actor(t, 47, essence(3));
  await complete(f);
  h.ticks(f, 3);
  await closeScroll(f);
  h.tick(f);
  assert.equal(line(f), PASS);
  assert.equal(f.player.getInterfaceId(), -1);
  await until(f, /^Good luck out there\. Stay safe\.$/);
  assert.deepEqual(varps(f), [59, 60, 61]);
  await h.continueLine(f);
  assert.equal(line(f), "Is there anything else I can do to help you out?|And you. See you later.");
  assert.ok(!f.messages.some(({ text }) => LEVEL_UP.test(text)));
  await h.choose(f, "And you. See you later.");
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.equal(f.messages.filter(({ text }) => LEVEL_UP.test(text)).length, 1);
  assert.equal(f.player.getSkillManager().getExperience(core.Skill.PRAYER), 1406);
});

const LEAVE = {
  "walks off with the scroll up": (f) => f.connection.dispatch([{ type: "move", worldX: 3437, worldY: 9897, modifierFlags: 0 }]),
  "is moved": (f) => { f.player.moveTo(new core.Location(...LUMBRIDGE)); return closeScroll(f); },
  "dies": (f) => f.player.appendDeath(),
};
for (const [how, leave] of Object.entries(LEAVE)) {
  test(`a player who ${how} hears nothing there, and picks the talk up at Drezel`, async (t) => {
    const f = actor(t, 47, essence(3));
    await complete(f);
    await leave(f);
    h.ticks(f, 8);
    assert.notEqual(line(f), PASS);
    assert.deepEqual(varps(f).slice(0, 2), [59, 60]);
    f.player.getPacketSender().sendInterfaceRemoval();
    f.player.moveTo(new core.Location(...BESIDE));
    h.ticks(f, 3);
    await h.talk(f, f.drezel);
    assert.equal(line(f), PASS, "f1af1a45 tick 1894");
    await until(f, /^Good luck out there\. Stay safe\.$/);
    assert.equal(varps(f).at(-1), 61);
    assert.equal(f.player.getInventory().getAmount(WOLFBANE) <= 1, true);
    assert.equal(f.player.getSkillManager().getExperience(core.Skill.PRAYER), 1406);
  });
}

test("a player who logs out with the scroll up keeps 60 for the next talk", async (t) => {
  const f = actor(t, 47, essence(3));
  await complete(f);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.player.setRegistered(false);
  h.ticks(f, 3);
  assert.notEqual(line(f), PASS);
  assert.equal(f.player.getAttribute("priest-in-peril:awaiting-blessing"), true);
  f.player.setRegistered(true);
});

test("another quest's scroll does not bring Drezel's talk", async (t) => {
  const f = actor(t, 47, essence(3));
  await complete(f);
  await f.connection.dispatch([{ type: "move", worldX: 3437, worldY: 9897, modifierFlags: 0 }]);
  h.ticks(f, 8);
  f.player.getPacketSender().sendInterfaceRemoval(); // the level-up's pop-up
  f.player.moveTo(new core.Location(...BESIDE));
  h.ticks(f, 2);
  h.quest("lost_city").complete(f.player);
  h.tick(f);
  assert.equal(f.player.getInterfaceId(), SCROLL);
  await closeScroll(f);
  h.ticks(f, 2);
  assert.notEqual(line(f), PASS);
});
