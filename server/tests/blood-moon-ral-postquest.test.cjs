// Run after `yarn build`: node --test tests/blood-moon-ral-postquest.test.cjs
// The Blood Moon Rises: after the quest, Old Man Ral (3772 at (3602, 3209)) plays his
// after-Ivan-leaves talk: the supplies shop, the tome Ivan left with him and another
// Drakan's medallion (Wiki, Transcript:Old Man Ral). Before this he resolved to a form
// no Myreque selector claimed and generic selection played his trapdoor line. Control:
// a player who has not done the quest does not get the medallion menu. No recording
// checked for the reclaim counts; TSPS reclaims one tome and one medallion at a time.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "the_blood_moon_rises";

const RAL = 3772;
const TILE = [3602, 3209], PLAYER = [3602, 3208];
const DONE = ["lost_city", "nature_spirit", "priest_in_peril", "darkness_of_hallowvale", "taste_of_hope", "sins_of_the_father"];
const TOME = 33715, MEDALLION = 22400; // BMR's Tome of Experience version (ItemIdentifiers.TOME_OF_EXPERIENCE_3)
before(() => h.setup([[3602, 3209]], { definitions: true }));
after(() => h.teardown());

const amount = (f, id) => f.player.getInventory().getAmount(id);

async function talk(f, picks = []) {
  const npc = h.spawn(f, RAL, TILE);
  return h.converse(f, () => h.talk(f, npc), picks);
}

test("after The Blood Moon Rises Ral offers another Drakan's medallion", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: h.quest().completionValue, items: [TOME], done: DONE });
  const lines = await talk(f, ["I need another Drakan's Medallion."]);
  assert.ok(lines.some((line) => line.includes("I need another Drakan's Medallion.")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("didn't say you could go down there")), JSON.stringify(lines));
  assert.equal(amount(f, MEDALLION), 1, "Ral gives a medallion");
  assert.ok(f.messages.some((m) => String(m.text ?? m).includes("Old Man Ral gives you another medallion.")), JSON.stringify(f.messages));
});

test("a lost tome is reclaimed from Ral, the one Ivan left with him", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: h.quest().completionValue, done: DONE });
  assert.equal(amount(f, TOME), 0);
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes("That lad left a tome here for you")), JSON.stringify(lines));
  assert.equal(amount(f, TOME), 1, "the deposited tome is handed over as his line shows");
});

test("control: before the quest Ral has no medallion menu", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes("I need another Drakan's Medallion.")), JSON.stringify(lines));
  assert.equal(amount(f, MEDALLION), 0);
});
