// Run after `yarn build`: node --test tests/moon-clan-seal.test.cjs
// The Seal of Passage: Captain Bentley's later trips go without it (rsprox 227/01754 t3932), and on Lunar Isle the Moon
// Clan sends a player without it back to Rellekka (227/01754 t4022, 227/910352 t4216; Wiki: Seal of Passage). Real plugins,
// players and clicks.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SEAL = 9083, MARKETPLACE = [2645, 3672, 0], ISLE = [2130, 3899, 2];
/** The clan at their own tiles: id, tile, where the player stands. */
const CLAN = {
  Oneiromancer: [3835, [2151, 3868, 0], [2150, 3868, 0]],
  "Baba Yaga": [3837, [2450, 4647, 0], [2450, 4646, 0]],
  "Pauline Polaris": [3838, [2073, 3921, 0], [2073, 3920, 0]],
  Meteora: [3839, [2082, 3894, 0], [2082, 3893, 0]],
  "Melana Moonlander": [3840, [2095, 3906, 0], [2095, 3907, 0]],
  Selene: [3841, [2085, 3914, 0], [2085, 3913, 0]],
  "Rimae Sirsalis": [3842, [2104, 3907, 0], [2103, 3907, 0]],
  "Sirsal Banker": [3843, [2097, 3921, 0], [2098, 3921, 0]],
  "Bouquet Mac Hyacinth": [3850, [2109, 3920, 0], [2109, 3919, 0]],
};
const TALK = ["PLAYER: Hi, I...", "What are you doing here, Fremennik?!", "PLAYER: I have a seal of pass...", "No you do not! Begone!",
  "PLAYER: Ooops. Suppose I need a seal of passage when I'm walking around that island."];
let elite = null;

before(async () => {
  h.key = "lunar_diplomacy";
  await h.setup([[2222, 3796], [2138, 3899], [2620, 3686], [2150, 3867], [2075, 3920], [2100, 3915], [2100, 3890], [2450, 4647]], { definitions: true });
  h.PM.createApi("EliteDiaryStandIn").onCustomEvent("diary:is-complete", (request) => {
    if (request.player === elite && request.diary === "fremennik" && request.tier === "elite") request.complete = true;
  });
});
after(() => h.teardown());

const place = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };

function visit(t, [id, tile, at], { stage = 190, items = [] } = {}) {
  const f = h.actor(t, { at, stage, done: [], items });
  f.npc = h.spawn(f, id, tile);
  f.npc.getMovementQueue().setBlockMovement(true);
  h.ticks(f, 3);
  f.messages.length = 0;
  return f;
}

const options = (f) => f.npc.getCurrentDefinition(f.player).getActions();
const use = (f, label) => h.talk(f, f.npc, options(f).indexOf(label) + 1);

test("Captain Bentley's later trips go without the seal, asked or by Travel", async (t) => {
  for (const stage of [125, 190]) {
    const labels = options(visit(t, [3857, [2222, 3796, 2], [2223, 3796, 2]], { stage }));
    for (const how of ["Talk-to", "Travel"].filter((label) => labels.includes(label))) {
      const f = visit(t, [3857, [2222, 3796, 2], [2223, 3796, 2]], { stage });
      if (how === "Talk-to") await h.converse(f, () => use(f, how));
      else await use(f, how);
      for (let i = 0; i < 20 && String(place(f)) !== String(ISLE); i++) h.tick(f);
      assert.deepEqual(place(f), ISLE, `${stage}, ${how}`);
      assert.equal(f.messages.some(({ text }) => /Seal of Passage/.test(text)), false);
    }
  }
});

test("his first crossing still needs it", async (t) => {
  const f = visit(t, [3857, [2222, 3796, 2], [2223, 3796, 2]], { stage: 120 });
  await h.converse(f, () => use(f, "Talk-to"));
  h.ticks(f, 16);
  assert.deepEqual(place(f), [2223, 3796, 2]);
  assert.equal(h.stage(f), 120);
});

test("without the seal every option of every clan member ends at Rellekka", async (t) => {
  for (const [name, spot] of Object.entries(CLAN)) {
    const labels = options(visit(t, spot)).filter((label) => label && label !== "null" && label !== "Examine");
    assert.ok(labels.includes("Talk-to"), name);
    for (const label of labels) {
      const f = visit(t, spot);
      const lines = await h.converse(f, () => use(f, label));
      assert.deepEqual(lines.map((line) => line.replace(/^(?!PLAYER).*?: /, "")), TALK, `${name}, ${label}`);
      assert.deepEqual(place(f), MARKETPLACE, `${name}, ${label}`);
    }
  }
});

test("a carried or worn seal, or the elite diary, is enough", async (t) => {
  for (const [name, spot] of Object.entries(CLAN)) {
    for (const by of ["carried", "worn", "diary"]) {
      const f = visit(t, spot, { items: by === "carried" ? [SEAL] : [] });
      if (by === "worn") f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(SEAL, 1));
      elite = by === "diary" ? f.player : null;
      await use(f, "Talk-to");
      const line = h.shown(f)?.text;
      assert.ok(line && line !== "Hi, I...", `${name}, ${by}: ${line}`);
      elite = null;
    }
  }
});

test("a player who has walked off or is held isn't sent back", async (t) => {
  for (const change of [
    (f) => { f.player.moveTo(new h.core.Location(2093, 3913, 0)); h.ticks(f, 2); },
    (f) => f.player.getMovementQueue().setBlockMovement(true),
  ]) {
    const f = visit(t, CLAN.Selene);
    await use(f, "Talk-to");
    for (let i = 0; i < 3; i++) await h.continueLine(f);
    assert.equal(h.shown(f).text, "No you do not! Begone!");
    change(f);
    const at = place(f);
    if (h.shown(f)) await h.continueLine(f);
    h.ticks(f, 3);
    assert.deepEqual(place(f), at);
    assert.equal(h.shown(f), null);
  }
});

test("a clue's talk goes before the seal, as in 227/910352", () => {
  const hooks = h.PM.beforeNpcInteractionHooks.map((hook) => hook.pluginName);
  const clues = hooks.filter((name) => /Treasure/.test(name));
  assert.ok(clues.length > 0, String(hooks));
  assert.ok(hooks.indexOf("MoonClanSeal") > hooks.lastIndexOf(clues.at(-1)), String(hooks));
});
