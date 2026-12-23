// Run after `yarn build`: node --test tests/dwarf-cannon-chat.test.cjs
// Dwarf Cannon against the talks in rsprox.com recordings of the quest (normal worlds): the chat animation the
// client is sent with each line. Ticks are eb578e8de56041d48c724740d2af2a04's (revision 243).
// Real packets, real plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const CHAT_LEFT_HEAD = (231 << 16) | 2;
const CHAT_RIGHT_HEAD = (217 << 16) | 2;
const ALL_RAILINGS = 0b111111;
const { encodeWidgetSetAnimation } = require("../dist/net/protocol/ClientProtocol");
const { rolls } = require("../plugins/quests/quests/DwarfCannon.Quest.js")._test;
/** The six broken railings, and the tile the player clicks each from. */
const RAILINGS = [
  [15590, [2555, 3479], [2555, 3480]],
  [15591, [2557, 3468], [2557, 3469]],
  [15592, [2559, 3458], [2559, 3459]],
  [15593, [2563, 3457], [2563, 3458]],
  [15594, [2573, 3457], [2573, 3458]],
  [15595, [2577, 3457], [2577, 3458]],
];
let I;
let N;

before(async () => {
  h.key = "dwarf_cannon";
  await h.setup([[2567, 3460], [2555, 3479], [2577, 3457], [2570, 3443], [2571, 9850], [3012, 3454]]);
  I = h.core.ItemIdentifiers;
  N = h.core.NpcIdentifiers;
});
after(() => h.teardown());

/** A player at `stage`, with every chat animation the client is sent. */
function actor(t, stage, { items = [], at = [2567, 3459, 0], mask = 0 } = {}) {
  const f = h.actor(t, { at, items, done: [], attributes: { "dwarf-cannon:stage-schema": 1, "dwarf-cannon:rails-fixed-mask": mask } });
  h.quest().setStage(f.player, stage);
  f.heads = [];
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation, ...rest) => {
    if (uid === CHAT_LEFT_HEAD || uid === CHAT_RIGHT_HEAD) f.heads.push(typeof animation === "number" ? animation : animation.getId());
    return animate(uid, animation, ...rest);
  };
  return f;
}

/** Plays what `start` opens to its end: "P" or the NPC's initial and the chat animation, a line each. */
async function play(f, start, picks = []) {
  const from = f.said.length;
  await h.converse(f, start, picks);
  const lines = f.said.slice(from).filter((line) => line.who !== "menu" && !/Statement/.test(line.who));
  assert.equal(f.heads.length, lines.length, `one chat animation a line: ${JSON.stringify(lines)}`);
  return lines.map((line, i) => `${line.who === "PLAYER" ? "P" : line.who.replace("Captain ", "")[0]}${f.heads[i]}`).join(" ");
}

const talkTo = (f, id, tile) => () => h.talk(f, h.spawn(f, id, tile));
const lawgof = (f) => talkTo(f, N.CAPTAIN_LAWGOF, [2567, 3460, 0]);

test("Lawgof's start (a1f3b1aef1b04ca39ea2dc302b13ceec t2323-2364)", async (t) => {
  const f = actor(t, 0, { items: [I.HAMMER] });
  assert.equal(await play(f, lawgof(f), ["Yes."]), "P588 L569 P554 L599 L598 P567 L570 L569 P588 L588 P567");
});

test("the last railing fixed: \"I've fixed all these railings now.\" is sent with 567, whichever railing is last (59a6ff70e49b49f29d121f34b536292e t2646, 483e34495bdf4903bddcc1b51892195c t3432)", async (t) => {
  const roll = rolls.next;
  t.after(() => { rolls.next = roll; });
  rolls.next = () => 0;
  for (const [index, [id, tile, stand]] of RAILINGS.entries()) {
    const f = actor(t, 1, { items: [I.RAILING, I.HAMMER], at: [...stand, 0], mask: ALL_RAILINGS & ~(1 << index) });
    const packets = [];
    const session = f.player.getSession();
    const send = session.sendClientPacket.bind(session);
    session.sendClientPacket = (packet, ...rest) => { packets.push(Buffer.from(packet).toString("hex")); return send(packet, ...rest); };
    await h.clickObject(f, id, tile);
    assert.equal(h.shown(f)?.text, "This railing is broken and needs to be replaced.", `railing ${index + 1}`);
    await h.continueLine(f);
    for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
    assert.deepEqual([h.shown(f)?.who, h.shown(f)?.text], ["PLAYER", "I've fixed all these railings now."], `railing ${index + 1}`);
    const heads = packets.filter((packet) => packet.startsWith(encodeWidgetSetAnimation(CHAT_RIGHT_HEAD, 0).toString("hex").slice(0, -4)));
    assert.deepEqual(heads, [encodeWidgetSetAnimation(CHAT_RIGHT_HEAD, 567).toString("hex")], `railing ${index + 1}`);
  }
});

test("the railings report (t538-566)", async (t) => {
  const f = actor(t, 1, { mask: ALL_RAILINGS });
  assert.equal(await play(f, lawgof(f)), "L568 P567 L614 L595 L593 L596 P588 L570");
});

test("the remains: picking them up (t608) and handing them in, where the player's \"Hello.\" differs from the start's (t640-669)", async (t) => {
  const g = actor(t, 3, { at: [2568, 3444, 2] });
  assert.equal(await play(g, () => h.clickObject(g, 0, [2567, 3444])), "P588");
  const f = actor(t, 3, { items: [I.DWARF_REMAINS] });
  assert.equal(await play(f, lawgof(f)), "P567 L588 P612 L613 P576 L617 P588");
});

test("Lollk (t795-811)", async (t) => {
  const f = actor(t, 5, { at: [2570, 9850, 0] });
  const lines = await play(f, () => h.clickObject(f, 1, [2571, 9850]));
  assert.equal(lines, "L568 P588 L588 P567 L567");
});

test("the toolkit talk, and \"Okay, I'll see what I can do.\" in it and in the next one (t917-950, t980-1035)", async (t) => {
  const f = actor(t, 6);
  assert.equal(await play(f, lawgof(f), ["Okay, I'll see what I can do."]), "P567 L568 P567 L588 L591 L588 P567 L588 L567");
  const g = actor(t, 8, { items: [I.TOOLKIT] });
  assert.equal(await play(g, lawgof(g), ["Okay then, just for you!"]), "P567 L567 P588 L567 L568 P567 L568 L589 P562 L589 P567 L568 L591 P588");
});

test("Nulodion (t1123-1150) and the talk that completes the quest (t1246-1280)", async (t) => {
  const f = actor(t, 9, { at: [3012, 3453, 0] });
  assert.equal(await play(f, talkTo(f, N.NULODION, [3012, 3454, 0])), "P567 N588 P589 N588 P575 N590 P567 N589");
  const g = actor(t, 10, { items: [I.NULODIONS_NOTES, I.AMMO_MOULD] });
  assert.equal(await play(g, lawgof(g)), "P567 L567 P567 P589 L569 P567 L588 L590 L589 P589");
});

test("a line no public recording has keeps the default animation", async (t) => {
  const f = actor(t, 2);
  const lines = await play(f, lawgof(f));
  assert.match(lines, /^P\d+ L\d+ P\d+ L\d+$/);
  assert.ok(lines.match(/\d+/g).every((animation) => ["588", "589"].includes(animation)), lines);
});
