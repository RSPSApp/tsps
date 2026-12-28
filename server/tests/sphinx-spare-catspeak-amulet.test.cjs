// Run after `yarn build`: node --test tests/sphinx-spare-catspeak-amulet.test.cjs
//
// The Sphinx after Icthlarin's Little Helper (OSRS Wiki, Transcript:Sphinx, Catspeak amulet and Catspeak amulet(e)): any
// cat interests her at every stage of A Tail of Two Cats, and one that follows gets a player without a catspeak amulet a
// spare. Real plugins, transcripts, pets and clicks. No client ran.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SOPHANEM = [3300, 2785, 0];
const AMULET = 4677, ENCHANTED = 6544;
const SPARE = "Do you have a spare amulet of catspeak?";
const REFUSAL = "I have no interest in speaking with you.";
h.key = "a_tail_of_two_cats";
let I, core;
before(async () => { await h.setup([SOPHANEM]); core = h.core; I = core.ItemIdentifiers; });
after(() => h.teardown());

const item = (id) => new core.Item(id, 1);
const carried = (f, id) => f.player.getInventory().getAmount(id);
const amulets = (f) => carried(f, AMULET) + carried(f, ENCHANTED);

function setUp(t, { stage = 0, cat = I.PET_CAT, follows = true, done = [], prepare } = {}) {
  const f = h.actor(t, { stage, at: SOPHANEM, done: ["gertrudes_cat", "ictlharins_little_helper", ...done] });
  if (cat && follows) {
    const request = { player: f.player, itemId: cat, following: false };
    core.PluginManager.emitCustomEvent("pets:summon", request);
    assert.equal(request.following, true, "the cat follows");
  } else if (cat) f.player.getInventory().add(item(cat), false);
  prepare?.(f);
  f.sphinx = h.spawn(f, 4209, [3300, 2783, 0]);
  f.ask = (picks = []) => h.converse(f, () => h.talk(f, f.sphinx), picks);
  return f;
}
const has = (lines, text) => lines.some((line) => line.includes(text));
const follower = (f) => {
  const request = { player: f.player, pet: null };
  core.PluginManager.emitCustomEvent("pets:current", request);
  return request.pet;
};
const OTHER = { 6: ["Talk about something else."], 10: ["Talk about something else."] };

test("every kind of cat interests her, following or carried, and gets the spare", async (t) => {
  for (const [name, cat] of [["kitten", I.PET_KITTEN], ["hell-kitten", I.HELL_KITTEN], ["hellcat", I.HELL_CAT],
    ["overgrown hellcat", I.OVERGROWN_HELLCAT], ["wily cat", I.WILY_CAT], ["last wily cat", I.WILY_CAT_6], ["wily hellcat", I.WILY_HELLCAT],
    ["lazy cat", I.LAZY_CAT], ["lazy hellcat", I.LAZY_HELL_CAT]]) {
    for (const follows of [true, false]) await t.test(`${name}, ${follows ? "following" : "carried"}`, async (s) => {
      const f = setUp(s, { cat, follows });
      const lines = await f.ask([SPARE]);
      assert.ok(has(lines, "Good day."), JSON.stringify(lines));
      assert.ok(has(lines, "Ah, how interesting... a cat."), JSON.stringify(lines));
      assert.ok(has(lines, "The Sphinx hands you an amulet of catspeak."), JSON.stringify(lines));
      assert.equal(carried(f, AMULET), 1);
      assert.ok(follower(f) !== null, "the cat follows");
      assert.equal(carried(f, cat), 0, "and is no longer carried");
    });
  }
});

test("the spare at every stage of A Tail of Two Cats, once", async (t) => {
  for (const stage of [0, 1, 2, 3, 4, 5, 6, 10, 20, 30, 40, 50, 60, 70]) await t.test(`stage ${stage}`, async (s) => {
    const f = setUp(s, { stage });
    const other = OTHER[stage] ?? [];
    const lines = await f.ask([...other, SPARE]);
    assert.ok(has(lines, "The Sphinx hands you an amulet of catspeak."), JSON.stringify(lines));
    assert.equal(carried(f, AMULET), 1);
    assert.equal(h.stage(f), stage, "the quest stays where it was");
    const again = await f.ask(other);
    assert.ok(has(again, "MENU") && !has(again, SPARE), JSON.stringify(again));
    assert.equal(amulets(f), 1);
  });
});

