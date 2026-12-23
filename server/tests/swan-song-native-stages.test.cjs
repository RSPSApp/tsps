// Run after `yarn build`: node --test tests/swan-song-native-stages.test.cjs
//
// swansong (varbit 2098) is what the player does next: Quest Helper's steps (SwanSong.java), and where the cache puts the
// Wise Old Man on the same values. No recording has the quest being played.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SWANSONG = 2098;
const COLONY_WISE_OLD_MAN = 3365;

before(async () => {
  h.key = "swan_song";
  await h.setup([[2354, 3683], [2937, 3288]], { definitions: true });
});
after(h.teardown);

test("each saved stage sends the step that follows it", (t) => {
  const f = h.actor(t, { at: [2354, 3681, 0], done: [] });
  const sent = (stage) => {
    h.quest().setStage(f.player, stage);
    return f.calls.findLast((c) => c.name === "sendVarbit" && c.args[0] === SWANSONG)?.args[1];
  };
  assert.deepEqual([5, 10, 30, 40, 55, 65, 80, 90, 110, 120, 130, 140, 150, 190].map((stage) => [stage, sent(stage)]), [
    [5, 5], [10, 10], [30, 30], [40, 50], [55, 55], [65, 70], [80, 80], [90, 90], [110, 110], [120, 130], [130, 140],
    [140, 170], [150, 180], [190, 200],
  ]);
  f.player.setAttribute("quest.swan_song.bones-given", 7);
  assert.equal(sent(110), 120, "with his bones, Malignius sends the player to the crafter");
  const { transforms } = h.core.CacheDefinitions.getNpc(COLONY_WISE_OLD_MAN);
  assert.equal(transforms[sent(140)] ?? -1, -1, "the Wise Old Man is not at his place while the queen is fought");
  assert.notEqual(transforms[sent(150)] ?? -1, -1, "and is back once she is dead");
});

// The Wiki's quick guide: "Talk to the Master Crafter with dreadlocks"; its transcript has him nearest the door.
test("the Master Crafter with dreadlocks is the one who knows about pot lids", async (t) => {
  const f = h.actor(t, { at: [2937, 3289, 0], stage: 110, done: [], attributes: { "quest.swan_song.bones-given": 7 } });
  const hear = async (id, tile) => {
    const said = [];
    await h.talk(f, h.spawn(f, id, tile));
    for (let i = 0; i < 20 && h.shown(f); i++) { said.push(h.shown(f).text); await h.continueLine(f); }
    return said.join(" ");
  };
  assert.match(await hear(5811, [2937, 3288, 0]), /That's horrible - ask someone else!/);
  assert.equal(h.stage(f), 110);
  assert.match(await hear(5812, [2937, 3290, 0]), /you just need a pot with a lid/);
  assert.equal(h.stage(f), 120);
  assert.match(await hear(5812, [2937, 3290, 0]), /A pot with a lid\. Nothing more, nothing less\./);
});
