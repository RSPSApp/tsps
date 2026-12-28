// Run after `yarn build`: node --test tests/song-of-the-elves-inversion-potion.test.cjs
// Song of the Elves: the inversion potion made in the pack, as recorded (rsprox 236/911323, ticks 4939, 4944 and 4948).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "song_of_the_elves";
const PESTLE = 233, CRYSTAL = 23802, DUST = 23804, CADANTINE = 23798, WATER = 227, UNFINISHED = 23800, POTION = 23806;
const SPAM = 105, GRIND = 364, MIX = 363, SOUND = 2608;
const BAXTORIAN_FALLS = 110, MAKING_THE_POTION = 120, COMPLETE = 200, NOTHING = "Nothing interesting happens.";
const LLETYA = [2337, 3163, 0];

before(() => h.setup([LLETYA], { definitions: true }));
after(() => h.teardown());

/** `slots`: item ids in the pack from the first slot, null for an empty one. */
function carrying(t, slots, { stage = MAKING_THE_POTION } = {}) {
  const f = h.actor(t, { stage, at: LLETYA, items: [] }), inventory = f.player.getInventory();
  slots.forEach((id, slot) => { if (id !== null) inventory.setItem(slot, new h.core.Item(id, 1)); });
  h.ticks(f, 2);
  f.messages.length = f.animations.length = 0;
  f.sounds = [];
  f.xp = [];
  const sender = f.player.getPacketSender(), sound = sender.sendSound.bind(sender);
  sender.sendSound = (id, ...rest) => { f.sounds.push({ tick: f.tick, id }); return sound(id, ...rest); };
  const skills = f.player.getSkillManager();
  for (const give of ["addExperience", "addExperiences"]) {
    const real = skills[give].bind(skills);
    // One of them may call the other: only the outer call is noted.
    skills[give] = (skill, amount, ...rest) => {
      if (!f.giving) f.xp.push([skill.getName(), amount]);
      f.giving = true;
      try { return real(skill, amount, ...rest); } finally { f.giving = false; }
    };
  }
  return f;
}
const pack = (f, length) => f.player.getInventory().getItems().slice(0, length).map((item) => (item?.getId() > 0 ? item.getId() : null));
const packet = (f, from, to) => {
  const items = f.player.getInventory().getItems();
  return { type: "inventory_use_on", slot: from, itemId: items[from].getId(),
    target: { kind: "inventory", slot: to, itemId: items[to].getId() } };
};
/** Uses the item in one slot on the other. */
const use = (f, from, to) => h.dispatch(f, packet(f, from, to));

test("the crystal is ground to dust in its own slot, with the grinding, its sound and the filterable line", async (t) => {
  const f = carrying(t, [PESTLE, WATER, CADANTINE, CRYSTAL]);
  await use(f, 0, 3);
  assert.deepEqual(pack(f, 5), [PESTLE, WATER, CADANTINE, DUST, null]);
  assert.deepEqual(f.animations.map(({ id }) => id), [GRIND]);
  assert.deepEqual(f.sounds.map(({ id }) => id), [SOUND]);
  assert.deepEqual(f.messages.map(({ text, type }) => [text, type]), [["You grind the crystal into dust.", SPAM]]);
  assert.deepEqual(f.xp, []);
});

test("the herb goes into the vial of water without a message or experience, and the potion takes the vial's slot", async (t) => {
  const f = carrying(t, [PESTLE, WATER, CADANTINE, DUST]);
  await use(f, 2, 1);
  assert.deepEqual(pack(f, 5), [PESTLE, UNFINISHED, null, DUST, null]);
  assert.deepEqual(f.animations.map(({ id }) => id), [MIX]);
  assert.deepEqual(f.sounds.map(({ id }) => id), [SOUND]);
  assert.deepEqual([f.messages, f.xp], [[], []]);
});

test("the dust finishes the potion in its slot, with 5 Herblore experience and no message", async (t) => {
  const f = carrying(t, [PESTLE, UNFINISHED, null, DUST]);
  const { HERBLORE } = h.core.Skill, before = f.player.getSkillManager().getExperience(HERBLORE);
  await use(f, 3, 1);
  assert.deepEqual(pack(f, 5), [PESTLE, POTION, null, null, null]);
  assert.deepEqual(f.animations.map(({ id }) => id), [MIX]);
  assert.deepEqual(f.sounds.map(({ id }) => id), [SOUND]);
  assert.deepEqual(f.messages, []);
  assert.deepEqual(f.xp, [["Herblore", 5]]);
  assert.ok(f.player.getSkillManager().getExperience(HERBLORE) > before);
});

test("clicked the other way round, each product takes the same slot", async (t) => {
  const f = carrying(t, [CRYSTAL, CADANTINE, WATER, PESTLE]);
  await use(f, 0, 3);
  assert.deepEqual(pack(f, 4), [DUST, CADANTINE, WATER, PESTLE]);
  await use(f, 2, 1);
  assert.deepEqual(pack(f, 4), [DUST, null, UNFINISHED, PESTLE]);
  await use(f, 2, 0);
  assert.deepEqual(pack(f, 4), [null, null, POTION, PESTLE]);
});

test("the clicked copies are the ones used, with a full pack too", async (t) => {
  const f = carrying(t, [WATER, CADANTINE, ...Array(24).fill(PESTLE), CADANTINE, WATER]);
  await use(f, 26, 27);
  assert.deepEqual([pack(f, 2), pack(f, 28).slice(26)], [[WATER, CADANTINE], [null, UNFINISHED]]);
});

test("the same click sent twice makes one potion", async (t) => {
  const f = carrying(t, [CADANTINE, WATER, CADANTINE]), click = packet(f, 0, 1);
  await f.connection.dispatch([click, click]);
  h.ticks(f, 2);
  assert.deepEqual(pack(f, 3), [null, UNFINISHED, CADANTINE]);
  assert.equal(f.animations.length, 1);
});

test("before the quest reaches the potion, and after the quest, nothing is made", async (t) => {
  for (const stage of [BAXTORIAN_FALLS, COMPLETE]) {
    for (const [from, to] of [[PESTLE, CRYSTAL], [CADANTINE, WATER], [DUST, UNFINISHED]]) {
      const f = carrying(t, [from, to], { stage });
      await use(f, 0, 1);
      assert.deepEqual(pack(f, 2), [from, to], `stage ${stage}`);
      assert.deepEqual([f.animations, f.sounds, f.xp], [[], [], []], `stage ${stage}`);
      assert.deepEqual(f.messages.map(({ text }) => text), [NOTHING], `stage ${stage}`);
    }
  }
});