test("no spare while an amulet, plain or enchanted, is still the player's", async (t) => {
  const { Equipment } = core;
  const places = {
    carried: (f, id) => f.player.getInventory().add(item(id), false),
    worn: (f, id) => f.player.getEquipment().setItem(Equipment.AMULET_SLOT, item(id)),
    banked: (f, id) => f.player.getBank(0).add(item(id), false),
  };
  for (const [place, put] of Object.entries(places)) for (const id of [AMULET, ENCHANTED]) {
    await t.test(`${id === AMULET ? "plain" : "enchanted"}, ${place}`, async (s) => {
      const f = setUp(s, { stage: 3, prepare: (actor) => put(actor, id) });
      const lines = await f.ask();
      assert.ok(has(lines, "Can you tell me about the gods of the Menaphites?|Nothing. I should go."), JSON.stringify(lines));
      assert.ok(!has(lines, SPARE), JSON.stringify(lines));
      assert.equal(has(lines, "How very foolish."), place === "worn");
    });
  }
});

const drop = (f, id) => require("../dist/net/packet/impl/DropItemPacketListener").DropItemPacketListener
  .drop(f.player, id, core.Inventory.INTERFACE_ID, f.player.getInventory().getItems().findIndex((entry) => entry?.getId() === id));
const lying = (f) => core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((ground) => ground.getItem().getId() === AMULET);

test("a dropped amulet doesn't stop the spare; a second one comes up by Telekinetic Grab, not by hand", async (t) => {
  const f = setUp(t, { stage: 3, prepare: (actor) => actor.player.getInventory().add(item(AMULET), false) });
  drop(f, AMULET);
  assert.deepEqual([amulets(f), lying(f).length], [0, 1]);
  assert.ok(has(await f.ask([SPARE]), "The Sphinx hands you an amulet of catspeak."));
  assert.equal(carried(f, AMULET), 1);

  core.ItemOnGroundManager.pickup(f.player, lying(f)[0]);
  assert.deepEqual([carried(f, AMULET), lying(f).length], [1, 1], "it stays on the ground");
  assert.ok(f.messages.some((message) => message.text === "You already have a catspeak amulet."));

  f.player.getInventory().adds(I.AIR_RUNE, 1).adds(I.LAW_RUNE, 1);
  f.player.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 99);
  const { MagicOnItemPacketListener } = require("../dist/net/packet/impl/MagicOnItemPacketListener");
  new MagicOnItemPacketListener().castGroundItem(f.player, AMULET, ...SOPHANEM.slice(0, 2), 1168);
  h.ticks(f, 6);
  assert.deepEqual([carried(f, AMULET), lying(f).length], [2, 0], JSON.stringify(f.messages.slice(-3)));

  drop(f, AMULET); drop(f, AMULET);
  core.ItemOnGroundManager.pickup(f.player, lying(f)[0]);
  assert.deepEqual([carried(f, AMULET), lying(f).length], [1, 1], "the first by hand is fine");
});

test("a full inventory gets none, and asks again with a slot free", async (t) => {
  const f = setUp(t, { stage: 70, prepare: (actor) => { while (!actor.player.getInventory().isFull()) actor.player.getInventory().add(item(I.BUCKET), false); } });
  await f.ask([SPARE]);
  assert.equal(amulets(f), 0);
  assert.ok(f.messages.some((message) => /open inventory slot/.test(message.text)), JSON.stringify(f.messages));
  f.player.getInventory().deleteNumber(I.BUCKET, 1);
  await f.ask([SPARE]);
  assert.equal(carried(f, AMULET), 1);
});

test("without a cat she isn't interested, but answers a player she gave the cats' speech (recording 331)", async (t) => {
  for (const stage of [0, 3, 70]) await t.test(`stage ${stage}`, async (s) => {
    const lines = await setUp(s, { stage, cat: null }).ask();
    assert.ok(has(lines, REFUSAL) && !has(lines, "MENU"), JSON.stringify(lines));
  });
  await t.test("after Dragon Slayer II", async (s) => {
    const lines = await setUp(s, { stage: 70, cat: null, done: ["dragon_slayer_ii"] }).ask();
    assert.ok(has(lines, "What do you need human?") && !has(lines, "a cat") && !has(lines, "Good day."), JSON.stringify(lines));
    assert.ok(has(lines, "Can you tell me about the gods of the Menaphites?|Nothing. I should go."), JSON.stringify(lines));
    assert.ok(!has(lines, SPARE), JSON.stringify(lines));
  });
});

