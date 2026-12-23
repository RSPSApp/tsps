// Run after `yarn build`: node --test tests/hazeel-cult-places.test.cjs
//
// Where Hazeel Cult's people are, as public rsprox.com recordings on normal worlds have them: Jones in Ceril's room
// (27244c3571ca431f87a34e7dd54baf61 ticks 6174-6229 and five more), Clivet in the hideout once he has been refused
// (ticks 6034-6113 and four more), and Jones gone with the arrest's last fade (tick 6417). Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { encodeVarbit } = require("../dist/net/protocol/ClientProtocol");
const { h, CARNILLEAN, HAZEEL, CAVE, HIDEOUT, setup, enter, own, sentAt, play } = require("./hazeel-cult-harness.cjs");

const CUTSCENE = 14773, LOCATION = 14774;
const HIDEOUT_CLIVET = [2603, 9681];

before(setup);
after(h.teardown);

const at = (npc) => npc && [npc.getLocation().getX(), npc.getLocation().getY()];
const people = (f) => {
  const { CLIVET, CLIVET_2, BUTLER_JONES } = h.core.NpcIdentifiers;
  return { cave: at(own(f, CLIVET)), hideout: at(own(f, CLIVET_2)), jones: at(own(f, BUTLER_JONES)) };
};

test("Clivet is in the cave until he is refused, then in the hideout, also after the quest", (t) => {
  const cave = [2566, 9683], jones = [2566, 3269];
  for (const [side, stage, expected] of [
    [CARNILLEAN, 2, { cave, hideout: undefined, jones }],
    [CARNILLEAN, 4, { cave: undefined, hideout: HIDEOUT_CLIVET, jones }],
    [CARNILLEAN, 9, { cave: undefined, hideout: HIDEOUT_CLIVET, jones: undefined }],
    [HAZEEL, 4, { cave, hideout: undefined, jones }],
    [HAZEEL, 9, { cave, hideout: undefined, jones }],
  ]) assert.deepEqual(people(enter(t, { side, stage, at: HIDEOUT })), expected, `${side} ${stage}`);
});

test("refused, he is there as soon as his raft has gone, and has a word for the player", async (t) => {
  const f = enter(t, { stage: 3, at: CAVE });
  await h.talk(f, own(f, h.core.NpcIdentifiers.CLIVET));
  await play(f, ["Alright, I've made my decision.", "I won't help you."]);
  assert.deepEqual([h.stage(f), people(f).cave, people(f).hideout], [4, undefined, HIDEOUT_CLIVET]);
  f.player.moveTo(new h.core.Location(HIDEOUT_CLIVET[0], HIDEOUT_CLIVET[1] - 1, 0));
  h.ticks(f, 3);
  await h.talk(f, own(f, h.core.NpcIdentifiers.CLIVET_2));
  assert.equal(h.shown(f)?.text, "You! Leave this place at once, before we're forced to make you!");
});

test("Jones's varbits go out with the arrest's last fade", async (t) => {
  const f = enter(t, { stage: 7, at: [2572, 3267, 1] });
  await h.clickObject(f, 2850, [2573, 3267]);
  h.ticks(f, 3);
  await h.clickObject(f, 2851, [2573, 3267]);
  await play(f, [], (line) => line.text.startsWith("Don't think this is over"));
  assert.deepEqual(sentAt(f, encodeVarbit(LOCATION, 1)), []);
  await h.continueLine(f);
  assert.deepEqual([CUTSCENE, LOCATION].map((id) => sentAt(f, encodeVarbit(id, 1))[0]), [f.tick, f.tick]);
});
