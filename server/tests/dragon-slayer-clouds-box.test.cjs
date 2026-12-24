// Run after `yarn build`: node --test tests/dragon-slayer-clouds-box.test.cjs
//
// Dragon Slayer I's "Clouds surround the ship." box, as five rsprox.com recordings show it (ad3d17b3 t20055-20060 is
// one): it opens without a continue line on the tick of the player's continue, and nothing opens or closes in the chat
// until Jenkins's line takes its place five ticks later. Real Player, session, plugins and packets; no client ran.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeWidgetCloseSub, encodeWidgetOpenSub } = require("../dist/net/protocol/ClientProtocol");

const STAGE_NED_READY = 8;
const SHIP = [3048, 3208, 1];
const CHAT = (162 << 16) | 568;
const MESSAGE_BOX = 229, NPC_LINE = 231, CLOSED = -1;
const CLOUDS_OVERLAY = 543;
const CLOUDS = "Clouds surround the ship.";
const BOX_TEXT = (MESSAGE_BOX << 16) | 3, BOX_CONTINUE = (MESSAGE_BOX << 16) | 4;

before(async () => {
  h.key = "dragon_slayer_i";
  await h.setup([[3048, 3208], [2849, 3238]]);
});
after(() => h.teardown());

/** Sails up to the line before the clouds, following what the client is told to open or close in the chat. */
async function sail(t) {
  const f = h.actor(t, { stage: STAGE_NED_READY, at: SHIP, done: [] });
  f.chat = CLOSED;
  f.chatPackets = [];
  const packets = [[CLOSED, encodeWidgetCloseSub(CHAT)], ...[MESSAGE_BOX, 217, 219, NPC_LINE].map((group) => [group, encodeWidgetOpenSub(CHAT, group, 0)])]
    .map(([group, packet]) => [group, Buffer.from(packet)]);
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet, ...rest) => {
    const change = packets.find(([, known]) => known.equals(Buffer.from(packet)));
    if (change) { f.chat = change[0]; f.chatPackets.push(change[0]); }
    return send(packet, ...rest);
  };
  await h.talk(f, h.spawn(f, h.core.NpcIdentifiers.CAPTAIN_NED_2, [3048, 3207, 1]));
  for (let i = 0; i < 60 && !h.shown(f)?.text.startsWith("Not long now!"); i++) {
    const line = h.shown(f);
    if (line?.who === "menu") await h.choose(f, "Yes, let's go!");
    else if (line) await h.continueLine(f);
    else h.tick(f);
  }
  assert.match(h.shown(f)?.text ?? "", /^Not long now!/, "control: the line before the clouds");
  f.chatPackets.length = 0;
  return f;
}

/** The interface open in the chat, as the client was sent it and as the server has it. */
function open(f) {
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), f.chat, "the server and the client agree on the chat");
  return f.chat;
}

const boxStrings = (f, uid) => f.calls.filter((c) => c.name === "sendString" && c.args[1] === uid).map((c) => c.args[0]);

test("the clouds' box is open from the continue to Jenkins's line five ticks later, with no continue line", async (t) => {
  const f = await sail(t);
  await h.continueLine(f);
  assert.ok(f.calls.some((c) => c.name === "sendSubInterface" && c.args[1] === CLOUDS_OVERLAY && c.tick >= f.tick - 1), "control: the clouds");
  const seen = [[open(f), f.player.getPacketSender().isChatboxHeld()]];
  assert.deepEqual([boxStrings(f, BOX_TEXT).at(-1), boxStrings(f, BOX_CONTINUE).at(-1)], [CLOUDS, ""]);
  for (let i = 0; i < 4; i++) { h.tick(f); seen.push([open(f), f.player.getPacketSender().isChatboxHeld()]); }
  assert.deepEqual(seen, Array(5).fill([MESSAGE_BOX, true]));
  assert.ok(!f.chatPackets.includes(CLOSED), `nothing closes the chat: ${f.chatPackets}`);
  h.tick(f);
  assert.equal(open(f), NPC_LINE);
  assert.match(h.shown(f).text, /^Looks like there's a storm coming up/);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Oh, well. The weather had been so good up until now.");
});

test("a continue or a click on the deck neither closes the clouds' box nor brings the next line early", async (t) => {
  const f = await sail(t);
  await h.continueLine(f);
  await h.continueLine(f);
  assert.equal(open(f), MESSAGE_BOX);
  const at = f.player.getLocation();
  await f.connection.dispatch([{ type: "move", x: at.getX() + 1, y: at.getY() }]);
  h.ticks(f, 3);
  assert.equal(open(f), MESSAGE_BOX);
  assert.ok(f.player.getLocation().equals(at), "the player is held");
  h.tick(f);
  assert.match(h.shown(f).text, /^Looks like there's a storm coming up/);
});

test("one who is moved out of the voyage while the clouds' box is up is left with no box, and the voyage does not go on", async (t) => {
  const f = await sail(t);
  await h.continueLine(f);
  assert.equal(open(f), MESSAGE_BOX);
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  h.ticks(f, 10);
  assert.deepEqual([open(f), h.shown(f), f.player.getDialogueManager().isActive()], [CLOSED, null, false]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(h.stage(f), STAGE_NED_READY);
});
