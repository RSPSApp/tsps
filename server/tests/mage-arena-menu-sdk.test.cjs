// A player script sees the statue's quantity menu and answers it: the SDK learns of a make menu from sendCreationMenu.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");

const SARADOMIN_CAPE = 2412;

before(boot);

test("a player script sees the statue's quantity menu and takes two capes with it", async (t) => {
  require("../dist/game/collision/RegionManager").RegionManager.loadMapFiles(2496, 4672);
  const s = await scenario(t, { at: [2500, 4719, 0], seed: 1 });
  require("../plugins/quests/QuestRuntime").questNamed("Mage Arena I").setStage(s.player, 7);
  s.player.setAttribute("mage-arena:cape-received", true);
  let menu = null;
  await s.run(async (sdk) => {
    const { read, write, actions } = sdk.client;
    const statue = read.findNearbyLoc("Statue of Saradomin", { option: "Pray-at" });
    write.interactLoc(statue.x, statue.y, statue.id, "Pray-at");
    await actions.waitForTicks(6);
    menu = read.getCreationMenu();
    await write.makeItem(0, 2);
    await actions.waitForTicks(3);
  }, { maxTicks: 40 });
  assert.equal(menu?.title, "How many would you like to take?");
  assert.deepEqual(menu.items.map((item) => item.id), [SARADOMIN_CAPE]);
  assert.equal(s.player.getInventory().getAmount(SARADOMIN_CAPE), 2);
});
