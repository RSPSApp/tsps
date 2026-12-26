// Run after `yarn build`: node --test tests/ascent-of-arceuus-completion.test.cjs
//
// How The Ascent of Arceuus ends: its scroll, jingle and varbits, and what Lord Trobin says once the scroll is closed,
// as six public rsprox.com recordings on normal worlds show it (docs/quests/the-ascent-of-arceuus/README.md). Real
// packets, every plugin, the real transcripts; what is checked is what the client is sent.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeWidgetSetItem, encodeWidgetSetPosition } = require("../dist/net/protocol/ClientProtocol");

const TROBIN = [1577, 3820, 1];
const SCROLL_CLOSE = (153 << 16) | 16, SCROLL_MODEL = (153 << 16) | 5, SCROLL_LINES = (153 << 16) | 9;
const ALTAR = 22778; // arcquest_altar_dummy
const JINGLE = 153;
const HELP = "Now, can I help you further?";
const MENU = "Tell me about yourself.|Tell me about Arceuus.|Tell me about the Ascent of Arceuus.|Tell me about your plans.|Goodbye.";
const REWARDS = ["1 Quest Point", "2,000 Coins", "1,500 Hunter XP", "500 Runecraft XP", "A Memoir Page"];
const COINS = 995, PAGE_ITEM = 21770;

before(async () => {
  h.key = "the_ascent_of_arceuus";
  await h.setup([TROBIN], { definitions: true });
});
after(h.teardown);

const closeScroll = (f) => h.dispatch(f, { type: "widget_action", groupId: SCROLL_CLOSE >> 16, widgetId: SCROLL_CLOSE, slot: -1, itemId: -1, opId: 1, childIndex: -1 });
/** Talks to Lord Trobin until the scroll is up; `last`, his last line, as it is continued. */
async function finish(t) {
  const f = h.actor(t, { stage: 13, at: [TROBIN[0] + 1, TROBIN[1], 1], done: ["client_of_kourend"] });
  const session = f.player.getSession();
  f.packets = [];
  f.jingles = [];
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { f.packets.push(Buffer.from(packet)); return send(packet); };
  const sender = f.player.getPacketSender();
  const jingle = sender.sendJingle.bind(sender);
  sender.sendJingle = (id, ...rest) => { f.jingles.push([f.tick, id, ...rest]); return jingle(id, ...rest); };
  const npc = h.spawn(f, h.core.NpcIdentifiers.LORD_TROBIN_ARCEUUS_2, TROBIN);
  await h.talk(f, npc);
  for (let i = 0; i < 40 && h.shown(f); i++) await h.continueLine(f);
  assert.equal(h.quest().isComplete(f.player), true);
  return { f, npc };
}

