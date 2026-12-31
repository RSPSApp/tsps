// Run after `yarn build`: node --test tests/song-of-the-elves-crwys.test.cjs
//
// Lord Crwys hides as a tree. Once it is chopped he stands there; a talk closed half-way has to start again from him.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const TREE = [2176, 3211, 0], BESIDE = [2176, 3210, 0];
const RECRUITED = "quest.song_of_the_elves.recruited-elders";
const BRONZE_AXE = 1351;

before(async () => { h.key = "song_of_the_elves"; await h.setup([[2176, 3211]], { definitions: true }); });
after(() => h.teardown());

test("a talk with Lord Crwys closed half-way starts again when he is spoken to", async (t) => {
  const f = h.actor(t, { stage: 150, at: BESIDE, done: [],
    attributes: { "quest.song_of_the_elves.crwys-clue-heard": true } });
  const { NpcIdentifiers } = h.core;
  const tree = h.spawn(f, NpcIdentifiers.COL_00FFFF_TREE_COL_2, TREE);
  f.player.getInventory().addItem(new h.core.Item(BRONZE_AXE, 1));
  await h.talk(f, tree);
  h.ticks(f, 2);
  assert.ok(h.shown(f), "chopping the tree starts his talk");
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 2);
  await h.talk(f, h.spawn(f, NpcIdentifiers.LORD_PIQUAN_CRWYS, TREE));
  for (let i = 0; i < 60; i++) {
    const line = h.shown(f);
    if (line?.who === "menu") await h.choose(f, line.text.split("|")[0]);
    else if (line) await h.continueLine(f);
    else h.tick(f);
    if (Number(f.player.getAttribute(RECRUITED)) & 1) break;
  }
  assert.equal(Number(f.player.getAttribute(RECRUITED)) & 1, 1, JSON.stringify(f.said?.slice(-6)));
});
