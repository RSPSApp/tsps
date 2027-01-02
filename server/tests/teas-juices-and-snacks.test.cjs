// Run after `yarn build`: node --test tests/teas-juices-and-snacks.test.cjs
//
// Food and drinks whose Eat or Drink did nothing, clicked in the inventory. What each restores, boosts, drains and
// leaves is its OSRS Wiki page's.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");

const TILE = [3222, 3218, 0];
const ENERGY = 20;
const HITPOINTS = 50;
let core;

before(async () => { ({ core } = await World.start([TILE])); });
after(() => World.stop());

/** Eats or drinks `itemId` at `hp` of 99 Hitpoints and 20% run energy, and says what changed. */
async function consume(t, itemId, option, { hp = HITPOINTS } = {}) {
  const it = World.player(t, TILE);
  const skills = it.getSkillManager();
  for (const skill of [core.Skill.AGILITY, core.Skill.THIEVING]) skills.setMaxLevels(skill, 50, false).setCurrentLevel(skill, 50, false);
  it.setHitpoints(hp);
  it.setRunEnergy(ENERGY);
  it.getInventory().adds(itemId, 1);
  World.tick(1);
  it.messages.length = 0;
  const energy = it.getRunEnergy();
  await World.clickItem(it, itemId, option);
  World.tick(1);
  const level = (name) => skills.getCurrentLevel(core.Skill[name]);
  return { healed: level("HITPOINTS") - hp, energy: Math.round(it.getRunEnergy() - energy), left: it.getInventory().getItems()[0]?.getId() ?? -1,
    attack: level("ATTACK"), strength: level("STRENGTH"), magic: level("MAGIC"), prayer: level("PRAYER"),
    agility: level("AGILITY"), thieving: level("THIEVING"), messages: it.messages };
}

const BOWL = 1923;
const BUCKET = 1925;
const BEER_GLASS = 1919;
const JUG = 1935;
const EMPTY_CUP = 1980;
const PORCELAIN_CUP = 4244;
const VIAL = 229;
const NOTHING = -1;

for (const [name, itemId, option, expected] of [
  ["mint cake", 9475, "Eat", { energy: 50, left: NOTHING }],
  ["Tchiki nut paste", 7575, "Eat", { healed: 5, left: NOTHING }],
  ["bowl of sweetcorn", 7088, "Eat", { healed: 10, left: BOWL }],
  ["nettle-water", 4237, "Drink", { healed: 1, left: BOWL }],
  ["nettle tea", 4239, "Drink", { healed: 3, energy: 5, left: BOWL }],
  ["milky nettle tea", 4240, "Drink", { healed: 3, energy: 5, left: BOWL }],
  ["cup of nettle tea", 4242, "Drink", { healed: 3, energy: 5, left: EMPTY_CUP }],
  ["cup of milky nettle tea", 4243, "Drink", { healed: 3, energy: 5, left: EMPTY_CUP }],
  ["porcelain cup of nettle tea", 4245, "Drink", { healed: 3, energy: 5, left: PORCELAIN_CUP }],
  ["porcelain cup of milky nettle tea", 4246, "Drink", { healed: 3, energy: 5, left: PORCELAIN_CUP }],
  ["damiana tea", 30981, "Drink", { healed: 4, energy: 6, left: BOWL }],
  ["milky damiana tea", 30983, "Drink", { healed: 4, energy: 6, left: BOWL }],
  ["cup of damiana tea", 30985, "Drink", { healed: 4, energy: 6, left: EMPTY_CUP }],
  ["cup of milky damiana tea", 30987, "Drink", { healed: 4, energy: 6, left: EMPTY_CUP }],
  ["chocolatey milk", 1977, "Drink", { healed: 4, left: BUCKET }],
  ["jug of bad wine", 1991, "Drink", { attack: 96, left: JUG }],
  ["winter sq'irkjuice", 10851, "Drink", { energy: 5, left: BEER_GLASS }],
  ["spring sq'irkjuice", 10848, "Drink", { energy: 10, thieving: 51, left: BEER_GLASS }],
  ["autumn sq'irkjuice", 10850, "Drink", { energy: 15, thieving: 52, left: BEER_GLASS }],
  ["summer sq'irkjuice", 10849, "Drink", { energy: 20, thieving: 53, left: BEER_GLASS }],
  ["bloody bracer", 22430, "Drink", { healed: 2, prayer: 94, left: BEER_GLASS }],
  ["elven dawn", 23948, "Drink", { healed: 1, agility: 51, strength: 98, left: BEER_GLASS }],
  ["magic essence(4)", 9021, "Drink", { magic: 102, left: 9022 }],
  ["magic essence(1)", 9024, "Drink", { magic: 102, left: VIAL }],
]) {
  test(`${name}: ${option}`, async (t) => {
    const { messages, ...changed } = await consume(t, itemId, option);
    assert.deepEqual(changed, { healed: 0, energy: 0, attack: 99, strength: 99, magic: 99, prayer: 99, agility: 50, thieving: 50, ...expected });
    assert.ok(messages.length > 0, "the player is told");
  });
}

test("nettle tea restores no run energy at full Hitpoints", async (t) => {
  const { healed, energy, left } = await consume(t, 4239, "Drink", { hp: 99 });
  assert.deepEqual({ healed, energy, left }, { healed: 0, energy: 0, left: BOWL });
});

test("damiana tea restores no run energy at full Hitpoints (rsprox.net 4101 tick 6615)", async (t) => {
  for (const itemId of [30981, 30983, 30985, 30987]) {
    const { healed, energy } = await consume(t, itemId, "Drink", { hp: 99 });
    assert.deepEqual({ healed, energy }, { healed: 0, energy: 0 }, String(itemId));
  }
});

test("a bloody bracer heals above full Hitpoints once", async (t) => {
  assert.equal((await consume(t, 22430, "Drink", { hp: 99 })).healed, 2);
  assert.equal((await consume(t, 22430, "Drink", { hp: 101 })).healed, 0);
});

test("recorded and Wiki lines are sent, and nothing else", async (t) => {
  for (const [itemId, option, lines] of [
    [9475, "Eat", ["Mmm ... minty. You feel energized!"]],
    [7575, "Eat", ["You eat the Tchiki monkey nut paste. It sticks to the roof of your mouth.", "It heals some health."]],
    [30981, "Drink", ["You drink the bowl of damiana tea."]],
    [30985, "Drink", ["You drink the cup of damiana tea."]],
    [22430, "Drink", ["You drink the Bloody Bracer.", "The tincture tastes great, but you feel an evil within you stir."]],
  ]) assert.deepEqual((await consume(t, itemId, option)).messages, lines);
});