// c8df92f4 tick 1925, ec0ac4a8 tick 4988, 58d96786 tick 2405, f9557f42 tick 16183, 3191da84 tick 6522, 521d9861 tick 1875.
test("the scroll comes with his last thanks: live's lines, the altar at zoom 400 and 78,128, jingle 153 and both varbits", async (t) => {
  const { f } = await finish(t);
  assert.match(f.said.at(-1).text, /^For now though, I'd like to once again thank you/);
  assert.equal(f.player.getInterfaceId(), 153);
  const texts = REWARDS.concat("", "").map((_, i) => f.calls.findLast(({ name, args }) => name === "sendString" && args[1] === SCROLL_LINES + i)?.args[0]);
  assert.deepEqual(texts, [...REWARDS, "", ""]);
  const sent = (packet) => f.packets.filter((entry) => entry.equals(Buffer.from(packet))).length;
  assert.equal(sent(encodeWidgetSetItem(SCROLL_MODEL, ALTAR, 400)), 1);
  assert.equal(sent(encodeWidgetSetPosition(SCROLL_MODEL, 78, 128)), 1);
  assert.deepEqual(f.jingles, [[f.tick, JINGLE, 9955]]);
  assert.deepEqual([7856, 7857].map((id) => f.player.getPacketSender().getVarbit(id)), [14, 1]);
  assert.deepEqual([COINS, PAGE_ITEM].map((id) => f.player.getInventory().getAmount(id)), [2000, 1]);
  assert.equal(h.shown(f), null, "nothing more until it is closed");
});

// c8df92f4 ticks 1927-1930, 521d9861 ticks 1877-1880, ec0ac4a8 tick 5024, 58d96786 tick 2409, f9557f42 tick 16186, 3191da84 tick 7593.
test("closing it brings his question, and that his usual menu", async (t) => {
  const { f } = await finish(t);
  h.ticks(f, 3);
  await closeScroll(f);
  assert.deepEqual([h.shown(f)?.who, h.shown(f)?.text], ["Lord Trobin Arceuus", HELP]);
  assert.notEqual(f.player.getInterfaceId(), 153);
  await h.continueLine(f);
  assert.deepEqual([h.shown(f)?.who, h.shown(f)?.text, h.shown(f)?.title], ["menu", MENU, "Select an option"]);
  await h.choose(f, "Goodbye.");
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "Farewell.");
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  await closeScroll(f);
  assert.equal(h.shown(f), null, "a late close brings nothing");
});

test("each of the menu's answers is the one his own talk gives", async (t) => {
  const answer = (f, option) => h.converse(f, async () => {}, [option]);
  for (const option of MENU.split("|")) {
    const { f } = await finish(t);
    await closeScroll(f);
    await h.continueLine(f);
    const after = await answer(f, option);
    const usual = await finish(t);
    await h.dispatch(usual.f, { type: "move", worldX: TROBIN[0] + 1, worldY: TROBIN[1] - 2, modifierFlags: 0 });
    h.ticks(usual.f, 3);
    await h.talk(usual.f, usual.npc);
    assert.equal(h.shown(usual.f)?.text, "Good day friend.");
    await h.continueLine(usual.f);
    assert.deepEqual(after, await answer(usual.f, option), option);
    assert.ok(after.length > 1, option);
  }
});

test("a teleport, a walk or a death with the scroll up, and then its close, brings no line far from him", async (t) => {
  for (const [name, leave] of [
    ["a teleport", (f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false)],
    ["being moved", (f) => f.player.moveTo(new h.core.Location(1577, 3820, 0))],
    ["a death", (f) => f.player.appendDeath()],
  ]) {
    const { f } = await finish(t);
    await leave(f);
    h.ticks(f, 9);
    await closeScroll(f);
    h.ticks(f, 2);
    assert.equal(h.shown(f), null, name);
  }
});

test("walking off, a teleport or a death at his question brings no menu", async (t) => {
  for (const [name, leave] of [
    ["walking off", (f) => h.dispatch(f, { type: "move", worldX: TROBIN[0] + 1, worldY: TROBIN[1] - 3, modifierFlags: 0 })],
    ["a teleport", (f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false)],
    ["a death", (f) => f.player.appendDeath()],
  ]) {
    const { f } = await finish(t);
    await closeScroll(f);
    assert.equal(h.shown(f)?.text, HELP);
    await leave(f);
    await h.continueLine(f);
    h.ticks(f, 8);
    assert.equal(h.shown(f), null, name);
  }
});

test("a login after the quest keeps the reward varbit", async (t) => {
  const f = h.actor(t, { stage: 14, at: [TROBIN[0] + 1, TROBIN[1], 1], done: ["client_of_kourend"] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(f.player.getPacketSender().getVarbit(7857), 1);
  const during = h.actor(t, { stage: 13, at: [TROBIN[0] + 1, TROBIN[1], 1], done: ["client_of_kourend"] });
  h.PM.emitPlayerLogin({ player: during.player, username: during.player.getUsername() });
  assert.equal(during.player.getPacketSender().getVarbit(7857), 0);
});
