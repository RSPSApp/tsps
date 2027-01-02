// Run after `yarn build`: node --test tests/darkness-of-hallowvale-vyrewatch-escape-and-clicks.test.cjs
//
// Darkness of Hallowvale, a vyrewatch's stop: the longest escape, and an object clicked on the question. The places and ticks
// are the recordings' own; clicks are client bytes.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { STAGE, VARBIT, VARS_ATTRIBUTE, SAVE_VERSION_ATTRIBUTE, impliedVarbits } = require("../plugins/quests/hallowvale/State.DarknessOfHallowvale");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");

before(() => h.setup([[3607, 3199], [3623, 3224], [3629, 3244], [3222, 3218]], { definitions: true }));
after(() => h.teardown());

const u8 = (v) => (v & 255).toString(16).padStart(2, "0");
const le = (v) => u8(v) + u8(v >> 8), leAdd = (v) => u8(v >> 8) + u8(v + 128), beAdd = (v) => u8(v + 128) + u8(v >> 8);
const int = (v) => (v >>> 0).toString(16).padStart(8, "0");
const frame = {
  object: (id, x, y) => `60${beAdd(x)}${le(y)}00${leAdd(id)}`, // the object's first option
  proceed: (group) => `3e${leAdd(0xffff)}${int((group << 16) | 5)}`,
  choose: (n) => `3e${leAdd(n)}${int((219 << 16) | 1)}`,
};
const send = (f, hex) => f.connection.dispatch(decodeClientPackets(Buffer.from(hex, "hex")));
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const text = (f) => h.shown(f)?.text ?? null;
function dice(value, fn) { const random = Math.random; Math.random = () => value; try { return fn(); } finally { Math.random = random; } }

/** A player beside the 3x3 of a flying vyrewatch (its south-west tile is `vyre`), up to the question. */
function asked(t, where, vyre) {
  h.key = "darkness_of_hallowvale";
  const stage = STAGE.COMPLETE;
  const f = h.actor(t, { at: where, stage, done: [], attributes: { [SAVE_VERSION_ATTRIBUTE]: 1, [VARS_ATTRIBUTE]: impliedVarbits(stage) } });
  const skills = f.player.getSkillManager(), { THIEVING } = h.core.Skill;
  skills.setMaxLevels(THIEVING, 99);
  skills.setCurrentLevel(THIEVING, 99, false);
  f.npc = h.spawn(f, 3730, vyre);
  dice(0, () => { AreaManager.process(f.player); AreaManager.process(f.player); });
  for (let i = 0; i < 20 && h.shown(f)?.who !== "menu"; i++) h.tick(f);
  assert.equal(h.shown(f)?.who, "menu");
  return f;
}

test("rsprox.net 395 t9646-9670: a distraction that works ends seven tiles from the vyre, with its message and 2580 = 2", async (t) => {
  const f = asked(t, [3607, 3199, 0], [3607, 3196, 0]);
  const random = Math.random;
  Math.random = () => 0; // fooled
  try { await send(f, frame.choose(3)); h.tick(f); } finally { Math.random = random; }
  await send(f, frame.proceed(217));
  h.tick(f);
  h.ticks(f, 5); // t9665 -> t9670
  assert.equal(at(f)[1], 3203, "where the recording's player is too");
  assert.equal(f.messages.at(-1)?.text, "You manage to distract the vampyre and sneak away.");
  assert.equal(varbit(f, VARBIT.VAMP_HASSLE), 2);
});

for (const [name, where, vyre, door] of [
  ["rsprox.com 712c716e t1613-1614", [3623, 3224, 0], [3624, 3224, 0], [18057, 3625, 3223]],
  ["rsprox.com 71a7dfc3 t5300", [3629, 3244, 0], [3627, 3245, 0], [17600, 3628, 3250]],
]) {
  test(`${name}: a door clicked on the question is answered as a walk click is, and nobody moves`, async (t) => {
    const f = asked(t, where, vyre);
    await send(f, frame.object(...door));
    h.tick(f);
    assert.deepEqual(at(f), where, "the player stays");
    assert.match(String(text(f)), /^Hey, food sack, what's the rush\?/, "in the click's own tick");
    assert.equal(varbit(f, VARBIT.IGNORE_COUNT), 1);
  });
}

test("a ladder at hand is no way out of the question: nobody climbs away from the vyre (the same click)", async (t) => {
  const f = asked(t, [3623, 3218, 0], [3623, 3219, 0]);
  await send(f, frame.object(17974, 3622, 3218));
  h.ticks(f, 3);
  assert.deepEqual(at(f), [3623, 3218, 0]);
  assert.match(String(text(f)), /^Hey, food sack/);
});
