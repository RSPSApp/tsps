// Run after `yarn build`: node --test tests/monks-friend-party.test.cjs
//
// Monk's Friend's party: the player is busy (varbit 12393) until the scroll closes in public rsprox.com recordings
// 29dea3267cbf4eecba1aada91edf2acd t979-1023, 2ffabf3c62dd482587cd002761c781e9 t27999-28084 and
// 64d3e30e43ad471484756cf1939fcdfe t701-744. Live ignores a balloon (29dea326 t1011), the quest list's Read journal
// (29dea326 t989) and Talk-to Omad (35a6a5651a824063a17fb1a434cc158e t880-904, 64d3e30e t730-740) and answers a side
// tab (29dea326 t988). Walks, and how a player who leaves is let go, are inferred.
// Real packets, every plugin, the real cache and map, the world's own ticks.
require("./helpers/isolated-plugin-runtime.cjs")("monks-friend-party");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { World } = require("../dist/game/World");
const { GameConstants } = require("../dist/game/GameConstants");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { encodeVarbit } = require("../dist/net/protocol/ClientProtocol");

const STAGE_FIXED_CART = 70;
const STAGE_COMPLETE = 80;
const PARTY_TICKS = 36;
const STAMP = 794;
const FIRST_BALLOON = 115;
const LAST_BALLOON = 122;
const BUSY = 12393;
const SCROLL = 153;
const SCROLL_CLOSE = 16;
const JOURNAL = 119;
const QUEST_ROW = 28; // the click's sub in the recording
const SPELLBOOK = 218;
const RUN_VARP = 173;

before(async () => {
  h.key = "monks_friend";
  await h.setup([[2606, 3210], [2757, 3478], [3222, 3218]], { definitions: true });
});
after(h.teardown);

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const busy = (f) => f.player.getPacketSender().getVarbit(BUSY);
const send = (f, packet) => f.connection.dispatch([packet]);
const walk = (f, dx = 0, dy = 4) => send(f, { type: "move", worldX: at(f)[0] + dx, worldY: at(f)[1] + dy, modifierFlags: 0 });
const button = (groupId, childId, more = {}) => ({ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, ...more });
const readJournal = { type: "widget_action", widgetId: (399 << 16) | 7, option: "", opId: 2, slot: QUEST_ROW, itemId: -1, groupId: 399, childId: 7 };

function ticks(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    World.process();
    f.player.needsPlacement = false;
  }
}

/** The busy varbit's values in the packets the client was sent, in order. */
function busySent(f) {
  f.player.getSession().flushPackets();
  const sent = Buffer.concat(f.sent);
  const seen = [];
  for (const value of [0, 1]) {
    const packet = encodeVarbit(BUSY, value);
    for (let i = sent.indexOf(packet); i >= 0; i = sent.indexOf(packet, i + 1)) seen.push([i, value]);
  }
  return seen.sort((a, b) => a[0] - b[0]).map(([, value]) => value);
}

/** An actor whose packets the world itself takes at the start of their turn. */
function enter(t, options) {
  const f = h.actor(t, { done: [], ...options });
  const { connection } = f;
  f.player.getSession().setTurnPacketProcessor(
    () => connection.processTurnPackets(), () => connection.hasTurnInput(), () => connection.lastQueuedWorldClick());
  return f;
}

/** Talks to Omad until the party's first tick. */
async function party(t) {
  const f = enter(t, { stage: STAGE_FIXED_CART, at: [2606, 3212, 0] });
  f.sent = [];
  f.connection.channel.send = (frame) => { f.sent.push(Buffer.from(frame)); return true; };
  f.omad = h.spawn(f, h.core.NpcIdentifiers.BROTHER_OMAD, [2606, 3211, 0]);
  await h.converse(f, async () => {
    await h.talk(f, f.omad);
    while (h.shown(f).text !== "OK, let's party!") await h.continueLine(f);
  }, []);
  assert.equal(h.stage(f), STAGE_FIXED_CART);
  assert.equal(busy(f), 1);
  return f;
}

/** The player walks on the tick after this one, and the client was told they are free. */
async function assertFree(f) {
  const start = at(f);
  await walk(f);
  ticks(f);
  assert.notDeepEqual(at(f), start, "walks on the next tick");
  assert.equal(busy(f), 0);
  assert.equal(busySent(f).at(-1), 0);
}

