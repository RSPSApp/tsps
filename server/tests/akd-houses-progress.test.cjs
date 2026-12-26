// Run after `yarn build`: node --test tests/akd-houses-progress.test.cjs
// A Kingdom Divided, the quest's own varbits while the five Houses are asked, helped and brought to the accord, against
// rsprox.com 9405d6837b8244138374f753124a1f84 (revision 243, ticks 8656-15149). Quest Helper reads its step from them.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "a_kingdom_divided";
const LOOKOUT = [1587, 3528, 0], BESIDE = [1588, 3528, 0], OFFICE = [1899, 9957, 0];
const STAGE = 12296;
const RECRUITED = { piscarilius: 12313, arceuus: 12314, lovakengj: 12315, hosidius: 12316, shayzien: 12317 };
const HELPED = { piscarilius: 12318, arceuus: 12319, lovakengj: 12320, hosidius: 12321, shayzien: 12322 };
const LEADERS = { arceuus: 10962, hosidius: 10967, lovakengj: 10973, piscarilius: 10975, shayzien: 10964 };
const TASAKAAL = 8602, FULLORE = 10922, MARTIN = 10890, JORRA = 11037, MORI = 8502, PHILEAS = 7999;
const SULPHUR_POTION = 25812, MOLTEN_GLASS = 1775, DARK_ESSENCE_BLOCK = 13446;
const JOURNAL_CHEST = [41931, [1898, 9957]];
const ATTRIBUTE = "quest.a_kingdom_divided.", ALL_ASKED = { [`${ATTRIBUTE}recruited`]: 31 };

before(() => h.setup([[1587, 3528], [1898, 9957]], { definitions: true }));
after(() => h.teardown());

const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const helped = (f, house) => varbit(f, HELPED[house]);
const talk = (f, id, picks) => h.converse(f, () => h.talk(f, h.spawn(f, id, BESIDE)), picks);
const atLookout = (t, attributes = {}, items = []) =>
  h.actor(t, { stage: 122, at: LOOKOUT, attributes: { ...ALL_ASKED, ...attributes }, items });
const login = (f) => h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });

for (const order of [
  ["arceuus", "hosidius", "lovakengj", "piscarilius", "shayzien"], // as recorded
  ["shayzien", "piscarilius", "arceuus", "lovakengj", "hosidius"],
]) {
  test(`each leader asked moves the quest on by two: ${order.join(", ")}`, async (t) => {
    const f = h.actor(t, { stage: 110, at: LOOKOUT });
    assert.equal(varbit(f, STAGE), 110);
    for (const [i, house] of order.entries()) {
      await talk(f, LEADERS[house]);
      assert.equal(varbit(f, RECRUITED[house]), 1, house);
      assert.equal(varbit(f, STAGE), 112 + 2 * i, house);
    }
    assert.equal(h.stage(f), 110, "the saved stage is the same one");
  });
}

test("a login sends the progress of the leaders asked before it", (t) => {
  const f = h.actor(t, { stage: 110, at: LOOKOUT, attributes: { [`${ATTRIBUTE}recruited`]: 0b01010 } });
  f.player.getPacketSender().sendVarbit(STAGE, 110);
  login(f);
  assert.equal(varbit(f, STAGE), 114);
});

test("Lord Arceuus' favour", async (t) => {
  const f = atLookout(t);
  assert.equal(varbit(f, STAGE), 124);
  await talk(f, LEADERS.arceuus);
  assert.equal(helped(f, "arceuus"), 2);
  await talk(f, TASAKAAL, ["Sulphur in a defence potion. Got it. I'll be back soon."]);
  assert.equal(helped(f, "arceuus"), 6);
  f.player.getInventory().add(new h.core.Item(SULPHUR_POTION, 1), false);
  await talk(f, TASAKAAL);
  assert.equal(helped(f, "arceuus"), 8);
  f.player.setAttribute(`${ATTRIBUTE}helped.arceuus`, 5); // the potion poured on the Doors of Dinh
  login(f);
  assert.equal(helped(f, "arceuus"), 10);
  await talk(f, LEADERS.arceuus);
  assert.equal(helped(f, "arceuus"), 12);
  assert.equal(varbit(f, STAGE), 126);
});

test("Lord Hosidius' favour", async (t) => {
  const f = atLookout(t);
  await talk(f, LEADERS.hosidius);
  assert.equal(helped(f, "hosidius"), 2);
  f.player.setAttribute(`${ATTRIBUTE}helped.hosidius`, 3); // the Barbarian Warlord killed
  login(f);
  assert.equal(helped(f, "hosidius"), 6);
  await talk(f, PHILEAS);
  assert.equal(helped(f, "hosidius"), 8);
  await talk(f, LEADERS.hosidius);
  assert.equal(helped(f, "hosidius"), 10);
  assert.equal(varbit(f, STAGE), 126);
});