test("her help for Bob is still asked at stage 6, and the chores after", async (t) => {
  for (const [stage, answer] of [[6, "What is it human?"], [10, "Have you completed the chores that Bob asked you to?"]]) {
    await t.test(`stage ${stage}`, async (s) => {
      const lines = await setUp(s, { stage, follows: false, prepare: (f) => f.player.getEquipment().setItem(core.Equipment.AMULET_SLOT, item(ENCHANTED)) })
        .ask(["Ask the Sphinx for help for Bob."]);
      assert.ok(has(lines, answer), JSON.stringify(lines));
    });
  }
});

test("Recipe for Disaster's Murphy sees a cat in the inventory, and no cat in a catspeak amulet", async (t) => {
  const PAGE = "Recipe for Disaster/Freeing Pirate Pete";
  for (const [name, id, seen] of [["a catspeak amulet", AMULET, false], ["cat", I.PET_CAT, true], ["lazy hellcat", I.LAZY_HELL_CAT, true]]) {
    await t.test(name, (s) => {
      const { player } = setUp(s, { cat: null, prepare: (f) => f.player.getInventory().add(item(id), false) });
      assert.equal(core.PluginManager.emitNpcDialogueCondition({ player, npcId: core.NpcIdentifiers.MURPHY, stepId: "gnpYPb",
        text: "If the player has a cat in their inventory:", pages: [{ page: PAGE }] }), seen);
    });
  }
});

test("cat ears put their own menu before her talk, with a cat and without", async (t) => {
  const EARS = "MENU[Select an Option]: Show the Sphinx your cat ears.|Talk about something else.";
  for (const [name, ears] of [["cat ears", I.CAT_EARS], ["hell cat ears", I.HELL_CAT_EARS]]) await t.test(name, async (s) => {
    const wear = (f) => f.player.getEquipment().setItem(core.Equipment.HEAD_SLOT, item(ears));
    const f = setUp(s, { stage: 70, prepare: wear });
    const shown = await f.ask(["Show the Sphinx your cat ears."]);
    assert.equal(shown[0].toLowerCase(), EARS.toLowerCase());
    assert.ok(has(shown, "Paw-don me, I have something to show mew."), JSON.stringify(shown));
    assert.ok(shown.at(-1).includes("You should leave, before I deliver retribution for your actions."), JSON.stringify(shown));
    const other = await f.ask(["Talk about something else.", SPARE]);
    assert.ok(has(other, "The Sphinx hands you an amulet of catspeak."), JSON.stringify(other));
    const alone = await setUp(s, { stage: 70, cat: null, prepare: wear }).ask(["Talk about something else."]);
    assert.ok(has(alone, REFUSAL), JSON.stringify(alone));
  });
});

test("while Bob waits with her in Dragon Slayer II, something else is her own talk, with a cat and without", async (t) => {
  const dream = (s, cat) => setUp(s, { stage: 70, cat, prepare: (f) => {
    h.quest("dragon_slayer_ii").setStage(f.player, 7);
    f.player.setAttribute("dragon-slayer-ii:dream-progress", 1);
  } });
  await t.test("with a cat", async (s) => {
    const f = dream(s, I.PET_CAT);
    const lines = await f.ask(["Talk about something else.", SPARE]);
    assert.ok(has(lines, "Ah, how interesting... a cat."), JSON.stringify(lines));
    assert.equal(carried(f, AMULET), 1);
  });
  await t.test("without a cat", async (s) => {
    const lines = await dream(s, null).ask(["Talk about something else."]);
    assert.ok(has(lines, REFUSAL) && !has(lines, "Ah, how interesting"), JSON.stringify(lines));
  });
  await t.test("and her help with Bob's memories goes as before", async (s) => {
    const f = dream(s, null);
    f.player.getEquipment().setItem(core.Equipment.AMULET_SLOT, item(AMULET));
    const lines = await f.ask(["Ask the Sphinx for help with Bob's memories."]);
    assert.ok(has(lines, "Bob was just telling me about your dungeon."), JSON.stringify(lines));
    assert.equal(f.player.getAttribute("dragon-slayer-ii:dream-progress"), 2);
  });
});