function balloon() {
  for (let x = 2602; x <= 2610; x++) {
    for (let y = 3207; y <= 3217; y++) {
      for (let id = FIRST_BALLOON; id <= LAST_BALLOON; id++) {
        if (h.core.MapObjects.get(id, new h.core.Location(x, y, 0), null)) return { id, x, y };
      }
    }
  }
  return null;
}

test("walks and balloon clicks during the party do nothing, and work again once the quest is complete", async (t) => {
  const f = await party(t);
  ticks(f, 6);
  const target = balloon();
  assert.ok(target, "a balloon is up");
  const start = at(f);
  await send(f, { type: "object_option", id: target.id, x: target.x, y: target.y, clickType: 1 });
  ticks(f);
  await walk(f);
  for (let i = 0; i < PARTY_TICKS && h.stage(f) !== STAGE_COMPLETE; i++) {
    assert.deepEqual(at(f), start);
    ticks(f);
  }
  assert.equal(h.stage(f), STAGE_COMPLETE);
  assert.deepEqual(at(f), start);
  assert.ok(!f.animations.some((entry) => entry.id === STAMP));

  await send(f, { type: "object_option", id: target.id, x: target.x, y: target.y, clickType: 1 });
  for (let i = 0; i < 20 && !f.animations.some((entry) => entry.id === STAMP); i++) ticks(f);
  assert.ok(f.animations.some((entry) => entry.id === STAMP), "the next click pops it");
});

test("Talk-to Omad during the party opens nothing, then or later", async (t) => {
  const f = await party(t);
  ticks(f, 10);
  for (let i = 0; i < 6; i++) {
    await send(f, { type: "npc_option", index: f.omad.getIndex(), clickType: 1 });
    ticks(f, 4);
    assert.equal(h.shown(f), null);
  }
  while (h.stage(f) !== STAGE_COMPLETE && f.tick < 200) ticks(f);
  ticks(f, 3);
  assert.equal(h.shown(f), null);
  await send(f, { type: "npc_option", index: f.omad.getIndex(), clickType: 1 });
  ticks(f, 3);
  assert.ok(h.shown(f), "after it, he answers");
});

test("Read journal opens nothing during the party, and the journal after it", async (t) => {
  const f = await party(t);
  const opened = () => f.calls.filter((call) => (call.name === "sendString" && call.args[1] >>> 16 === JOURNAL)
    || (call.name === "sendSubInterface" && call.args[1] === JOURNAL)).length;
  ticks(f, 5);
  await send(f, readJournal);
  ticks(f, 3);
  assert.equal(opened(), 0);
  while (h.stage(f) !== STAGE_COMPLETE && f.tick < 200) ticks(f);
  await send(f, readJournal);
  ticks(f);
  assert.ok(opened() > 0);
});

test("a side tab and the run toggle still answer during the party", async (t) => {
  const f = await party(t);
  const seen = [];
  const emit = h.PM.emitCustomEvent;
  t.after(() => { h.PM.emitCustomEvent = emit; });
  h.PM.emitCustomEvent = function (name, event) {
    const result = emit.apply(this, arguments);
    if (name === "player:widget-action" && event.player === f.player) seen.push(event.handled);
    return result;
  };
  ticks(f, 4);
  await send(f, button(161, 61));
  ticks(f);
  assert.deepEqual(seen, [false], "the side tab's click goes on to its handlers");
  for (const value of [0, 1]) {
    await send(f, { type: "varp_transmit", varpId: RUN_VARP, value });
    ticks(f);
    assert.equal(f.player.isRunningReturn(), value === 1);
  }
  assert.equal(busy(f), 1);
});

test("the busy varbit goes on with the party and off as the scroll closes", async (t) => {
  for (const close of [(f) => send(f, button(SCROLL, SCROLL_CLOSE)), (f) => walk(f)]) {
    const f = await party(t);
    f.player.getSkillManager().setMaxLevels(h.core.Skill.WOODCUTTING, 99); // no level-up message, which is busy too
    while (h.stage(f) !== STAGE_COMPLETE && f.tick < 200) ticks(f);
    assert.equal(f.player.getInterfaceId(), SCROLL);
    ticks(f, 3);
    assert.ok(!busySent(f).includes(0), "not off before");
    assert.equal(busy(f), 1);
    await close(f);
    ticks(f);
    assert.equal(busy(f), 0);
    assert.equal(busySent(f).at(-1), 0);
  }
});

