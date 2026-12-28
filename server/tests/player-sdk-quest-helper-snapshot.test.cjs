// The snapshot a script's Quest Helper is asked with (read.getQuestHelperSnapshot) carries what the client was sent and Quest Helper asks for.
// Run after `yarn build`: node --test tests/player-sdk-quest-helper-snapshot.test.cjs

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Flag } = require("../dist/game/model/Flag");
const { Skill } = require("../dist/game/model/Skill");

const COW = 2790;

async function open(t, at = [3222, 3218, 0]) {
  const bot = await scenario(t, { at });
  const snapshot = async () => (await bot.run(async (sdk) => sdk.client.read.getQuestHelperSnapshot())).result;
  await snapshot(); // the first read starts the view: it holds what is sent from then on
  await bot.ticks(3); // the player's own first full update, its appearance with it
  return { bot, snapshot, sender: bot.player.getPacketSender() };
}

test("the NPC under the client's hint arrow is named by the index it has in the snapshot, until the arrow goes", async (t) => {
  const { bot, snapshot, sender } = await open(t);
  const cow = PluginManager.spawnNpc({ id: COW, x: 3224, y: 3219, z: 0, wanderRadius: 0 });
  t.after(() => PluginManager.removeNpc(cow));
  await bot.ticks(2);
  assert.equal((await snapshot()).hintArrowNpcIndex, -1, "no arrow yet");
  sender.sendEntityHint(cow);
  await bot.ticks(1);
  const shown = await snapshot();
  assert.equal(shown.npcs.find((npc) => npc.index === shown.hintArrowNpcIndex)?.id, COW);
  sender.sendEntityHintRemoval();
  await bot.ticks(1);
  assert.equal((await snapshot()).hintArrowNpcIndex, -1, "the arrow is gone");
});

test("an arrow on a tile or on a player is no NPC's", async (t) => {
  const { bot, snapshot, sender } = await open(t);
  sender.sendPositionalHint(bot.player.getLocation());
  await bot.ticks(1);
  assert.equal((await snapshot()).hintArrowNpcIndex, -1);
  sender.sendPlayerHint(bot.player);
  await bot.ticks(1);
  assert.equal((await snapshot()).hintArrowNpcIndex, -1);
});

test("the player's own body type is what its appearance block shows (Lunar Diplomacy asks for it)", async (t) => {
  const { bot, snapshot } = await open(t);
  const male = bot.player.getAppearance().isMale();
  assert.equal((await snapshot()).localPlayer.gender, male ? 0 : 1);
});

test("the player's own combat level is what its appearance block shows (The Blood Moon Rises asks for it)", async (t) => {
  const { bot, snapshot, sender } = await open(t);
  assert.equal((await snapshot()).localPlayer.combatLevel, 3);
  bot.player.getSkillManager().setMaxLevels(Skill.ATTACK, 60);
  bot.player.getUpdateFlag().flag(Flag.APPEARANCE);
  await bot.ticks(2);
  assert.equal((await snapshot()).localPlayer.combatLevel, bot.player.getSkillManager().getCombatLevel());
});

test("the skills go by RuneLite's names, which Quest Helper looks them up by", async (t) => {
  const { snapshot } = await open(t);
  assert.deepEqual(Object.keys((await snapshot()).skills).sort(), [
    "AGILITY", "ATTACK", "CONSTRUCTION", "COOKING", "CRAFTING", "DEFENCE", "FARMING", "FIREMAKING", "FISHING", "FLETCHING", "HERBLORE", "HITPOINTS",
    "HUNTER", "MAGIC", "MINING", "PRAYER", "RANGED", "RUNECRAFT", "SAILING", "SLAYER", "SMITHING", "STRENGTH", "THIEVING", "WOODCUTTING",
  ]);
});

test("an object of more than one tile is sent with its size, one of a single tile without", async (t) => {
  const { snapshot } = await open(t);
  const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
  const { objects } = await snapshot();
  const size = (object) => { const loc = CacheDefinitions.getObject(object.id); return [loc?.sizeX ?? 1, loc?.sizeY ?? 1]; };
  const wide = objects.filter((object) => [10, 11].includes(object.type) && size(object).some((n) => n > 1));
  assert.ok(wide.length > 0, "the castle's courtyard has wide objects");
  for (const object of wide) assert.deepEqual([object.sizeX, object.sizeY], size(object));
  for (const object of objects) if (!wide.includes(object)) assert.ok(!("sizeX" in object) && !("sizeY" in object));
});

test("the scene's corner is where the client built its map, not where the player walked since", async (t) => {
  const { bot, snapshot } = await open(t);
  const built = await snapshot();
  assert.deepEqual([built.baseX, built.baseY], [((3222 >> 3) - 6) * 8, ((3218 >> 3) - 6) * 8]);
  // Four tiles east is another zone, and too few for the client to build its map again.
  await bot.run(async (sdk) => sdk.client.actions.walkTo(3226, 3218, 0), { maxTicks: 40 });
  const walked = await snapshot();
  assert.notEqual(walked.localPlayer.x >> 3, 3222 >> 3, "in another zone");
  assert.deepEqual([walked.baseX, walked.baseY], [built.baseX, built.baseY]);
});

test("near the scene's edge, nothing past it is sent", async (t) => {
  const { bot, snapshot } = await open(t, [3175, 3428, 0]);
  await bot.run(async (sdk) => sdk.client.actions.walkTo(3206, 3428, 0), { maxTicks: 80 });
  const { ItemOnGroundManager, Item, Location } = PluginManager.getCoreApi();
  const edge = ((3175 >> 3) - 6) * 8 + 104; // the first tile past the scene the client built at the start
  for (const x of [edge - 1, edge]) ItemOnGroundManager.registerLocation(bot.player, new Item(995, 5), new Location(x, 3428, 0));
  await bot.ticks(1);
  const { baseX, baseY, localPlayer, objects, groundItems } = await snapshot();
  assert.equal(baseX + 104, edge, "the client has not built its map again");
  assert.ok(localPlayer.x + 32 >= edge, "the edge is within what the snapshot looks at");
  const past = ({ x, y }) => x < baseX || x >= baseX + 104 || y < baseY || y >= baseY + 104;
  assert.ok(objects.length > 0);
  assert.deepEqual(objects.filter(past), []);
  assert.deepEqual(groundItems.filter((item) => item.id === 995).map((item) => item.x), [edge - 1]);
});
