// From server/: node --test tests/osf-forester-axe.test.cjs (after yarn build).
// Issue #8783: Legends' Quest's Talk-to claimed the jungle foresters, so One Small Favour's "Good news, I have
// your sharpened axe!" exchange never opened. Talks go through the real npc_option packet path, with all plugins.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "one_small_favour";
const JUNGLE = [2790, 2940, 0];
const FORESTER = 3954;
let core;
let I;
before(async () => {
  await h.setup([[2790, 2940]]);
  core = h.core;
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

const count = (f, id) => f.player.getInventory().getAmount(id);
const GOOD_NEWS = "Good news, I have your sharpened axe!";

/** Talk to a forester and answer with the axe option; returns whether the menu offered it. */
async function exchange(f) {
  await h.talk(f, h.spawn(f, FORESTER, JUNGLE));
  for (let i = 0; i < 20 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
  const menu = h.shown(f);
  const offered = menu?.who === "menu" && menu.text.split("|").includes(GOOD_NEWS);
  if (offered) {
    await h.choose(f, GOOD_NEWS);
    for (let i = 0; i < 60 && h.shown(f); i++) {
      if (h.shown(f).who === "menu") break;
      await h.continueLine(f);
    }
  }
  return offered;
}

for (const stage of [265, 270]) {
  for (const legends of [0, 1]) {
    test(`forester takes the sharpened axe at stage ${stage}, Legends' Quest ${legends ? "started" : "not started"}`, async (t) => {
      const f = h.actor(t, { stage, at: JUNGLE, items: [I.SHARPENED_AXE] });
      if (legends) h.quest("legends_quest").setStage(f.player, 1);
      assert.equal(await exchange(f), true, "the axe option is offered");
      assert.equal(count(f, I.SHARPENED_AXE), 0);
      assert.equal(count(f, I.RED_MAHOGANY_LOG), 1);
      assert.equal(h.stage(f), 275);
    });
  }
}

test("without the axe the forester offers no exchange", async (t) => {
  const f = h.actor(t, { stage: 270, at: JUNGLE });
  assert.equal(await exchange(f), false);
  assert.equal(h.stage(f), 270);
});

test("with One Small Favour not started the foresters still play Legends' Quest talk", async (t) => {
  const f = h.actor(t, { stage: 0, at: JUNGLE });
  h.quest("legends_quest").setStage(f.player, 1);
  await h.talk(f, h.spawn(f, FORESTER, JUNGLE));
  for (let i = 0; i < 20 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
  const options = h.shown(f)?.text ?? "";
  assert.ok(!options.includes(GOOD_NEWS) && options.length > 0, options);
});
