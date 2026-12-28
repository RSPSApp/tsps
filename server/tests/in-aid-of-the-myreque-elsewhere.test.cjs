// Run after `yarn build`: node --test tests/in-aid-of-the-myreque-elsewhere.test.cjs
//
// In Aid of the Myreque leaves alone who is not its own: people elsewhere who share a name with a Burgh de Rott townsperson,
// whatever the player's stage, and Drezel and Veliaf once the quest is over. Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, actor, send, each, STAGE } = require("./helpers/in-aid-of-the-myreque-interrupts.cjs");

const PAGE = "In Aid of the Myreque";
/** Every line shown: [player, page, words]. */
const lines = [];
before(async () => {
  await setup();
  // Victor's house is one of those Thieving empties in turn: here he stays in, as he goes with each player's test.
  require("../plugins/skills/thieving/HouseRobbery.Thieving")._test.cycle.nextLeave = Infinity;
  h.PM.createApi("InAidElsewhere").onCustomEvent("npc-dialogue:line", ({ player, playing, text }) => lines.push([player, playing?.page, text]));
});
after(h.teardown);

/** Talks to `id` beside the player and reads up to the first menu: the pages its lines are from. */
async function pagesOf(f, id) {
  const here = f.player.getLocation(), npc = h.spawn(f, id, [here.getX() + 1, here.getY(), here.getZ()]);
  npc.getMovementQueue().setBlockMovement?.(true);
  const actions = (npc.getCurrentDefinition?.(f.player) ?? npc.getDefinition()).getActions(), option = actions.indexOf("Talk-to");
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType: option + 1 });
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
  const opened = h.shown(f);
  for (let i = 0; i < 12 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
  return { opened, pages: [...new Set(lines.filter(([player]) => player === f.player).map(([, page]) => page))] };
}

// Names of Burgh's townspeople and children: Victor of Civitas illa Fortis and Helena of Camdozaal.
const NAMESAKES = { "Victor of Civitas illa Fortis": [13313, [1636, 3099, 0]], "Helena of Camdozaal": [12230, [2952, 5766, 0]] };
for (const [name, [id, at]] of Object.entries(NAMESAKES)) test(`${name}: their own talk at every stage`, async () => {
  let own = null;
  for (const stage of [0, 20, 50, 70, 110, 140, 170, 200, 230, 250, 280]) await each(async (t) => {
    const { opened, pages } = await pagesOf(actor(t, { stage, at }), id);
    own ??= pages;
    assert.ok(opened, `${stage}: nothing opened`);
    assert.deepEqual(pages, own, `stage ${stage}: ${opened.text}`);
    assert.ok(!pages.includes(PAGE), `stage ${stage}: ${opened.text}`);
  });
});

test("Burgh's own townspeople and children still have the quest's lines", async (t) => {
  for (const id of [4469, 4455, 4458]) assert.deepEqual((await pagesOf(actor(t, { stage: 70, at: [3484, 3242, 0] }), id)).pages, [PAGE], `${id}`);
});

const LATER = ["darkness_of_hallowvale", "taste_of_hope"];
function after430(t, at, done) {
  const f = actor(t, { stage: STAGE.COMPLETE, at });
  for (const key of done) h.quest(key).setStage(f.player, h.quest(key).completionValue);
  return f;
}
for (const done of [[], LATER.slice(0, 1), LATER]) {
  test(`Drezel once the quest is over, without the library key, has his own talk (${done.length} later quests done)`, async (t) => {
    const { opened, pages } = await pagesOf(after430(t, [3440, 9896, 0], done), 9805);
    assert.ok(opened, "nothing opened");
    assert.notEqual(opened.text, "I've lost my library key.");
    assert.ok(!pages.includes(PAGE), opened.text);
  });

  // 8277 is the world's, whose form follows the player's quests; 9489 is the form this quest's Veliaf talks as.
  for (const id of [8277, 9489]) test(`Veliaf (${id}) once the quest is over is the later quests' (${done.length} of them done)`, async (t) => {
    const { opened, pages } = await pagesOf(after430(t, [3493, 9630, 0], done), id);
    assert.ok(!pages.includes(PAGE), opened?.text);
    // Once both are done no page has a talk for him here.
    if (done.length < LATER.length) assert.ok(pages.length > 0, `${opened?.text}: no transcript's line`);
  });
}

test("during the quest a lost library key is still Drezel's to give again", async (t) => {
  const { opened } = await pagesOf(actor(t, { stage: 360, at: [3440, 9896, 0] }), 9805);
  assert.equal(opened.text, "I've lost my library key.");
});
