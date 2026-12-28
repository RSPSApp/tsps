// Run after `yarn build`: node --test tests/zogre-flesh-eaters-dying.test.cjs
//
// Zogre Flesh Eaters: a search at the skeleton or the stand while its monster is dying is answered as while it is up, and
// brings up no other. Real players, clicks and deaths, ticked by World.process().
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const world = require("./helpers/boss-world.cjs");

const KEY = "zogre_flesh_eaters";
const ZOMBIE = 880;
const SLASH_BASH = 882;
const DANGER = "You're in mortal danger, you don't have time to search!";
const quest = () => require("../plugins/quests/QuestRuntime").getRegisteredQuests().findLast((entry) => entry.key === KEY);

let core;
before(async () => { ({ core } = await world.start([[2442, 9458], [2478, 9445]], { questsDone: false })); });
after(() => world.stop());

const standing = (player, id) => world.npcs((npc) => npc.getId() === id && npc.getOwner() === player);

async function search(player, id, x, y) {
  await world.send(player, { type: "object_option", id, x, y, clickType: 1 });
  world.tick();
}

/** The monster starts to die at the player's hand; the search is made while it does. */
async function searchAsItDies(player, npcId, loc) {
  const [monster] = standing(player, npcId);
  monster.getCombat().addDamage(player, monster.getHitpoints());
  monster.setHitpoints(0);
  monster.appendDeath();
  world.tick();
  assert.equal(monster.isDyingFunction(), true, "in its death animation");
  player.messages.length = 0;
  await search(player, ...loc);
  assert.ok(player.messages.includes(DANGER), JSON.stringify(player.messages));
  assert.ok(world.until(() => !monster.isRegistered(), 20), "it dies");
  world.tick(4);
  assert.equal(standing(player, npcId).length, 0, "no other came up");
}

test("the skeleton, while Brentle Vahn's zombie dies", async (t) => {
  const player = world.player(t, [2442, 9460, 2]);
  quest().setStage(player, 3);
  await search(player, 6893, 2442, 9459);
  assert.ok(world.until(() => standing(player, ZOMBIE).length === 1, 5));
  await searchAsItDies(player, ZOMBIE, [6893, 2442, 9459]);
  assert.equal(player.getAttribute("quest.zogre_flesh_eaters.skeleton"), 2, "his death counts");
});

test("the stand, while Slash Bash dies", async (t) => {
  const player = world.player(t, [2482, 9445, 0]);
  player.getInventory().adds(core.ItemIdentifiers.OGRE_GATE_KEY, 1);
  quest().setStage(player, 10);
  await search(player, 6897, 2483, 9445);
  assert.ok(world.until(() => {
    player.getDialogueManager().advance();
    return standing(player, SLASH_BASH).length === 1;
  }, 10));
  await searchAsItDies(player, SLASH_BASH, [6897, 2483, 9445]);
  assert.equal(quest().getStage(player), 12);
});
