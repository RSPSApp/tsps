// Run after `yarn build`: node --test tests/scripted-hits-logout-scenes.test.cjs
// The hits of scenes outside a boss room count for the logout timer (docs/logout.md): Pest Control's splatter, the
// soulless being and Iban's bolts in Underground Pass, the light leech of Desert Treasure II, the eagle of Eagles' Peak.
// Every plugin is loaded and the world ticks. Supplied, not played: the account, its quest progress and the way there.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");
const UndergroundPass = require("../plugins/quests/undergroundpass/Common.UndergroundPass");
const { LOC } = require("../plugins/quests/undergroundpass/Lair.UndergroundPass");

const REFUSAL = "You can't log out until 10 seconds after the end of combat.";
const DT2 = "Desert Treasure II - The Fallen Empire", CHAPTERS_STAGE = 7;

before(() => boot());

/** `act`'s hit lands within `limit` ticks; the logout button is refused until 16 ticks after it. */
function heldFor16(v, act, limit) {
  assert.equal(v.player.logoutRefusal(), null);
  act();
  v.until(() => v.player.getCombat().ticksSinceAttacked() === 0, limit, "the hit counts as it lands");
  assert.equal(v.player.logoutRefusal(), REFUSAL);
  v.ticks(15);
  assert.equal(v.player.logoutRefusal(), REFUSAL);
  v.ticks(1);
  assert.equal(v.player.logoutRefusal(), null);
}

test("a splatter's explosion in Pest Control", async (t) => {
  const { PestControlMatch, PEST_IDS } = require("../plugins/minigames/PestControl.plugin")._test;
  const v = await bossVisit(t, { at: [3222, 3218] });
  const splatter = new v.core.NPC(PEST_IDS.splatter[0][0], new v.core.Location(3223, 3218, 0));
  const match = { structures: new Map(), players: new Map([[v.player, {}]]), npcs: [] };
  heldFor16(v, () => PestControlMatch.prototype.explodeSplatter.call(match, splatter), 3);
});

test("the soulless being's bite in Underground Pass", async (t) => {
  const v = await bossVisit(t, { at: [2134, 4701, 1], quests: { "Underground Pass": UndergroundPass.STAGE.CHEST } });
  heldFor16(v, () => v.input(() => v.clickObject(LOC.CAGE_DOVE, [2134, 4702], "Search")), 6);
});

test("Iban's bolts in Underground Pass", async (t) => {
  const { ITEM, STAGE } = UndergroundPass;
  const v = await bossVisit(t, { at: [2140, 4648, 1], quests: { "Underground Pass": STAGE.TEMPLE },
    equipment: [ITEM.ZAMORAK_TOP, ITEM.ZAMORAK_BOTTOM] });
  t.mock.method(Math, "random", () => 0);
  v.until(() => v.player.getCombat().ticksSinceAttacked() === 0, 40, "a bolt");
  assert.equal(v.player.logoutRefusal(), REFUSAL);
  v.player.moveTo(new v.core.Location(3222, 3218, 0)); // out of the bolts' reach
  v.ticks(15);
  assert.equal(v.player.logoutRefusal(), REFUSAL);
  v.ticks(1);
  assert.equal(v.player.logoutRefusal(), null);
});

test("the light leech's nibble in Desert Treasure II", async (t) => {
  const v = await bossVisit(t, { at: [3610, 9473], quests: { all: "complete", [DT2]: CHAPTERS_STAGE } });
  for (const [key, value] of Object.entries({ "scar-demons-defeated": true, "scar-boat-tried": true, "scar-persten-talked": true,
    "scar-maze-one-entered": true, "scar-tether-destroyed": true, "scar-catalyst-progress": 5 })) v.player.setAttribute(`desert-treasure-ii:${key}`, value);
  v.PM.emitPlayerLogin({ player: v.player, username: v.player.getUsername() });
  v.ticks(3);
  const maze = v.player.getAttribute("desert-treasure-ii:scar-maze-one");
  v.player.moveTo(maze.tile(65, 20, 0));
  v.ticks(1);
  v.input(() => v.clickObject(49412, maze.tile(65, 21, 0), "Enter"));
  v.ticks(8);
  const leech = [...v.core.World.getNpcs()].find((npc) => npc?.getPrivateArea() === maze && npc.getDefinition().getName() === "Light leech");
  v.player.moveTo(leech.getLocation().clone().translate(-1, 0));
  v.ticks(1);
  t.mock.method(Math, "random", () => 0.9); // the lure stays on
  heldFor16(v, () => v.input(() => v.clickNpc(leech, "Take-lure")), 5);
});

test("the eagle's swipe in Eagles' Peak", async (t) => {
  const v = await bossVisit(t, { at: [2007, 4952, 3] });
  const eagle = v.PM.createApi("EagleTest").spawnNpc({ id: 1490, x: 2007, y: 4954, z: 3, wanderRadius: 0 });
  t.after(() => v.PM.createApi("EagleTest").removeNpc(eagle));
  v.ticks(2);
  heldFor16(v, () => v.input(() => v.clickNpc(eagle, "Walk-past")), 8);
});
