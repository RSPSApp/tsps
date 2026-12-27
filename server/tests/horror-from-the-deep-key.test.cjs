// Horror from the Deep: the lighthouse key on the front door, as rsprox.com 1a591ab3cbb643cba9f693cd25873639 ticks 903-914
// (revision 243) plays it, and when Gunnjorn hands out a key.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./horror-from-the-deep-harness.cjs");
const { h, enter, where, has, said, flags, varbit, npcFor, play, clickLoc, useOnLoc, fill, NPC, FLAG, BRIDGES, DOORSTEP, OUTPOST } = H;

before(H.setup);
after(() => h.teardown());

const DOOR = 4577, DOOR_TILE = [2509, 3636], FRONT_DOOR_VARBIT = 39;
const KEYED = BRIDGES | FLAG.KEY_GIVEN;
const key = ["LIGHTHOUSE_KEY"];

for (const [how, open] of [["used on the door", (f) => useOnLoc(f, "LIGHTHOUSE_KEY", DOOR, DOOR_TILE)], ["in the pack at a click", (f) => clickLoc(f, DOOR, DOOR_TILE)]]) {
  test(`the key ${how} unlocks it, is used up, and stage 2 comes with it`, async (t) => {
    const f = enter(t, { stage: 1, flags: KEYED, items: key, at: DOORSTEP });
    await open(f);
    h.ticks(f, 3);
    assert.deepEqual(said(f), ["You unlock the Lighthouse front door."]);
    assert.equal(has(f, "LIGHTHOUSE_KEY"), 0);
    assert.equal(varbit(f, FRONT_DOOR_VARBIT), 1);
    assert.equal(h.stage(f), 2);
    assert.deepEqual(where(f), DOORSTEP, "the door is not opened yet");
    await clickLoc(f, DOOR, DOOR_TILE);
    h.ticks(f, 6);
    assert.deepEqual(where(f), [2445, 4596, 0], "the next click leads in");
  });
}

test("before the bridge is fixed the key only unlocks the door, and Larrissa still holds the player back", async (t) => {
  const f = enter(t, { stage: 1, flags: FLAG.BRIDGE_LEFT | FLAG.KEY_GIVEN, items: key, at: DOORSTEP });
  await useOnLoc(f, "LIGHTHOUSE_KEY", DOOR, DOOR_TILE);
  h.ticks(f, 3);
  assert.deepEqual([h.stage(f), varbit(f, FRONT_DOOR_VARBIT), has(f, "LIGHTHOUSE_KEY")], [1, 1, 0]);
  await clickLoc(f, DOOR, DOOR_TILE);
  h.ticks(f, 3);
  assert.match(h.shown(f)?.text ?? "", /^Please adventurer/);
  assert.equal(h.stage(f), 1);
});

test("a key used on a door that is already unlocked stays in the pack", async (t) => {
  const f = enter(t, { stage: 2, flags: KEYED | FLAG.DOOR, items: key, at: DOORSTEP });
  await useOnLoc(f, "LIGHTHOUSE_KEY", DOOR, DOOR_TILE);
  h.ticks(f, 3);
  assert.equal(has(f, "LIGHTHOUSE_KEY"), 1);
  assert.equal(h.stage(f), 2);
});

const gunnjorn = async (t, options, prepare = () => {}, stop) => {
  const f = enter(t, { stage: 1, at: OUTPOST, ...options });
  prepare(f);
  await h.talk(f, npcFor(f, NPC.GUNNJORN));
  return [f, await play(f, [], stop)];
};
const OFFERED = "Sure. Here you go.", AGAIN = "No problem. Here you go.", ORDINARY = "The best way to train, is to go round the course in a clockwise direction.";

test("Gunnjorn gives the key once, and another only when it is nowhere", async (t) => {
  let [f, lines] = await gunnjorn(t, {});
  assert.equal(lines.at(-1).text, OFFERED);
  assert.deepEqual([has(f, "LIGHTHOUSE_KEY"), flags(f)], [1, FLAG.KEY_GIVEN]);
  [f, lines] = await gunnjorn(t, { flags: FLAG.KEY_GIVEN });
  assert.equal(lines.at(-1).text, AGAIN);
  assert.equal(has(f, "LIGHTHOUSE_KEY"), 1);
  const elsewhere = {
    "in the pack": (f) => f.player.getInventory().adds(H.idOf("LIGHTHOUSE_KEY"), 1),
    "in the bank": (f) => f.player.getBank(0).add(new h.core.Item(H.idOf("LIGHTHOUSE_KEY"), 1), false),
    "on the ground": (f) => h.core.ItemOnGroundManager.registers(f.player, new h.core.Item(H.idOf("LIGHTHOUSE_KEY"), 1)),
  };
  for (const [place, put] of Object.entries(elsewhere)) {
    [f, lines] = await gunnjorn(t, { flags: FLAG.KEY_GIVEN }, put);
    assert.equal(lines.at(-1).text, ORDINARY, place);
    assert.equal(has(f, "LIGHTHOUSE_KEY"), place === "in the pack" ? 1 : 0, place);
  }
  [f, lines] = await gunnjorn(t, { flags: FLAG.KEY_GIVEN | FLAG.DOOR });
  assert.equal(lines.at(-1).text, ORDINARY, "the door is unlocked");
  assert.equal(has(f, "LIGHTHOUSE_KEY"), 0);
});

test("with a full pack Gunnjorn keeps the key, also when it fills up while he talks", async (t) => {
  let [f, lines] = await gunnjorn(t, {}, fill);
  assert.equal(lines.at(-1).text, "Well, I would give you the key, but apparently you don't have any room.");
  assert.equal(flags(f), 0);
  [f, lines] = await gunnjorn(t, {}, () => {}, ({ text }) => text.startsWith("Yes, she did!"));
  fill(f);
  lines = await play(f);
  assert.ok(!lines.some(({ text }) => text === OFFERED), "he doesn't say it");
  assert.deepEqual([has(f, "LIGHTHOUSE_KEY"), flags(f)], [0, 0]);
});
