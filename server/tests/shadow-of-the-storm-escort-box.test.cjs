// Run after `yarn build`: node --test tests/shadow-of-the-storm-escort-box.test.cjs
//
// Shadow of the Storm's "Evil Dave escorts you into the demonic throne room." box, as two rsprox.com recordings show it
// (6fda120d t2726-2764, db1de8c7 t13132-13169): it opens without a continue line as the screen fades, and nothing opens
// or closes in the chat until Dave's "Master!" takes its place. Real Player, session, plugins and packets; no client ran.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeWidgetCloseSub, encodeWidgetOpenSub } = require("../dist/net/protocol/ClientProtocol");

const STAGE_INFILTRATE = 20, STAGE_IN_GROUP = 30;
const DAVE_AT_PORTAL = 1987;
const CHAT = (162 << 16) | 568;
const MESSAGE_BOX = 229, NPC_LINE = 231, CLOSED = -1;
const BOX_TEXT = (MESSAGE_BOX << 16) | 3, BOX_CONTINUE = (MESSAGE_BOX << 16) | 4;
const ESCORT = "Evil Dave escorts you into the demonic throne room.";
/** Our escort's length, from the box to Dave's line. The recordings' are 38 and 37. */
const ESCORT_TICKS = 36;

before(async () => {
  h.key = "shadow_of_the_storm";
  await h.setup([[2720, 4900]]);
});
after(() => h.teardown());

/** Talks Dave round up to his last line at the portal, following what the client is told to open or close in the chat. */
async function join(t) {
  const { Equipment, Item, ItemIdentifiers: I } = h.core;
  const f = h.actor(t, { stage: STAGE_INFILTRATE, at: [2721, 4911, 0], done: ["the_golem", "demon_slayer"], items: [I.SILVERLIGHT_2] });
  for (const [slot, id] of [[Equipment.CAPE_SLOT, I.BLACK_CAPE], [Equipment.BODY_SLOT, I.BLACK_DESERT_SHIRT], [Equipment.LEG_SLOT, I.BLACK_DESERT_ROBE]]) {
    f.player.getEquipment().setItem(slot, new Item(id, 1));
  }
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
  const picks = ["I want to join your group.", "I'm evil!"];
  await h.talk(f, h.spawn(f, DAVE_AT_PORTAL, [2721, 4910, 0]));
  for (let i = 0; i < 30 && !h.shown(f)?.text.startsWith("Okay, I'll take you through"); i++) {
    if (h.shown(f)?.who === "menu") await h.choose(f, picks.shift());
    else await h.continueLine(f);
  }
  assert.equal(h.shown(f)?.text, "Okay, I'll take you through to see Denath.", "control: Dave's last line at the portal");
  f.chatPackets.length = 0;
  return f;
}

/** The interface open in the chat, as the client was sent it and as the server has it. */
function open(f) {
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), f.chat, "the server and the client agree on the chat");
  return f.chat;
}

const boxStrings = (f, uid) => f.calls.filter((c) => c.name === "sendString" && c.args[1] === uid).map((c) => c.args[0]);

test("the escort's box is open from the continue to Dave's 'Master!', with no continue line", async (t) => {
  const f = await join(t);
  await h.continueLine(f);
  assert.equal(h.stage(f), STAGE_IN_GROUP);
  assert.deepEqual([boxStrings(f, BOX_TEXT).at(-1), boxStrings(f, BOX_CONTINUE).at(-1)], [ESCORT, ""]);
  const seen = [[open(f), f.player.getPacketSender().isChatboxHeld()]];
  for (let i = 1; i < ESCORT_TICKS; i++) { h.tick(f); seen.push([open(f), f.player.getPacketSender().isChatboxHeld()]); }
  assert.deepEqual(seen, Array(ESCORT_TICKS).fill([MESSAGE_BOX, true]));
  assert.deepEqual(f.chatPackets, [MESSAGE_BOX], "opened once, and nothing closes it");
  h.tick(f);
  assert.equal(open(f), NPC_LINE);
  assert.equal(h.shown(f).text, "Master! This person wants to join us!");
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^Indeed\? Well we are one wizard short/);
});

test("a continue during the escort neither closes the box nor brings Dave's line early", async (t) => {
  const f = await join(t);
  await h.continueLine(f);
  h.ticks(f, 9);
  await h.continueLine(f);
  assert.equal(open(f), MESSAGE_BOX);
  h.ticks(f, ESCORT_TICKS - 11);
  assert.deepEqual([open(f), h.shown(f)], [MESSAGE_BOX, null]);
  h.tick(f);
  assert.equal(h.shown(f).text, "Master! This person wants to join us!");
});

test("one who is moved out of the room during the escort is left with no box, and can walk", async (t) => {
  const f = await join(t);
  await h.continueLine(f);
  h.ticks(f, 10);
  assert.equal(open(f), MESSAGE_BOX);
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  h.ticks(f, ESCORT_TICKS);
  assert.deepEqual([open(f), h.shown(f), f.player.getDialogueManager().isActive()], [CLOSED, null, false]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});
