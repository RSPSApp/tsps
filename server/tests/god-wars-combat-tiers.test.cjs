// Run after `yarn build`: node --test tests/god-wars-combat-tiers.test.cjs
// What a God Wars boss door and a private chamber cost by Combat Achievements tier (Wiki, Combat Achievements rev
// 15436309: 35, 30, 25 and 15 kills; 150,000, 125,000, 100,000 and 75,000 coins from Hard to Grandmaster). Every
// plugin is loaded, and the player's own tasks and claimed tiers answer.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const world = require("./helpers/boss-world.cjs");
const Common = require("../plugins/bosses/godwars/Common.GodWars");
const Chambers = require("../plugins/bosses/godwars/Chambers.GodWars");
const Prison = require("../plugins/bosses/nex/Prison.Nex");
const Data = require("../plugins/achievements/combatachievements/Data.CombatAchievements");
const Progress = require("../plugins/achievements/combatachievements/Progress.CombatAchievements");

const COINS = 995;
const TIERS = ["Easy", "Medium", "Hard", "Elite", "Master", "Grandmaster"];
/** Highest tier claimed, kills asked for, private chamber's fee. */
const PRICES = [
  [null, 40, 150000], ["Medium", 40, 150000], ["Hard", 35, 150000],
  ["Elite", 30, 125000], ["Master", 25, 100000], ["Grandmaster", 15, 75000],
];
const bandos = () => Common.factionByKey("bandos");

let core;
before(async () => { ({ core } = await world.start(Object.values(Common.data.factions).map(({ door }) => door.tile))); });
after(() => world.stop());

/** Outside Bandos's door, with every tier up to `tier` claimed and, unless `tasks` is false, every task done. */
function adventurer(t, tier, { tasks = true } = {}) {
  const it = world.player(t, bandos().door.outside);
  if (tasks) it.setAttribute(Progress.COMPLETED_ATTRIBUTE, Data.TASK_VARPS.map(() => -1));
  const claimed = TIERS.slice(0, TIERS.indexOf(tier) + 1);
  it.setAttribute(Progress.CLAIMED_ATTRIBUTE, Data.tiers().filter(({ name }) => claimed.includes(name)).map((each) => each.tier));
  return it;
}

const clickDoor = (it, clickType) => {
  const { id, tile: [x, y] } = bandos().door;
  return world.send(it, { type: "object_option", id, x, y, clickType });
};
const inside = (it) => Common.factionForRoom(it.getLocation()) === bandos();

for (const [tier, kills, fee] of PRICES) {
  test(`${tier ?? "no tier"}: Bandos's door takes ${kills} kills`, async (t) => {
    const it = adventurer(t, tier);
    Common.setEssence(it, bandos(), kills - 1);
    await clickDoor(it, 1);
    world.tick(4);
    assert.ok(!inside(it), "one short stays outside");
    assert.ok(it.messages.includes(`This door is locked by the power of Bandos! You will need to collect the essence of at least ${kills} of his followers before the door will open.`), it.messages.join("|"));
    Common.setEssence(it, bandos(), kills + 2);
    await clickDoor(it, 1);
    assert.ok(world.until(() => inside(it), 10), "let in");
    assert.equal(Common.getEssence(it, bandos()), 2, "only the price is spent");
  });

  test(`${tier ?? "no tier"}: a private chamber costs ${fee} coins`, async (t) => {
    const it = adventurer(t, tier);
    Common.setEssence(it, bandos(), kills);
    it.getInventory().adds(COINS, fee - 1);
    await clickDoor(it, 2);
    world.tick(4);
    assert.equal(it.getInventory().getAmount(COINS), fee - 1);
    assert.equal(Common.getEssence(it, bandos()), kills, "nothing is spent when the coins are short");
    it.getInventory().adds(COINS, 1);
    await clickDoor(it, 2);
    assert.ok(world.until(() => Chambers.instanceOf(it)?.hasMember(it), 10), "the chamber opens");
    assert.equal(it.getInventory().getAmount(COINS), 0);
    assert.equal(Common.getEssence(it, bandos()), 0);
  });

  test(`${tier ?? "no tier"}: the door to Nex's safe room takes ${kills} kills`, (t) => {
    const it = adventurer(t, tier);
    const ancient = Common.factionByKey("ancient");
    const door = { getId: () => 42934, getLocation: () => it.getLocation().transform(1, 0) };
    Common.setEssence(it, ancient, kills - 1);
    Prison.innerDoor({ player: it, object: door });
    assert.ok(it.messages.some((line) => line.includes(`at least ${kills} Ancient essence`)), it.messages.join("|"));
    assert.equal(Common.getEssence(it, ancient), kills - 1);
  });
}

test("a tier claimed before its points went up, or not claimed yet, lowers nothing", (t) => {
  assert.equal(Common.bossPrice(adventurer(t, "Grandmaster", { tasks: false })).essence, 40);
  assert.equal(Common.bossPrice(adventurer(t, null)).essence, 40);
});