test("Phileas' words do not stand in for the Barbarian Warlord's death", async (t) => {
  const f = atLookout(t, { [`${ATTRIBUTE}helped.hosidius`]: 2 });
  login(f);
  await talk(f, PHILEAS);
  assert.equal(f.player.getAttribute(`${ATTRIBUTE}helped.hosidius`), 2);
  assert.equal(helped(f, "hosidius"), 2, "the Warlord is still to be killed");
  await talk(f, LEADERS.hosidius);
  assert.equal(helped(f, "hosidius"), 2, "Lord Hosidius does not take the favour as done");
  f.player.setAttribute(`${ATTRIBUTE}helped.hosidius`, 3); // the Barbarian Warlord killed
  await talk(f, PHILEAS);
  assert.equal(helped(f, "hosidius"), 8, "the same words count after the fight");
});

test("Lord Shayzien's favour", async (t) => {
  const f = atLookout(t);
  await talk(f, LEADERS.shayzien);
  assert.equal(helped(f, "shayzien"), 2);
  f.player.moveTo(new h.core.Location(...OFFICE));
  await h.clickObject(f, ...JOURNAL_CHEST);
  h.ticks(f, 3);
  assert.equal(helped(f, "shayzien"), 6);
  f.player.moveTo(new h.core.Location(...LOOKOUT));
  await talk(f, LEADERS.shayzien);
  assert.equal(helped(f, "shayzien"), 8);
  assert.equal(varbit(f, STAGE), 126);
});

test("Lady Lovakengj's favour", async (t) => {
  const f = atLookout(t);
  await talk(f, LEADERS.lovakengj);
  assert.equal(helped(f, "lovakengj"), 2);
  await talk(f, FULLORE, ["I need some help with Lady Lovakengj."]);
  assert.equal(helped(f, "lovakengj"), 4);
  await talk(f, MARTIN);
  assert.equal(helped(f, "lovakengj"), 6);
  await talk(f, JORRA, ["Evil only triumphs when the good do nothing."]);
  assert.equal(helped(f, "lovakengj"), 10);
  f.player.setAttribute(`${ATTRIBUTE}jorra-assassin-dead`, 1); // the assassin killed
  login(f);
  assert.equal(helped(f, "lovakengj"), 12);
  await talk(f, JORRA);
  assert.equal(helped(f, "lovakengj"), 14);
  await talk(f, LEADERS.lovakengj);
  assert.equal(helped(f, "lovakengj"), 16);
  assert.equal(varbit(f, STAGE), 126);
});

test("Lady Piscarilius' favour", async (t) => {
  const f = atLookout(t);
  await talk(f, LEADERS.piscarilius);
  assert.equal(helped(f, "piscarilius"), 2);
  await talk(f, MORI);
  assert.equal(helped(f, "piscarilius"), 4);
  for (const id of [MOLTEN_GLASS, DARK_ESSENCE_BLOCK]) f.player.getInventory().add(new h.core.Item(id, 1), false);
  await talk(f, MORI);
  assert.equal(helped(f, "piscarilius"), 8);
  f.player.setAttribute(`${ATTRIBUTE}helped.piscarilius`, 3); // woken in the forest
  login(f);
  assert.equal(helped(f, "piscarilius"), 10);
  await talk(f, LEADERS.piscarilius);
  assert.equal(helped(f, "piscarilius"), 12);
  assert.equal(varbit(f, STAGE), 126);
});

test("with all five helped the quest waits for Fullore", (t) => {
  const f = atLookout(t, Object.fromEntries(Object.keys(HELPED).map((house) => [`${ATTRIBUTE}helped.${house}`, 14])));
  assert.equal(varbit(f, STAGE), 134);
});

test("after the accord Fullore sends the player to Lord Hosidius, and he sends them back", async (t) => {
  const f = h.actor(t, { stage: 138, at: LOOKOUT, attributes: ALL_ASKED });
  assert.equal(varbit(f, STAGE), 138);
  await talk(f, FULLORE);
  assert.equal(varbit(f, STAGE), 140);
  await talk(f, LEADERS.hosidius);
  assert.equal(varbit(f, STAGE), 142);
  f.player.getPacketSender().sendVarbit(STAGE, 138);
  login(f);
  assert.equal(varbit(f, STAGE), 142);
});
