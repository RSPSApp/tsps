// Run after `yarn build`: node --test tests/biohazard-headquarters.test.cjs
//
// Upstairs in the Mourner Headquarters: the cage gate and the sickest mourner, as public rsprox.com recordings on
// normal worlds show them (named at each test). Real packets, every plugin, the real transcript.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const POISONED = 6, GATE = 2058, GATE_AT = [2551, 3326], MOURNER = 9230;
const BOX = "You use the key to open the gate.", LOCKED = "The gate is locked. You need a key.";
let I;

before(async () => {
  h.key = "biohazard";
  await h.setup([[2551, 3326]], { definitions: true });
  I = h.core.ItemIdentifiers;
  // The server's own turn: tasks, packets, steps, combat and NPCs in their real order.
  h.tick = (f) => {
    f.tick++;
    h.core.World.process();
  };
});
after(h.teardown);

const locked = (f) => f.messages.filter(({ text }) => text === LOCKED).length;
function actor(t, at, items = [], stage = POISONED) {
  const f = h.actor(t, { stage, at, items, done: ["plague_city"] });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  h.ticks(f, 2);
  return f;
}

const PRAY = "The best I can do is pray for you.";

// The Wiki's transcript; no public recording talks to him.
const SICKEST = [
  ["Just hold your breath and count to ten.", /^You're no doctor!$/],
  [PRAY, /^Pray for me\? You're no doctor/],
  ["There's nothing I can do, it's fatal.", /^You're no doctor!$/],
];
test("the sickest mourner asks for a doctor, and attacks on each answer", async (t) => {
  for (const [answer, last] of SICKEST) {
    const f = actor(t, [2550, 3327, 1]);
    const npc = h.spawn(f, MOURNER, [2551, 3327, 1]);
    const said = [];
    await h.talk(f, npc);
    for (let i = 0; i < 14 && h.shown(f); i++) {
      said.push(h.shown(f).text);
      if (h.shown(f).who === "menu") await h.choose(f, answer); else {
        assert.equal(npc.getCombat().getTarget(), null, "not before his last line is continued");
        await h.continueLine(f);
      }
    }
    assert.match(said[1], /^A doctor\? At last!/);
    assert.match(said.at(-1), last);
    assert.equal(npc.getCombat().getTarget(), f.player, answer);
  }
});

test("with the key he only wants to be left alone, and before the stew he turns the player away", async (t) => {
  for (const [stage, items, line] of [
    [POISONED, [I.KEY_2], "Sorry, I'd like to be left in peace."],
    [7, [], "Sorry, I'd like to be left in peace."],
    [5, [], "Stand back citizen, do not approach me."],
  ]) {
    const f = actor(t, [2550, 3327, 1], items, stage);
    const npc = h.spawn(f, MOURNER, [2551, 3327, 1]);
    await h.talk(f, npc);
    if (h.shown(f)?.who === "PLAYER") await h.continueLine(f);
    assert.equal(h.shown(f)?.text, line, `stage ${stage}`);
    await h.continueLine(f);
    assert.equal(npc.getCombat().getTarget(), null);
  }
});

// 3dbbd0ed20244e8bbb768da411822849 t822-825, a8eb6d7663f545469af0d2609e8a32c1 t972-976.
test("the cage gate opens with its box, and says it is locked as the box is continued", async (t) => {
  const f = actor(t, [2550, 3326, 1], [I.KEY_2]);
  await h.clickObject(f, GATE, GATE_AT);
  assert.equal(h.shown(f)?.text, BOX);
  h.ticks(f, 3);
  assert.deepEqual([f.player.getLocation().getX(), locked(f)], [2552, 0]);
  await h.continueLine(f);
  assert.deepEqual([h.shown(f), locked(f)], [null, 1]);
});
