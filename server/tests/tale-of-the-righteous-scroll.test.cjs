// Run after `yarn build`: node --test tests/tale-of-the-righteous-scroll.test.cjs
//
// Tale of the Righteous' completion, as five public rsprox.com recordings on normal worlds show it
// (44d8e050b28d435994838b4c3f8d6dbf ticks 2198-2203; docs/quests/tale-of-the-righteous/README.md has the others). Real
// packets, every plugin, the real transcripts; what the player's client is sent.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodePlayJingle } = require("../dist/net/protocol/ClientProtocol");

const LORD = [1486, 3635, 1];
const HOUSE_SEEN = 16, COMPLETE = 17;
const SCROLL = 153, MODEL = (SCROLL << 16) | 5, FIRST_LINE = (SCROLL << 16) | 9, CLOSE = (SCROLL << 16) | 16;
const QUEST_COMPLETE_3 = 154;
const CRYSTAL = 22366, PAGE = 21766, COINS = 995;
const LAST_LINE = "You've done enough for now citizen. I'll be in touch if we require your assistance again. For now, here is payment for your time.";
const NEXT_LINE = "Need anything else citizen?";
const QUESTIONS = "Tell me about yourself.|Tell me about Shayzien.|Tell me about your plans.|Goodbye.";

before(async () => {
  h.key = "tale_of_the_righteous";
  await h.setup([LORD], { definitions: true });
});
after(h.teardown);

/** A player who has just heard Lord Shayzien's last line, and continued it. */
async function complete(t, items = []) {
  const f = h.actor(t, { stage: HOUSE_SEEN, items, at: [LORD[0], LORD[1] - 1, LORD[2]], done: ["client_of_kourend"] });
  f.positions = [];
  const sender = f.player.getPacketSender();
  const position = sender.sendInterfacePosition.bind(sender);
  sender.sendInterfacePosition = (...args) => { f.positions.push(args); return position(...args); };
  f.packets = [];
  const session = f.player.getSession();
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { f.packets.push(Buffer.from(packet)); return send(packet); };
  const npc = h.spawn(f, h.core.NpcIdentifiers.LORD_SHIRO_SHAYZIEN_4, LORD);
  await h.talk(f, npc);
  for (let i = 0; i < 40 && h.shown(f)?.text !== LAST_LINE; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.text, LAST_LINE);
  assert.equal(h.stage(f), HOUSE_SEEN);
  f.calls.length = 0;
  f.packets.length = 0;
  await h.continueLine(f);
  return f;
}
const open = (f) => f.player.getInterfaceId() === SCROLL;
const close = (f) => h.dispatch(f, { type: "widget_action", widgetId: CLOSE, groupId: SCROLL, childId: 16, buttonNum: 1 });
const lines = (f) => [0, 1, 2, 3, 4, 5, 6].map((i) => f.calls.filter(({ name, args }) => name === "sendString" && args[1] === FIRST_LINE + i).at(-1)?.args[0]);

/** The id of every jingle in the packets the client was sent. */
function jingles(f) {
  const any = Buffer.from(encodePlayJingle(0, 0)), idAt = any.length - 5;
  return f.packets.filter((p) => p.length === any.length && p.subarray(0, idAt).equals(any.subarray(0, idAt))).map((p) => p.readUInt16BE(idAt));
}

test("the scroll opens with live's model and lines as the last line is continued, before anything else is said", async (t) => {
  const f = await complete(t);
  assert.deepEqual([h.stage(f), open(f), h.shown(f)], [COMPLETE, true, null]);
  assert.deepEqual(lines(f), ["1 Quest Point", "1,500 Mining XP", "8,000 Coins", "A Memoir Page", "", "", ""]);
  assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendItemOnInterfaces" && args[0] === MODEL).map(({ args }) => args.slice(1, 3)), [[CRYSTAL, 400]]);
  assert.deepEqual(f.positions, [[MODEL, 78, 128]]);
  assert.deepEqual(jingles(f), [QUEST_COMPLETE_3]);
  const inventory = f.player.getInventory();
  assert.deepEqual([inventory.getAmount(COINS), inventory.getAmount(PAGE), inventory.getAmount(CRYSTAL)], [8000, 1, 0]);
});

test("closing it goes on to his ordinary questions, once", async (t) => {
  const f = await complete(t);
  await close(f);
  assert.deepEqual([open(f), h.shown(f)?.who, h.shown(f)?.text], [false, "Lord Shiro Shayzien", NEXT_LINE]);
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, QUESTIONS);
  await h.choose(f, "Tell me about Shayzien.");
  assert.notEqual(h.shown(f), null, "the questions are answered");
  h.PM.emitCustomEvent("quest:completed-scroll-closed", { player: f.player, key: h.key });
  assert.notEqual(h.shown(f)?.text, NEXT_LINE);
});

test("walking off, a death or another quest's scroll leaves him silent", async (t) => {
  const walked = await complete(t);
  await h.dispatch(walked, { type: "move", worldX: LORD[0], worldY: LORD[1] - 4, modifierFlags: 0 });
  h.ticks(walked, 4);
  assert.deepEqual([open(walked), h.shown(walked)], [false, null]);

  const dead = await complete(t);
  dead.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 0, false);
  await close(dead);
  assert.equal(h.shown(dead), null);

  const other = await complete(t);
  h.PM.emitCustomEvent("quest:completed-scroll-closed", { player: other.player, key: "lost_city" });
  assert.equal(h.shown(other), null);
});