test("a teleport out of the party frees the player as they land", async (t) => {
  const f = await party(t);
  const { core } = h;
  f.player.getSkillManager().setMaxLevels(core.Skill.MAGIC, 99).setCurrentLevel(core.Skill.MAGIC, 99, false);
  f.player.getInventory().adds(core.ItemIdentifiers.AIR_RUNE, 10);
  f.player.getInventory().adds(core.ItemIdentifiers.LAW_RUNE, 10);
  let child = 0;
  while (child < 300 && core.CacheDefinitions.getSpellName((SPELLBOOK << 16) | child, -1) !== "Camelot Teleport") child++;
  assert.ok(child < 300);
  ticks(f, 6);
  const start = at(f);
  await send(f, button(SPELLBOOK, child));
  for (let i = 0; i < 10 && String(at(f)) === String(start); i++) ticks(f);
  assert.ok(at(f)[0] > 2700, "in Camelot");
  assert.equal(h.stage(f), STAGE_FIXED_CART, "the party is still on");
  await assertFree(f);
});

test("a death at the party frees the player at the respawn", async (t) => {
  const f = await party(t);
  ticks(f, 6);
  const start = at(f);
  f.player.setHitpoints(0);
  ticks(f);
  assert.equal(busy(f), 0);
  for (let i = 0; i < 10 && String(at(f)) === String(start); i++) ticks(f);
  assert.notDeepEqual(at(f), start, "respawned");
  assert.equal(h.stage(f), STAGE_FIXED_CART, "the party is still on");
  await assertFree(f);
});

test("a player moved out of the party, even by one tile, is free", async (t) => {
  const f = await party(t);
  ticks(f, 6);
  f.player.moveTo(new h.core.Location(2606, 3213, 0));
  ticks(f); // placed there
  assert.equal(busy(f), 0);
  await assertFree(f);
});

/** Enters the world on the saved character, past the password. */
function login(t, name) {
  assert.ok(!World.getPlayerByName(name), "the first copy has left");
  const save = GameConstants.PLAYER_PERSISTENCE.load(name);
  assert.ok(save, "saved");
  const sent = [];
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, onData() {}, onError() {}, onClose() {}, close() {},
    send: (frame) => { sent.push(Buffer.from(frame)); return true; },
  };
  const connection = new ClientConnection(channel);
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: false, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  t.after(() => World.removeNow(connection.player));
  return { player: connection.player, connection, sent, tick: 0 };
}

for (const [way, leave] of [
  ["logging out", (f) => send(f, { type: "logout" })],
  ["a lost connection", async (f) => f.connection.cleanup("connection_closed")],
]) {
  test(`${way} ends the party's hold, and the next login is free`, async (t) => {
    const f = await party(t);
    f.player.setAttribute("bot-skip-persistence", false);
    ticks(f, 6);
    await leave(f);
    for (let i = 0; i < 3 && f.player.isRegistered(); i++) ticks(f);
    assert.equal(f.player.isRegistered(), false);
    await new Promise((resolve) => setImmediate(resolve));
    const back = login(t, f.player.getUsername());
    ticks(back);
    assert.equal(h.stage(back), STAGE_FIXED_CART);
    assert.deepEqual(at(back), [2606, 3212]);
    assert.equal(busy(back), 0);
    assert.ok(!busySent(back).includes(1));
    await walk(back);
    ticks(back);
    assert.notDeepEqual(at(back), [2606, 3212], "walks on the next tick");
    ticks(back, PARTY_TICKS);
    assert.equal(h.stage(back), STAGE_FIXED_CART);
  });
}

test("a party whose end never comes does not hold the player for longer", async (t) => {
  const f = await party(t);
  h.core.TaskManager.cancelTasks(f.player);
  ticks(f, PARTY_TICKS + 1);
  assert.equal(h.stage(f), STAGE_FIXED_CART);
  await assertFree(f);
});

test("the party does not hold another player", async (t) => {
  await party(t);
  const other = enter(t, { at: [2606, 3214, 0] });
  ticks(other); // placed
  await walk(other, -2, 2);
  ticks(other);
  assert.notDeepEqual(at(other), [2606, 3214]);
});
