// Run after `yarn build`: node --test tests/meiyerditch-medium-caves.test.cjs
//
// The Meiyerditch Laboratories' two 74 Agility caves, as recorded (rsprox 227/910303, 227/910312, 227/910335, 227/910575,
// rev 227, Leagues V; every crossing goes south). Real plugins, player, cache and map; the caves are clicked with
// object_option packets. No client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.tick = h.worldTick; // the timings below count from the tick the player arrives on

const STAGE = require("../plugins/quests/quests/Stages.SinsOfTheFather");
const BUSY_VARBIT = 12393;
const RESET = 65535; // animation -1 as it is sent
/** Each pair's caves with the tile before them: [loc id, its tile, the tile before it]. */
const PAIRS = [
  { north: [43755, [3560, 9813], [3560, 9814, 0]], south: [43756, [3560, 9810], [3560, 9809, 0]] },
  { north: [43758, [3555, 9787], [3555, 9788, 0]], south: [43757, [3555, 9784], [3555, 9783, 0]] },
];

before(async () => {
  h.key = "sins_of_the_father";
  await h.setup([[3560, 9813], [3555, 9787]], { definitions: true });
});
after(() => h.teardown());

function actor(t, at, { agility = 99, stage = STAGE.STARTED } = {}) {
  const f = h.actor(t, { at, stage });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.AGILITY, agility);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.AGILITY, agility, false);
  h.ticks(f, 3);
  const face = f.player.setPositionToFace;
  f.faced = [];
  f.player.setPositionToFace = function (tile) {
    if (tile) f.faced.push({ tick: f.tick, at: [tile.getX(), tile.getY()] });
    return face.call(this, tile);
  };
  f.calls.length = f.animations.length = f.messages.length = 0;
  return f;
}
const tile = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const click = (f, [id, [x, y]]) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const crossing = (f) => f.player.getAttribute("agility.obstacle") != null;

/** Clicks from a few tiles away; then what each tick sent, by ticks from the player's arrival before the cave. */
async function crawl(f, cave) {
  const stand = String(cave[2]);
  await click(f, cave);
  for (let i = 0; String(tile(f)) !== stand; i++) {
    assert.ok(i < 20, `never reached ${stand}`);
    h.tick(f);
  }
  const arrived = f.tick, seen = [];
  for (let n = 0; n <= 4; n++) {
    if (n) h.tick(f);
    const now = (list) => list.filter((entry) => entry.tick === arrived + n);
    const calls = (name) => now(f.calls).filter((call) => call.name === name).map((call) => call.args);
    seen.push({
      at: tile(f), anims: now(f.animations).map((a) => a.id), sounds: calls("sendSoundEffect"),
      busy: calls("sendVarbit").filter(([id]) => id === BUSY_VARBIT).map(([, value]) => value), faced: now(f.faced).at(-1)?.at,
    });
  }
  return seen;
}

for (const { north, south } of PAIRS) {
  for (const [way, near, far, dy] of [["south, as recorded", north, south, -1], ["north (ours: it mirrors the way south)", south, north, 1]]) {
    test(`cave ${near[0]} ${way}: a tick facing it, the crawl with its sound and BUSY, then the far side`, async (t) => {
      const [x, y] = near[2];
      const f = actor(t, [x, y - dy * 2, 0]);
      const [, faces, crawls, lands, still] = await crawl(f, near);
      assert.deepEqual(faces, { at: near[2], anims: [], sounds: [], busy: [], faced: near[1] });
      assert.deepEqual(crawls, { at: near[2], anims: [2796], sounds: [[2454, 2, 4]], busy: [1], faced: undefined });
      assert.deepEqual(lands, { at: far[2], anims: [RESET], sounds: [], busy: [0], faced: [x, far[2][1] + dy] });
      assert.deepEqual(still.at, far[2]);
      assert.equal(crossing(f), false);
      assert.deepEqual(f.messages, []);
    });
  }

  test(`cave ${north[0]} needs 74 Agility and Sins of the Father begun`, async (t) => {
    for (const setup of [{ agility: 73 }, { stage: 0 }]) {
      const f = actor(t, north[2], setup);
      await click(f, north);
      h.ticks(f, 5);
      assert.deepEqual([tile(f), f.animations, f.messages.length], [north[2], [], 1], JSON.stringify(setup));
    }
    const f = actor(t, north[2], { agility: 74 });
    await click(f, north);
    h.ticks(f, 5);
    assert.deepEqual(tile(f), south[2]);
  });
}

test("cave 43755 is walked to round the wall when its far end is the nearer one, as recorded (227/910312 tick 1259)", async (t) => {
  const [{ north, south }] = PAIRS;
  for (const start of [[3553, 9810, 0], [3550, 9807, 0], [3554, 9811, 0]]) {
    const f = actor(t, start);
    const seen = await crawl(f, north);
    assert.deepEqual([seen[2].anims, seen[3].at, f.messages], [[2796], south[2], []], `from ${start}`);
  }
});

test("clicks during the crawl don't turn the player back or start another", async (t) => {
  const [{ north, south }] = PAIRS;
  const f = actor(t, north[2]);
  await click(f, north);
  for (let i = 0; !f.animations.length; i++) { assert.ok(i < 10); h.tick(f); }
  await click(f, north);
  await f.connection.dispatch([{ type: "move", worldX: 3560, worldY: 9817, modifierFlags: 0, run: false }]);
  h.tick(f);
  assert.deepEqual(tile(f), south[2]);
  h.ticks(f, 4);
  assert.deepEqual([tile(f), f.animations.filter((a) => a.id === 2796).length], [south[2], 1]);
});
